import React, { useState, useMemo } from 'react';
import { Plane, Car, Plus, Pencil, Trash2, ExternalLink } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import TripSheet, { Field, fieldClass } from './TripSheet';
import {
  FLIGHT_DIRECTIONS,
  createEmptyFlight,
  createEmptyCar,
  hasCar,
  safeUrl,
  formatFlightRoute,
  formatShortDate,
} from '../utils/trips';

const directionName = (id) => FLIGHT_DIRECTIONS.find((d) => d.id === id)?.name || '';

// תאריך ושעה בשורה אחת: "10/07/26 15:00"
const dateTime = (date, time) => [date ? formatShortDate(date) : '', time || ''].filter(Boolean).join(' ');

function FlightForm({ initial, isNew, tripDays, onClose, onSave, onDelete }) {
  const [f, setF] = useState(initial);
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const first = tripDays[0];
  const last = tripDays[tripDays.length - 1];
  const canSave = f.depDate && (f.airline.trim() || f.flightNumber.trim() || f.from.trim() || f.to.trim());

  return (
    <TripSheet
      title={isNew ? 'טיסה חדשה' : 'עריכת טיסה'}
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
            onClick={() => onSave({ ...f, arrDate: f.arrDate || f.depDate })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <div>
        <div className="text-sm font-semibold text-slate-700">כיוון</div>
        <div className="mt-1 grid grid-cols-3 gap-1.5">
          {FLIGHT_DIRECTIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => set({ direction: d.id })}
              className={`rounded-xl border px-2 py-2 text-sm font-bold ${
                f.direction === d.id ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {d.name}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="חברת תעופה">
          <input value={f.airline} onChange={(e) => set({ airline: e.target.value })} className={fieldClass} autoFocus />
        </Field>
        <Field label="מספר טיסה">
          <input value={f.flightNumber} onChange={(e) => set({ flightNumber: e.target.value })} dir="ltr" className={fieldClass} />
        </Field>
        <Field label="יציאה מ">
          <input value={f.from} onChange={(e) => set({ from: e.target.value })} placeholder="TLV" className={fieldClass} />
        </Field>
        <Field label="נחיתה ב">
          <input value={f.to} onChange={(e) => set({ to: e.target.value })} placeholder="MXP" className={fieldClass} />
        </Field>
        <Field label="תאריך המראה">
          <input type="date" value={f.depDate} min={first} max={last} onChange={(e) => set({ depDate: e.target.value, arrDate: f.arrDate && f.arrDate >= e.target.value ? f.arrDate : e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעת המראה">
          <input type="time" value={f.depTime} onChange={(e) => set({ depTime: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="תאריך נחיתה">
          <input type="date" value={f.arrDate} min={f.depDate || first} max={last} onChange={(e) => set({ arrDate: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="שעת נחיתה">
          <input type="time" value={f.arrTime} onChange={(e) => set({ arrTime: e.target.value })} className={fieldClass} />
        </Field>
      </div>
      <Field label="קוד הזמנה">
        <input value={f.bookingRef} onChange={(e) => set({ bookingRef: e.target.value })} dir="ltr" className={fieldClass} />
      </Field>
      <Field label="קישור להזמנה">
        <input value={f.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" dir="ltr" className={fieldClass} />
      </Field>
      <Field label="הערות">
        <textarea value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className={fieldClass} />
      </Field>
    </TripSheet>
  );
}

function CarForm({ initial, tripDays, onClose, onSave, onDelete }) {
  const [car, setCar] = useState(initial);
  const set = (patch) => setCar((prev) => ({ ...prev, ...patch }));
  const rental = car.type === 'rental';
  const first = tripDays[0];
  const last = tripDays[tripDays.length - 1];
  const canSave = car.company.trim() || car.notes.trim() || car.pickupDate;

  return (
    <TripSheet
      title="רכב בטיול"
      onClose={onClose}
      footer={
        <>
          {onDelete ? (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">
              <Trash2 className="h-4 w-4" /> הסר רכב
            </button>
          ) : <span />}
          <button
            type="button"
            disabled={!canSave}
            onClick={() => onSave(car)}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-1.5">
        {[{ id: 'rental', name: 'רכב שכור' }, { id: 'private', name: 'רכב פרטי' }].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => set({ type: t.id })}
            className={`rounded-xl border px-2 py-2 text-sm font-bold ${
              car.type === t.id ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>
      <Field label={rental ? 'חברת השכרה / דגם' : 'דגם הרכב'}>
        <input value={car.company} onChange={(e) => set({ company: e.target.value })} className={fieldClass} autoFocus />
      </Field>
      {rental && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="מקום איסוף">
              <input value={car.pickupLocation} onChange={(e) => set({ pickupLocation: e.target.value })} className={fieldClass} />
            </Field>
            <Field label="מקום החזרה">
              <input value={car.dropoffLocation} onChange={(e) => set({ dropoffLocation: e.target.value })} className={fieldClass} />
            </Field>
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
          <Field label="קישור להזמנה">
            <input value={car.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" dir="ltr" className={fieldClass} />
          </Field>
        </>
      )}
      <Field label="הערות">
        <textarea value={car.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className={fieldClass} />
      </Field>
    </TripSheet>
  );
}

function FlightCard({ flight, onEdit }) {
  const url = safeUrl(flight.link);
  const route = formatFlightRoute(flight);
  return (
    <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <Plane className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-sm font-bold text-slate-900">
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-800">{directionName(flight.direction)}</span>
          <span>{[flight.airline, flight.flightNumber].filter(Boolean).join(' ')}</span>
          {route && <span className="text-xs font-semibold text-slate-500">{route}</span>}
        </div>
        <div className="mt-0.5 text-xs text-slate-600">
          המראה {dateTime(flight.depDate, flight.depTime)}
          {(flight.arrDate || flight.arrTime) && <> · נחיתה {dateTime(flight.arrDate, flight.arrTime)}</>}
        </div>
        {(flight.bookingRef || url || flight.notes) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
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
      <button type="button" onClick={() => onEdit(flight)} className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="עריכת טיסה">
        <Pencil className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function CarCard({ car, onEdit }) {
  const url = safeUrl(car.link);
  const rental = car.type === 'rental';
  return (
    <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <Car className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-slate-900">
          {rental ? 'רכב שכור' : 'רכב פרטי'}{car.company ? ` · ${car.company}` : ''}
        </div>
        {rental && (car.pickupDate || car.pickupLocation) && (
          <div className="mt-0.5 text-xs text-slate-600">
            איסוף {dateTime(car.pickupDate, car.pickupTime)}{car.pickupLocation ? ` · ${car.pickupLocation}` : ''}
          </div>
        )}
        {rental && (car.dropoffDate || car.dropoffLocation) && (
          <div className="text-xs text-slate-600">
            החזרה {dateTime(car.dropoffDate, car.dropoffTime)}{car.dropoffLocation ? ` · ${car.dropoffLocation}` : ''}
          </div>
        )}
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
  );
}

// טיסות (רק בחו"ל) ורכב: בלוק אחד בתוך מסך הטיול
export default function TripLogistics({ trip, familyRef, tripDays, showFlights }) {
  const [flightForm, setFlightForm] = useState(null); // { flight, isNew }
  const [carForm, setCarForm] = useState(null);
  const tripRef = doc(familyRef, 'trips', trip.id);

  const flights = useMemo(
    () => [...(trip.flights || [])].sort((a, b) => `${a.depDate || ''}${a.depTime || ''}`.localeCompare(`${b.depDate || ''}${b.depTime || ''}`)),
    [trip.flights]
  );
  const carExists = hasCar(trip);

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
      const list = trip.flights || [];
      const next = list.some((x) => x.id === flight.id) ? list.map((x) => (x.id === flight.id ? flight : x)) : [...list, flight];
      await updateDoc(tripRef, { flights: next });
      setFlightForm(null);
    }, 'שגיאה בשמירת הטיסה.');

  const deleteFlight = (flight) => {
    if (!window.confirm('למחוק את הטיסה?')) return;
    guard(async () => {
      await updateDoc(tripRef, { flights: (trip.flights || []).filter((x) => x.id !== flight.id) });
      setFlightForm(null);
    }, 'שגיאה במחיקת הטיסה.');
  };

  const saveCar = (car) =>
    guard(async () => {
      await updateDoc(tripRef, { car });
      setCarForm(null);
    }, 'שגיאה בשמירת הרכב.');

  const deleteCar = () => {
    if (!window.confirm('להסיר את הרכב מהטיול?')) return;
    guard(async () => {
      await updateDoc(tripRef, { car: {} });
      setCarForm(null);
    }, 'שגיאה בהסרת הרכב.');
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
          <Car className="h-4 w-4 text-sky-600" /> {showFlights ? 'טיסות ורכב' : 'רכב ולוגיסטיקה'}
        </h3>
        <div className="flex items-center gap-1.5">
          {showFlights && (
            <button
              type="button"
              onClick={() => setFlightForm({ flight: createEmptyFlight(trip.startDate), isNew: true })}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              <Plus className="h-3.5 w-3.5" /> טיסה
            </button>
          )}
          {!carExists && (
            <button
              type="button"
              onClick={() => setCarForm({ car: createEmptyCar() })}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              <Plus className="h-3.5 w-3.5" /> רכב
            </button>
          )}
        </div>
      </div>

      {showFlights && flights.map((f) => (
        <FlightCard key={f.id} flight={f} onEdit={(x) => setFlightForm({ flight: { ...x }, isNew: false })} />
      ))}
      {carExists && <CarCard car={trip.car} onEdit={() => setCarForm({ car: { ...createEmptyCar(), ...trip.car } })} />}
      {!carExists && (!showFlights || flights.length === 0) && (
        <p className="px-1 text-xs text-slate-400">
          {showFlights ? 'עוד לא הוספתם טיסות או רכב.' : 'עוד לא הוספתם רכב.'}
        </p>
      )}

      {flightForm && (
        <FlightForm
          initial={flightForm.flight}
          isNew={flightForm.isNew}
          tripDays={tripDays}
          onClose={() => setFlightForm(null)}
          onSave={saveFlight}
          onDelete={flightForm.isNew ? null : () => deleteFlight(flightForm.flight)}
        />
      )}
      {carForm && (
        <CarForm
          initial={carForm.car}
          tripDays={tripDays}
          onClose={() => setCarForm(null)}
          onSave={saveCar}
          onDelete={carExists ? deleteCar : null}
        />
      )}
    </section>
  );
}
