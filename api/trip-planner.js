// פונקציית שרת (Vercel): רעיונות לאטרקציות בטיול (Gemini, בלי חיפוש ברשת).
// המפתח GEMINI_API_KEY נשאר רק כאן. הגישה מותנית בהתחברות, בחברות במשפחה וברשימת משפחות מורשות (AI_ALLOWED_FAMILY_IDS).
// כל התוצאות הן הערכות של המודל (לא נבדקו ברשת), ולכן הלקוח מסמן אותן כך.

const MODEL = process.env.GEMINI_DISCOVER_MODEL || 'gemini-3.5-flash-lite';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

export const config = { maxDuration: 30 };

const CATEGORIES = ['nature', 'museum', 'adventure', 'city', 'food', 'indoor', 'shopping', 'beach', 'history', 'amusement'];
const CURRENCY_CODES = ['ILS', 'USD', 'EUR', 'GBP', 'CHF', 'CZK', 'HUF', 'PLN', 'RON', 'SEK', 'NOK', 'DKK'];
const SEARCH_TYPES = ['around_stay', 'along_route'];
const STOP_TYPES = ['any', 'short_break', 'half_day', 'food_picnic'];
const TRIP_TYPES = ['abroad', 'domestic_overnight', 'domestic_day'];
const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

// בחירות מהירות מהלקוח (רק מזהים מוכרים נכנסים לבקשה)
const INTEREST_TEXT = {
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

const STOP_TYPE_TEXT = {
  any: 'כל סוג עצירה',
  short_break: 'עצירה קצרה (עד כשעה וחצי)',
  half_day: 'חצי יום',
  food_picnic: 'אוכל או פיקניק',
};

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const text = (value, max) => String(value ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, max);

const place = (value) => ({ name: text(value?.name, 120), place: text(value?.place, 120) });

// בדיקת קלט: מגבילים סוגים ואורכים, כדי שהבקשה לא תהפוך לדרך לשאול את המודל כל דבר
function parseRequest(body) {
  const b = body && typeof body === 'object' ? body : {};
  const familyId = text(b.familyId, 80);
  if (!/^[\w-]{1,80}$/.test(familyId)) throw new HttpError(400, 'bad_family');
  if (b.mode !== 'discover') throw new HttpError(400, 'bad_mode');

  const c = b.context && typeof b.context === 'object' ? b.context : {};
  const date = text(c.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'bad_date');
  const [y, m, d] = date.split('-').map(Number);

  const childAges = (Array.isArray(c.people?.childAges) ? c.people.childAges : [])
    .map((n) => Math.round(Number(n)))
    .filter((n) => n >= 0 && n < 18)
    .slice(0, 12);
  const adults = Math.min(Math.max(Math.round(Number(c.people?.adults)) || 0, 0), 20);
  if (adults + childAges.length === 0) throw new HttpError(400, 'bad_people');

  const list = (arr, n, len) => (Array.isArray(arr) ? arr.slice(0, n).map((x) => text(x, len)).filter(Boolean) : []);

  return {
    familyId,
    searchType: SEARCH_TYPES.includes(b.searchType) ? b.searchType : 'around_stay',
    stopType: STOP_TYPES.includes(b.stopType) ? b.stopType : 'any',
    userPrompt: text(b.userPrompt, 300),
    interests: (Array.isArray(b.interests) ? b.interests : []).filter((i) => Object.hasOwn(INTEREST_TEXT, i)).filter((i, n, arr) => arr.indexOf(i) === n).slice(0, 13),
    kidsFriendly: b.kidsFriendly === true,
    maxMinutes: Number.isFinite(Number(b.maxMinutes)) && Number(b.maxMinutes) >= 5 && Number(b.maxMinutes) <= 180 ? Math.round(Number(b.maxMinutes)) : null,
    context: {
      tripType: TRIP_TYPES.includes(c.tripType) ? c.tripType : 'abroad',
      date,
      weekday: WEEKDAYS[new Date(y, m - 1, d).getDay()],
      month: MONTHS[m - 1] || '',
      origin: place(c.origin),
      destination: place(c.destination),
      hotel: c.hotel && typeof c.hotel === 'object' && text(c.hotel.address, 200) ? { name: text(c.hotel.name, 120), address: text(c.hotel.address, 200) } : null,
      adults,
      childAges,
      existingActivities: list(c.existingActivities, 15, 80),
      exclude: list(c.exclude, 30, 80),
    },
  };
}

// הרשאה: מחובר, המשפחה ברשימה המורשית, והמשתמש חבר בה (קריאת מסמך המשפחה עם הטוקן שלו; הכללים מתירים זאת רק לחברים)
async function checkAccess(req, familyId) {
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

const peopleText = ({ adults, childAges }) =>
  [adults ? `${adults} מבוגרים` : '', ...childAges.map((a) => `ילד/ה בגיל ${a}`)].filter(Boolean).join(', ');

function buildPrompt(r) {
  const { context: c } = r;
  const route = r.searchType === 'along_route';
  const lines = [
    `תכנן רעיונות לפעילויות לטיול משפחתי. סוג הטיול: ${c.tripType === 'abroad' ? 'חו"ל' : c.tripType === 'domestic_day' ? 'יום טיול בארץ' : 'בארץ עם לינה'}.`,
    `התאריך: יום ${c.weekday}, ${c.date} (חודש ${c.month}).`,
    'התחשב בעונת השנה ובמזג האוויר האופייני באזור הזה בחודש הזה: אל תציע פעילויות שאינן מתאימות לעונה (למשל חוף או פארק מים בחורף קר, או סקי ללא שלג), העדף פעילויות עונתיות מתאימות, והתחשב בימים ארוכים או קצרים, בחום או בקור, באירועים עונתיים ובמקומות שסגורים בעונה הזו.',
    `המשתתפים: ${peopleText(c)}.`,
  ];
  if (route) {
    lines.push(
      `זה יום נסיעה. הנסיעה היא מ-${c.origin.place || c.origin.name || 'נקודת המוצא'} אל ${c.destination.place || c.destination.name || 'היעד'}.`,
      `הצע עצירות לאורך הדרך או קרוב אליה, מסוג: ${STOP_TYPE_TEXT[r.stopType]}.`,
      'לכל עצירה כתוב היכן היא ממוקמת ביחס לנסיעה (positionHint) וכמה דקות סטייה מהדרך היא דורשת (detourMinutes). אלה הערכות גסות.'
    );
    if (r.maxMinutes) lines.push(`מגבלת סטייה: כל עצירה חייבת לדרוש סטייה של עד ${r.maxMinutes} דקות מהדרך. אל תחרוג מכך.`);
  } else {
    const area = c.destination.place || c.destination.name || 'המקום';
    // נקודת המוצא למרחק: המלון (לפי הכתובת) אם יש, אחרת האזור
    const from = c.hotel ? `המלון (${c.hotel.address})` : area;
    lines.push(`הצע פעילויות באזור ${area}.`);
    lines.push(
      r.maxMinutes
        ? `מגבלת מרחק: כל הצעה חייבת להיות במרחק נסיעה של עד ${r.maxMinutes} דקות מ${from}. אל תחרוג מכך.`
        : `העדף מקומות קרובים ל${from}.`,
      `לכל הצעה ציין distanceMinutes (זמן נסיעה משוער ברכב) ו-distanceKm (מרחק משוער בק"מ) מ${from}. אלה הערכות, אל תדייק יותר מדי.`
    );
  }
  if (c.existingActivities.length) lines.push(`כבר מתוכנן באותו יום (אל תציע דברים דומים): ${c.existingActivities.join('; ')}.`);
  if (c.exclude.length) lines.push(`כבר הוצעו (אל תחזור עליהם): ${c.exclude.join('; ')}.`);
  if (r.interests.length) {
    lines.push(
      `סוגי הפעילות שהמשתמש בחר: ${r.interests.map((i) => INTEREST_TEXT[i]).join(', ')}.`,
      r.interests.length > 1 ? 'פזר את ההצעות בין הסוגים שנבחרו, ולפחות הצעה אחת מכל סוג אם יש מקום מתאים.' : 'כל ההצעות צריכות להיות מהסוג שנבחר.'
    );
  }
  if (r.kidsFriendly) {
    lines.push(c.childAges.length ? 'חובה: כל ההצעות צריכות להתאים לילדים בגילאים שצוינו (בטיחות, משך, עניין).' : 'חובה: כל ההצעות צריכות להתאים לילדים.');
  } else if (c.childAges.length) {
    lines.push('יש ילדים בקבוצה, אבל לא חובה שכל הצעה תהיה ייעודית לילדים; ודא שאין בהן דבר שאינו מתאים להם.');
  }
  if (r.userPrompt) lines.push(`בקשת המשתמש (חשוב לה לקבל עדיפות): ${r.userPrompt}`);
  lines.push(
    'החזר 4 עד 6 הצעות מגוונות, מתאימות להרכב המשתתפים, לתאריך ולמיקום שצוינו, ולכל הבחירות והבקשות שלמעלה.',
    'כללים: כל הטקסט בעברית. שם ההצעה בעברית ואחריו השם המקומי המקורי בסוגריים. התיאור 1 עד 2 משפטים קצרים.',
    'estimate הוא מחיר כניסה כולל לכל המשתתפים שצוינו, במטבע המקומי. אם הכניסה חינמית: 0. אם אינך יודע: null. אל תנחש במדויק.',
    'אם מקום ידוע כסגור או לא פעיל בעונה הזו, אל תציע אותו.',
    'openingHours רק אם ידוע לך בביטחון מה השעות הרגילות; אחרת מחרוזת ריקה. אל תמציא מקומות שאינך בטוח שקיימים.'
  );
  return lines.join('\n');
}

const nullableNumber = { type: 'NUMBER', nullable: true };

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    suggestions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          description: { type: 'STRING' },
          category: { type: 'STRING', enum: CATEGORIES },
          duration: { type: 'STRING' },
          openingHours: { type: 'STRING' },
          estimateAmount: nullableNumber,
          estimateCurrency: { type: 'STRING', enum: CURRENCY_CODES },
          detourMinutes: nullableNumber,
          distanceMinutes: nullableNumber,
          distanceKm: nullableNumber,
          positionHint: { type: 'STRING' },
        },
        required: ['name', 'description', 'category', 'duration'],
      },
    },
  },
  required: ['suggestions'],
};

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v) * 100) / 100);

