import React, { Suspense, lazy } from 'react';
import { LogOut, Users } from 'lucide-react';

const TripsTab = lazy(() => import('./TripsTab'));

// משתמש בלי משפחה שהצטרף לטיול משותף: רואה רק את הטיולים ששותפו איתו
export default function GuestTrips({ user, onOpenFamilySetup, onSignOut }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold text-slate-900">טיולים משותפים</h1>
            <p className="truncate text-xs text-slate-500">{user.displayName || user.email}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onOpenFamilySetup} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50">
              <Users className="h-3.5 w-3.5" /> משפחה משלי
            </button>
            <button type="button" onClick={onSignOut} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100">
              <LogOut className="h-3.5 w-3.5" /> יציאה
            </button>
          </div>
        </div>
      </header>
      <main className="px-4 pb-10">
        <Suspense fallback={<div className="flex h-48 items-center justify-center text-sm text-slate-500">טוען...</div>}>
          <TripsTab members={[]} familyRef={null} userUid={user.uid} />
        </Suspense>
      </main>
    </div>
  );
}
