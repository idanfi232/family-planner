// חגי ישראל בלו"ז: נטענים מ-Hebcal (REST פתוח, בלי מפתח) לפי שנה לועזית, נשמרים בזיכרון וב-localStorage,
// ומתמזגים בתצוגה בלבד. שום דבר לא נכתב ל-Firestore ולא נשלח לטלגרם.
// כל מה ש-Hebcal מחזיר נשמר, והמשתמש בוחר בהגדרות אילו חגים להציג (לפי "קבוצת חג", למשל פסח עם חול המועד וערב).
import { useEffect, useMemo, useState } from 'react';

const CACHE_PREFIX = 'il_holidays_v5_';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// i=on: לוח ישראל (יום טוב אחד), lg=he-x-NoNikud: עברית בלי ניקוד, mod=on: ימי זיכרון ועצמאות
const apiUrl = (year) =>
  `https://www.hebcal.com/hebcal?v=1&cfg=json&year=${year}&i=on&lg=he-x-NoNikud&maj=on&min=on&mod=on&nx=off&ss=off&mf=off&c=off&s=off`;

const CHOL_RE = /\(CH''M\)$|\(Hoshana Raba\)$/;

// קבוצת החג לפי השם האנגלי היציב: בלי "Erev", בלי מספר/ספרה רומית, בלי סוגריים ובלי ": נרות"
const groupKey = (orig) =>
  orig
    .replace(/^Erev /, '')
    .replace(/:.*$/, '')
    .replace(/\s*\(.*\)$/, '')
    .replace(/\s+(\d+|[IVX]+)$/, '')
    .trim();

// אותו דבר בעברית, לתצוגה ברשימה
const groupLabel = (title) =>
  title
    .replace(/^ערב /, '')
    .replace(/\s*\(.*\)$/, '')
    .replace(/:.*$/, '')
    .replace(/\s+(?:[א-ת]׳|תש\S*)$/, '')
    .trim();

// ברירת המחדל: החגים העיקריים. כל השאר (יום הרצל, סליחות, ט״ו באב...) זמינים ברשימה אבל כבויים עד שבוחרים.
export const DEFAULT_HOLIDAY_GROUPS = [
  'Rosh Hashana',
  'Yom Kippur',
  'Sukkot',
  'Shmini Atzeret',
  'Chanukah',
  'Tu BiShvat',
  'Purim',
  'Shushan Purim',
  'Pesach',
  'Yom HaShoah',
  'Yom HaZikaron',
  "Yom HaAtzma'ut",
  'Lag BaOmer',
  'Shavuot',
  "Tish'a B'Av",
];

// kind: 'chag' (יום החג/המועד/היום עצמו) | 'erev' (ערב חג) | 'chol' (חול המועד)
export function normalizeHolidayItem(item) {
  const orig = item?.title_orig || '';
  const date = item?.date;
  if (!orig || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  let title = (item.title || '').trim();
  if (!title) return null;
  let kind = 'chag';
  if (/^Erev /.test(orig)) kind = 'erev';
  else if (CHOL_RE.test(orig)) kind = 'chol';
  // היום שלפני שביעי של פסח הוא ערב חג (Hebcal מציג אותו כחול המועד ו׳)
  if (/^Pesach VI \(CH''M\)$/.test(orig)) {
    kind = 'erev';
    title = 'ערב שביעי של פסח';
  }
  // הושענא רבה הוא ערב שמיני עצרת
  if (/^Sukkot VII \(Hoshana Raba\)$/.test(orig)) {
    kind = 'erev';
    title = 'הושענא רבה (ערב שמיני עצרת)';
  }
  // בלי שנה עברית בשם ("ראש השנה תשפ״ז" -> "ראש השנה א׳"), ועם נקודה אמצעית בחנוכה
  if (/^Rosh Hashana \d+$/.test(orig)) title = 'ראש השנה א׳';
  if (orig.startsWith('Chanukah:')) title = title.replace(': ', ' · ');
  return { date, title, kind, group: groupKey(orig), label: groupLabel(item.title || title) };
}

// הזזת תאריך YYYY-MM-DD בימים (חישוב ב-UTC כדי שלא יזוז יום באזור הזמן)
const shiftDate = (dateStr, days) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export function normalizeHolidays(items) {
  const map = {};
  const add = (h) => (map[h.date] ||= []).push(h);
  (Array.isArray(items) ? items : []).forEach((item) => {
    const h = normalizeHolidayItem(item);
    if (!h) return;
    add(h);
    // יום ש-Hebcal לא מחזיר ומחושב מהתאריכים שלו: מימונה (היום שאחרי שביעי של פסח)
    if (item.title_orig === 'Pesach VII') {
      add({ date: shiftDate(h.date, 1), title: 'מימונה', kind: 'chag', group: 'Mimouna', label: 'מימונה' });
    }
  });
  return map;
}

const memory = new Map();
const inflight = new Map();

function readCache(year) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + year);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - parsed.ts > CACHE_TTL_MS || typeof parsed.data !== 'object') return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache(year, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + year, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // אחסון חסום: ההמשך מהזיכרון בלבד
  }
}

