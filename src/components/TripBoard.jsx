import React from 'react';
import { X, Hotel, Plane, Car, StickyNote } from 'lucide-react';
import { getDayLogistics, formatDayLabel } from '../utils/trips';
import { useBackHandler } from '../utils/backStack';

// מבט על כל הטיול: עמודה לכל יום (כמו מערכת השעות, בלי עמודת השעות).
// שורות: תאריך, מלון (פס על פני ימי השהייה), טיסות ורכב, פעילויות. לחיצה על יום פותחת אותו
export default function TripBoard({ trip, days, hotels, byHotel, activitiesByDate, hotelChip, onPickDay, onClose }) {
  useBackHandler(true, onClose);
  const dayNotes = trip.dayNotes || {};
  // כל יום הוא כפתור בעמודה שלו, בשורה הנתונה
  const cell = (day, i, row, className, children) => (
    <button
      key={`${row}_${day}`}
      type="button"
      onClick={() => onPickDay(day)}
      style={{ gridColumn: i + 1, gridRow: row }}
      className={`flex min-w-0 flex-col gap-1 border-s border-slate-200 p-1 text-start ${className}`}
    >
      {children}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <h3 className="min-w-0 truncate text-base font-bold text-slate-900">מבט על · {trip.title}</h3>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="סגור">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        <div
          className="grid min-h-full"
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(5.5rem, 1fr))`, gridTemplateRows: 'auto auto auto 1fr' }}
        >
          {days.map((day, i) => {
            const [weekday, date] = formatDayLabel(day).split(' · ');
            return cell(day, i, 1, 'sticky top-0 z-10 items-center border-b bg-slate-100 !gap-0', (
              <>
                <span className="text-[11px] font-bold text-slate-500">יום {i + 1}</span>
                <span className="text-xs font-extrabold text-slate-900">{weekday.replace('יום ', '')}</span>
                <span className="text-[11px] text-slate-500">{date}</span>
              </>
            ));
          })}

          {hotels.map((hotel) => {
            const stay = byHotel[hotel.id] || [];
            if (!stay.length) return null;
            return (
              <div
                key={hotel.id}
                style={{ gridColumn: `${days.indexOf(stay[0]) + 1} / span ${stay.length}`, gridRow: 2 }}
                className={`m-0.5 flex min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-bold ${hotelChip(hotel.id)}`}
              >
                <Hotel className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 break-words text-center">{hotel.name}</span>
              </div>
            );
          })}

          {days.map((day, i) =>
            cell(day, i, 3, '', getDayLogistics(trip, day).map((l) => (
              <span key={l.key} className="w-full rounded-md bg-purple-100 px-1 py-0.5 text-[10px] font-semibold leading-tight text-purple-900">
                <span className="flex items-center gap-0.5 font-bold">
                  {l.icon === 'flight' ? <Plane className="h-3 w-3 shrink-0" /> : l.icon === 'hotel' ? <Hotel className="h-3 w-3 shrink-0" /> : <Car className="h-3 w-3 shrink-0" />}
                  {l.time}
                </span>
                <span className="line-clamp-3 break-words">{l.text}</span>
              </span>
            )))
          )}

          {days.map((day, i) =>
            cell(day, i, 4, '', (
              <>
                {(activitiesByDate[day] || []).map((a) => (
                  <span key={a.id} className="w-full rounded-md border border-sky-200 bg-sky-50 px-1 py-0.5 text-[11px] leading-tight text-slate-900">
                    {a.time && <span className="block text-[10px] font-bold text-rose-600">{a.time}</span>}
                    <span className="break-words font-semibold">{a.title}</span>
                  </span>
                ))}
                {dayNotes[day] && (
                  <span className="w-full rounded-md bg-amber-50 px-1 py-0.5 text-[10px] leading-tight text-amber-900">
                    <StickyNote className="mb-0.5 h-3 w-3" />
                    <span className="line-clamp-4 whitespace-pre-wrap break-words">{dayNotes[day]}</span>
                  </span>
                )}
              </>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
