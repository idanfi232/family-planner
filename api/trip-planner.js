// פונקציית שרת (Vercel): רעיונות לאטרקציות בטיול (Gemini, בלי חיפוש ברשת).
// המפתח GEMINI_API_KEY נשאר רק כאן. הגישה מותנית בהתחברות, בחברות במשפחה וברשימת משפחות מורשות (AI_ALLOWED_FAMILY_IDS).
// כל התוצאות הן הערכות של המודל (לא נבדקו ברשת), ולכן הלקוח מסמן אותן כך.

import { HttpError, text, checkAccess, peopleText, askGemini, sendError, parseInterests, parsePeople, INTEREST_TEXT, CURRENCY_CODES, TRIP_TYPES } from '../server/plannerCommon.js';

export const config = { maxDuration: 30 };

const CATEGORIES = ['nature', 'museum', 'adventure', 'city', 'food', 'indoor', 'shopping', 'beach', 'history', 'amusement'];
const SEARCH_TYPES = ['around_stay', 'along_route'];
const STOP_TYPES = ['any', 'short_break', 'half_day', 'food_picnic'];
const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

const STOP_TYPE_TEXT = {
  any: 'כל סוג עצירה',
  short_break: 'עצירה קצרה (עד כשעה וחצי)',
  half_day: 'חצי יום',
  food_picnic: 'אוכל או פיקניק',
};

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

  const { adults, childAges } = parsePeople(c.people);

  const list = (arr, n, len) => (Array.isArray(arr) ? arr.slice(0, n).map((x) => text(x, len)).filter(Boolean) : []);

  return {
    familyId,
    searchType: SEARCH_TYPES.includes(b.searchType) ? b.searchType : 'around_stay',
    stopType: STOP_TYPES.includes(b.stopType) ? b.stopType : 'any',
    userPrompt: text(b.userPrompt, 300),
    interests: parseInterests(b.interests),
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
    const raw = await askGemini(buildPrompt(request), SCHEMA);
    const suggestions = cleanSuggestions(raw, request.searchType);
    if (suggestions.length === 0) throw new HttpError(502, 'no_suggestions');
    res.status(200).json({ suggestions });
  } catch (err) {
    sendError(res, err, 'trip-planner');
  }
}
