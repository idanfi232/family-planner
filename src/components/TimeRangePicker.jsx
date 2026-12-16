import React, { useState, useEffect, useRef } from 'react';
import { Clock, X } from 'lucide-react';
import { timeToMinutes } from '../utils/dates';
import { useBackHandler } from '../utils/backStack';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const BASE_MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const DURATIONS = [
  { label: '30 דק׳', minutes: 30 },
  { label: '45 דק׳', minutes: 45 },
  { label: 'שעה', minutes: 60 },
  { label: 'שעה וחצי', minutes: 90 },
  { label: 'שעתיים', minutes: 120 },
];
const DEFAULT_HOUR = 8;
const LAST_MINUTE = 23 * 60 + 59;

const pad = (n) => String(n).padStart(2, '0');
// שעה ודקה מתוך HH:MM; בלי ערך מחזיר את ברירות המחדל
const splitTime = (value, fallbackHour, fallbackMinute) => {
  if (!value) return [fallbackHour, fallbackMinute];
  const [h, m] = value.split(':');
  return [Number(h), Number(m)];
};
const fromMin = (total) => {
  const clamped = Math.min(Math.max(total, 0), LAST_MINUTE);
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
};

function TimeColumn({ label, value, onHour, onMinute, accentClass, defaultHour = DEFAULT_HOUR }) {
  const hourRef = useRef(null);
  const minuteRef = useRef(null);
  const [hour, minute] = splitTime(value, null, null);
  const minutes = minute !== null && !BASE_MINUTES.includes(minute) ? [...BASE_MINUTES, minute].sort((a, b) => a - b) : BASE_MINUTES;

  // מביאים את הערך הנבחר למרכז הרשימה
  useEffect(() => {
    [hourRef.current, minuteRef.current].forEach((container) => {
      const selected = container?.querySelector('[data-selected="true"], [data-default="true"]');
      if (container && selected) {
        container.scrollTop = selected.offsetTop - container.clientHeight / 2 + selected.clientHeight / 2;
      }
    });
  }, [value]);

  const itemClass = (isSelected) =>
    `block w-full rounded-lg py-1.5 text-center text-sm font-bold transition-colors ${
      isSelected ? `${accentClass} text-white` : 'text-slate-700 hover:bg-slate-100'
    }`;

  return (
    <div className="min-w-0 flex-1">
      <div className="mb-1 text-center text-xs font-bold text-slate-600">{label}</div>
      <div className="mb-1 text-center text-lg font-extrabold text-slate-900" dir="ltr">
        {value || '--:--'}
      </div>
      <div className="flex gap-1.5" dir="ltr">
        <div ref={hourRef} className="relative h-44 flex-1 space-y-0.5 overflow-y-auto rounded-xl bg-slate-50 p-1">
          {HOURS.map((h) => (
            <button key={h} type="button" data-selected={h === hour} data-default={!value && h === defaultHour} onClick={() => onHour(h)} className={itemClass(h === hour)}>
              {pad(h)}
            </button>
          ))}
        </div>
        <div ref={minuteRef} className="relative h-44 flex-1 space-y-0.5 overflow-y-auto rounded-xl bg-slate-50 p-1">
          {minutes.map((m) => (
            <button key={m} type="button" data-selected={m === minute} onClick={() => onMinute(m)} className={itemClass(m === minute)}>
              {pad(m)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function PickerPanel({ start, end, onConfirm, onClose }) {
  useBackHandler(true, onClose);
  const [s, setS] = useState(start || '');
  const [e, setE] = useState(end || '');

  const startMin = timeToMinutes(s);
  const endMin = timeToMinutes(e);
  const invalid = startMin !== null && endMin !== null && endMin <= startMin;

  // שינוי שעת ההתחלה מזיז את הסיום כך שמשך האירוע נשמר
  const changeStart = (hour, minute) => {
    const [curH, curM] = splitTime(s, DEFAULT_HOUR, 0);
    const next = `${pad(hour ?? curH)}:${pad(minute ?? curM)}`;
    if (startMin !== null && endMin !== null && endMin > startMin) {
      setE(fromMin(timeToMinutes(next) + (endMin - startMin)));
    }
    setS(next);
  };

  const changeEnd = (hour, minute) => {
    // בלי שעת סיום: שעה אחרי ההתחלה (או אחרי שעת ברירת המחדל)
    const fallbackHour = (startMin !== null ? Math.floor(startMin / 60) : DEFAULT_HOUR) + 1;
    const [curH, curM] = splitTime(e, fallbackHour, 0);
    setE(`${pad(Math.min(hour ?? curH, 23))}:${pad(minute ?? curM)}`);
  };

  const applyDuration = (minutes) => {
    if (startMin === null) return;
    setE(fromMin(startMin + minutes));
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h4 className="flex items-center gap-1.5 text-base font-bold text-slate-800">
            <Clock className="h-4 w-4 text-slate-400" /> בחירת שעות
          </h4>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="סגור">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-3">
          <TimeColumn label="התחלה" value={s} onHour={(h) => changeStart(h, null)} onMinute={(m) => changeStart(null, m)} accentClass="bg-blue-600" />
          <TimeColumn label="סיום" value={e} onHour={(h) => changeEnd(h, null)} onMinute={(m) => changeEnd(null, m)} accentClass="bg-indigo-600" defaultHour={startMin !== null ? Math.min(Math.floor(startMin / 60) + 1, 23) : DEFAULT_HOUR} />
        </div>

        <div className="mt-3">
          <div className="mb-1 text-[11px] font-semibold text-slate-500">משך האירוע (מחשב את שעת הסיום)</div>
          <div className="flex flex-wrap gap-1.5">
            {DURATIONS.map((d) => {
              const active = startMin !== null && endMin !== null && endMin - startMin === d.minutes;
              return (
                <button
                  key={d.minutes}
                  type="button"
                  disabled={startMin === null}
                  onClick={() => applyDuration(d.minutes)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        {invalid && <div className="mt-2 text-xs font-semibold text-rose-600">שעת הסיום חייבת להיות אחרי שעת ההתחלה</div>}

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onConfirm('', '')}
            className="rounded-xl px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100"
          >
            נקה שעות
          </button>
          <button
            type="button"
            disabled={invalid}
            onClick={() => onConfirm(s, e)}
            className="rounded-xl bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            אישור
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TimeRangePicker({ start, end, onChange, compact = false }) {
  const [open, setOpen] = useState(false);
  let label = '';
  if (start) label = end ? `${start} – ${end}` : start;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex w-full items-center justify-between gap-2 border border-slate-300 text-start text-slate-800 hover:border-blue-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 ${
          compact ? 'mt-0.5 rounded-lg px-2.5 py-1.5 text-xs' : 'mt-1 rounded-xl px-3 py-2.5'
        }`}
      >
        <span className={`font-semibold ${label ? 'text-slate-800' : 'text-slate-400'}`} dir="ltr">
          {label || 'בחר שעת התחלה וסיום'}
        </span>
        <Clock className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <PickerPanel
          start={start}
          end={end}
          onClose={() => setOpen(false)}
          onConfirm={(s, e) => {
            onChange(s, e);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
