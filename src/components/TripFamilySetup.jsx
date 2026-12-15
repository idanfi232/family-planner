import React, { useState } from 'react';
import { updateDoc, doc } from 'firebase/firestore';
import { auth } from '../firebase';
import TripSheet, { Field, fieldClass } from './TripSheet';
import { getParties } from '../utils/trips';

// מסך ראשון לאורח שהצטרף לטיול: מגדירים את המשפחה שלו (או מצטרפים למשפחה שכבר הוגדרה) ומספר האנשים בה.
// ההוצאות בטיול הן תמיד לפי משפחות, ולכן אי אפשר להמשיך לפני כן.
export default function TripFamilySetup({ trip, familyRef, onLeave }) {
  const families = getParties(trip);
  const [mode, setMode] = useState(families.length ? 'pick' : 'new');
  const [pickId, setPickId] = useState('');
  const [name, setName] = useState('');
  const [count, setCount] = useState('');
  const [people, setPeople] = useState('');
  const [busy, setBusy] = useState(false);

  const canSave = mode === 'new' ? name.trim() && Number(count) > 0 : Boolean(pickId);

  const save = async () => {
    if (!canSave || busy) return;
    const uid = auth.currentUser.uid;
    setBusy(true);
    try {
      let nextFamilies;
      let familyId;
      const base = families.map((f) => ({ memberCount: '', uids: [], ...f }));
      if (mode === 'new') {
        familyId = `fam_${Date.now()}`;
        nextFamilies = [...base, { id: familyId, name: name.trim(), memberCount: Number(count), uids: [uid] }];
      } else {
        familyId = pickId;
        nextFamilies = base.map((f) => (f.id === pickId ? { ...f, uids: [...new Set([...(f.uids || []), uid])] } : f));
      }
      const names = mode === 'new' ? people.split(/[,\n]/).map((n) => n.trim()).filter(Boolean) : [];
      const patch = { families: nextFamilies, homeFamilyId: trip.homeFamilyId || base[0]?.id || familyId };
      if (names.length) {
        patch.participants = [
          ...(trip.participants || []),
          ...names.map((n, i) => ({ id: `p_ext_${Date.now()}_${i}`, name: n, familyId })),
        ];
      }
      await updateDoc(doc(familyRef, 'trips', trip.id), patch);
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
          <button
            type="button"
            disabled={!canSave || busy}
            onClick={save}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            {busy ? 'שומר...' : 'המשך לטיול'}
          </button>
        </>
      }
    >
      <p className="text-xs text-slate-600">
        הוצאות והתחשבנות בטיול &quot;{trip.title}&quot; הן לפי משפחות. הגדירו את המשפחה שלכם כדי להמשיך, ואחר כך אפשר להוסיף את המשתתפים.
      </p>

      {families.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => setMode('pick')} className={`rounded-xl border px-2 py-2 text-sm font-bold ${mode === 'pick' ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600'}`}>
            משפחה שכבר הוגדרה
          </button>
          <button type="button" onClick={() => setMode('new')} className={`rounded-xl border px-2 py-2 text-sm font-bold ${mode === 'new' ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600'}`}>
            משפחה חדשה
          </button>
        </div>
      )}

      {mode === 'pick' ? (
        <div className="space-y-1.5">
          {families.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setPickId(f.id)}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-start text-sm font-bold ${pickId === f.id ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              <span>{f.name}</span>
              {Number(f.memberCount) > 0 && <span className="text-xs font-semibold text-slate-500">{f.memberCount} אנשים</span>}
            </button>
          ))}
        </div>
      ) : (
        <>
          <Field label="שם המשפחה">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: משפחת לוי" className={fieldClass} autoFocus />
          </Field>
          <Field label="כמה אנשים במשפחה (מצטרפים לטיול)?">
            <input type="number" inputMode="numeric" min="1" value={count} onChange={(e) => setCount(e.target.value)} className={fieldClass} />
          </Field>
          <Field label="שמות המשתתפים (אופציונלי, מופרדים בפסיק)">
            <input value={people} onChange={(e) => setPeople(e.target.value)} placeholder="דנה, יואב, נועה" className={fieldClass} />
          </Field>
        </>
      )}
    </TripSheet>
  );
}
