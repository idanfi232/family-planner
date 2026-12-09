import React, { useEffect, useState } from 'react';
import { getDoc } from 'firebase/firestore';
import { Copy, Check } from 'lucide-react';

// שם המשפחה וקוד ההזמנה (מוצג בהגדרות)
export default function FamilyInfo({ familyRef, onLeave }) {
  const [family, setFamily] = useState(null);
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    getDoc(familyRef)
      .then((snap) => {
        if (!cancelled && snap.exists()) setFamily(snap.data());
      })
      .catch((err) => console.error('Failed to load family:', err));
    return () => {
      cancelled = true;
    };
  }, [familyRef]);

  if (!family) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(family.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // הדפדפן חסם העתקה: הקוד מוצג על המסך וניתן להעתיק ידנית
    }
  };

  const handleLeave = async () => {
    if (!window.confirm('לעזוב את המשפחה? תאבד גישה לנתוניה עד שתצטרף שוב עם קוד הזמנה.')) return;
    setLeaving(true);
    setError('');
    try {
      await onLeave();
    } catch (err) {
      console.error('Leave family failed:', err);
      setError(
        err?.message === 'OWNER_HAS_MEMBERS'
          ? 'בעל המשפחה לא יכול לעזוב כל עוד יש בה חברים נוספים. הסר אותם קודם.'
          : 'העזיבה נכשלה. נסה שוב.'
      );
      setLeaving(false);
    }
  };

  return (
    <div className="mb-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5">
      <div className="text-sm font-bold text-slate-800">משפחת {family.name}</div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="text-[11px] text-slate-600">קוד הזמנה לבני משפחה נוספים:</div>
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-blue-700 hover:bg-blue-100"
          dir="ltr"
        >
          {family.inviteCode}
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
      {error && <div className="mt-2 text-[11px] font-bold text-rose-700">{error}</div>}
      <button
        type="button"
        disabled={leaving}
        onClick={handleLeave}
        className="mt-2 text-[11px] font-semibold text-slate-500 underline hover:text-rose-700 disabled:opacity-60"
      >
        {leaving ? 'עוזב...' : 'עזוב את המשפחה (כדי להצטרף לאחרת)'}
      </button>
    </div>
  );
}
