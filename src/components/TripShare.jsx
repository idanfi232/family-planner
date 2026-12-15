import React, { useState } from 'react';
import { Link2, Copy, Check, Trash2, Share2, UserX } from 'lucide-react';
import { deleteDoc, doc } from 'firebase/firestore';
import { auth } from '../firebase';
import TripSheet from './TripSheet';
import { useTripCollection } from '../utils/tripData';
import { buildShareUrl, createShareLink, revokeShareLink } from '../utils/tripSharing';

// שיתוף הטיול עם משפחה אחרת: קישור שמצטרפים איתו. מי שהצטרף רואה ועורך רק את הטיול הזה
export default function TripShare({ trip, familyRef, onClose }) {
  const guests = useTripCollection(familyRef, trip.id, 'guests');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = trip.shareCode ? buildShareUrl(trip.shareCode) : '';

  const run = async (fn, message) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      console.error(message, err);
      alert(message);
    } finally {
      setBusy(false);
    }
  };

  const create = () => run(() => createShareLink(auth.currentUser, familyRef, trip.id), 'שגיאה ביצירת הקישור.');

  const revoke = () => {
    if (!window.confirm('לבטל את הקישור? מי שכבר הצטרף יישאר בטיול עד שתסירו אותו, אבל אף אחד חדש לא יוכל להצטרף עם הקישור הזה.')) return;
    run(() => revokeShareLink(familyRef, trip.id, trip.shareCode), 'שגיאה בביטול הקישור.');
  };

  const removeGuest = (guest) => {
    if (!window.confirm(`להסיר את ${guest.displayName || guest.email || 'האורח'} מהטיול?`)) return;
    run(() => deleteDoc(doc(familyRef, 'trips', trip.id, 'guests', guest.id)), 'שגיאה בהסרת האורח.');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('העתיקו את הקישור:', url);
    }
  };

  const share = () => {
    if (navigator.share) navigator.share({ title: trip.title, text: `מצטרפים לטיול "${trip.title}"`, url }).catch(() => {});
    else copy();
  };

  return (
    <TripSheet title="שיתוף הטיול" onClose={onClose}>
      <p className="text-xs text-slate-600">
        מי שיפתח את הקישור ויתחבר עם Google יראה ויערוך רק את הטיול הזה (תכנון, הוצאות, ציוד וקניות). הוא לא יראה שום דבר אחר במערכת שלכם.
        אורחים לא יכולים למחוק את הטיול, לנהל את השיתוף או להוסיף פעילות ללו״ז המשפחה.
      </p>

      {url ? (
        <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-sky-900"><Link2 className="h-3.5 w-3.5" /> קישור שיתוף</div>
          <input readOnly value={url} dir="ltr" onFocus={(e) => e.target.select()} className="w-full rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-xs text-slate-700" />
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-white px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'הועתק' : 'העתק קישור'}
            </button>
            <button type="button" onClick={share} className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700">
              <Share2 className="h-3.5 w-3.5" /> שלח
            </button>
            <button type="button" disabled={busy} onClick={revoke} className="ms-auto inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50">
              <Trash2 className="h-3.5 w-3.5" /> בטל קישור
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={create} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60">
          <Link2 className="h-4 w-4" /> צור קישור שיתוף
        </button>
      )}

      <div>
        <div className="mb-1 text-sm font-bold text-slate-800">מי הצטרף ({guests.length})</div>
        {guests.length === 0 ? (
          <p className="text-xs text-slate-400">עוד אף אחד לא הצטרף.</p>
        ) : (
          <div className="space-y-1">
            {guests.map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-800">{g.displayName || g.email}</div>
                  {g.displayName && g.email && <div className="truncate text-xs text-slate-500" dir="ltr">{g.email}</div>}
                </div>
                <button type="button" disabled={busy} onClick={() => removeGuest(g)} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50" aria-label="הסר אורח">
                  <UserX className="h-3.5 w-3.5" /> הסר
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </TripSheet>
  );
}
