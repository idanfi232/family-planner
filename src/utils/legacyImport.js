import { collection, doc, getDocs, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';

// האוספים של המערכת הישנה (ברמה העליונה של מסד הנתונים) שמועברים לתוך המשפחה
export const LEGACY_COLLECTIONS = [
  'templates',
  'events',
  'members',
  'todos',
  'pantry_items',
  'shopping_items',
  'product_catalog',
  'product_categories',
  'personal_assets',
];

// קורא את כל הנתונים הישנים (קריאה בלבד)
export async function readLegacyData() {
  const result = {};
  for (const name of LEGACY_COLLECTIONS) {
    const snap = await getDocs(collection(db, name));
    result[name] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  }
  return result;
}

export function countLegacy(data) {
  return Object.fromEntries(Object.entries(data).map(([name, docs]) => [name, docs.length]));
}

// מעתיק לתוך families/{familyId}/... עם אותם מזהים (העתקה בלבד, המקור לא נמחק)
export async function importLegacyData(familyRef, data) {
  const writes = [];
  for (const name of LEGACY_COLLECTIONS) {
    for (const item of data[name] || []) writes.push({ name, ...item });
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    writes.slice(i, i + 400).forEach(({ name, id, data: payload }) => {
      batch.set(doc(familyRef, name, id), payload);
    });
    await batch.commit();
  }
  return writes.length;
}

// קובץ גיבוי להורדה (JSON). תאריכי Firestore הופכים למחרוזות
export function downloadBackup(data) {
  const json = JSON.stringify(data, (_key, value) =>
    value && typeof value.toDate === 'function' ? value.toDate().toISOString() : value, 2);
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `family-planner-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
