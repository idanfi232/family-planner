import React, { useState } from 'react';
import { readLegacyData, countLegacy, importLegacyData, downloadBackup } from '../utils/legacyImport';

const LABELS = {
  templates: 'תבניות שגרה',
  events: 'אירועים',
  members: 'בני משפחה',
  todos: 'משימות',
  pantry_items: 'פריטי מלאי',
  shopping_items: 'פריטי קניות',
  product_catalog: 'קטלוג מוצרים',
  product_categories: 'קטגוריות',
  personal_assets: 'פיננסי',
};

// כלי חד-פעמי: גיבוי והעברת הנתונים הישנים לתוך המשפחה (מוצג רק כשמופעל VITE_ENABLE_LEGACY_IMPORT=1)
export default function LegacyImport({ familyRef }) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setStatus('');
    try {
      await fn();
    } catch (err) {
      console.error('Legacy import failed:', err);
      setStatus(`נכשל: ${err?.code || err?.message || 'שגיאה'}`);
    } finally {
      setBusy(false);
    }
  };

  const load = () =>
    run(async () => {
      const legacy = await readLegacyData();
      setData(legacy);
      downloadBackup(legacy);
      setStatus('נקראו הנתונים הישנים והורד קובץ גיבוי. בדוק את הכמויות ואז ייבא.');
    });

  const importAll = () =>
    run(async () => {
      if (!window.confirm('להעתיק את כל הנתונים הישנים לתוך המשפחה הזו? פעולה חד-פעמית (הנתונים הישנים לא נמחקים).')) return;
      const total = await importLegacyData(familyRef, data);
      setStatus(`הועתקו ${total} מסמכים. ודא שהכול נראה תקין בכל הלשוניות.`);
    });

  return (
    <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-slate-700">
      <div className="text-sm font-bold text-slate-800">העברת הנתונים הקיימים למשפחה</div>
      <div className="mt-1">שלב 1: קריאה והורדת גיבוי. שלב 2: ייבוא לתוך המשפחה.</div>
      {data && (
        <ul className="mt-1.5 grid grid-cols-2 gap-x-3">
          {Object.entries(countLegacy(data)).map(([name, n]) => (
            <li key={name}>
              {LABELS[name]}: <b>{n}</b>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={load}
          className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
        >
          1. קרא והורד גיבוי
        </button>
        <button
          type="button"
          disabled={busy || !data}
          onClick={importAll}
          className="rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700 disabled:opacity-50"
        >
          2. ייבא למשפחה
        </button>
      </div>
      {status && <div className="mt-2 font-bold">{status}</div>}
    </div>
  );
}
