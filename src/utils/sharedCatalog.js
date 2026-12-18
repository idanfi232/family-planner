import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { catalogIdForName, normalizeProductName } from './productCatalog';

// מאגר שמות משותף לכל המשפחות (אוסף ראשי shared_catalog): כל מוצר או פריט ציוד שמישהו הזין זמין בהשלמה לכולם.
// נשמר רק השם (בלי משפחה, טיול או כמות). אין עדכון ואין מחיקה: מחיקת פריט מהמסך לא מוחקת אותו מכאן.
// kind: 'product' (קניות) | 'equipment' (ציוד לטיול)
export const useSharedNames = (kind) => {
  const [docs, setDocs] = useState([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'shared_catalog'), where('kind', '==', kind)),
        (snap) => setDocs(snap.docs.map((d) => d.data())),
        (err) => console.warn('shared_catalog: אין גישה (ודאו שכללי Firestore פורסמו)', err.code)
      ),
    [kind]
  );
  return useMemo(() => docs.map((d) => d.name).filter(Boolean), [docs]);
};

// מוסיפים שם שעוד לא קיים. הכתיבה נכשלת בשקט אם השם כבר קיים (כללי האבטחה לא מרשים עדכון)
export const rememberSharedName = (kind, name, knownNames = []) => {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 60) return;
  const key = normalizeProductName(clean);
  if (knownNames.some((n) => normalizeProductName(n) === key)) return;
  const id = `${kind}_${catalogIdForName(clean)}`;
  setDoc(doc(db, 'shared_catalog', id), { id, kind, name: clean, created_at: Date.now() }).catch(() => {});
};
