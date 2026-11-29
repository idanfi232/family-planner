import { CheckCircle2, AlertTriangle, Info, WifiOff, X } from 'lucide-react';

const TONES = {
  success: {
    box: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    icon: 'text-emerald-600',
    Icon: CheckCircle2,
  },
  error: {
    box: 'border-red-300 bg-red-50 text-red-900',
    icon: 'text-red-600',
    Icon: AlertTriangle,
  },
  info: {
    box: 'border-slate-300 bg-white text-slate-900',
    icon: 'text-blue-600',
    Icon: Info,
  },
};

// הודעה קופצת בתחתית המסך, עם כפתור פעולה אופציונלי (למשל "בטל")
export default function Toast({ toast, onClose }) {
  if (!toast) return null;

  const tone = TONES[toast.tone] || TONES.info;
  const { Icon } = tone;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4">
      <div
        role={toast.tone === 'error' ? 'alert' : 'status'}
        className={`pointer-events-auto flex w-full max-w-md items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-sm font-semibold shadow-lg ${tone.box}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Icon className={`h-4 w-4 shrink-0 ${tone.icon}`} />
          <span className="min-w-0">{toast.message}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                onClose();
                toast.onAction?.();
              }}
              className="rounded-lg px-2.5 py-1 text-sm font-bold text-blue-700 hover:bg-blue-50"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="סגור הודעה"
            className="rounded-lg p-1 opacity-70 hover:bg-black/5 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

// פס עליון שמופיע כשאין חיבור לאינטרנט
export function OfflineBanner() {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>אין חיבור לאינטרנט - שינויים לא יישמרו עד שהחיבור יחזור</span>
    </div>
  );
}
