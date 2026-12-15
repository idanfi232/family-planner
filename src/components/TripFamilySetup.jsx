import React, { useState } from 'react';
import { updateDoc, doc, arrayUnion } from 'firebase/firestore';
import { auth } from '../firebase';
import TripSheet, { Field, fieldClass } from './TripSheet';
import { getParties, isFamilyClaimed } from '../utils/trips';

// מסך ראשון לאורח שהצטרף לטיול: בוחרים את המשפחה שלו מתוך המשפחות שמנהל הטיול הגדיר ועוד לא נתפסו.
// אורח לא יכול ליצור משפחה חדשה. חובה להזין את מספר האנשים ולפחות משתתף אחד.
export default function TripFamilySetup({ trip, familyRef, onLeave }) {
  const free = getParties(trip).filter((f) => f.id !== trip.homeFamilyId && !isFamilyClaimed(trip, f.id));
  const [pickId, setPickId] = useState('');
  const [count, setCount] = useState('');
  const [people, setPeople] = useState('');
  const [busy, setBusy] = useState(false);

  const names = people.split(/[,\n]/).map((n) => n.trim()).filter(Boolean);
  const canSave = Boolean(pickId) && Number(count) > 0 && names.length > 0;

  const save = async () => {
    if (!canSave || busy) return;
    const uid = auth.currentUser.uid;
    setBusy(true);
    try {
      // קודם מסמך האורח (הכללים משתמשים בו כדי לדעת איזו משפחה שלי), ואז הטיול
      await updateDoc(doc(familyRef, 'trips', trip.id, 'guests', uid), { familyId: pickId });
      await updateDoc(doc(familyRef, 'trips', trip.id), {
        families: getParties(trip).map((f) =>
          f.id === pickId ? { ...f, memberCount: Number(count), uids: [...new Set([...(f.uids || []), uid])] } : { memberCount: '', uids: [], ...f }
        ),
        participants: [
          ...(trip.participants || []),
          ...names.map((n, i) => ({ id: `p_ext_${Date.now()}_${i}`, name: n, familyId: pickId })),
        ],
        claimedFamilyIds: arrayUnion(pickId),
      });
    } catch (err) {
      console.error('Error saving trip family:', err);
      alert('שגיאה בשמירת המשפחה.');
      setBusy(false);
    }
  };

  return (
    <TripSheet
      title="המשפחה שלכם בטיול"
      onClose={onLeave}
      footer={
        <>
          <button type="button" onClick={onLeave} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
            חזרה
          </button>
          {free.length > 0 && (
            <button
              type="button"
              disabled={!canSave || busy}
              onClick={save}
              className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
            >
              {busy ? 'שומר...' : 'המשך לטיול'}
            </button>
          )}
        </>
      }
    >
      <p className="text-xs text-slate-600">
        הוצאות והתחשבנות בטיול &quot;{trip.title}&quot; הן לפי משפחות. בחרו את המשפחה שלכם, ואחר כך הזינו כמה אנשים אתם ומי המשתתפים.
        כל משפחה רואה רק את ההוצאות האישיות שלה ואת ההוצאות המשותפות.
      </p>

      {free.length === 0 ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
          אין עכשיו משפחה פנויה בטיול. בקשו ממנהל הטיול להוסיף משפחה בשבילכם (עריכת הטיול), ואז פתחו את הקישור שוב.
        </p>
      ) : (
        <>
          <div className="space-y-1.5">
            <div className="text-sm font-semibold text-slate-700">איזו משפחה אתם?</div>
            {free.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPickId(f.id)}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-start text-sm font-bold ${pickId === f.id ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                <span>{f.name}</span>
              </button>
            ))}
          </div>
          <Field label="כמה אנשים במשפחה שמצטרפים לטיול?">
            <input type="number" inputMode="numeric" min="1" value={count} onChange={(e) => setCount(e.target.value)} className={fieldClass} />
          </Field>
          <Field label="שמות המשתתפים (חובה, מופרדים בפסיק)">
            <input value={people} onChange={(e) => setPeople(e.target.value)} placeholder="דנה, יואב, נועה" className={fieldClass} />
          </Field>
        </>
      )}
    </TripSheet>
  );
}
