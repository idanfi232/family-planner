import React from 'react';
import { LogOut } from 'lucide-react';
import { useBackHandler } from '../utils/backStack';

// חלון אישור קטן לפני התנתקות
export default function ConfirmSignOut({ isOpen, email, onCancel, onConfirm }) {
  useBackHandler(isOpen, onCancel);
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4" onClick={onCancel}>
      <div className="w-full max-w-xs rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-center gap-2 text-base font-bold text-slate-800">
          <LogOut className="h-5 w-5 text-rose-600" /> להתנתק?
        </div>
        <p className="mt-2 text-sm text-slate-600">{email ? `החשבון ${email} ינותק מהמכשיר הזה.` : 'החשבון ינותק מהמכשיר הזה.'}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">ביטול</button>
          <button type="button" onClick={onConfirm} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700">התנתק</button>
        </div>
      </div>
    </div>
  );
}
