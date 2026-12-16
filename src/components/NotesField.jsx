import React, { useState } from 'react';
import { StickyNote, X } from 'lucide-react';
import { useBackHandler } from '../utils/backStack';

// שדה הערות שנפתח בלחיצה למסך גדול, כדי שאפשר יהיה לקרוא ולערוך טקסט ארוך
export default function NotesField({ value, onChange, placeholder, title = 'הערות', compact = false }) {
  const [open, setOpen] = useState(false);
  const text = value || '';
  const placeholderText = placeholder || 'הוסף הערה...';
  const close = () => setOpen(false);
  useBackHandler(open, close);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="לחץ לפתיחה במסך גדול"
        className={`w-full ${compact ? "rounded-lg" : "rounded-xl"} border border-slate-300 bg-white text-start hover:border-blue-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 ${
          compact ? 'mt-0.5 px-2.5 py-1.5 text-xs' : 'mt-1 px-3 py-2'
        }`}
      >
        {text ? (
          <span className={`block break-words text-slate-800 ${compact ? 'line-clamp-1' : 'line-clamp-2'}`}>{text}</span>
        ) : (
          <span className="block text-slate-400">{placeholderText}</span>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={close}>
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-5 py-3">
              <h4 className="flex items-center gap-1.5 text-base font-bold text-slate-800">
                <StickyNote className="h-4 w-4 text-amber-600" /> {title}
              </h4>
              <button type="button" onClick={close} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="סגור">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <textarea
                autoFocus
                value={text}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholderText}
                className="h-[50vh] w-full resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-base leading-relaxed text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="flex justify-end border-t px-5 py-3">
              <button
                type="button"
                onClick={close}
                className="rounded-xl bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                סיום
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
