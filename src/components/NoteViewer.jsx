import React from 'react';
import { StickyNote, X } from 'lucide-react';
import { useBackHandler } from '../utils/backStack';

// הצגת הערה מלאה (לקריאה בלבד) במסך גדול
export default function NoteViewer({ title, notes, onClose }) {
  useBackHandler(true, onClose);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
          <h4 className="flex min-w-0 items-center gap-1.5 text-base font-bold text-slate-800">
            <StickyNote className="h-4 w-4 shrink-0 text-amber-600" />
            <span className="truncate">{title || 'הערה'}</span>
          </h4>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="סגור">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <p className="whitespace-pre-wrap break-words text-base leading-relaxed text-slate-800">{notes}</p>
        </div>
        <div className="flex justify-end border-t px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-xl bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            סגור
          </button>
        </div>
      </div>
    </div>
  );
}
