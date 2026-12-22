// עזרים משותפים לפונקציות ה-AI של הטיולים (api/trip-planner.js, api/trip-builder.js).
// הקובץ מחוץ לתיקיית api, כדי שלא ייחשב לפונקציית שרת בפני עצמה.

const MODEL = process.env.GEMINI_DISCOVER_MODEL || 'gemini-3.5-flash-lite';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

export const CURRENCY_CODES = ['ILS', 'USD', 'EUR', 'GBP', 'CHF', 'CZK', 'HUF', 'PLN', 'RON', 'SEK', 'NOK', 'DKK'];
export const TRIP_TYPES = ['abroad', 'domestic_overnight', 'domestic_day'];

// בחירות מהירות מהלקוח (רק מזהים מוכרים נכנסים לבקשה)
export const INTEREST_TEXT = {
  shopping: 'קניות (רחובות ואזורי קניות)',
  mall: 'קניון',
  market: 'שוק מקומי',
  historical: 'אתר היסטורי',
  old_city: 'עיר עתיקה',
  beach: 'חוף ים',
  attraction: 'אטרקציה',
  luna_park: 'לונה פארק / פארק שעשועים',
  safari: 'ספארי או פארק חיות',
  rainy: 'מתאים ליום גשום (מקורה)',
  water_park: 'פארק מים',
  nature: 'טבע ונופים',
  museum: 'מוזיאון',
  free: 'משהו חינם או זול',
};

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const text = (value, max) => String(value ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, max);

export const parseInterests = (raw) =>
  (Array.isArray(raw) ? raw : []).filter((i) => typeof i === 'string' && Object.hasOwn(INTEREST_TEXT, i)).filter((i, n, arr) => arr.indexOf(i) === n).slice(0, 14);

// הרשאה: מחובר, המשפחה ברשימה המורשית, והמשתמש חבר בה (קריאת מסמך המשפחה עם הטוקן שלו; הכללים מתירים זאת רק לחברים)
export async function checkAccess(req, familyId) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || token.length > 4000) throw new HttpError(401, 'unauthorized');

  const allowed = String(process.env.AI_ALLOWED_FAMILY_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(familyId)) throw new HttpError(403, 'not_enabled');

  const project = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  if (!project) throw new HttpError(500, 'server_not_configured');
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents/families/${encodeURIComponent(familyId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (res.status === 401) throw new HttpError(401, 'unauthorized');
  if (!res.ok) throw new HttpError(403, 'not_member');
}

export const peopleText = ({ adults, childAges }) =>
  [adults ? `${adults} מבוגרים` : '', ...childAges.map((a) => `ילד/ה בגיל ${a}`)].filter(Boolean).join(', ');

export const parsePeople = (people) => {
  const childAges = (Array.isArray(people?.childAges) ? people.childAges : [])
    .map((n) => Math.round(Number(n)))
    .filter((n) => n >= 0 && n < 18)
    .slice(0, 12);
  const adults = Math.min(Math.max(Math.round(Number(people?.adults)) || 0, 0), 20);
  if (adults + childAges.length === 0) throw new HttpError(400, 'bad_people');
  return { adults, childAges };
};

// קריאה למודל עם סכמת JSON. מחזיר את האובייקט שהמודל החזיר
export async function askGemini(prompt, schema, { temperature = 0.7, timeoutMs = 25000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new HttpError(500, 'server_not_configured');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(GEMINI_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature },
      }),
    });
    if (res.status === 429) throw new HttpError(429, 'quota');
    if (!res.ok) throw new HttpError(502, 'model_failed');
    const json = await res.json();
    const out = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    try {
      return JSON.parse(out);
    } catch {
      throw new HttpError(502, 'bad_model_output');
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'model_failed');
  } finally {
    clearTimeout(timer);
  }
}

export const sendError = (res, err, label) => {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'server_error';
  if (status >= 500) console.error(`${label} failed:`, code); // בלי גוף הבקשה והטוקן
  res.status(status).json({ error: code });
};
