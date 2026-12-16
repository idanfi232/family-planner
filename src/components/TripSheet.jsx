import React from 'react';
import { X, AlarmClock } from 'lucide-react';
import { cancelInfo, cancelDaysText, formatShortDate } from '../utils/trips';
import { useBackHandler } from '../utils/backStack';

// חלון תחתון (בטלפון) / חלון מרכזי (במסך גדול) שמשמש את כל טפסי הטיולים
export default function TripSheet({ title, onClose, children, footer }) {
  useBackHandler(true, onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-3">
          <h3 className="text-base font-bold text-slate-800">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="סגור">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center justify-between gap-2 border-t px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export const fieldClass =
  'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100';

export function Field({ label, children }) {
  return (
    <label className="block text-sm font-semibold text-slate-700">
      {label}
      {children}
    </label>
  );
}

// שדה תאריך אחרון לביטול. עד שבוע לפני התאריך מופיעה התראה בטיול, אלא אם כיבו אותה (cancelAlert = false)
export function CancelDateField({ value, onChange, alert, onAlertChange }) {
  return (
    <div>
      <Field label="תאריך אחרון לביטול (אופציונלי)">
        <input type="date" value={value || ''} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
      </Field>
      {value && (
        <label className="mt-1.5 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={alert !== false} onChange={(e) => onAlertChange(e.target.checked)} className="h-4 w-4 rounded text-sky-600" />
          הצג התראה בשבוע שלפני התאריך
        </label>
      )}
    </div>
  );
}

// תג קטן בכרטיס הזמנה: מתי אפשר לבטל, ואדום כשזה בשבוע הקרוב
export function CancelChip({ date, alert }) {
  const raw = cancelInfo(date);
  if (!raw) return null;
  const info = { ...raw, urgent: raw.urgent && alert !== false };
  const tone = info.urgent ? 'bg-rose-100 text-rose-800' : info.passed ? 'bg-slate-100 text-slate-500' : 'bg-amber-50 text-amber-800';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>
      <AlarmClock className="h-3 w-3" />
      {info.passed ? `מועד הביטול עבר (${formatShortDate(date)})` : `ביטול עד ${formatShortDate(date)}${info.urgent ? ` · ${cancelDaysText(info.daysLeft)}` : ''}`}
    </span>
  );
}
