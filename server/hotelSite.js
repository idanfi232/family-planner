// בדיקת אתר המלון שה-AI הציע: הכתובת נשמרת רק אם הדף נטען ומזכיר את שם המלון.
// הכתובת מגיעה ממודל, ולכן ניגשים רק ל-https ציבורי (לא כתובות IP או רשת פנימית), גם אחרי הפניות.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const AGGREGATORS = /(^|\.)(booking|expedia|tripadvisor|agoda|hotels|trivago|kayak|airbnb|facebook|instagram|google|wikipedia)\./i;
const GENERIC = new Set(['hotel', 'hotels', 'resort', 'spa', 'the', 'and', 'suites', 'apartments', 'inn', 'מלון', 'ריזורט', 'ספא']);
const MAX_BYTES = 600000;

const isPrivate = (ip) =>
  /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) ||
  /^(::|fc|fd|fe80)/i.test(ip);

export const parsePublicUrl = (value) => {
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    if (!host.includes('.') || isIP(host) || host.startsWith('[') || /\.(local|internal|localhost)$/i.test(host)) return null;
    return url;
  } catch {
    return null;
  }
};

async function readLimited(res) {
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(chunks).toString('utf8');
}

const pageText = (html) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ');

const words = (name) =>
  String(name || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !GENERIC.has(w));

// מספיק שרוב המילים המזהות של אחד השמות מופיעות בדף או בשם הדומיין
export const mentionsHotel = (haystack, names) =>
  names.some((name) => {
    const list = words(name);
    return list.length > 0 && list.filter((w) => haystack.includes(w)).length >= Math.ceil(list.length * 0.6);
  });

// הקטעים בדף שמסביב לאזכור של צ'ק-אין / צ'ק-אאוט
export const checkTimeSnippets = (content) => {
  const out = [];
  const re = /check[\s-]?(in|out)|צ.?ק[\s-]?(אין|אאוט)/gi;
  let match;
  let last = 0;
  while (out.length < 6 && (match = re.exec(content))) {
    if (match.index < last) continue;
    last = match.index + 160;
    const snippet = content.slice(Math.max(0, match.index - 80), last);
    if (/\d/.test(snippet)) out.push(snippet);
  }
  return out;
};

// מחזיר { url, text } לדף שאומת, או null
export async function fetchOfficialSite(value, names, timeoutMs = 6000) {
  let url = parsePublicUrl(value);
  const signal = AbortSignal.timeout(timeoutMs);
  const cookies = new Map(); // חלק מהאתרים מפנים לעצמם עד שמקבלים עוגייה; נשלחות רק לאותו שרת
  try {
    for (let hop = 0; url && hop < 4; hop += 1) {
      if (AGGREGATORS.test(url.hostname)) return null;
      const addresses = await lookup(url.hostname, { all: true });
      if (addresses.some((a) => isPrivate(a.address))) return null;
      const headers = { 'user-agent': 'Mozilla/5.0 (compatible; TripPlanner/1.0)', accept: 'text/html' };
      if (cookies.has(url.hostname)) headers.cookie = cookies.get(url.hostname);
      const res = await fetch(url, { redirect: 'manual', signal, headers });
      const set = res.headers.getSetCookie().map((c) => c.split(';')[0]);
      if (set.length) cookies.set(url.hostname, set.join('; '));
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location');
        url = next ? parsePublicUrl(new URL(next, url).href) : null;
        continue;
      }
      if (!res.ok || !String(res.headers.get('content-type')).includes('html')) return null;
      const html = await readLimited(res);
      const content = pageText(html);
      if (!mentionsHotel(`${url.hostname} ${html}`.toLowerCase(), names)) return null;
      return { url: url.href, text: content };
    }
  } catch {
    return null;
  }
  return null;
}
