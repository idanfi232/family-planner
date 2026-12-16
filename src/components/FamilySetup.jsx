import React, { useState } from 'react';
import { Users, LogOut } from 'lucide-react';
import { createFamily, joinFamily, normalizeInviteCode } from '../utils/families';
import { useBackHandler } from '../utils/backStack';

// מסך ראשון למשתמש שעדיין לא שייך למשפחה: פותחים משפחה חדשה או מצטרפים עם קוד הזמנה
export default function FamilySetup({ user, onDone, onSignOut, onBack }) {
  const [mode, setMode] = useState('create');
  const [familyName, setFamilyName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useBackHandler(Boolean(onBack), onBack);

  const canSubmit = mode === 'create' ? familyName.trim().length > 0 : normalizeInviteCode(code).length > 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = mode === 'create' ? await createFamily(user, familyName) : await joinFamily(user, code);
      onDone(result.familyId);
    } catch (err) {
      console.error('Family setup failed:', err);
      if (err?.message === 'INVALID_CODE') setError('קוד ההזמנה לא נמצא. בדוק אותו ונסה שוב.');
      else if (err?.code === 'permission-denied') setError('אין הרשאה להצטרף עם הקוד הזה. בקש קוד חדש מבעל המשפחה.');
      else setError('הפעולה נכשלה. נסה שוב.');
    } finally {
      setBusy(false);
    }
  };

  const tabClass = (active) =>
    `flex-1 rounded-lg px-3 py-2 text-sm font-bold ${
      active ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
    }`;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-700">
          <Users className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-extrabold text-slate-900">ברוכים הבאים</h1>
          <p className="text-xs text-slate-500">
            {user.displayName || user.email}, כדי להתחיל פותחים משפחה חדשה או מצטרפים למשפחה קיימת.
          </p>
        </div>

        <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
          <button type="button" onClick={() => setMode('create')} className={tabClass(mode === 'create')}>
            משפחה חדשה
          </button>
          <button type="button" onClick={() => setMode('join')} className={tabClass(mode === 'join')}>
            יש לי קוד הזמנה
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3 text-right">
          {mode === 'create' ? (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">שם המשפחה</span>
              <input
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                placeholder="למשל: כהן"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          ) : (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">קוד הזמנה</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="XXXXXXXX"
                dir="ltr"
                autoCapitalize="characters"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center font-mono text-lg font-bold tracking-widest focus:border-blue-500 focus:outline-none"
              />
            </label>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit || busy}
            className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
          >
            {busy ? 'רגע...' : mode === 'create' ? 'פתח משפחה' : 'הצטרף למשפחה'}
          </button>
        </form>

        {onBack && (
          <button type="button" onClick={onBack} className="block w-full text-xs font-bold text-blue-700 hover:underline">
            חזרה לטיולים המשותפים
          </button>
        )}

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          התנתק מ-{user.email}
        </button>
      </div>
    </div>
  );
}
