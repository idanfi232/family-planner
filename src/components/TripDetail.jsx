import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  ArrowRight, Trash2, Plus, Hotel, MapPin, ExternalLink, Clock, StickyNote,
  ChevronDown, ChevronUp, Plane, Car, ChevronRight, ChevronLeft, LayoutGrid, CalendarCheck, Wallet, Share2, LogOut, AlarmClock, Users, CalendarDays, Sparkles, Route, Check, MoreVertical,
} from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, arrayUnion, writeBatch } from 'firebase/firestore';
import { db, auth } from '../firebase';
import TripSheet, { Field, fieldClass, CancelDateField, CancelChip } from './TripSheet';
import TripLogistics from './TripLogistics';
import TripShare from './TripShare';
import TripBoard from './TripBoard';
import TripFamilySetup from './TripFamilySetup';
import TripPlanner from './TripPlanner';
import TripAIBuilder from './TripAIBuilder';
import HotelAIFill from './HotelAIFill';
import { isPlannerEnabled, getDayPlannerContext, mapsPlaceUrl } from '../utils/tripPlanner';
import NotesField from './NotesField';
import { LinkField, AddressField, ContactsField, ContactsView, PanelStrip, DetailsLayout, ExpenseBox } from './TripFields';
import { cleanContacts, wazeUrl } from '../utils/tripContacts';
import { deleteShareInvite, leaveSharedTrip } from '../utils/tripSharing';
import { ExpenseForm, ExpensesOverview, ExpensesBlock } from './TripExpenses';
import { PackingList, TripShoppingList } from './TripLists';
import { useTripCollection, usePersonalExpenses } from '../utils/tripData';
import {
  getTripTypeName,
  createEmptyHotel,
  BOARD_TYPES,
  ROOM_TYPES,
  HOTEL_FACILITIES,
  ROOM_FACILITIES,
  createEmptyActivity,
  getTripDays,
  assignDaysToHotels,
  hasLodging,
  nightsBetween,
  formatDayLabel,
  formatTripRange,
  deleteTripCascade,
  safeUrl,
  getDayLogistics,
  getLogisticsNeeds,
  createEmptyExpense,
  expenseInScope,
  scopeLink,
  getParties,
  getMyFamilyId,
  getCancellationAlerts,
  cancelDaysText,
  formatShortDate,
  canManageFamily,
  activityToScheduleEvent,
  formatMoney,
  CURRENCIES,
} from '../utils/trips';
import { useBackHandler } from '../utils/backStack';
import { DAYS_OF_WEEK } from '../types/models';
import { parseLocalDateStr } from '../utils/dates';

const mapsUrl = (query) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

const compareActivities = (a, b) => {
  if (a.time && b.time) return a.time.localeCompare(b.time) || a.id.localeCompare(b.id);
  if (a.time) return -1;
  if (b.time) return 1;
  return a.id.localeCompare(b.id);
};

// צבע לכל מלון, כדי שיבלוט בין הימים (לפי הסדר ברשימת המלונות). סגול שמור לטיסות ורכב
const HOTEL_COLORS = [
  { card: 'border-teal-500', head: 'bg-teal-100', title: 'text-teal-900', chip: 'bg-teal-100 text-teal-900', body: 'bg-teal-50/60' },
  { card: 'border-orange-500', head: 'bg-orange-100', title: 'text-orange-900', chip: 'bg-orange-100 text-orange-900', body: 'bg-orange-50/60' },
  { card: 'border-rose-500', head: 'bg-rose-100', title: 'text-rose-900', chip: 'bg-rose-100 text-rose-900', body: 'bg-rose-50/60' },
  { card: 'border-lime-600', head: 'bg-lime-100', title: 'text-lime-900', chip: 'bg-lime-100 text-lime-900', body: 'bg-lime-50/60' },
  { card: 'border-cyan-600', head: 'bg-cyan-100', title: 'text-cyan-900', chip: 'bg-cyan-100 text-cyan-900', body: 'bg-cyan-50/60' },
  { card: 'border-yellow-500', head: 'bg-yellow-100', title: 'text-yellow-900', chip: 'bg-yellow-100 text-yellow-900', body: 'bg-yellow-50/60' },
];
const hotelColor = (trip, hotelId) => HOTEL_COLORS[Math.max(0, (trip.hotels || []).findIndex((h) => h.id === hotelId)) % HOTEL_COLORS.length];

