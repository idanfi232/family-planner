import React, { useState, useMemo } from 'react';
import { Plane, Car, Trash2, ExternalLink, MapPin, Clock, Plus, ChevronDown, ChevronUp } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import TripSheet, { Field, fieldClass, CancelDateField, CancelChip } from './TripSheet';
import { ExpensesBlock } from './TripExpenses';
import NotesField from './NotesField';
import { LinkField, AddressField, NavLinks, ContactsField, ContactsView, PanelStrip, DetailsLayout, ExpenseBox } from './TripFields';
import { cleanContacts, mapsOpenUrl, wazeUrl } from '../utils/tripContacts';
import {
  createEmptyFlight,
  createEmptyLeg,
  createEmptyConnection,
  cleanConnections,
  createEmptyCar,
  normalizeFlights,
  getFlightLegs,
  legHasContent,
  getCars,
  safeUrl,
  formatFlightRoute,
  formatShortDate,
  expenseInScope,
  nightsBetween,
} from '../utils/trips';

// קטע טיסה אחד (הלוך או חזור) בתוך טופס ההזמנה
function LegFields({ title, leg, onChange }) {
  const set = (patch) => onChange({ ...leg, ...patch });
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3">
      <div className="text-sm font-bold text-slate-800">{title}</div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="חברת תעופה">
          <input value={leg.airline} onChange={(e) => set({ airline: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="מספר טיסה">
          <input value={leg.flightNumber} onChange={(e) => set({ flightNumber: e.target.value })} dir="ltr" className={fieldClass} />
        </Field>
        <Field label="יציאה מ">
          <input value={leg.from} onChange={(e) => set({ from: e.target.value })} placeholder="TLV" className={fieldClass} />
        </Field>
        <Field label="נחיתה ב">
          <input value={leg.to} onChange={(e) => set({ to: e.target.value })} placeholder="MXP" className={fieldClass} />
        </Field>
        <Field label="תאריך המראה">
          <input
            type="date"
            value={leg.depDate}
            onChange={(e) => set({ depDate: e.target.value, arrDate: leg.arrDate && leg.arrDate >= e.target.value ? leg.arrDate : e.target.value })}
            className={fieldClass}
          />
        </Field>
        <Field label="שעת המראה">
          <input type="time" value={leg.depTime} onChange={(e) => set({ depTime: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="תאריך נחיתה">
          <input type="date" value={leg.arrDate} min={leg.depDate || undefined} onChange={(e) => set({ arrDate: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעת נחיתה">
          <input type="time" value={leg.arrTime} onChange={(e) => set({ arrTime: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      <div className="space-y-2">
        {(leg.connections || []).map((c, i) => {
          const setConn = (patch) => set({ connections: leg.connections.map((x) => (x.id === c.id ? { ...x, ...patch } : x)) });
          return (
            <div key={c.id} className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/40 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-amber-900">קונקשן {i + 1}</span>
                <button type="button" onClick={() => set({ connections: leg.connections.filter((x) => x.id !== c.id) })} className="rounded-lg p-1 text-rose-600 hover:bg-rose-50" aria-label="מחק קונקשן">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="יציאה מ">
                  <input value={c.from || ''} onChange={(e) => setConn({ from: e.target.value })} placeholder="FRA" dir="ltr" className={fieldClass} />
                </Field>
                <Field label="נחיתה ב">
                  <input value={c.to || ''} onChange={(e) => setConn({ to: e.target.value })} placeholder="PRG" dir="ltr" className={fieldClass} />
                </Field>
                <Field label="תאריך המראה">
                  <input type="date" value={c.depDate} onChange={(e) => setConn({ depDate: e.target.value })} className={fieldClass} />
                </Field>
                <Field label="שעת המראה">
                  <input type="time" value={c.depTime} onChange={(e) => setConn({ depTime: e.target.value })} className={fieldClass} />
                </Field>
                <Field label="תאריך נחיתה">
                  <input type="date" value={c.arrDate} min={c.depDate || undefined} onChange={(e) => setConn({ arrDate: e.target.value })} className={fieldClass} />
                </Field>
                <Field label="שעת נחיתה">
                  <input type="time" value={c.arrTime} onChange={(e) => setConn({ arrTime: e.target.value })} className={fieldClass} />
                </Field>
                <Field label="חברת תעופה">
                  <input value={c.airline} onChange={(e) => setConn({ airline: e.target.value })} className={fieldClass} />
                </Field>
                <Field label="מספר טיסה">
                  <input value={c.flightNumber} onChange={(e) => setConn({ flightNumber: e.target.value })} dir="ltr" className={fieldClass} />
                </Field>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => set({ connections: [...(leg.connections || []), createEmptyConnection()] })}
          className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
        >
          <Plus className="h-3.5 w-3.5" /> הוסף קונקשן
        </button>
      </div>
      {(leg.from || leg.to) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          {leg.from && <span className="inline-flex items-center gap-1">ניווט ל-{leg.from}: <NavLinks place={`airport ${leg.from}`} /></span>}
          {leg.to && <span className="inline-flex items-center gap-1">ניווט ל-{leg.to}: <NavLinks place={`airport ${leg.to}`} /></span>}
        </div>
      )}
    </div>
  );
}

// הזמנת טיסה: הלוך וחזור במסך אחד
function FlightForm({ initial, isNew, trip, expenses, onAddExpense, onEditExpense, onClose, onSave, onDelete }) {
  const [f, setF] = useState(() => ({
    ...initial,
    outbound: initial.outbound || createEmptyLeg('', '', trip.startDate || ''),
    inbound: initial.inbound || (isNew ? createEmptyLeg('', '', trip.endDate || '') : null),
  }));
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const hasReturn = !!f.inbound;
  const toggleReturn = () => {
    if (hasReturn) {
      set({ inbound: null });
    } else {
      // טיסת חזור מתחילה כהיפוך של ההלוך
      set({ inbound: { ...createEmptyLeg(f.outbound.to, f.outbound.from, trip.endDate || ''), airline: f.outbound.airline } });
    }
  };
  const outboundOk = f.outbound.depDate && legHasContent(f.outbound);
  const inboundOk = !hasReturn || (f.inbound.depDate && legHasContent(f.inbound));
  const canSave = outboundOk && inboundOk;

  return (
    <TripSheet
      title={isNew ? 'הזמנת טיסה' : 'עריכת הזמנת טיסה'}
      onClose={onClose}
      footer={
        <>
          {onDelete ? (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">
              <Trash2 className="h-4 w-4" /> מחק
            </button>
          ) : <span />}
          <button
            type="button"
            disabled={!canSave}
            onClick={() => onSave({ ...f, outbound: { ...f.outbound, connections: cleanConnections(f.outbound.connections) }, inbound: hasReturn ? { ...f.inbound, connections: cleanConnections(f.inbound.connections) } : null, contacts: cleanContacts(f.contacts) })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <LegFields title="טיסת הלוך" leg={f.outbound} onChange={(outbound) => set({ outbound })} />

      <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
        <input type="checkbox" checked={hasReturn} onChange={toggleReturn} className="h-4 w-4 rounded border-slate-300" />
        כולל טיסת חזור
      </label>
      {hasReturn && <LegFields title="טיסת חזור" leg={f.inbound} onChange={(inbound) => set({ inbound })} />}

      <Field label="קוד הזמנה">
        <input value={f.bookingRef} onChange={(e) => set({ bookingRef: e.target.value })} dir="ltr" className={fieldClass} />
      </Field>
      <LinkField label="קישור להזמנה" value={f.link} onChange={(link) => set({ link })} />
      <ContactsField value={f.contacts} onChange={(contacts) => set({ contacts })} />
      <CancelDateField value={f.cancelDate} onChange={(cancelDate) => set({ cancelDate })} alert={f.cancelAlert} onAlertChange={(cancelAlert) => set({ cancelAlert })} />
      <div>
        <div className="text-sm font-semibold text-slate-700">הערות</div>
        <NotesField title="הערות להזמנת הטיסה" value={f.notes} onChange={(notes) => set({ notes })} />
      </div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
        <ExpensesBlock
          trip={trip}
          expenses={expenses}
          onAdd={() => onAddExpense({ kind: 'flight', id: f.id, date: f.outbound.depDate || trip.startDate })}
          onEdit={onEditExpense}
        />
      </div>
    </TripSheet>
  );
}

function CarForm({ initial, isNew, trip, tripDays, expenses, onAddExpense, onEditExpense, onClose, onSave, onDelete }) {
  const [car, setCar] = useState(initial);
  const set = (patch) => setCar((prev) => ({ ...prev, ...patch }));
  const first = tripDays[0];
  const last = tripDays[tripDays.length - 1];
  const canSave = car.company.trim() || car.notes.trim() || car.pickupDate;

  return (
    <TripSheet
      title="רכב שכור"
      onClose={onClose}
      footer={
        <>
          {onDelete ? (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">
              <Trash2 className="h-4 w-4" /> מחק רכב
            </button>
          ) : <span />}
          <button
            type="button"
            disabled={!canSave}
            onClick={() => onSave({ ...car, contacts: cleanContacts(car.contacts) })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="חברת השכרה / דגם">
        <input value={car.company} onChange={(e) => set({ company: e.target.value })} className={fieldClass} autoFocus={isNew} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="מקום איסוף">
          <input value={car.pickupLocation || ''} onChange={(e) => set({ pickupLocation: e.target.value })} placeholder="מוצג בכותרת, למשל נמל התעופה" className={fieldClass} />
        </Field>
        <Field label="מקום החזרה">
          <input value={car.dropoffLocation || ''} onChange={(e) => set({ dropoffLocation: e.target.value })} placeholder="מוצג בכותרת" className={fieldClass} />
        </Field>
        <AddressField label="כתובת איסוף" value={car.pickupAddress} onChange={(pickupAddress) => set({ pickupAddress })} />
        <AddressField label="כתובת החזרה" value={car.dropoffAddress} onChange={(dropoffAddress) => set({ dropoffAddress })} />
        <Field label="תאריך איסוף">
          <input type="date" value={car.pickupDate} min={first} max={last} onChange={(e) => set({ pickupDate: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעת איסוף">
          <input type="time" value={car.pickupTime} onChange={(e) => set({ pickupTime: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="תאריך החזרה">
          <input type="date" value={car.dropoffDate} min={car.pickupDate || first} max={last} onChange={(e) => set({ dropoffDate: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעת החזרה">
          <input type="time" value={car.dropoffTime} onChange={(e) => set({ dropoffTime: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      <Field label="קוד הזמנה">
        <input value={car.bookingRef} onChange={(e) => set({ bookingRef: e.target.value })} dir="ltr" className={fieldClass} />
      </Field>
      <LinkField label="קישור להזמנה" value={car.link} onChange={(link) => set({ link })} />
      <ContactsField value={car.contacts} onChange={(contacts) => set({ contacts })} />
      <CancelDateField value={car.cancelDate} onChange={(cancelDate) => set({ cancelDate })} alert={car.cancelAlert} onAlertChange={(cancelAlert) => set({ cancelAlert })} />
      <div>
        <div className="text-sm font-semibold text-slate-700">הערות</div>
        <NotesField title="הערות לרכב" value={car.notes} onChange={(notes) => set({ notes })} />
      </div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
        <ExpensesBlock
          trip={trip}
          expenses={expenses}
          onAdd={() => onAddExpense({ kind: 'car', id: car.id, date: car.pickupDate || trip.startDate })}
          onEdit={onEditExpense}
        />
      </div>
    </TripSheet>
  );
}

// קטע טיסה (הלוך / חזור) בתוך כרטיס ההזמנה: שורה שנפתחת לפרטי הקטע.
// מתחת להמראה קישורי הניווט לשדה ההמראה, ומתחת לנחיתה לשדה הנחיתה
function AirportNav({ code }) {
  if (!code) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 ps-2">
      <a href={mapsOpenUrl(`airport ${code}`)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
        <MapPin className="h-3.5 w-3.5" /> שדה תעופה {code}
      </a>
      <span className="text-slate-400">/</span>
      <a href={wazeUrl(`airport ${code}`)} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-700 hover:underline">
        Waze
      </a>
    </div>
  );
}

function LegPanel({ leg, open, onToggle }) {
  return (
    <div className="overflow-hidden rounded-xl border border-sky-200 bg-white">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-start">
        <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">{leg.label}</span>
        <span className="min-w-0 flex-1 text-xs font-semibold text-slate-700">
          {formatFlightRoute(leg)}
          {leg.depDate ? <> · {formatShortDate(leg.depDate)}</> : null}
          {leg.depTime && (
            <span className="ms-2 inline-flex items-center gap-1 align-middle">
              <Clock className="h-3.5 w-3.5 text-rose-600" />
              <span>שעת המראה</span>
              <span className="font-bold text-rose-600">{leg.depTime}</span>
            </span>
          )}
        </span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}
      </button>
      {open && (
        <div className="space-y-1 border-t border-sky-100 px-3 py-2 text-sm text-slate-600">
          {(leg.airline || leg.flightNumber) && (
            <div><span className="font-semibold text-slate-700">טיסה: </span>{[leg.airline, leg.flightNumber].filter(Boolean).join(' ')}</div>
          )}
          {(leg.depDate || leg.depTime) && (
            <div className="flex flex-wrap items-center gap-x-1.5">
              <span className="font-semibold text-slate-700">המראה:</span>
              {leg.depDate && <span>{formatShortDate(leg.depDate)}</span>}
              {leg.depTime && <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-rose-600" /><span className="font-bold text-rose-600">{leg.depTime}</span></span>}
            </div>
          )}
          <AirportNav code={leg.from} />
          {(leg.connections || []).map((c, i) => (
            <div key={c.id} className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/50 px-2.5 py-1.5">
              <div className="font-semibold text-amber-900">קונקשן {(leg.connections || []).length > 1 ? i + 1 : ''}{formatFlightRoute(c) ? ` · ${formatFlightRoute(c)}` : ''}</div>
              {(c.depDate || c.depTime) && (
                <div className="flex flex-wrap items-center gap-x-1.5">
                  <span className="font-semibold text-slate-700">המראה:</span>
                  {c.depDate && <span>{formatShortDate(c.depDate)}</span>}
                  {c.depTime && <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-rose-600" /><span className="font-bold text-rose-600">{c.depTime}</span></span>}
                </div>
              )}
              {(c.arrDate || c.arrTime) && (
                <div className="flex flex-wrap items-center gap-x-1.5">
                  <span className="font-semibold text-slate-700">נחיתה:</span>
                  {c.arrDate && <span>{formatShortDate(c.arrDate)}</span>}
                  {c.arrTime && <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-rose-600" /><span className="font-bold text-rose-600">{c.arrTime}</span></span>}
                </div>
              )}
              {(c.airline || c.flightNumber) && (
                <div><span className="font-semibold text-slate-700">טיסה: </span>{[c.airline, c.flightNumber].filter(Boolean).join(' ')}</div>
              )}
            </div>
          ))}
          {(leg.arrDate || leg.arrTime) && (
            <div className="flex flex-wrap items-center gap-x-1.5">
              <span className="font-semibold text-slate-700">נחיתה:</span>
              {leg.arrDate && <span>{formatShortDate(leg.arrDate)}</span>}
              {leg.arrTime && <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-rose-600" /><span className="font-bold text-rose-600">{leg.arrTime}</span></span>}
            </div>
          )}
          <AirportNav code={leg.to} />
        </div>
      )}
    </div>
  );
}

// כרטיס הזמנת טיסה: ריבוע אחד. הכותרת היא שם חברת התעופה (בלי פתיחה וסגירה), ובתוכה פאנל להלוך ופאנל לחזור שכל אחד נפתח לפרטי הקטע שלו.
// כשלפחות קטע אחד פתוח, בתחתית הכרטיס מופיעים הפרטים המשותפים (85%) ואייקון העריכה (15%): קוד הזמנה, קישור, אנשי קשר והוצאות
function FlightCard({ flight, onEdit, onSaveNote, expenses = [], onAddExpense, onEditExpense }) {
  const [openLegs, setOpenLegs] = useState({});
  const [detailsOpen, setDetailsOpen] = useState(false); // פרטי ההזמנה סגורים כברירת מחדל
  const url = safeUrl(flight.link);
  const legs = getFlightLegs(flight);
  const airlines = [...new Set(legs.map((l) => (l.airline || '').trim()).filter(Boolean))];
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-sky-300 bg-white shadow-2xs">
      <div className="bg-sky-50 p-3">
        <div className="flex items-center gap-1.5">
          <Plane className="h-4 w-4 shrink-0 text-sky-700" />
          <span className="break-words text-sm font-bold text-sky-900">{airlines.length ? airlines.join(' / ') : 'טיסה'}</span>
        </div>
        {flight.cancelDate && <div className="mt-1"><CancelChip date={flight.cancelDate} alert={flight.cancelAlert} /></div>}
      </div>
      <button
        type="button"
        onClick={() => setDetailsOpen((v) => !v)}
        aria-expanded={detailsOpen}
        className="flex w-full items-center justify-between gap-2 border-t border-slate-200 bg-slate-100 px-3 py-2 text-start text-sm font-bold text-slate-800 hover:bg-slate-200/70"
      >
        פרטי ההזמנה
        {detailsOpen ? <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" /> : <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />}
      </button>
      {detailsOpen && (
        <DetailsLayout onEdit={() => onEdit(flight)} editLabel="עריכת הזמנת טיסה" note={flight.notes} noteTitle="הערה להזמנת הטיסה" onSaveNote={onSaveNote}>
          {flight.bookingRef && (
            <div><span className="font-semibold text-slate-700">קוד הזמנה: </span><span dir="ltr" className="font-bold">{flight.bookingRef}</span></div>
          )}
          {url && (
            <div>
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                <ExternalLink className="h-3.5 w-3.5" /> קישור להזמנה
              </a>
            </div>
          )}
          <ContactsView contacts={flight.contacts} />
          <ExpenseBox expenses={expenses} onAdd={() => onAddExpense({ kind: 'flight', id: flight.id, date: legs[0]?.depDate || '' })} onEdit={onEditExpense} />
        </DetailsLayout>
      )}
      <div className="space-y-2 border-t border-sky-100 bg-sky-50/30 p-2.5">
        {legs.map((leg) => (
          <LegPanel
            key={leg.key}
            leg={leg}
            open={Boolean(openLegs[leg.key])}
            onToggle={() => setOpenLegs((m) => ({ ...m, [leg.key]: !m[leg.key] }))}
          />
        ))}
      </div>
    </div>
  );
}

// כרטיס רכב שכור, כמו כרטיס מלון: כותרת (חברה, איסוף והחזרה בתאריך ושעה, תקופת ביטול) שפותחת וסוגרת,
// ובפתיחה הפרטים (85%) ואייקון העריכה (15%): כתובות עם ניווט, קוד הזמנה, קישורים, אנשי קשר והוצאות
function CarCard({ car, onEdit, onSaveNote, expenses = [], onAddExpense, onEditExpense }) {
  const [open, setOpen] = useState(false);
  const url = safeUrl(car.link);
  // ימי שכירות כולל יום האיסוף ויום ההחזרה
  const rentalDays = car.pickupDate && car.dropoffDate && car.dropoffDate >= car.pickupDate ? nightsBetween(car.pickupDate, car.dropoffDate) + 1 : 0;
  // שורה בכותרת: "איסוף מ-<מקום> · תאריך" ואחריו אייקון שעה אדום והשעה
  const when = (label, location, date, time) =>
    (location || date || time) && (
      <div className="flex flex-wrap items-center gap-x-1.5">
        <span className="font-semibold text-slate-700">{label}{location}</span>
        {date && <span>· {formatShortDate(date)}</span>}
        {time && (
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-rose-600" />
            <span className="font-bold text-rose-600">{time}</span>
          </span>
        )}
      </div>
    );
  // בפרטים: שורת "איסוף: תאריך 🕒 שעה" ומתחתיה, מוזזת קצת, הכתובת עם ניווט (ואם אין כתובת, לפי המקום)
  const place = (label, date, time, address, location) => {
    const target = address || location;
    if (!date && !time && !target) return null;
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-1.5">
          <span className="font-semibold text-slate-700">{label}:</span>
          {date && <span>{formatShortDate(date)}</span>}
          {time && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-rose-600" />
              <span className="font-bold text-rose-600">{time}</span>
            </span>
          )}
        </div>
        {target && (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 ps-2">
            <a href={mapsOpenUrl(target)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
              <MapPin className="h-3.5 w-3.5" /> {target}
            </a>
            <span className="text-slate-400">/</span>
            <a href={wazeUrl(target)} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-700 hover:underline">
              Waze
            </a>
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-purple-300 bg-white shadow-2xs">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-start gap-2 bg-purple-50 p-3 text-start">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Car className="h-4 w-4 shrink-0 text-purple-700" />
            <span className="break-words text-sm font-bold text-purple-900">רכב שכור{car.company ? ` · ${car.company}` : ''}</span>
          </div>
          <div className="mt-0.5 space-y-0.5 text-xs text-slate-600">
            {when('איסוף מ-', car.pickupLocation, car.pickupDate, car.pickupTime)}
            {when('החזרה ב-', car.dropoffLocation, car.dropoffDate, car.dropoffTime)}
          </div>
          {car.cancelDate && <div className="mt-1"><CancelChip date={car.cancelDate} alert={car.cancelAlert} /></div>}
        </div>
        {open ? <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" /> : <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />}
      </button>
      {open && (
        <DetailsLayout onEdit={onEdit} editLabel="עריכת רכב" note={car.notes} noteTitle={car.company ? `הערה · ${car.company}` : 'הערה לרכב'} onSaveNote={onSaveNote}>
          {rentalDays > 0 && (
            <div><span className="font-semibold text-slate-700">ימי שכירות: </span><span className="font-bold">{rentalDays}</span></div>
          )}
          {place('איסוף', car.pickupDate, car.pickupTime, car.pickupAddress, car.pickupLocation)}
          {place('החזרה', car.dropoffDate, car.dropoffTime, car.dropoffAddress, car.dropoffLocation)}
          {car.bookingRef && (
            <div><span className="font-semibold text-slate-700">קוד הזמנה: </span><span dir="ltr" className="font-bold">{car.bookingRef}</span></div>
          )}
          {url && (
            <div>
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                <ExternalLink className="h-3 w-3" /> קישור להזמנה
              </a>
            </div>
          )}
          <ContactsView contacts={car.contacts} />
          <ExpenseBox expenses={expenses} onAdd={() => onAddExpense({ kind: 'car', id: car.id, date: car.pickupDate || '' })} onEdit={onEditExpense} />
        </DetailsLayout>
      )}
    </div>
  );
}

// טיסות (רק בחו"ל) ורכבים: בלוק אחד בתוך מסך הטיול. ההוצאות של כל טיסה / רכב נמצאות בתוך הטופס שלהם
export default function TripLogistics({ trip, familyRef, tripDays, showFlights, showCar = true, expenses, onAddExpense, onEditExpense, onCloseNew }) {
  const [flightForm, setFlightForm] = useState(null); // { flight, isNew }
  const [carForm, setCarForm] = useState(null); // { car, isNew }
  const [flightsOpen, setFlightsOpen] = useState(false); // חלוניות סגורות כברירת מחדל
  const [carsOpen, setCarsOpen] = useState(false);
  const tripRef = doc(familyRef, 'trips', trip.id);

  const flights = useMemo(
    () =>
      normalizeFlights(trip.flights || []).sort((a, b) => {
        const first = (x) => getFlightLegs(x)[0]?.depDate || '';
        return first(a).localeCompare(first(b));
      }),
    [trip.flights]
  );
  const cars = useMemo(
    () => [...getCars(trip)].sort((a, b) => (a.pickupDate || '').localeCompare(b.pickupDate || '')),
    [trip]
  );

  const guard = async (fn, message) => {
    try {
      await fn();
    } catch (err) {
      console.error(message, err);
      alert(message);
    }
  };

  const saveFlight = (flight) =>
    guard(async () => {
      const list = normalizeFlights(trip.flights || []);
      const next = list.some((x) => x.id === flight.id) ? list.map((x) => (x.id === flight.id ? flight : x)) : [...list, flight];
      await updateDoc(tripRef, { flights: next });
      setFlightForm(null);
    }, 'שגיאה בשמירת הטיסה.');

  const deleteFlight = (flight) => {
    if (!window.confirm('למחוק את הזמנת הטיסה?')) return;
    guard(async () => {
      await updateDoc(tripRef, { flights: normalizeFlights(trip.flights || []).filter((x) => x.id !== flight.id) });
      setFlightForm(null);
    }, 'שגיאה במחיקת הטיסה.');
  };

  // הרשימה נשמרת תמיד במערך cars (גם אם הרכב הראשון נשמר פעם בשדה הישן car)
  const saveCar = (car) =>
    guard(async () => {
      const list = getCars(trip);
      const next = list.some((x) => x.id === car.id) ? list.map((x) => (x.id === car.id ? car : x)) : [...list, car];
      await updateDoc(tripRef, { cars: next });
      setCarForm(null);
    }, 'שגיאה בשמירת הרכב.');

  const deleteCar = (car) => {
    if (!window.confirm('למחוק את הרכב?')) return;
    guard(async () => {
      await updateDoc(tripRef, { cars: getCars(trip).filter((x) => x.id !== car.id) });
      setCarForm(null);
    }, 'שגיאה במחיקת הרכב.');
  };

  const scoped = (scope) => expenses.filter((e) => expenseInScope(e, scope));

  if (!showFlights && !showCar) return null;

  return (
    <>
      {showFlights && (
        <section className="space-y-2">
          <PanelStrip
            icon={Plane}
            title="טיסות"
            tone="sky"
            open={flightsOpen}
            onToggle={() => setFlightsOpen((v) => !v)}
            onAdd={() => { setFlightsOpen(true); setFlightForm({ flight: createEmptyFlight(trip), isNew: true }); }}
            addLabel="הוסף טיסה"
          >
            {flights.length === 0
              ? <p className="px-1 text-xs text-slate-400">עוד לא הוספתם טיסות.</p>
              : flights.map((f) => <FlightCard key={f.id} flight={f} onSaveNote={(text) => saveFlight({ ...f, notes: text })} expenses={scoped({ kind: 'flight', id: f.id })} onAddExpense={(scope) => onAddExpense({ ...scope, date: scope.date || trip.startDate })} onEditExpense={onEditExpense} onEdit={(x) => setFlightForm({ flight: { ...x }, isNew: false })} />)}
          </PanelStrip>
        </section>
      )}
      {showCar && (
        <section className="space-y-2">
          <PanelStrip
            icon={Car}
            title="רכב"
            tone="purple"
            open={carsOpen}
            onToggle={() => setCarsOpen((v) => !v)}
            onAdd={() => { setCarsOpen(true); setCarForm({ car: createEmptyCar(), isNew: true }); }}
            addLabel="הוסף רכב"
          >
            {cars.length === 0
              ? <p className="px-1 text-xs text-slate-400">עוד לא הוספתם רכב.</p>
              : cars.map((c) => <CarCard key={c.id} car={c} onSaveNote={(text) => saveCar({ ...c, notes: text })} expenses={scoped({ kind: 'car', id: c.id })} onAddExpense={(scope) => onAddExpense({ ...scope, date: scope.date || trip.startDate })} onEditExpense={onEditExpense} onEdit={() => setCarForm({ car: { ...createEmptyCar(), ...c }, isNew: false })} />)}
          </PanelStrip>
        </section>
      )}

      {flightForm && (
        <FlightForm
          initial={flightForm.flight}
          isNew={flightForm.isNew}
          trip={trip}
          expenses={scoped({ kind: 'flight', id: flightForm.flight.id })}
          onAddExpense={onAddExpense}
          onEditExpense={onEditExpense}
          onClose={() => (flightForm.isNew ? onCloseNew({ kind: 'flight', id: flightForm.flight.id }, () => setFlightForm(null)) : setFlightForm(null))}
          onSave={saveFlight}
          onDelete={flightForm.isNew ? null : () => deleteFlight(flightForm.flight)}
        />
      )}
      {carForm && (
        <CarForm
          initial={carForm.car}
          isNew={carForm.isNew}
          trip={trip}
          tripDays={tripDays}
          expenses={scoped({ kind: 'car', id: carForm.car.id })}
          onAddExpense={onAddExpense}
          onEditExpense={onEditExpense}
          onClose={() => (carForm.isNew ? onCloseNew({ kind: 'car', id: carForm.car.id }, () => setCarForm(null)) : setCarForm(null))}
          onSave={saveCar}
          onDelete={carForm.isNew ? null : () => deleteCar(carForm.car)}
        />
      )}
    </>
  );
}
