import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowRight, Pencil, Trash2, Plus, Hotel, MapPin, ExternalLink, Clock, StickyNote,
  ChevronDown, ChevronUp, Users, CalendarDays, Plane, Car,
} from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';
import TripSheet, { Field, fieldClass } from './TripSheet';
import TripLogistics from './TripLogistics';
import { ExpenseForm, ExpensesOverview, ExpensesSheet, ExpensesBlock, ExpenseTotalButton } from './TripExpenses';
import { PackingList, TripShoppingList } from './TripLists';
import { useTripCollection } from '../utils/tripData';
import {
  createEmptyHotel,
  createEmptyActivity,
  getTripDays,
  assignDaysToHotels,
  hasLodging,
  nightsBetween,
  formatDayLabel,
  formatTripRange,
  getTripTypeName,
  deleteTripCascade,
  safeUrl,
  getDayLogistics,
  createEmptyExpense,
  expenseInScope,
  scopeLink,
  getParties,
} from '../utils/trips';

const mapsUrl = (query) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

const compareActivities = (a, b) => {
  if (a.time && b.time) return a.time.localeCompare(b.time) || a.id.localeCompare(b.id);
  if (a.time) return -1;
  if (b.time) return 1;
  return a.id.localeCompare(b.id);
};

function HotelForm({ initial, tripDays, onClose, onSave, onDelete }) {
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
            onClick={() => onSave({ ...hotel, name: hotel.name.trim() })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="שם המלון / המקום">
        <input value={hotel.name} onChange={(e) => set({ name: e.target.value })} className={fieldClass} autoFocus />
      </Field>
      <Field label="יעד / עיר">
        <input value={hotel.destination} onChange={(e) => set({ destination: e.target.value })} className={fieldClass} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="צ׳ק-אין">
          <input type="date" value={hotel.checkIn} min={first} max={last} onChange={(e) => set({ checkIn: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="צ׳ק-אאוט">
          <input type="date" value={hotel.checkOut} min={first} max={last} onChange={(e) => set({ checkOut: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      {datesInvalid && <p className="text-xs font-semibold text-rose-600">הצ׳ק-אאוט חייב להיות אחרי הצ׳ק-אין</p>}
      <Field label="כתובת">
        <input value={hotel.address} onChange={(e) => set({ address: e.target.value })} className={fieldClass} />
      </Field>
      <Field label="קישור להזמנה">
        <input value={hotel.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" dir="ltr" className={fieldClass} />
      </Field>
      <Field label="הערות">
        <textarea value={hotel.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className={fieldClass} />
      </Field>
    </TripSheet>
  );
}

function ActivityForm({ initial, isNew, tripDays, trip, expenses, onAddExpense, onEditExpense, onClose, onSave, onDelete }) {
  const [act, setAct] = useState(initial);
  const set = (patch) => setAct((prev) => ({ ...prev, ...patch }));
  const first = tripDays[0];
  const last = tripDays[tripDays.length - 1];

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
            onClick={() => onSave({ ...act, title: act.title.trim() })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="מה עושים?">
        <input value={act.title} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: סיור בסירמיונה" className={fieldClass} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="יום">
          <input type="date" value={act.date} min={first} max={last} onChange={(e) => set({ date: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעה (אופציונלי)">
          <input type="time" value={act.time} onChange={(e) => set({ time: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      <Field label="קישור לאתר האטרקציה">
        <input value={act.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" dir="ltr" className={fieldClass} />
      </Field>
      <Field label="הערות">
        <textarea value={act.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className={fieldClass} />
      </Field>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
        <ExpensesBlock
          trip={trip}
          expenses={expenses}
          onAdd={() => onAddExpense({ kind: 'activity', id: act.id, date: initial.date })}
          onEdit={onEditExpense}
          disabledAddHint={isNew ? 'שמרו את הפעילות כדי להוסיף לה הוצאה.' : ''}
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

function ActivityRow({ activity, onEdit }) {
  const url = safeUrl(activity.link);
  return (
    <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="flex w-12 shrink-0 items-center gap-1 pt-0.5 text-xs font-bold text-sky-700">
        {activity.time ? <><Clock className="h-3 w-3" />{activity.time}</> : <span className="text-slate-300">—</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="break-words text-sm font-bold text-slate-900">{activity.title}</div>
        {activity.notes && <div className="mt-0.5 whitespace-pre-wrap break-words text-xs text-slate-500">{activity.notes}</div>}
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
            <ExternalLink className="h-3 w-3" /> קישור
          </a>
        )}
      </div>
      <button type="button" onClick={() => onEdit(activity)} className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="עריכת פעילות">
        <Pencil className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function DayBlock({ date, index, note, logistics = [], activities, trip, dayExpenses = [], onAddActivity, onEditActivity, onEditNote, onOpenExpenses }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-slate-800">
          יום {index + 1} · <span className="text-slate-600">{formatDayLabel(date)}</span>
        </div>
        <button
          type="button"
          onClick={() => onEditNote(date)}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-white hover:text-slate-800"
        >
          <StickyNote className="h-3.5 w-3.5" /> {note ? 'ערוך הערה' : 'הערה'}
        </button>
      </div>
      {note && <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">{note}</p>}
      {logistics.length > 0 && (
        <div className="mt-1.5 space-y-1">
          {logistics.map((l) => (
            <div key={l.key} className="flex items-center gap-1.5 rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900">
              {l.icon === 'flight' ? <Plane className="h-3.5 w-3.5 shrink-0" /> : <Car className="h-3.5 w-3.5 shrink-0" />}
              {l.time && !l.hideTime && <span className="font-bold">{l.time}</span>}
              <span className="min-w-0 break-words">{l.text}</span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 space-y-1.5">
        {activities.map((a) => (
          <ActivityRow key={a.id} activity={a} onEdit={onEditActivity} />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onAddActivity(date)}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-sky-700 hover:bg-white"
        >
          <Plus className="h-3.5 w-3.5" /> הוסף פעילות
        </button>
        <ExpenseTotalButton trip={trip} expenses={dayExpenses} onClick={() => onOpenExpenses({ kind: 'day', date, title: `הוצאות · ${formatDayLabel(date)}` })} />
      </div>
    </div>
  );
}

export default function TripDetail({ trip, familyRef, onBack, onEdit }) {
  const [activities, setActivities] = useState([]);
  const [hotelForm, setHotelForm] = useState(null); // { hotel, isNew }
  const [activityForm, setActivityForm] = useState(null); // { activity, isNew }
  const [noteDate, setNoteDate] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const [expenses, setExpenses] = useState([]);
  const [expenseForm, setExpenseForm] = useState(null); // { expense, isNew }
  const [expensesScope, setExpensesScope] = useState(null); // { kind, id?, date, title }
  const shoppingItems = useTripCollection(familyRef, trip.id, 'shopping');
  const [section, setSection] = useState('plan'); // 'plan' | 'expenses' | 'packing' | 'shopping'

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
  const days = useMemo(() => getTripDays(trip.startDate, trip.endDate), [trip.startDate, trip.endDate]);
  const hotels = useMemo(
    () => [...(trip.hotels || [])].sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || '')),
    [trip.hotels]
  );
  const { byHotel, unassigned } = useMemo(() => assignDaysToHotels(days, hotels), [days, hotels]);
  const lodging = hasLodging(trip);
  const dayNotes = trip.dayNotes || {};

  const activitiesByDate = useMemo(() => {
    const map = {};
    activities.forEach((a) => { (map[a.date] = map[a.date] || []).push(a); });
    Object.values(map).forEach((list) => list.sort(compareActivities));
    return map;
  }, [activities]);
  const orphanActivities = useMemo(
    () => activities.filter((a) => !days.includes(a.date)).sort((a, b) => (a.date || '').localeCompare(b.date || '') || compareActivities(a, b)),
    [activities, days]
  );

  const guard = async (fn, message) => {
    try {
      await fn();
    } catch (err) {
      console.error(message, err);
      alert(message);
    }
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

  const saveActivity = (activity) =>
    guard(async () => {
      await setDoc(doc(familyRef, 'trips', trip.id, 'activities', activity.id), activity);
      setActivityForm(null);
    }, 'שגיאה בשמירת הפעילות.');

  const deleteActivity = (activity) => {
    if (!window.confirm('למחוק את הפעילות?')) return;
    guard(async () => {
      await deleteDoc(doc(familyRef, 'trips', trip.id, 'activities', activity.id));
      setActivityForm(null);
    }, 'שגיאה במחיקת הפעילות.');
  };

  // שער יום: נשמר על הטיול לפי תאריך ומטבע, וחל על כל ההוצאות באותו מטבע באותו יום
  const saveRate = (date, currency, rate) =>
    guard(
      () => setDoc(tripRef, { dayRates: { [date]: { [currency]: rate } } }, { merge: true }),
      'שגיאה בשמירת השער.'
    );

  const openNewExpense = (scope) => {
    if (!getParties(trip).length) {
      alert('כדי לרשום הוצאות צריך להגדיר משתתפים בטיול או משתתפים בהוצאות (כפתור העריכה בראש המסך).');
      return;
    }
    setExpenseForm({ expense: createEmptyExpense(trip, scopeLink(trip, scope)), isNew: true });
  };

  const saveExpense = (expense, rateToSave) =>
    guard(async () => {
      await setDoc(doc(familyRef, 'trips', trip.id, 'expenses', expense.id), expense);
      if (rateToSave) await saveRate(rateToSave.date, rateToSave.currency, rateToSave.rate);
      setExpenseForm(null);
    }, 'שגיאה בשמירת ההוצאה.');

  const deleteExpense = (expense) => {
    if (!window.confirm('למחוק את ההוצאה?')) return;
    guard(async () => {
      await deleteDoc(doc(familyRef, 'trips', trip.id, 'expenses', expense.id));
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
      await deleteTripCascade(db, familyRef, trip.id);
      onBack();
    }, 'שגיאה במחיקת הטיול.');
  };

  const renderDays = (list) =>
    list.map((date) => (
      <DayBlock
        key={date}
        date={date}
        index={days.indexOf(date)}
        note={dayNotes[date]}
        logistics={getDayLogistics(trip, date)}
        activities={activitiesByDate[date] || []}
        trip={trip}
        dayExpenses={expenses.filter((e) => expenseInScope(e, { kind: 'day', date }))}
        onOpenExpenses={setExpensesScope}
        onAddActivity={(d) => setActivityForm({ activity: createEmptyActivity(d), isNew: true })}
        onEditActivity={(a) => setActivityForm({ activity: { ...a }, isNew: false })}
        onEditNote={setNoteDate}
      />
    ));

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-3">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-bold text-sky-700 hover:underline">
        <ArrowRight className="h-4 w-4" /> כל הטיולים
      </button>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="break-words text-xl font-bold text-slate-900">{trip.title}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="font-bold text-sky-700">{getTripTypeName(trip.tripType)}</span>
              <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{formatTripRange(trip)}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onEdit} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="עריכת הטיול">
              <Pencil className="h-4 w-4" />
            </button>
            <button type="button" onClick={deleteTrip} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" aria-label="מחיקת הטיול">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
        {trip.participants?.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Users className="h-4 w-4 text-slate-400" />
            {trip.participants.map((p) => (
              <span key={p.id} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.memberId ? 'bg-sky-50 text-sky-800' : 'bg-violet-50 text-violet-800'}`}>
                {p.name}
              </span>
            ))}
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

      {section === 'packing' ? (
        <PackingList trip={trip} familyRef={familyRef} />
      ) : section === 'shopping' ? (
        <TripShoppingList trip={trip} familyRef={familyRef} items={shoppingItems} onSaveRate={saveRate} />
      ) : section === 'expenses' ? (
        <ExpensesOverview
          trip={trip}
          expenses={expenses}
          shoppingItems={shoppingItems}
          activities={activities}
          onEdit={(e) => setExpenseForm({ expense: { ...e }, isNew: false })}
        />
      ) : (
      <>
      <TripLogistics
        trip={trip}
        familyRef={familyRef}
        tripDays={days}
        showFlights={trip.tripType === 'abroad'}
        expenses={expenses}
        onOpenExpenses={setExpensesScope}
      />

      {lodging ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
              <Hotel className="h-4 w-4 text-sky-600" /> לינה והימים בטיול
            </h3>
            <button
              type="button"
              onClick={() => setHotelForm({ hotel: createEmptyHotel(trip.startDate, trip.endDate), isNew: true })}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              <Plus className="h-3.5 w-3.5" /> הוסף מלון
            </button>
          </div>

          {hotels.map((hotel) => {
            const hotelDays = byHotel[hotel.id] || [];
            const nights = nightsBetween(hotel.checkIn, hotel.checkOut);
            const isCollapsed = collapsed[hotel.id];
            const bookingUrl = safeUrl(hotel.link);
            return (
              <div key={hotel.id} className="rounded-2xl border border-sky-200 bg-white shadow-2xs">
                <div className="flex items-start gap-2 p-3">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [hotel.id]: !c[hotel.id] }))}
                    className="min-w-0 flex-1 text-start"
                    aria-expanded={!isCollapsed}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="break-words text-sm font-bold text-slate-900">{hotel.name}</span>
                      {isCollapsed ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {hotel.destination ? `${hotel.destination} · ` : ''}
                      {formatTripRange({ startDate: hotel.checkIn, endDate: hotel.checkOut })} · {nights} {nights === 1 ? 'לילה' : 'לילות'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHotelForm({ hotel: { ...hotel }, isNew: false })}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label="עריכת מקום הלינה"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
                <div className="px-2 pb-1">
                  <ExpenseTotalButton
                    trip={trip}
                    expenses={expenses.filter((e) => expenseInScope(e, { kind: 'hotel', id: hotel.id }))}
                    onClick={() => setExpensesScope({ kind: 'hotel', id: hotel.id, date: hotel.checkIn, title: `הוצאות · ${hotel.name}` })}
                  />
                </div>
                {(hotel.address || bookingUrl || hotel.notes) && !isCollapsed && (
                  <div className="space-y-1 border-t border-slate-100 px-3 py-2 text-xs text-slate-600">
                    {hotel.address && (
                      <a href={mapsUrl(hotel.address)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                        <MapPin className="h-3 w-3" /> {hotel.address}
                      </a>
                    )}
                    {bookingUrl && (
                      <div>
                        <a href={bookingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline">
                          <ExternalLink className="h-3 w-3" /> קישור להזמנה
                        </a>
                      </div>
                    )}
                    {hotel.notes && <p className="whitespace-pre-wrap break-words">{hotel.notes}</p>}
                  </div>
                )}
                {!isCollapsed && (
                  <div className="space-y-2 border-t border-slate-100 p-2.5">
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
                <ActivityRow activity={a} onEdit={(act) => setActivityForm({ activity: { ...act }, isNew: false })} />
              </div>
            ))}
          </div>
        </section>
      )}
      </>
      )}

      {hotelForm && (
        <HotelForm
          initial={hotelForm.hotel}
          tripDays={days}
          onClose={() => setHotelForm(null)}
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
          onEditExpense={(e) => setExpenseForm({ expense: { ...e }, isNew: false })}
          onClose={() => setActivityForm(null)}
          onSave={saveActivity}
          onDelete={activityForm.isNew ? null : () => deleteActivity(activityForm.activity)}
        />
      )}
      {expensesScope && (
        <ExpensesSheet
          title={expensesScope.title}
          trip={trip}
          expenses={expenses.filter((e) => expenseInScope(e, expensesScope))}
          rateDate={expensesScope.date || trip.startDate}
          onClose={() => setExpensesScope(null)}
          onAdd={() => openNewExpense(expensesScope)}
          onEdit={(e) => setExpenseForm({ expense: { ...e }, isNew: false })}
          onSaveRate={saveRate}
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
      {noteDate && (
        <DayNoteForm date={noteDate} initialText={dayNotes[noteDate] || ''} onClose={() => setNoteDate(null)} onSave={saveDayNote} />
      )}
    </div>
  );
}
