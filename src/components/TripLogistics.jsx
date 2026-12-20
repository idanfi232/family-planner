import React, { useState, useMemo } from 'react';
import { Plane, Car, Plus, Pencil, Trash2, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import TripSheet, { Field, fieldClass, CancelDateField, CancelChip } from './TripSheet';
import { ExpensesBlock } from './TripExpenses';
import NotesField from './NotesField';
import { LinkField, AddressField, NavLinks, ContactsField, ContactsView } from './TripFields';
import { cleanContacts } from '../utils/tripContacts';
import {
  createEmptyFlight,
  createEmptyLeg,
  createEmptyCar,
  normalizeFlights,
  getFlightLegs,
  legHasContent,
  getCars,
  safeUrl,
  formatFlightRoute,
  formatShortDate,
  expenseInScope,
} from '../utils/trips';

// תאריך ושעה בשורה אחת: "10/07/26 15:00"
const dateTime = (date, time) => [date ? formatShortDate(date) : '', time || ''].filter(Boolean).join(' ');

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
            onClick={() => onSave({ ...f, outbound: f.outbound, inbound: hasReturn ? f.inbound : null, contacts: cleanContacts(f.contacts) })}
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
        <AddressField label="מקום איסוף" value={car.pickupLocation} onChange={(pickupLocation) => set({ pickupLocation })} />
        <AddressField label="מקום החזרה" value={car.dropoffLocation} onChange={(dropoffLocation) => set({ dropoffLocation })} />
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

function FlightCard({ flight, onEdit }) {
  const url = safeUrl(flight.link);
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="flex items-start gap-2">
        <Plane className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div className="min-w-0 flex-1 space-y-1.5">
          {getFlightLegs(flight).map((leg) => (
            <div key={leg.key}>
              <div className="flex flex-wrap items-center gap-x-2 text-sm font-bold text-slate-900">
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-800">{leg.label}</span>
                <span>{[leg.airline, leg.flightNumber].filter(Boolean).join(' ')}</span>
                <span className="text-xs font-semibold text-slate-500">{formatFlightRoute(leg)}</span>
              </div>
              <div className="text-xs text-slate-600">
                המראה {dateTime(leg.depDate, leg.depTime)}
                {(leg.arrDate || leg.arrTime) && <> · נחיתה {dateTime(leg.arrDate, leg.arrTime)}</>}
              </div>
              {leg.from && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                  ניווט לשדה התעופה: <NavLinks place={`airport ${leg.from}`} />
                </div>
              )}
            </div>
          ))}
          <ContactsView contacts={flight.contacts} />
          {flight.cancelDate && <div><CancelChip date={flight.cancelDate} alert={flight.cancelAlert} /></div>}
          {(flight.bookingRef || url || flight.notes) && (
            <div className="flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
              {flight.bookingRef && <span dir="ltr" className="font-semibold">{flight.bookingRef}</span>}
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                  <ExternalLink className="h-3 w-3" /> קישור
                </a>
              )}
              {flight.notes && <span className="whitespace-pre-wrap break-words">{flight.notes}</span>}
            </div>
          )}
        </div>
        <button type="button" onClick={() => onEdit(flight)} className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="עריכת הזמנת טיסה">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function CarCard({ car, onEdit }) {
  const url = safeUrl(car.link);
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="flex items-start gap-2">
        <Car className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-900">רכב שכור{car.company ? ` · ${car.company}` : ''}</div>
          {(car.pickupDate || car.pickupLocation) && (
            <div className="mt-0.5 text-xs text-slate-600">
              איסוף {dateTime(car.pickupDate, car.pickupTime)}{car.pickupLocation ? ` · ${car.pickupLocation}` : ''}
              {car.pickupLocation && <NavLinks place={car.pickupLocation} className="ms-1.5 align-middle" />}
            </div>
          )}
          {(car.dropoffDate || car.dropoffLocation) && (
            <div className="text-xs text-slate-600">
              החזרה {dateTime(car.dropoffDate, car.dropoffTime)}{car.dropoffLocation ? ` · ${car.dropoffLocation}` : ''}
              {car.dropoffLocation && <NavLinks place={car.dropoffLocation} className="ms-1.5 align-middle" />}
            </div>
          )}
          <ContactsView contacts={car.contacts} />
          {car.cancelDate && <div className="mt-0.5"><CancelChip date={car.cancelDate} alert={car.cancelAlert} /></div>}
          {(car.bookingRef || url || car.notes) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
              {car.bookingRef && <span dir="ltr" className="font-semibold">{car.bookingRef}</span>}
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                  <ExternalLink className="h-3 w-3" /> קישור
                </a>
              )}
              {car.notes && <span className="whitespace-pre-wrap break-words">{car.notes}</span>}
            </div>
          )}
        </div>
        <button type="button" onClick={onEdit} className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="עריכת רכב">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

// טיסות (רק בחו"ל) ורכבים: בלוק אחד בתוך מסך הטיול. ההוצאות של כל טיסה / רכב נמצאות בתוך הטופס שלהם
export default function TripLogistics({ trip, familyRef, tripDays, showFlights, showCar = true, expenses, onAddExpense, onEditExpense, onCloseNew }) {
  const [flightForm, setFlightForm] = useState(null); // { flight, isNew }
  const [carForm, setCarForm] = useState(null); // { car, isNew }
  const [open, setOpen] = useState(false); // שורה אחת כברירת מחדל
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

  const summary = [
    showFlights ? `${flights.length} טיסות` : '',
    showCar ? `${cars.length} רכב` : '',
  ].filter(Boolean).join(' · ');

  return (
    <section className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-start shadow-2xs hover:bg-slate-50"
      >
        <Car className="h-4 w-4 shrink-0 text-sky-600" />
        <span className="text-base font-bold text-slate-900">{showFlights && showCar ? 'טיסות ורכב' : showFlights ? 'טיסות' : 'רכב ולוגיסטיקה'}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-slate-500">{summary}</span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}
      </button>
      {open && (
      <div className="flex items-center justify-end gap-1.5">
        {showFlights && (
          <button
            type="button"
            onClick={() => setFlightForm({ flight: createEmptyFlight(trip), isNew: true })}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
          >
            <Plus className="h-3.5 w-3.5" /> טיסה
          </button>
        )}
        {showCar && (
          <button
            type="button"
            onClick={() => setCarForm({ car: createEmptyCar(), isNew: true })}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
          >
            <Plus className="h-3.5 w-3.5" /> רכב
          </button>
        )}
      </div>
      )}

      {open && showFlights && flights.map((f) => (
        <FlightCard key={f.id} flight={f} onEdit={(x) => setFlightForm({ flight: { ...x }, isNew: false })} />
      ))}
      {open && showCar && cars.map((c) => (
        <CarCard key={c.id} car={c} onEdit={() => setCarForm({ car: { ...createEmptyCar(), ...c }, isNew: false })} />
      ))}
      {open && (!showCar || cars.length === 0) && (!showFlights || flights.length === 0) && (
        <p className="px-1 text-xs text-slate-400">
          {showFlights && showCar ? 'עוד לא הוספתם טיסות או רכב.' : showFlights ? 'עוד לא הוספתם טיסות.' : 'עוד לא הוספתם רכב.'}
        </p>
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
    </section>
  );
}