// מחזיר מפה {תאריך: [חגים]} לשנה, או null אם הטעינה נכשלה (כשל לא נשמר, כדי לנסות שוב)
export function loadHolidaysForYear(year) {
  if (memory.has(year)) return Promise.resolve(memory.get(year));
  const cached = readCache(year);
  if (cached) {
    memory.set(year, cached);
    return Promise.resolve(cached);
  }
  if (inflight.has(year)) return inflight.get(year);
  const request = fetch(apiUrl(year))
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((json) => {
      const data = normalizeHolidays(json.items);
      memory.set(year, data);
      writeCache(year, data);
      return data;
    })
    .catch(() => null)
    .finally(() => inflight.delete(year));
  inflight.set(year, request);
  return request;
}

// סדר הרשימה: לפי שנה עברית בערך (מתחילים בספטמבר), לפי התאריך הראשון של כל קבוצה
const yearOrder = (date) => ((Number(date.slice(5, 7)) + 3) % 12) * 100 + Number(date.slice(8, 10));

// dateStrs: תאריכי YYYY-MM-DD שמוצגים עכשיו (קובעים אילו שנים נטענות).
// מחזיר את כל החגים לפי תאריך, ואת קטלוג הקבוצות [{key,label}] לבחירה בהגדרות.
// ה-hook טוען גם כשהתצוגה כבויה אם needCatalog, כדי שהרשימה בהגדרות תתמלא.
export function useJewishHolidays(dateStrs, enabled = true, needCatalog = false) {
  const [byYear, setByYear] = useState({});
  const yearsKey = [...new Set(dateStrs.map((s) => s.slice(0, 4)))].sort().join(',');
  const active = enabled || needCatalog;

  useEffect(() => {
    if (!active || !yearsKey) return undefined;
    let cancelled = false;
    yearsKey.split(',').forEach((y) => {
      loadHolidaysForYear(Number(y)).then((data) => {
        if (!cancelled && data) setByYear((prev) => (prev[y] === data ? prev : { ...prev, [y]: data }));
      });
    });
    return () => {
      cancelled = true;
    };
  }, [active, yearsKey]);

  const holidaysByDate = useMemo(() => {
    if (!enabled) return {};
    return Object.assign({}, ...Object.values(byYear));
  }, [enabled, byYear]);

  const catalog = useMemo(() => {
    const groups = new Map();
    Object.values(byYear).forEach((yearMap) => {
      Object.values(yearMap).forEach((list) =>
        list.forEach((h) => {
          const order = yearOrder(h.date);
          const existing = groups.get(h.group);
          // התווית נלקחת מיום החג עצמו (לא מ"ערב"), והסדר מהתאריך המוקדם בשנה העברית
          if (!existing) groups.set(h.group, { key: h.group, label: h.label, order });
          else if (order < existing.order) existing.order = order;
        })
      );
    });
    return [...groups.values()].sort((a, b) => a.order - b.order);
  }, [byYear]);

  return { holidaysByDate, catalog };
}

// האם קבוצה מוצגת: לפי הבחירה של המשתמש (מערך), ואם עוד לא בחר, לפי ברירת המחדל
export const isHolidayGroupSelected = (settings, key) =>
  Array.isArray(settings.holidayGroups) ? settings.holidayGroups.includes(key) : DEFAULT_HOLIDAY_GROUPS.includes(key);

// מסנן את חגי היום לפי ההגדרות: הקבוצה שנבחרה, ובנוסף מתגי "ערבי חג" ו"חול המועד"
export function visibleHolidaysFor(holidaysByDate, dateStr, settings) {
  const list = holidaysByDate[dateStr];
  if (!list) return [];
  return list.filter(
    (h) =>
      isHolidayGroupSelected(settings, h.group) &&
      (h.kind === 'chag' || (h.kind === 'erev' && settings.showHolidayEves) || (h.kind === 'chol' && settings.showCholHamoed))
  );
}
