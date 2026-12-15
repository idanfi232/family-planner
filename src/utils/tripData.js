import { useState, useEffect } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';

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
