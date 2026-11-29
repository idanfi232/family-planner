import { FAMILY_ASSIGNEE } from './assignees';

// מחלקות Tailwind מלאות (חייבות להופיע כמחרוזות שלמות כדי ש-Tailwind יזהה אותן)
const PALETTE = [
  { dot: 'bg-rose-500', chip: 'bg-rose-50 text-rose-700' },
  { dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700' },
  { dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700' },
  { dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700' },
  { dot: 'bg-violet-500', chip: 'bg-violet-50 text-violet-700' },
  { dot: 'bg-teal-500', chip: 'bg-teal-50 text-teal-700' },
  { dot: 'bg-orange-500', chip: 'bg-orange-50 text-orange-700' },
  { dot: 'bg-fuchsia-500', chip: 'bg-fuchsia-50 text-fuchsia-700' },
];

const FAMILY_COLOR = { dot: 'bg-slate-500', chip: 'bg-slate-100 text-slate-700' };

const hashName = (name) => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
};

/**
 * צבע קבוע לכל בן משפחה. הצבע נקבע לפי סדר ההוספה של בני המשפחה (לפי ה-id שלהם),
 * כך שהוא נשאר יציב גם כשמוסיפים או מסירים אחרים. שמות שאינם ברשימה (למשל "אחר") מקבלים צבע לפי השם.
 */
export const getPersonColor = (name, members = []) => {
  if (name === FAMILY_ASSIGNEE) return FAMILY_COLOR;

  const ordered = [...members].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const index = ordered.findIndex((m) => m.name === name);
  if (index >= 0) return PALETTE[index % PALETTE.length];

  return PALETTE[hashName(String(name)) % PALETTE.length];
};