// מתקנים בכרטיס המלון הפתוח: שורה אחת שנפתחת (סגורה כברירת מחדל) לשתי הקבוצות, מתקנים במלון ומתקנים בחדר
function FacilitiesView({ hotel }) {
  const [open, setOpen] = useState(false);
  const groups = [['מתקנים במלון', hotel.facilities], ['מתקנים בחדר', hotel.roomFacilities]].filter(([, list]) => (list || []).length > 0);
  if (groups.length === 0) return null;
  const total = groups.reduce((n, [, list]) => n + list.length, 0);
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-1 font-semibold text-slate-700">
        מתקנים ({total})
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>
      {open && groups.map(([label, list]) => (
        <div key={label} className="mt-1">
          <div className="mb-0.5 font-semibold text-slate-700">{label}:</div>
          <div className="flex flex-wrap gap-1">
            {list.map((f) => (
              <span key={f} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{f}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// בחירת מתקנים בלחיצה על תגיות: רשימה ראשית והצעות נוספות; ערכים ישנים שנשמרו ואינם ברשימה מוצגים כדי שאפשר יהיה להסיר אותם
function FacilityPicker({ title, main, value, onChange }) {
  const selected = value || [];
  const extra = selected.filter((f) => !main.includes(f));
  const chip = (f) => {
    const on = selected.includes(f);
    return (
      <button
        key={f}
        type="button"
        aria-pressed={on}
        onClick={() => onChange(on ? selected.filter((x) => x !== f) : [...selected, f])}
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
          on ? 'border-sky-500 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        {on && <Check className="h-3 w-3" />}{f}
      </button>
    );
  };
  return (
    <div>
      <div className="text-sm font-semibold text-slate-700">{title}</div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{[...main, ...extra].map(chip)}</div>
    </div>
  );
}

function HotelForm({ aiFamilyId, initial, isNew, trip, tripDays, expenses, onAddExpense, onEditExpense, onClose, onSave, onDelete }) {
  const [hotel, setHotel] = useState(initial);
  const set = (patch) => setHotel((prev) => ({ ...prev, ...patch }));
  const datesInvalid = hotel.checkIn && hotel.checkOut && hotel.checkOut <= hotel.checkIn;
  const canSave = hotel.name.trim() && hotel.checkIn && hotel.checkOut && !datesInvalid;
  const first = tripDays[0];
  const last = tripDays[tripDays.length - 1];

  return (
    <TripSheet
      title={initial.name ? 'עריכת מקום לינה' : 'הוספת מקום לינה'}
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
            onClick={() => {
              // מלון זמני של ה-AI שהוחלף בשם אמיתי כבר לא שייך לתכנון, כדי שביטול התכנון לא ימחק אותו
              const { placeholder, aiPlanId: _aiPlanId, ...rest } = hotel;
              const adopted = placeholder && hotel.name.trim() !== initial.name;
              onSave({ ...(adopted ? rest : hotel), name: hotel.name.trim(), contacts: cleanContacts(hotel.contacts) });
            }}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="שם המלון / המקום">
        <input value={hotel.name} onChange={(e) => set({ name: e.target.value })} className={fieldClass} autoFocus={isNew} />
      </Field>
      <Field label="יעד / עיר">
        <input value={hotel.destination} onChange={(e) => set({ destination: e.target.value })} className={fieldClass} />
      </Field>
      <Field label="החדר שנבחר">
        <input value={hotel.roomName || ''} onChange={(e) => set({ roomName: e.target.value })} placeholder="כמו שמופיע בהזמנה" className={fieldClass} />
      </Field>
      {aiFamilyId && <HotelAIFill familyId={aiFamilyId} hotel={hotel} onFill={setHotel} />}
      <div className="grid grid-cols-2 gap-2">
        <Field label="צ׳ק-אין">
          <input type="date" value={hotel.checkIn} min={first} max={last} onChange={(e) => set({ checkIn: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="צ׳ק-אאוט">
          <input type="date" value={hotel.checkOut} min={first} max={last} onChange={(e) => set({ checkOut: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      {datesInvalid && <p className="text-xs font-semibold text-rose-600">הצ׳ק-אאוט חייב להיות אחרי הצ׳ק-אין</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="שעת צ׳ק-אין">
          <input type="time" value={hotel.checkInTime || ''} onChange={(e) => set({ checkInTime: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעת צ׳ק-אאוט">
          <input type="time" value={hotel.checkOutTime || ''} onChange={(e) => set({ checkOutTime: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="סוג לינה">
          <select value={hotel.boardType || ''} onChange={(e) => set({ boardType: e.target.value })} className={fieldClass}>
            <option value="">לא נבחר</option>
            {BOARD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="סוג חדר">
          <select value={hotel.roomType || ''} onChange={(e) => set({ roomType: e.target.value })} className={fieldClass}>
            <option value="">לא נבחר</option>
            {ROOM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
      </div>
      <FacilityPicker title="מתקנים במלון" main={HOTEL_FACILITIES} value={hotel.facilities} onChange={(facilities) => set({ facilities })} />
      <FacilityPicker title="מתקנים בחדר" main={ROOM_FACILITIES} value={hotel.roomFacilities} onChange={(roomFacilities) => set({ roomFacilities })} />
      <AddressField
        label="כתובת"
        value={hotel.address}
        onChange={(address) => set({ address })}
        navPlace={hotel.address || [hotel.name, hotel.destination].filter(Boolean).join(' ')}
      />
      <LinkField label="קישור למלון" value={hotel.siteLink} onChange={(siteLink) => set({ siteLink })} />
      <LinkField label="קישור להזמנה" value={hotel.link} onChange={(link) => set({ link })} />
      <ContactsField value={hotel.contacts} onChange={(contacts) => set({ contacts })} />
      <CancelDateField value={hotel.cancelDate} onChange={(cancelDate) => set({ cancelDate })} alert={hotel.cancelAlert} onAlertChange={(cancelAlert) => set({ cancelAlert })} />
      <div>
        <div className="text-sm font-semibold text-slate-700">הערות</div>
        <NotesField title="הערות למקום הלינה" value={hotel.notes} onChange={(notes) => set({ notes })} />
      </div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
        <ExpensesBlock
          trip={trip}
          expenses={expenses}
          onAdd={() => onAddExpense({ kind: 'hotel', id: hotel.id, date: hotel.checkIn || trip.startDate })}
          onEdit={onEditExpense}
        />
      </div>
    </TripSheet>
  );
}

function ActivityForm({ initial, isNew, tripDays, trip, expenses, onAddExpense, onEditExpense, onSchedule, onUnschedule, canSchedule = true, onClose, onSave, onDelete }) {
  const [act, setAct] = useState(initial);
  const set = (patch) => setAct((prev) => ({ ...prev, ...patch }));
  const first = tripDays[0];
  const last = tripDays[tripDays.length - 1];

  // Firestore לא מקבל undefined: שדות ריקים של שעות ועלות מוסרים לפני השמירה
  const cleaned = () => {
    const { estimate, openingHours, openingHoursSource, contacts, address, ...rest } = act;
    const out = { ...rest, title: act.title.trim() };
    if ((address || '').trim()) out.address = address.trim();
    const people = cleanContacts(contacts);
    if (people.length) out.contacts = people;
    const hours = (openingHours || '').trim();
    if (hours) Object.assign(out, { openingHours: hours, openingHoursSource: openingHoursSource || 'user' });
    const amount = estimate && String(estimate.amount ?? '') !== '' ? Number(estimate.amount) : NaN;
    if (Number.isFinite(amount) && amount >= 0) out.estimate = { ...estimate, amount };
    return out;
  };

  return (
    <TripSheet
      title={isNew ? 'פעילות חדשה' : 'עריכת פעילות'}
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
            disabled={!act.title.trim() || !act.date}
            onClick={() => onSave(cleaned())}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="מה עושים?">
        <input value={act.title} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: סיור בסירמיונה" className={fieldClass} autoFocus={isNew} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="יום">
          <input type="date" value={act.date} min={first} max={last} onChange={(e) => set({ date: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעה">
          <input type="time" value={act.time} onChange={(e) => set({ time: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      <AddressField label="כתובת / מקום" value={act.address} onChange={(address) => set({ address })} navPlace={act.address || ''} />
      <LinkField label="קישור לאתר האטרקציה" value={act.link} onChange={(link) => set({ link })} />
      <ContactsField value={act.contacts} onChange={(contacts) => set({ contacts })} />
      <Field label="שעות פתיחה">
        <input
          value={act.openingHours || ''}
          onChange={(e) => set({ openingHours: e.target.value, openingHoursSource: 'user' })}
          placeholder="למשל: 09:00–18:00"
          className={fieldClass}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="עלות משוערת">
          <input
            type="number"
            inputMode="decimal"
            min="0"
            value={act.estimate?.amount ?? ''}
            onChange={(e) => set({ estimate: { currency: 'ILS', familyIds: [], ...act.estimate, amount: e.target.value, source: 'user' } })}
            placeholder="0 = חינם"
            className={fieldClass}
          />
        </Field>
        <Field label="מטבע">
          <select
            value={act.estimate?.currency || 'ILS'}
            onChange={(e) => set({ estimate: { amount: '', familyIds: [], ...act.estimate, currency: e.target.value, source: 'user' } })}
            className={fieldClass}
          >
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
          </select>
        </Field>
      </div>
      {act.estimate?.source === 'ai' && <p className="-mt-1.5 text-[11px] text-slate-500">העלות והשעות הוצעו על ידי AI והן הערכה. אפשר לתקן אחרי בדיקה באתר הרשמי.</p>}
      <div>
        <div className="text-sm font-semibold text-slate-700">הערות</div>
        <NotesField title="הערות לפעילות" placeholder="הוסף הערה..." value={act.notes} onChange={(notes) => set({ notes })} />
      </div>
      {canSchedule && (
      <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3">
        <div className="text-sm font-bold text-slate-800">לו״ז המשפחה</div>
        {act.scheduleEventId ? (
          <>
            <p className="text-xs text-slate-600">הפעילות מופיעה בלו״ז. שמירה של הפעילות מעדכנת גם את האירוע שם.</p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={!act.title.trim() || !act.date}
                onClick={() => onSchedule(cleaned())}
                className="inline-flex items-center gap-1 rounded-xl border border-blue-300 bg-white px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
              >
                <CalendarCheck className="h-3.5 w-3.5" /> עדכן בלו״ז
              </button>
              <button type="button" onClick={() => onUnschedule(act)} className="rounded-xl px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50">
                הסר מהלו״ז
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-600">יוצר אירוע חד-פעמי בלו״ז באותו יום ובאותה שעה, ושומר את הפעילות.</p>
            <button
              type="button"
              disabled={!act.title.trim() || !act.date}
              onClick={() => onSchedule(cleaned())}
              className="inline-flex items-center gap-1 rounded-xl border border-blue-300 bg-white px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
            >
              <CalendarCheck className="h-3.5 w-3.5" /> הוסף ללו״ז
            </button>
          </>
        )}
      </div>
      )}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
        <ExpensesBlock
          trip={trip}
          expenses={expenses}
          onAdd={() => onAddExpense({ kind: 'activity', id: act.id, date: initial.date })}
          onEdit={onEditExpense}
        />
      </div>
    </TripSheet>
  );
}

function DayNoteForm({ date, initialText, onClose, onSave }) {
  const [text, setText] = useState(initialText);
  return (
    <TripSheet
      title={`הערה ל${formatDayLabel(date)}`}
      onClose={onClose}
      footer={
        <>
          <span />
          <button type="button" onClick={() => onSave(text.trim())} className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700">
            שמור
          </button>
        </>
      }
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className={fieldClass} placeholder="למשל: נחיתה ואיסוף רכב" autoFocus />
    </TripSheet>
  );
}


// שורת פעילות: בצורה סגורה רק שעה ושם. הפרטים (שעות פתיחה, עלות, הערות, קישור, הוצאה) נפתחים בלחיצה
function ActivityRow({ activity, onEdit, expenses = [], onEditExpense, onAddExpense, onSaveNote }) {
  const [open, setOpen] = useState(false);
  const url = safeUrl(activity.link);
  const est = activity.estimate;
  const hasEstimate = est && Number.isFinite(Number(est.amount));
  // לחיצה על השורה תמיד פותחת: עריכה, הוספת הוצאה ושאר הפרטים
  const expandable = true;
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-start gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => expandable && setOpen((v) => !v)}
          aria-expanded={expandable ? open : undefined}
          className={`flex min-w-0 flex-1 items-start gap-2 text-start ${expandable ? 'cursor-pointer' : 'cursor-default'}`}
        >
          <span className="flex w-12 shrink-0 items-center gap-1 pt-0.5 text-xs font-bold text-rose-600">
            {activity.time ? <><Clock className="h-3 w-3" />{activity.time}</> : <span className="text-slate-300">—</span>}
          </span>
          {activity.kind === 'drive' && <Car className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />}
          <span className="min-w-0 flex-1 break-words text-sm font-bold text-slate-900">{activity.title}</span>
          {expandable && (open ? <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> : <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />)}
        </button>
      </div>
      {open && expandable && (
        <DetailsLayout onEdit={() => onEdit(activity)} editLabel="עריכת פעילות" note={activity.notes} noteTitle={activity.title || 'הערה לפעילות'} onSaveNote={onSaveNote ? (text) => onSaveNote(activity, text) : undefined}>
          {/* פרטים כמו במלון: בלי תיבות חוץ מההוצאות, קישורים בכחול */}
          {activity.address && (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <a href={mapsUrl(activity.address)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                <MapPin className="h-3.5 w-3.5" /> {activity.address}
              </a>
              <span className="text-slate-400">/</span>
              <a href={wazeUrl(activity.address)} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-700 hover:underline">
                Waze
              </a>
            </div>
          )}
          {url && (
            <div>
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                <ExternalLink className="h-3 w-3" /> {activity.kind === 'drive' ? 'המסלול במפות' : 'קישור לאטרקציה'}
              </a>
            </div>
          )}
          {activity.openingHours && (
            <div>
              <span className="font-semibold text-slate-700">שעות פתיחה: </span>
              {activity.openingHours}
            </div>
          )}
          {hasEstimate && (
            <div>
              <span className="font-semibold text-slate-700">עלות: </span>
              {Number(est.amount) === 0 ? 'כניסה חינם' : formatMoney(est.amount, est.currency)}{est.source === 'ai' ? ' (הערכה)' : ''}
            </div>
          )}
          {activity.routeStop && <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-semibold text-purple-800"><Route className="h-3 w-3" />עצירה בדרך</span>}
          <ContactsView contacts={activity.contacts} />
          <ExpenseBox expenses={expenses} onAdd={onAddExpense ? () => onAddExpense(activity) : null} onEdit={onEditExpense} />
        </DetailsLayout>
      )}
    </div>
  );
}

function DayBlock({ date, index, note, logistics = [], activities, onAddActivity, onEditActivity, onSaveActivityNote, onEditNote, onPlan, planLabel, expensesByActivity = {}, onEditExpense, collapsible = false, showNotes = false, onAddExpense, dayExpenses = [], onAddDayExpense }) {
  // בסקירה היום סגור: רק היום והתאריך, ולחיצה על הכותרת פותחת את הפעילויות. במסך יום בודד הכול פתוח
  const [open, setOpen] = useState(false);
  const [expensesOpen, setExpensesOpen] = useState(false); // הוצאות היום סגורות כברירת מחדל
  const expanded = !collapsible || open;
  const title = (
    <>
      יום {index + 1} · <span className="font-semibold opacity-80">{formatDayLabel(date)}</span>
    </>
  );
  return (
    <div className="overflow-hidden rounded-2xl border border-cyan-200 bg-slate-50">
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-2 bg-cyan-100 px-3 py-2 text-start text-sm font-bold text-cyan-950 hover:bg-cyan-200/70"
        >
          <span>{title}</span>
          {open ? <ChevronUp className="h-4 w-4 shrink-0 text-cyan-700" /> : <ChevronDown className="h-4 w-4 shrink-0 text-cyan-700" />}
        </button>
      ) : (
        <div className="bg-cyan-100 px-3 py-2 text-sm font-bold text-cyan-950">{title}</div>
      )}
      {expanded && (
      <div className="p-2.5">
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onAddActivity(date)}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
          >
            <Plus className="h-3.5 w-3.5" /> הוסף פעילות
          </button>
          <button
            type="button"
            onClick={() => onEditNote(date)}
            className={`inline-flex items-center rounded-lg border p-1.5 ${note ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
            aria-label={note ? 'עריכת הערה ליום' : 'הוספת הערה ליום'}
            title={note ? 'עריכת הערה ליום' : 'הוספת הערה ליום'}
          >
            <StickyNote className="h-3.5 w-3.5" />
          </button>
        </div>
        {onPlan && (
          <button
            type="button"
            onClick={() => onPlan(date)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-purple-700 hover:bg-white"
          >
            <Sparkles className="h-3.5 w-3.5" /> {planLabel}
          </button>
        )}
      </div>
      {showNotes && note && <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">{note}</p>}
      {/* טיסות ורכב נראים כמו פעילויות (שעה ושם), בצבע טקסט שונה ובלי רקע סגול, ממוינים לפי שעה. צ׳ק-אין וצ׳ק-אאוט תמיד בתחילת היום */}
      <div className="mt-2 space-y-1.5">
        {[
          ...logistics.map((l) => ({ type: 'logistics', time: l.time || '', key: l.key, l })),
          ...activities.map((x) => ({ type: 'activity', time: x.time || '', key: x.id, a: x })),
        ]
          // הלוגיסטיקה בראש היום לפי הסדר שנקבע ב-getDayLogistics, ואחריה הפעילויות לפי שעה
          .sort((p, q) => (p.type === q.type ? (p.type === 'logistics' ? 0 : (p.time && q.time ? p.time.localeCompare(q.time) : p.time ? -1 : q.time ? 1 : 0)) : p.type === 'logistics' ? -1 : 1))
          .map((item) =>
            item.type === 'logistics' ? (
              <div key={item.key} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                <span className="flex w-12 shrink-0 items-center gap-1 pt-0.5 text-xs font-bold text-rose-600">
                  {item.l.time ? <><Clock className="h-3 w-3" />{item.l.time}</> : <span className="text-slate-300">—</span>}
                </span>
                {item.l.icon === 'flight' ? <Plane className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" /> : item.l.icon === 'hotel' ? <Hotel className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" /> : <Car className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />}
                <span className="min-w-0 flex-1 break-words text-sm font-bold text-amber-800">{item.l.text}</span>
              </div>
            ) : (
              <ActivityRow key={item.key} activity={item.a} onEdit={onEditActivity} expenses={expensesByActivity[item.a.id] || []} onEditExpense={onEditExpense} onAddExpense={onAddExpense} onSaveNote={onSaveActivityNote} />
            )
          )}
      </div>
      {/* הוצאות היום: כל ההוצאות של היום (גם של פעילויות), ולחצן + להוצאה כללית שלא קשורה לפעילות, מלון, טיסה או רכב */}
      <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setExpensesOpen((v) => !v)}
          aria-expanded={expensesOpen}
          className="flex w-full items-center justify-between gap-2 bg-slate-100 px-3 py-2 text-start text-sm font-bold text-slate-800 hover:bg-slate-200/70"
        >
          <span className="inline-flex items-center gap-1.5"><Wallet className="h-4 w-4" /> הוצאות היום{dayExpenses.length > 0 ? ` (${dayExpenses.length})` : ''}</span>
          {expensesOpen ? <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" /> : <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />}
        </button>
        {expensesOpen && (
          <div className="p-2">
            <ExpenseBox
              expenses={dayExpenses}
              onAdd={() => onAddDayExpense(date)}
              onEdit={onEditExpense}
              subLabel={(e) => (e.activityId ? activities.find((a) => a.id === e.activityId)?.title || 'פעילות' : '')}
            />
          </div>
        )}
      </div>
      </div>
      )}
    </div>
  );
}

// isGuest: הטיול שותף עם המשפחה הזו מקישור שיתוף. אורח עורך הכול חוץ ממחיקת הטיול, ניהול השיתוף והלו"ז של המשפחה הבעלים
export default function TripDetail({ trip, members = [], familyRef, isGuest = false, onBack, onEdit, openBuilder = false, onBuilderOpened }) {
  const [activities, setActivities] = useState([]);
  const [hotelForm, setHotelForm] = useState(null); // { hotel, isNew }
  const [activityForm, setActivityForm] = useState(null); // { activity, isNew }
  const [noteDate, setNoteDate] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const [hotelDetailsOpen, setHotelDetailsOpen] = useState({}); // פרטי המלון סגורים כברירת מחדל, בתוך המלון הפתוח
  const [sharedExpenses, setExpenses] = useState([]);
  const [expenseForm, setExpenseForm] = useState(null); // { expense, isNew }
  const [viewDay, setViewDay] = useState(null); // יום פתוח בתכנון (או null לסקירה), נבחר מהניווט
  const [shareOpen, setShareOpen] = useState(false);
  const myFamilyId = getMyFamilyId(trip, auth.currentUser?.uid, isGuest);
  const [menuOpen, setMenuOpen] = useState(false); // תפריט "⋯" בכותרת
  const [lodgingOpen, setLodgingOpen] = useState(false); // לינה והימים: שורה אחת כברירת מחדל
  // פס הימים (סקירה, ימים ומבט על) מוצג רק אם הוגדר בעריכת הטיול
  const showStrip = trip.showDayStrip !== false;
  // הערות (של יום, מלון, פעילות, טיסה ורכב) מוסתרות כברירת מחדל. הבחירה נשמרת במכשיר
  const [showNotes, setShowNotes] = useState(() => localStorage.getItem('family-planner-trip-notes') === '1');
  const toggleNotes = () => setShowNotes((v) => { localStorage.setItem('family-planner-trip-notes', v ? '0' : '1'); return !v; });
  const shoppingItems = useTripCollection(familyRef, trip.id, 'shopping');
  const [section, setSection] = useState('plan'); // 'plan' | 'expenses' | 'packing' | 'shopping'
  const [boardOpen, setBoardOpen] = useState(false); // מבט על כל הטיול
  const [plannerDate, setPlannerDate] = useState(null); // יום שבו פתוח מתכנן ה-AI
  const [builderOpen, setBuilderOpen] = useState(false); // בניית טיול עם AI
  const plannerEnabled = !isGuest && isPlannerEnabled(familyRef.id);
  // אחרי "שמור ותכנן עם AI" בטופס הטיול
  useEffect(() => {
    if (!openBuilder) return;
    if (plannerEnabled) setBuilderOpen(true);
    onBuilderOpened?.();
  }, [openBuilder, plannerEnabled, onBuilderOpened]);
  const [detailsOpen, setDetailsOpen] = useState(false); // פרטי הטיול מתחת לכותרת
  useBackHandler(detailsOpen, () => setDetailsOpen(false));
  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(section !== 'plan', () => setSection('plan'));
  useBackHandler(section === 'plan' && viewDay !== null, () => setViewDay(null));

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(familyRef, 'trips', trip.id, 'activities'),
      (snap) => setActivities(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.error('Error fetching activities:', error)
    );
    return () => unsubscribe();
  }, [familyRef, trip.id]);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(familyRef, 'trips', trip.id, 'expenses'),
      (snap) => setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.error('Error fetching expenses:', error)
    );
    return () => unsubscribe();
  }, [familyRef, trip.id]);

  const tripRef = doc(familyRef, 'trips', trip.id);

  // הוצאות אישיות: רק של המשפחה שלי (ושל משפחות שאף משתמש לא תפס, אם אני מנהל הטיול)
  const parties = getParties(trip);
  const manageableIds = parties.filter((p) => canManageFamily(trip, p.id, myFamilyId, isGuest)).map((p) => p.id);
  const personalExpenses = usePersonalExpenses(familyRef, trip.id, manageableIds);
  // הוצאות אישיות ישנות עדיין יושבות באוסף המשותף עד שהמשפחה שלהן פותחת את הטיול (אז הן עוברות). של אחרים לא מציגים
  const expenses = useMemo(() => {
    const personalIds = new Set(personalExpenses.map((e) => e.id));
    const legacyMine = sharedExpenses.filter((e) => e.shared === false && !personalIds.has(e.id) && canManageFamily(trip, e.paidBy, myFamilyId, isGuest));
    return [...sharedExpenses.filter((e) => e.shared !== false), ...personalExpenses, ...legacyMine];
  }, [sharedExpenses, personalExpenses, trip, myFamilyId, isGuest]);
  const expenseDoc = (e) => doc(familyRef, 'trips', trip.id, e.shared === false ? 'personalExpenses' : 'expenses', e.id);

  // טיול ישן בלי משפחה ראשית: קובעים אותה כדי שהכללים יידעו מי המנהל
  const needsHome = !isGuest && !trip.homeFamilyId && parties.length > 0;
  useEffect(() => {
    if (needsHome) updateDoc(doc(familyRef, 'trips', trip.id), { homeFamilyId: parties[0].id }).catch((err) => console.error('homeFamilyId', err));
  }, [needsHome, familyRef, trip.id, parties]);

  // אורח שהצטרף בגרסה קודמת: מסמך האורח עוד לא מציין את המשפחה שלו, והכללים צריכים אותו כדי לאפשר לו לכתוב הוצאות
  useEffect(() => {
    if (!isGuest || !myFamilyId || !auth.currentUser) return;
    updateDoc(doc(familyRef, 'trips', trip.id, 'guests', auth.currentUser.uid), { familyId: myFamilyId }).catch((err) => console.error('guest family', err));
    if (!(trip.claimedFamilyIds || []).includes(myFamilyId)) {
      updateDoc(doc(familyRef, 'trips', trip.id), { claimedFamilyIds: arrayUnion(myFamilyId) }).catch((err) => console.error('claimed family', err));
    }
  }, [isGuest, myFamilyId, familyRef, trip.id, trip.claimedFamilyIds]);

  // הוצאות אישיות ישנות ישבו באוסף ההוצאות המשותפות. עוברים לאוסף האישי כדי שאחרים לא יראו אותן
  const legacyPersonal = sharedExpenses.filter((e) => e.shared === false && canManageFamily(trip, e.paidBy, myFamilyId, isGuest));
  const legacyKey = legacyPersonal.map((e) => e.id).join('|');
  useEffect(() => {
    legacyPersonal.forEach((e) => {
      setDoc(doc(familyRef, 'trips', trip.id, 'personalExpenses', e.id), e)
        .then(() => deleteDoc(doc(familyRef, 'trips', trip.id, 'expenses', e.id)))
        .catch((err) => console.error('move personal expense', err));
    });
    // eslint-disable-next-line
  }, [legacyKey]);
  const days = useMemo(() => getTripDays(trip.startDate, trip.endDate), [trip.startDate, trip.endDate]);
  const activeDay = viewDay && days.includes(viewDay) ? viewDay : null;
  const hotels = useMemo(
    () => [...(trip.hotels || [])].sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || '')),
    [trip.hotels]
  );
  const { byHotel, unassigned } = useMemo(() => assignDaysToHotels(days, hotels), [days, hotels]);
  const lodging = hasLodging(trip);
  const dayNotes = trip.dayNotes || {};

  // תכנון: סקירה ואחריה כל יום, כל אחד ברוחב המסך, בגלילה אופקית
  const pageIndex = activeDay ? days.indexOf(activeDay) + 1 : 0;
  const stickyRef = useRef(null);
  const contentRef = useRef(null);
  const pagerRef = useRef(null);
  const pageRefs = useRef([]);
  const pillsRef = useRef(null);
  const [pageHeight, setPageHeight] = useState(null);
  const shownRef = useRef(null);

  // פתיחת טיול מהרשימה: מתחילים מראש המסך (אחרת נשארים במיקום הגלילה של הרשימה והחלונית הראשונה מוסתרת)
  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, []);

  const getScrolledPage = () => {
    const c = pagerRef.current.getBoundingClientRect();
    const distances = pageRefs.current.slice(0, days.length + 1).map((el) => {
      const r = el.getBoundingClientRect();
      return Math.abs(r.left + r.right - c.left - c.right);
    });
    return distances.indexOf(Math.min(...distances));
  };
  const handlePagerScroll = () => {
    const i = getScrolledPage();
    setViewDay(i === 0 ? null : days[i - 1]);
  };

  useLayoutEffect(() => {
    // בהחלפת מסך נשארים במקום: רק אם גללנו מעבר לתחילת התוכן, חוזרים לתחילתו (מתחת לכותרת הדבוקה)
    const key = `${section}:${pageIndex}`;
    if (shownRef.current !== null && shownRef.current !== key) {
      const offset = contentRef.current.getBoundingClientRect().top - stickyRef.current.getBoundingClientRect().bottom;
      if (offset < 0) window.scrollBy({ top: offset, behavior: 'instant' });
    }
    shownRef.current = key;

    const pager = pagerRef.current;
    const page = pageRefs.current[pageIndex];
    if (!pager || !page) return undefined;
    if (getScrolledPage() !== pageIndex) {
      // scrollTo ולא scrollBy: גלילה יחסית נעצרת בנקודת ההצמדה הראשונה (snap-always)
      pager.scrollTo({ left: pager.scrollLeft + page.getBoundingClientRect().right - pager.getBoundingClientRect().right, behavior: 'instant' });
    }
    const pill = pillsRef.current?.children[pageIndex];
    if (pill) {
      const p = pill.getBoundingClientRect();
      const box = pillsRef.current.getBoundingClientRect();
      if (p.left < box.left || p.right > box.right) {
        pillsRef.current.scrollBy({ left: (p.left + p.right - box.left - box.right) / 2 });
      }
    }
    // גובה הגלילה לפי המסך המוצג, כדי שיום קצר לא יקבל את הגובה של הסקירה
    const update = () => setPageHeight(page.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(page);
    return () => observer.disconnect();
  }, [section, pageIndex, days.length]);


  const activitiesByDate = useMemo(() => {
    const map = {};
    activities.forEach((a) => { (map[a.date] = map[a.date] || []).push(a); });
    Object.values(map).forEach((list) => list.sort(compareActivities));
    return map;
  }, [activities]);
  const expensesByActivity = useMemo(() => {
    const map = {};
    expenses.forEach((e) => { if (e.activityId) (map[e.activityId] = map[e.activityId] || []).push(e); });
    return map;
  }, [expenses]);
  const orphanActivities = useMemo(
    () => activities.filter((a) => !days.includes(a.date)).sort((a, b) => (a.date || '').localeCompare(b.date || '') || compareActivities(a, b)),
    [activities, days]
  );

  const guard = async (fn, message) => {
    try {
      await fn();
    } catch (err) {
      console.error(message, err);
      alert(err?.code === 'permission-denied' ? `${message}\nאין הרשאה. ודאו שפרסמתם את הגרסה האחרונה של firestore.rules ב-Firebase.` : message);
    }
  };

  // סגירת טופס של פריט חדש שלא נשמר: ההוצאות שנוספו לו בינתיים נמחקות, כדי שלא יישארו הוצאות יתומות
  const closeNewItem = (scope, close) => {
    const list = expenses.filter((e) => expenseInScope(e, scope));
    if (!list.length) {
      close();
      return;
    }
    if (!window.confirm('הפריט עוד לא נשמר. ההוצאות שהוספתם לו יימחקו. לסגור בכל זאת?')) return;
    guard(async () => {
      await Promise.all(list.map((e) => deleteDoc(expenseDoc(e))));
      close();
    }, 'שגיאה בניקוי ההוצאות.');
  };

  const saveHotel = (hotel) =>
    guard(async () => {
      const exists = (trip.hotels || []).some((h) => h.id === hotel.id);
      const next = exists ? trip.hotels.map((h) => (h.id === hotel.id ? hotel : h)) : [...(trip.hotels || []), hotel];
      await updateDoc(tripRef, { hotels: next });
      setHotelForm(null);
    }, 'שגיאה בשמירת מקום הלינה.');

  const deleteHotel = (hotel) => {
    if (!window.confirm(`למחוק את "${hotel.name}"? הפעילויות בימים שלו יישמרו.`)) return;
    guard(async () => {
      await updateDoc(tripRef, { hotels: (trip.hotels || []).filter((h) => h.id !== hotel.id) });
      setHotelForm(null);
    }, 'שגיאה במחיקת מקום הלינה.');
  };

  const activityRef = (activity) => doc(familyRef, 'trips', trip.id, 'activities', activity.id);

  // פעילות שמקושרת ללו"ז מעדכנת גם את האירוע שלה שם
  const saveActivity = (activity) =>
    guard(async () => {
      await setDoc(activityRef(activity), activity);
      if (activity.scheduleEventId && !isGuest) await setDoc(doc(familyRef, 'events', activity.scheduleEventId), activityToScheduleEvent(trip, activity));
      setActivityForm(null);
    }, 'שגיאה בשמירת הפעילות.');

  // שמירת הערה בלבד, מהאייקון בפרטים (בלי לפתוח טופס)
  const saveActivityNote = (activity, text) => saveActivity({ ...activity, notes: text });
  const saveHotelNote = (hotel, text) => saveHotel({ ...hotel, notes: text });

  // החלת תכנון AI: מלונות זמניים מתווספים למערך, ופעילויות הנסיעה נכתבות כמסמכים. מה שכבר בטיול לא משתנה
  const applyAiPlan = async (plan) => {
    try {
      if (plan.hotels.length) await updateDoc(tripRef, { hotels: [...(trip.hotels || []), ...plan.hotels] });
      for (let i = 0; i < plan.activities.length; i += 400) {
        const batch = writeBatch(db);
        plan.activities.slice(i, i + 400).forEach((a) => batch.set(activityRef(a), a));
        await batch.commit();
      }
      return true;
    } catch (err) {
      console.error('שגיאה בהחלת התכנון', err);
      alert(err?.code === 'permission-denied' ? 'אין הרשאה להחיל את התכנון.' : 'שגיאה בהחלת התכנון. נסו שוב.');
      return false;
    }
  };

  // ביטול תכנון AI: מסיר רק מה שה-AI יצר ועדיין לא הוחלף בידי המשתמש
  const hasAiPlan = (trip.hotels || []).some((h) => h.aiPlanId) || activities.some((a) => a.aiPlanId);
  const removeAiPlan = () => {
    if (!window.confirm('למחוק את מה שנוצר בתכנון ה-AI: מלונות זמניים שלא הושלמו וכל הפעילויות שה-AI יצר (גם אם שינתם בהן שעה או שם)? מה שהוספתם בעצמכם לא יימחק.')) return;
    guard(async () => {
      await updateDoc(tripRef, { hotels: (trip.hotels || []).filter((h) => !h.aiPlanId) });
      const mine = activities.filter((a) => a.aiPlanId);
      for (let i = 0; i < mine.length; i += 400) {
        const batch = writeBatch(db);
        mine.slice(i, i + 400).forEach((a) => batch.delete(activityRef(a)));
        await batch.commit();
      }
    }, 'שגיאה בביטול התכנון.');
  };

  const scheduleActivity = (activity) =>
    guard(async () => {
      const event = activityToScheduleEvent(trip, activity);
      await setDoc(doc(familyRef, 'events', event.id), event);
      await setDoc(activityRef(activity), { ...activity, scheduleEventId: event.id });
      setActivityForm(null);
    }, 'שגיאה בהוספה ללו״ז.');

  const unscheduleActivity = (activity) => {
    if (!window.confirm('להסיר את האירוע מהלו״ז? הפעילות עצמה תישאר בטיול.')) return;
    guard(async () => {
      await deleteDoc(doc(familyRef, 'events', activity.scheduleEventId));
      await setDoc(activityRef(activity), { ...activity, scheduleEventId: '' });
      setActivityForm(null);
    }, 'שגיאה בהסרה מהלו״ז.');
  };

  const deleteActivity = (activity) => {
    if (isGuest && activity.scheduleEventId) {
      alert('הפעילות הזו נמצאת בלו״ז של המשפחה שהזמינה אתכם, ולכן רק היא יכולה למחוק אותה.');
      return;
    }
    if (!window.confirm(activity.scheduleEventId ? 'למחוק את הפעילות? גם האירוע שלה בלו״ז יימחק.' : 'למחוק את הפעילות?')) return;
    guard(async () => {
      await deleteDoc(activityRef(activity));
      if (activity.scheduleEventId) await deleteDoc(doc(familyRef, 'events', activity.scheduleEventId));
      setActivityForm(null);
    }, 'שגיאה במחיקת הפעילות.');
  };

  // שער יום: נשמר על הטיול לפי תאריך ומטבע, וחל על כל ההוצאות באותו מטבע באותו יום
  const saveRate = (date, currency, rate) =>
    guard(
      () => setDoc(tripRef, { dayRates: { [date]: { [currency]: rate } } }, { merge: true }),
      'שגיאה בשמירת השער.'
    );

  // אפשר לערוך רק הוצאות של המשפחה שלי (מנהל הטיול גם של משפחות שאף משתמש לא תפס)
  const editExpense = (e) => {
    if (!canManageFamily(trip, e.paidBy, myFamilyId, isGuest)) {
      alert('אפשר לערוך רק הוצאות של המשפחה שלכם.');
      return;
    }
    setExpenseForm({ expense: { ...e }, isNew: false });
  };

  const openNewExpense = (scope, prefill = {}) => {
    if (!getParties(trip).length) {
      alert('כדי לרשום הוצאות צריך קודם להגדיר משפחה בטיול (כפתור העריכה בראש המסך).');
      return;
    }
    setExpenseForm({ expense: createEmptyExpense(trip, { ...scopeLink(trip, scope), ...prefill }, myFamilyId), isNew: true });
  };

  const addActivityExpense = (activity) => openNewExpense({ kind: 'activity', id: activity.id, date: activity.date });

  // הצעה מהמתכנן נשמרת כפעילות רגילה עם הערכות מסומנות (source: 'ai'). לא נוצרת הוצאה
  const addPlannerSuggestion = (s, { familyIds, searchType, place }) =>
    guard(async () => {
      const base = createEmptyActivity(plannerDate);
      const activity = {
        ...base,
        id: `${base.id}_${Math.random().toString(36).slice(2, 6)}`,
        title: s.name,
        link: mapsPlaceUrl(s.name, place), // קישור למיקום במפות (לא אתר רשמי, כי אין לנו אותו בלי חיפוש ברשת)
        notes: [s.description, s.duration ? `משך מומלץ: ${s.duration}` : ''].filter(Boolean).join('\n'),
      };
      if (s.openingHours) Object.assign(activity, { openingHours: s.openingHours, openingHoursSource: 'ai' });
      if (s.estimate) activity.estimate = { amount: s.estimate.amount, currency: s.estimate.currency, familyIds, source: 'ai' };
      if (searchType === 'along_route') activity.routeStop = { detourMinutes: s.detourMinutes ?? null };
      await setDoc(activityRef(activity), activity);
    }, 'שגיאה בהוספת הפעילות.');

  const saveExpense = (expense, rateToSave) =>
    guard(async () => {
      await setDoc(expenseDoc(expense), expense);
      // הוצאה שעברה בין משותפת לאישית: מוחקים את העותק מהאוסף הקודם
      const before = expenseForm?.expense;
      if (before && !expenseForm.isNew && (before.shared === false) !== (expense.shared === false)) await deleteDoc(expenseDoc(before));
      if (rateToSave) await saveRate(rateToSave.date, rateToSave.currency, rateToSave.rate);
      setExpenseForm(null);
    }, 'שגיאה בשמירת ההוצאה.');

  const deleteExpense = (expense) => {
    if (!window.confirm('למחוק את ההוצאה?')) return;
    guard(async () => {
      await deleteDoc(expenseDoc(expense));
      setExpenseForm(null);
    }, 'שגיאה במחיקת ההוצאה.');
  };

  const saveDayNote = (text) =>
    guard(async () => {
      await setDoc(tripRef, { dayNotes: { [noteDate]: text } }, { merge: true });
      setNoteDate(null);
    }, 'שגיאה בשמירת ההערה.');

  const deleteTrip = () => {
    if (!window.confirm(`למחוק את הטיול "${trip.title}" עם כל הפעילויות שלו?`)) return;
    guard(async () => {
      await deleteShareInvite(trip.shareCode);
      await deleteTripCascade(db, familyRef, trip.id, manageableIds);
      onBack();
    }, 'שגיאה במחיקת הטיול.');
  };

  const leaveTrip = () => {
    if (!window.confirm(`לעזוב את הטיול "${trip.title}"? אפשר להצטרף שוב עם הקישור.`)) return;
    guard(async () => {
      await leaveSharedTrip(auth.currentUser.uid, familyRef.id, trip.id);
      onBack();
    }, 'שגיאה בעזיבת הטיול.');
  };

  const renderDays = (list, openable = true) =>
    list.map((date) => (
      <DayBlock
        key={date}
        date={date}
        index={days.indexOf(date)}
        note={dayNotes[date]}
        logistics={getDayLogistics(trip, date)}
        activities={activitiesByDate[date] || []}
        expensesByActivity={expensesByActivity}
        onEditExpense={editExpense}
        collapsible={openable}
        showNotes={showNotes}
        onAddExpense={addActivityExpense}
        dayExpenses={expenses.filter((e) => expenseInScope(e, { kind: 'day', date }))}
        onAddDayExpense={(d) => openNewExpense({ kind: 'day', date: d })}
        onAddActivity={(d) => setActivityForm({ activity: createEmptyActivity(d), isNew: true })}
        onEditActivity={(a) => setActivityForm({ activity: { ...a }, isNew: false })}
        onSaveActivityNote={saveActivityNote}
        onEditNote={setNoteDate}
        onPlan={plannerEnabled ? setPlannerDate : undefined}
        planLabel="תכנן עם AI"
      />
    ));

  const alerts = getCancellationAlerts(trip);

  return (
    <div className={`mx-auto max-w-2xl ${alerts.length > 0 ? 'pb-32' : 'pb-3'}`}>
      <div ref={stickyRef} style={{ top: 'var(--app-header-h, 0px)' }} className="sticky z-20 -mx-2 space-y-1.5 bg-slate-50 px-2 py-1.5">
        <div className="relative rounded-xl border border-slate-200 bg-white px-1 shadow-2xs">
        <div className="flex items-center gap-1">
          <button type="button" onClick={onBack} className="shrink-0 rounded-lg p-2 text-sky-700 hover:bg-slate-100" aria-label="כל הטיולים" title="כל הטיולים">
            <ArrowRight className="h-4 w-4" />
          </button>
          {/* לחיצה על הכותרת פותחת את עריכת הטיול */}
          <button
            type="button"
            onClick={onEdit}
            title="עריכת הטיול"
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1.5 text-start hover:bg-slate-50"
          >
            <Plane className="h-4 w-4 shrink-0 text-sky-600" />
            <span className="min-w-0">
              <span className="block truncate text-base font-bold leading-tight text-slate-900">{trip.title}</span>
              <span className="block truncate text-[11px] text-slate-500">
                {formatTripRange(trip)} · {getTripTypeName(trip.tripType)}{isGuest ? ' · שותף איתכם' : ''}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="shrink-0 rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            aria-label="עוד פעולות"
            aria-expanded={menuOpen}
          >
            <MoreVertical className="h-5 w-5" />
          </button>
        </div>
        {menuOpen && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
            <div className="absolute end-1 top-full z-40 mt-1 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl" role="menu">
              {[
                { icon: LayoutGrid, text: 'מבט על', onClick: () => setBoardOpen(true) },
                ...(plannerEnabled ? [{ icon: Sparkles, text: 'בנה טיול עם AI', onClick: () => setBuilderOpen(true) }] : []),
                ...(plannerEnabled && hasAiPlan ? [{ icon: Trash2, text: 'בטל תכנון AI', onClick: removeAiPlan, danger: true }] : []),
                { icon: showNotes ? Check : StickyNote, text: showNotes ? 'הסתר הערות' : 'הצג הערות', onClick: toggleNotes },
                { icon: Users, text: detailsOpen ? 'הסתר משפחות ומשתתפים' : 'משפחות ומשתתפים', onClick: () => setDetailsOpen((v) => !v) },
                ...(isGuest
                  ? [{ icon: LogOut, text: 'עזיבת הטיול', onClick: leaveTrip, danger: true }]
                  : [
                      { icon: Share2, text: trip.shareCode ? 'שיתוף הטיול (פעיל)' : 'שיתוף הטיול', onClick: () => setShareOpen(true) },
                      { icon: Trash2, text: 'מחיקת הטיול', onClick: deleteTrip, danger: true },
                    ]),
              ].map((item) => (
                <button
                  key={item.text}
                  type="button"
                  role="menuitem"
                  onClick={() => { if (!item.keep) setMenuOpen(false); item.onClick(); }}
                  className={`flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm font-semibold hover:bg-slate-50 ${item.danger ? 'text-rose-600' : 'text-slate-700'}`}
                >
                  {item.icon ? <item.icon className="h-4 w-4 shrink-0" /> : <span className="h-4 w-4 shrink-0" />}
                  {item.text}
                </button>
              ))}
            </div>
          </>
        )}
        {detailsOpen && (
          <div className="max-h-[30vh] space-y-1.5 overflow-y-auto border-t border-slate-100 px-2 py-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="font-bold text-sky-700">{getTripTypeName(trip.tripType)}</span>
              {isGuest && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-800">שותף איתכם</span>}
              <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{formatTripRange(trip)}</span>
            </div>
            {getParties(trip).map((f) => {
              const people = (trip.participants || []).filter((p) => (p.familyId || getParties(trip)[0]?.id) === f.id);
              return (
                <div key={f.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Users className="h-4 w-4 text-slate-400" />
                  <span className={`rounded-full px-2.5 py-0.5 font-bold ${f.id === myFamilyId ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700'}`}>
                    {f.name}{Number(f.memberCount) > 0 ? ` · ${f.memberCount}` : ''}
                  </span>
                  {people.map((p) => (
                    <span key={p.id} className="rounded-full bg-violet-50 px-2.5 py-0.5 font-semibold text-violet-800">{p.name}</span>
                  ))}
                </div>
              );
            })}
          </div>
        )}
        </div>

        <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          {[{ id: 'plan', name: 'תכנון' }, { id: 'expenses', name: 'הוצאות' }, { id: 'packing', name: 'ציוד' }, { id: 'shopping', name: 'קניות' }].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`rounded-lg px-1 py-1.5 text-sm font-bold transition-all ${
                section === t.id ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>

        {section === 'plan' && !showStrip && activeDay && (
        // איפה אני: כותרת היום הנוכחי עם חצים להקודם והבא (גם בלי פס הימים)
        <div className="flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-1 py-1">
          <button
            type="button"
            onClick={() => setViewDay(pageIndex <= 1 ? null : days[pageIndex - 2])}
            className="shrink-0 rounded-lg p-2 text-sky-700 hover:bg-white"
            aria-label={pageIndex === 1 ? 'חזרה לסקירה' : 'היום הקודם'}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <div className="truncate text-sm font-bold text-sky-900">יום {pageIndex} מתוך {days.length}</div>
            <div className="truncate text-xs font-semibold text-sky-700">{formatDayLabel(activeDay)}</div>
          </div>
          <button
            type="button"
            disabled={pageIndex >= days.length}
            onClick={() => setViewDay(days[pageIndex])}
            className="shrink-0 rounded-lg p-2 text-sky-700 hover:bg-white disabled:text-sky-200"
            aria-label="היום הבא"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        </div>
        )}

        {section === 'plan' && showStrip && (
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setBoardOpen(true)}
            className="shrink-0 rounded-xl border border-sky-300 bg-sky-50 px-2 py-1 text-center text-sky-800"
          >
            <LayoutGrid className="mx-auto h-4 w-4" />
            <span className="block text-[10px] font-bold">מבט על</span>
          </button>
          <div ref={pillsRef} className="flex min-w-0 flex-1 gap-1 overflow-x-auto" aria-label="ניווט בין ימי הטיול">
            {[{ key: 'overview', day: null, top: 'סקירה', bottom: '' }, ...days.map((d, i) => ({ key: d, day: d, top: `יום ${i + 1}`, weekday: `יום ${DAYS_OF_WEEK[parseLocalDateStr(d).getDay()].name}`, bottom: `${d.slice(8)}/${d.slice(5, 7)}` }))].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setViewDay(p.day)}
                className={`shrink-0 rounded-xl border px-3 py-1 text-center ${
                  (activeDay || null) === p.day ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="block text-xs font-bold">{p.top}</span>
                {p.weekday && <span className="block text-[10px] font-semibold">{p.weekday}</span>}
                {p.bottom && <span className="block text-[10px] opacity-75">{p.bottom}</span>}
              </button>
            ))}
          </div>
        </div>
        )}
      </div>

      <div ref={contentRef} className="min-h-[60vh] space-y-4 pt-1.5">
      {section === 'packing' ? (
        <PackingList trip={trip} familyRef={familyRef} />
      ) : section === 'shopping' ? (
        <TripShoppingList trip={trip} familyRef={familyRef} items={shoppingItems} onSaveRate={saveRate} isGuest={isGuest} />
      ) : section === 'expenses' ? (
        <ExpensesOverview
          trip={trip}
          expenses={expenses}
          shoppingItems={shoppingItems}
          activities={activities}
          onEdit={editExpense}
        />
      ) : (
      <div
        ref={pagerRef}
        onScroll={handlePagerScroll}
        style={{ height: pageHeight ?? undefined }}
        className="flex items-start gap-3 overflow-x-auto overflow-y-hidden snap-x snap-mandatory [scrollbar-width:none]"
      >
        <div ref={(el) => { pageRefs.current[0] = el; }} className="w-full shrink-0 snap-center snap-always space-y-4">
      <TripLogistics
        trip={trip}
        familyRef={familyRef}
        tripDays={days}
        showFlights={getLogisticsNeeds(trip).flights}
        showCar={getLogisticsNeeds(trip).car}
        expenses={expenses}
        onAddExpense={openNewExpense}
        onEditExpense={editExpense}
        onCloseNew={closeNewItem}
      />

      {lodging ? (
        <section className="space-y-3">
          <PanelStrip
            icon={Hotel}
            title="לינה והימים"
            tone="emerald"
            open={lodgingOpen}
            onToggle={() => setLodgingOpen((v) => !v)}
            onAdd={() => { setLodgingOpen(true); setHotelForm({ hotel: createEmptyHotel(trip.startDate, trip.endDate), isNew: true }); }}
            addLabel="הוסף מלון"
          >
          {lodgingOpen && (
          <>
          {hotels.map((hotel) => {
            const hotelDays = byHotel[hotel.id] || [];
            const nights = nightsBetween(hotel.checkIn, hotel.checkOut);
            const isCollapsed = collapsed[hotel.id];
            const bookingUrl = safeUrl(hotel.link);
            const siteUrl = safeUrl(hotel.siteLink);
            const color = hotelColor(trip, hotel.id);
            return (
              <div key={hotel.id} className={`overflow-hidden rounded-2xl border-2 bg-white shadow-2xs ${color.card}`}>
                <div className={`flex items-start gap-2 p-3 ${color.head}`}>
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [hotel.id]: !c[hotel.id] }))}
                    aria-expanded={!isCollapsed}
                    className="flex min-w-0 flex-1 items-start gap-2 text-start"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Hotel className={`h-4 w-4 shrink-0 ${color.title}`} />
                        <span className={`break-words text-sm font-bold ${color.title}`}>{hotel.name}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {hotel.destination ? `${hotel.destination} · ` : ''}
                        {formatTripRange({ startDate: hotel.checkIn, endDate: hotel.checkOut })} · {nights} {nights === 1 ? 'לילה' : 'לילות'}
                      </div>
                      {hotel.cancelDate && <div className="mt-1"><CancelChip date={hotel.cancelDate} alert={hotel.cancelAlert} /></div>}
                    </div>
                    {isCollapsed ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" /> : <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />}
                  </button>
                </div>
                {!isCollapsed && (
                  <button
                    type="button"
                    onClick={() => setHotelDetailsOpen((m) => ({ ...m, [hotel.id]: !m[hotel.id] }))}
                    aria-expanded={Boolean(hotelDetailsOpen[hotel.id])}
                    className="flex w-full items-center justify-between gap-2 border-t border-slate-200 bg-slate-100 px-3 py-2 text-start text-sm font-bold text-slate-800 hover:bg-slate-200/70"
                  >
                    פרטי המלון
                    {hotelDetailsOpen[hotel.id] ? <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" /> : <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />}
                  </button>
                )}
                {!isCollapsed && hotelDetailsOpen[hotel.id] && (
                  <DetailsLayout onEdit={() => setHotelForm({ hotel: { ...hotel }, isNew: false })} editLabel="עריכת מקום הלינה" note={hotel.notes} noteTitle={hotel.name || 'הערה למקום הלינה'} onSaveNote={(text) => saveHotelNote(hotel, text)}>
                    {(hotel.checkInTime || hotel.checkOutTime) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {hotel.checkInTime && (
                          <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3 text-rose-600" /><span className="font-semibold text-slate-700">צ׳ק-אין:</span> <span className="font-bold text-rose-600">{hotel.checkInTime}</span></span>
                        )}
                        {hotel.checkOutTime && (
                          <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3 text-rose-600" /><span className="font-semibold text-slate-700">צ׳ק-אאוט:</span> <span className="font-bold text-rose-600">{hotel.checkOutTime}</span></span>
                        )}
                      </div>
                    )}
                    {(hotel.boardType || hotel.roomType || hotel.roomName) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {hotel.boardType && <span><span className="font-semibold text-slate-700">סוג לינה:</span> {hotel.boardType}</span>}
                        {hotel.roomType && <span><span className="font-semibold text-slate-700">סוג חדר:</span> {hotel.roomType}</span>}
                        {hotel.roomName && <span><span className="font-semibold text-slate-700">החדר שנבחר:</span> {hotel.roomName}</span>}
                      </div>
                    )}
                    <FacilitiesView hotel={hotel} />
                    {hotel.address && (
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <a href={mapsUrl(hotel.address)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                          <MapPin className="h-3.5 w-3.5" /> {hotel.address}
                        </a>
                        <span className="text-slate-400">/</span>
                        <a href={wazeUrl(hotel.address)} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-700 hover:underline">
                          Waze
                        </a>
                      </div>
                    )}
                    {(siteUrl || bookingUrl) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {siteUrl && (
                          <a href={siteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                            <ExternalLink className="h-3.5 w-3.5" /> אתר המלון
                          </a>
                        )}
                        {bookingUrl && (
                          <a href={bookingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                            <ExternalLink className="h-3.5 w-3.5" /> קישור להזמנה
                          </a>
                        )}
                      </div>
                    )}
                    <ContactsView contacts={hotel.contacts} />
                    <ExpenseBox
                      expenses={expenses.filter((e) => expenseInScope(e, { kind: 'hotel', id: hotel.id }))}
                      onAdd={() => openNewExpense({ kind: 'hotel', id: hotel.id, date: hotel.checkIn || trip.startDate })}
                      onEdit={editExpense}
                    />
                  </DetailsLayout>
                )}
                {!isCollapsed && (
                  <div className={`space-y-2 border-t border-slate-100 p-2.5 ${color.body}`}>
                    {hotelDays.length > 0 ? renderDays(hotelDays) : (
                      <p className="px-1 text-xs text-slate-400">אין ימים משויכים. בדקו את תאריכי הצ׳ק-אין והצ׳ק-אאוט.</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {unassigned.length > 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-2.5">
              <h4 className="px-1 pb-2 text-sm font-bold text-slate-600">
                ימים ללא מלון משויך{hotels.length === 0 ? ' (עוד לא הוספתם מלון)' : ''}
              </h4>
              <div className="space-y-2">{renderDays(unassigned)}</div>
            </div>
          )}
          </>
          )}
          </PanelStrip>
        </section>
      ) : (
        <section className="space-y-2">{renderDays(days)}</section>
      )}

      {orphanActivities.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-3">
          <h4 className="text-sm font-bold text-amber-900">פעילויות מחוץ לתאריכי הטיול</h4>
          <p className="text-xs text-amber-800">התאריכים של הטיול השתנו. אפשר לערוך כל פעילות ולהעביר אותה ליום בטיול.</p>
          <div className="mt-2 space-y-1.5">
            {orphanActivities.map((a) => (
              <div key={a.id}>
                <div className="px-1 text-[11px] font-bold text-amber-800">{formatDayLabel(a.date)}</div>
                <ActivityRow activity={a} onEdit={(act) => setActivityForm({ activity: { ...act }, isNew: false })} expenses={expensesByActivity[a.id] || []} onEditExpense={editExpense} onAddExpense={addActivityExpense} onSaveNote={saveActivityNote} />
              </div>
            ))}
          </div>
        </section>
      )}
        </div>
        {days.map((date, dayIdx) => (
        <div key={date} ref={(el) => { pageRefs.current[dayIdx + 1] = el; }} className="w-full shrink-0 snap-center snap-always space-y-3">
          {lodging && hotels.find((h) => (byHotel[h.id] || []).includes(date)) && (() => {
            const h = hotels.find((x) => (byHotel[x.id] || []).includes(date));
            return (
              <p className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${hotelColor(trip, h.id).chip}`}>
                <Hotel className="h-3.5 w-3.5" /> לינה: {h.name}
              </p>
            );
          })()}
          {renderDays([date], false)}
        </div>
        ))}
      </div>
      )}
      </div>

      {alerts.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 max-h-28 overflow-y-auto border-t border-rose-300 bg-rose-50 px-4 py-2 shadow-lg" role="alert">
          <div className="mx-auto max-w-2xl space-y-0.5">
            <div className="flex items-center gap-1.5 text-sm font-bold text-rose-900">
              <AlarmClock className="h-4 w-4" /> מועד ביטול מתקרב
            </div>
            {alerts.map((a) => (
              <div key={a.key} className="text-xs font-semibold text-rose-800">
                {a.label}: אפשר לבטל עד {formatShortDate(a.date)} ({cancelDaysText(a.info.daysLeft)})
              </div>
            ))}
          </div>
        </div>
      )}

      {hotelForm && (
        <HotelForm
          aiFamilyId={plannerEnabled ? familyRef.id : null}
          initial={hotelForm.hotel}
          isNew={hotelForm.isNew}
          trip={trip}
          tripDays={days}
          expenses={expenses.filter((e) => expenseInScope(e, { kind: 'hotel', id: hotelForm.hotel.id }))}
          onAddExpense={openNewExpense}
          onEditExpense={editExpense}
          onClose={() => (hotelForm.isNew ? closeNewItem({ kind: 'hotel', id: hotelForm.hotel.id }, () => setHotelForm(null)) : setHotelForm(null))}
          onSave={saveHotel}
          onDelete={hotelForm.isNew ? null : () => deleteHotel(hotelForm.hotel)}
        />
      )}
      {activityForm && (
        <ActivityForm
          initial={activityForm.activity}
          isNew={activityForm.isNew}
          tripDays={days}
          trip={trip}
          expenses={expenses.filter((e) => expenseInScope(e, { kind: 'activity', id: activityForm.activity.id }))}
          onAddExpense={openNewExpense}
          onEditExpense={editExpense}
          canSchedule={!isGuest}
          onSchedule={scheduleActivity}
          onUnschedule={unscheduleActivity}
          onClose={() => (activityForm.isNew ? closeNewItem({ kind: 'activity', id: activityForm.activity.id }, () => setActivityForm(null)) : setActivityForm(null))}
          onSave={saveActivity}
          onDelete={activityForm.isNew ? null : () => deleteActivity(activityForm.activity)}
        />
      )}
      {expenseForm && (
        <ExpenseForm
          initial={expenseForm.expense}
          isNew={expenseForm.isNew}
          trip={trip}
          activities={activities}
          onClose={() => setExpenseForm(null)}
          onSave={saveExpense}
          onDelete={expenseForm.isNew ? null : () => deleteExpense(expenseForm.expense)}
        />
      )}
      {builderOpen && (
        <TripAIBuilder
          trip={trip}
          members={members}
          familyId={familyRef.id}
          myFamilyId={myFamilyId}
          activities={activities}
          onApply={applyAiPlan}
          onClose={() => setBuilderOpen(false)}
        />
      )}
      {plannerDate && (
        <TripPlanner
          key={plannerDate}
          trip={trip}
          members={members}
          date={plannerDate}
          dayContext={getDayPlannerContext(trip, plannerDate, { days, hotels, byHotel })}
          activitiesToday={activitiesByDate[plannerDate] || []}
          familyId={familyRef.id}
          myFamilyId={myFamilyId}
          onAdd={addPlannerSuggestion}
          onClose={() => setPlannerDate(null)}
        />
      )}
      {isGuest && !myFamilyId && <TripFamilySetup trip={trip} familyRef={familyRef} onLeave={onBack} />}
      {boardOpen && (
        <TripBoard
          trip={trip}
          days={days}
          hotels={hotels}
          byHotel={byHotel}
          activitiesByDate={activitiesByDate}
          hotelChip={(id) => hotelColor(trip, id).chip}
          onPickDay={(d) => {
            setBoardOpen(false);
            setViewDay(d);
          }}
          onClose={() => setBoardOpen(false)}
        />
      )}
      {shareOpen && <TripShare trip={trip} familyRef={familyRef} onClose={() => setShareOpen(false)} />}
      {noteDate && (
        <DayNoteForm date={noteDate} initialText={dayNotes[noteDate] || ''} onClose={() => setNoteDate(null)} onSave={saveDayNote} />
      )}
    </div>
  );
}
