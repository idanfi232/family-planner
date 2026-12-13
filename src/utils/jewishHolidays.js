// חגי ישראל בלו"ז: נטענים מ-Hebcal (REST פתוח, בלי מפתח) לפי שנה לועזית, נשמרים בזיכרון וב-localStorage,
// ומתמזגים בתצוגה בלבד. שום דבר לא נכתב ל-Firestore ולא נשלח לטלגרם.
import { useEffect, useMemo, useState } from 'react';

const CACHE_PREFIX = 'il_holidays_v1_';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// i=on: לוח ישראל (יום טוב אחד), lg=he-x-NoNikud: עברית בלי ניקוד, mod=on: ימי זיכרון ועצמאות
const apiUrl = (year) =>
  `https://www.hebcal.com/hebcal?v=1&cfg=json&year=${year}&i=on&lg=he-x-NoNikud&maj=on&min=on&mod=on&nx=off&ss=off&mf=off&c=off&s=off`;

// סיווג לפי השם האנגלי (title_orig), שהוא יציב: חג/מועד, ערב חג, חול המועד. כל השאר נזרק.
const EREV_RE = /^Erev (Purim|Pesach|Shavuot|Tish'a B'Av|Rosh Hashana|Yom Kippur|Sukkot)$/;
const CHOL_RE = /\(CH''M\)$|\(Hoshana Raba\)$/;
const MAIN_RE =
  /^(Rosh Hashana( \d+| II)?|Yom Kippur|Sukkot I|Shmini Atzeret|Pesach I|Pesach VII|Shavuot|Purim|Shushan Purim|Tu BiShvat|Lag BaOmer|Tish'a B'Av|Yom HaShoah|Yom HaZikaron|Yom HaAtzma'ut|Chanukah:.*)$/;

// kind: 'chag' (חג/מועד/יום לאומי) | 'erev' (ערב חג) | 'chol' (חול המועד)
export function normalizeHolidayItem(item) {
  const orig = item?.title_orig || '';
  const date = item?.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  let title = (item.title || '').trim();
  let kind = null;
  if (EREV_RE.test(orig)) kind = 'erev';
  else if (CHOL_RE.test(orig)) kind = 'chol';
  else if (MAIN_RE.test(orig)) kind = 'chag';
  if (!kind) return null;
  // בלי שנה עברית בשם ("ראש השנה תשפ״ז" -> "ראש השנה א׳"), ועם נקודה אמצעית בחנוכה
  if (/^Rosh Hashana \d+$/.test(orig)) title = 'ראש השנה א׳';
  if (orig.startsWith('Chanukah:')) title = title.replace(': ', ' · ');
  return { date, title, kind };
}

export function normalizeHolidays(items) {
  const map = {};
  (Array.isArray(items) ? items : []).forEach((item) => {
    const h = normalizeHolidayItem(item);
    if (!h) return;
    (map[h.date] ||= []).push(h);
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

// dateStrs: תאריכי YYYY-MM-DD שמוצגים עכשיו. מחזיר {holidaysByDate} (כל הסוגים; הסינון לפי הגדרות נעשה בהצגה)
export function useJewishHolidays(dateStrs, enabled = true) {
  const [byYear, setByYear] = useState({});
  const yearsKey = [...new Set(dateStrs.map((s) => s.slice(0, 4)))].sort().join(',');

  useEffect(() => {
    if (!enabled || !yearsKey) return undefined;
    let cancelled = false;
    yearsKey.split(',').forEach((y) => {
      loadHolidaysForYear(Number(y)).then((data) => {
        if (!cancelled && data) setByYear((prev) => (prev[y] === data ? prev : { ...prev, [y]: data }));
      });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, yearsKey]);

  const holidaysByDate = useMemo(() => {
    if (!enabled) return {};
    return Object.assign({}, ...Object.values(byYear));
  }, [enabled, byYear]);

  return { holidaysByDate };
}

// מסנן את חגי היום לפי הגדרות המשתמש
export function visibleHolidaysFor(holidaysByDate, dateStr, settings) {
  const list = holidaysByDate[dateStr];
  if (!list) return [];
  return list.filter(
    (h) => h.kind === 'chag' || (h.kind === 'erev' && settings.showHolidayEves) || (h.kind === 'chol' && settings.showCholHamoed)
  );
}