// ניקוי התשובה: רק שדות מוכרים, סוגים תקינים ואורכים סבירים
function cleanSuggestions(raw, searchType) {
  const list = Array.isArray(raw?.suggestions) ? raw.suggestions : [];
  return list
    .slice(0, 8)
    .map((s, i) => {
      const name = text(s?.name, 140);
      if (!name) return null;
      const amount = num(s.estimateAmount);
      const currency = CURRENCY_CODES.includes(s.estimateCurrency) ? s.estimateCurrency : '';
      const route = searchType === 'along_route';
      return {
        id: `s${i + 1}`,
        name,
        description: text(s.description, 400),
        category: CATEGORIES.includes(s.category) ? s.category : 'city',
        duration: text(s.duration, 40),
        openingHours: text(s.openingHours, 80),
        estimate: amount !== null && currency ? { amount, currency } : null,
        detourMinutes: route ? num(s.detourMinutes) : null,
        distanceMinutes: route ? null : num(s.distanceMinutes),
        distanceKm: route ? null : num(s.distanceKm),
        positionHint: route ? text(s.positionHint, 120) : '',
      };
    })
    .filter(Boolean);
}

async function askGemini(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new HttpError(500, 'server_not_configured');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(GEMINI_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.7 },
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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  try {
    const request = parseRequest(req.body);
    await checkAccess(req, request.familyId);
    const raw = await askGemini(buildPrompt(request));
    const suggestions = cleanSuggestions(raw, request.searchType);
    if (suggestions.length === 0) throw new HttpError(502, 'no_suggestions');
    res.status(200).json({ suggestions });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const code = err instanceof HttpError ? err.code : 'server_error';
    if (status >= 500) console.error('trip-planner failed:', code); // בלי גוף הבקשה והטוקן
    res.status(status).json({ error: code });
  }
}
