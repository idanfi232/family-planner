import { useState, useEffect, useMemo } from 'react';
import { collection, deleteDoc, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';

// מנוי לתת-אוסף של טיול (פעילויות, הוצאות, ציוד, קניות). מתעדכן בזמן אמת
export function useTripCollection(familyRef, tripId, name) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(familyRef, 'trips', tripId, name),
      (snap) => setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.error(`Error fetching ${name}:`, error)
    );
    return () => unsubscribe();
  }, [familyRef, tripId, name]);
  return items;
}

// טיולים ששותפו עם המשתמש מקישור שיתוף (של משפחות אחרות). כל טיול מקבל _familyId של המשפחה הבעלים.
// מצביע לטיול שנמחק או שהוסרנו ממנו (אין הרשאה) נמחק מהרשימה
export function useSharedTrips(uid) {
  const [pointers, setPointers] = useState(null); // null = עדיין נטען
  const [tripsById, setTripsById] = useState({});

  useEffect(() => {
    if (!uid) return undefined;
    const unsubscribe = onSnapshot(
      collection(db, 'users', uid, 'sharedTrips'),
      (snap) => setPointers(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => {
        console.error('Error fetching shared trips:', error);
        setPointers([]);
      }
    );
    return () => unsubscribe();
  }, [uid]);

  useEffect(() => {
    if (!uid || !pointers) return undefined;
    const drop = (tripId) =>
      setTripsById((prev) => {
        const next = { ...prev };
        delete next[tripId];
        return next;
      });
    const unsubs = pointers.map((p) =>
      onSnapshot(
        doc(db, 'families', p.familyId, 'trips', p.tripId),
        (snap) => {
          if (snap.exists()) setTripsById((prev) => ({ ...prev, [p.tripId]: { id: snap.id, ...snap.data(), _familyId: p.familyId } }));
          else {
            drop(p.tripId);
            deleteDoc(doc(db, 'users', uid, 'sharedTrips', p.tripId)).catch(() => {});
          }
        },
        (error) => {
          drop(p.tripId);
          if (error.code === 'permission-denied') deleteDoc(doc(db, 'users', uid, 'sharedTrips', p.tripId)).catch(() => {});
        }
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [uid, pointers]);

  return {
    trips: pointers ? pointers.map((p) => tripsById[p.tripId]).filter(Boolean) : [],
    loading: Boolean(uid) && pointers === null,
  };
}

// הוצאות אישיות: כל משפחה רואה רק את שלה, ולכן קוראים לפי משפחה (הכללים לא מאפשרים לקרוא את כל האוסף)
export function usePersonalExpenses(familyRef, tripId, familyIds) {
  const [byFamily, setByFamily] = useState({});
  const key = familyIds.join('|');

  useEffect(() => {
    const ids = key ? key.split('|') : [];
    const unsubs = ids.map((id) =>
      onSnapshot(
        query(collection(familyRef, 'trips', tripId, 'personalExpenses'), where('paidBy', '==', id)),
        (snap) => setByFamily((prev) => ({ ...prev, [id]: snap.docs.map((d) => ({ id: d.id, ...d.data() })) })),
        (error) => console.error('Error fetching personal expenses:', error)
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [familyRef, tripId, key]);

  return useMemo(
    () => (key ? key.split('|') : []).flatMap((id) => byFamily[id] || []),
    [byFamily, key]
  );
}
