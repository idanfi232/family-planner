import { collection, doc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { formatLocalDateStr, parseLocalDateStr, getTodayStr } from './dates';
import { DAYS_OF_WEEK } from '../types/models';

export const TRIP_TYPES = [
  { id: 'abroad', name: 'חו"ל', hint: 'טיסות, רכב שכור ומלונות' },
  { id: 'domestic_overnight', name: 'בארץ עם לינה', hint: 'מקומות לינה, רכב ולוגיסטיקה' },
  { id: 'domestic_day', name: 'יום טיול', hint: 'יום אחד, בלי לינה' },
];

export const getTripTypeName = (id) => TRIP_TYPES.find((t) => t.id === id)?.name || '';

// תת-אוספים של טיול (נמחקים יחד עם הטיול)
// expenses = הוצאות משותפות (כולם רואים), personalExpenses = הוצאות אישיות (רק המשפחה שרשמה אותן)
export const TRIP_SUBCOLLECTIONS = ['activities', 'expenses', 'personalExpenses', 'packing', 'shopping', 'guests'];

export const hasLodging = (trip) => trip?.tripType !== 'domestic_day';

// משפחה אחת (המשפחה של היוצר) מוגדרת מראש; הוצאות והתחשבנות הן תמיד לפי משפחות
// האם הטיול כולל טיסות ורכב (נבחר בטופס הטיול). טיול ישן בלי הבחירה: טיסות רק בחו"ל או אם כבר הוזנו, ורכב תמיד
export const getLogisticsNeeds = (trip) => ({
  flights: typeof trip.needsFlight === 'boolean' ? trip.needsFlight : trip.tripType === 'abroad' || (trip.flights || []).length > 0,
  car: typeof trip.needsCar === 'boolean' ? trip.needsCar : true,
});

export const createEmptyTrip = (uid = '') => {
  const familyId = `fam_${Date.now()}`;
  return {
  id: `trip_${Date.now()}`,
  title: '',
  tripType: 'abroad',
  needsFlight: true,
  needsCar: false,
  startDate: '',
  endDate: '',
  participants: [],
  families: [{ id: familyId, name: '', memberCount: '', uids: uid ? [uid] : [] }],
  homeFamilyId: familyId,
  hotels: [],
  flights: [],
  cars: [],
  dayNotes: {},
  dayRates: {},
  created_at: Date.now(),
  };
};

// סוג לינה, סוג חדר ומתקנים של מקום לינה (נשמרים כטקסט בעברית על המלון: boardType, roomType, facilities[])
export const BOARD_TYPES = ['ללא', 'ארוחת בוקר', 'חצי פנסיון', 'פנסיון מלא', 'הכל כלול'];
export const ROOM_TYPES = ['סטודיו', 'חדר עם הפרדה', 'שני חדרים עם דלת מקשרת', 'שני חדרים נפרדים', 'דירת גן'];
// מתקנים במלון (facilities[]) ומתקנים בחדר (roomFacilities[]); ערכים שנשמרו קודם ואינם ברשימה עדיין מוצגים בטופס כדי שאפשר יהיה להסיר אותם
export const HOTEL_FACILITIES = [
  'בריכה מקורה', 'בריכה חיצונית', 'חדר כושר', 'ספא', 'חדר משחקים', 'ג׳קוזי חיצוני', 'מטבח חוץ', 'חניה', 'גן שעשועים',
  'חצר', 'סאונה', 'חוף פרטי / קרוב לים', 'אזור מנגל', 'מותר להדליק אש',
];
export const ROOM_FACILITIES = ['ג׳קוזי פנימי', 'מרפסת', 'יציאה לחצר', 'מיזוג', 'טלוויזיה', 'נוף', 'מטבח', 'מקרר'];

export const createEmptyHotel = (checkIn = '', checkOut = '') => ({
  id: `hotel_${Date.now()}`,
  name: '',
  destination: '',
  checkIn,
  checkOut,
  checkInTime: '',
  checkOutTime: '',
  boardType: '',
  roomType: '',
  roomName: '',
  facilities: [],
  roomFacilities: [],
  address: '',
  link: '',
  cancelDate: '',
  notes: '',
});

// ---------- טיסות: הזמנה אחת עם טיסת הלוך ואופציונלית טיסת חזור ----------

export const createEmptyLeg = (from = '', to = '', date = '') => ({
  airline: '',
  flightNumber: '',
  from,
  to,
  depDate: date,
  depTime: '',
  arrDate: date,
  arrTime: '',
});

// קונקשן בתוך קטע טיסה: טיסת המשך עם יציאה מ, נחיתה ב, המראה ונחיתה (תאריך ושעה), חברה ומספר טיסה
export const createEmptyConnection = () => ({
  id: `conn_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
  from: '',
  to: '',
  depDate: '',
  depTime: '',
  arrDate: '',
  arrTime: '',
  airline: '',
  flightNumber: '',
});
export const cleanConnections = (list) =>
  (Array.isArray(list) ? list : []).filter((c) => c.from || c.to || c.depTime || c.arrTime || c.flightNumber || c.airline);

export const createEmptyFlight = (trip) => ({
  id: `flight_${Date.now()}`,
  outbound: createEmptyLeg('', '', trip.startDate || ''),
  inbound: createEmptyLeg('', '', trip.endDate || ''),
  bookingRef: '',
  link: '',
  cancelDate: '',
  notes: '',
});

// טיסה ישנה נשמרה כקטע בודד עם direction. ממירים אותה להזמנה עם הלוך / חזור
const legacyFlightToBooking = (f) => {
  const leg = {
    airline: f.airline || '', flightNumber: f.flightNumber || '', from: f.from || '', to: f.to || '',
    depDate: f.depDate || '', depTime: f.depTime || '', arrDate: f.arrDate || f.depDate || '', arrTime: f.arrTime || '',
  };
  const isReturn = f.direction === 'return';
  return {
    id: f.id, outbound: isReturn ? null : leg, inbound: isReturn ? leg : null,
    bookingRef: f.bookingRef || '', link: f.link || '', notes: f.notes || '',
  };
};

export const normalizeFlights = (flights = []) =>
  flights.map((f) => (f.outbound !== undefined || f.inbound !== undefined ? f : legacyFlightToBooking(f)));

export const getFlightLegs = (flight) => [
  flight.outbound ? { ...flight.outbound, label: 'הלוך', key: `${flight.id}_out` } : null,
  flight.inbound ? { ...flight.inbound, label: 'חזור', key: `${flight.id}_in` } : null,
].filter(Boolean);

// האם בקטע טיסה יש תוכן כלשהו
export const legHasContent = (leg) => !!(leg && (leg.airline || leg.flightNumber || leg.from || leg.to || leg.depTime || leg.arrTime));

// ---------- רכב שכור ----------

export const createEmptyCar = () => ({
  id: `car_${Date.now()}`,
  company: '',
  pickupLocation: '',
  pickupAddress: '',
  pickupDate: '',
  pickupTime: '',
  dropoffLocation: '',
  dropoffAddress: '',
  dropoffDate: '',
  dropoffTime: '',
  bookingRef: '',
  link: '',
  cancelDate: '',
  notes: '',
});

// רכבים שכורים בטיול (כמו מלונות, אפשר כמה). טיול ישן שמר רכב אחד באובייקט car, והוא נקרא כרכב אחד
export const getCars = (trip) => {
  if (Array.isArray(trip?.cars)) return trip.cars;
  const car = trip?.car;
  return car && (car.company || car.pickupDate || car.notes || car.link) ? [{ id: 'car', ...car }] : [];
};

// קישור מותר רק ל-http/https (כדי שלא יוכנס javascript: וכד')
export const safeUrl = (url) => {
  const v = String(url || '').trim();
  if (!v) return '';
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
};

// מסלול הטיסה במילים, כדי שיוצג נכון גם בטקסט מימין לשמאל
export const formatFlightRoute = (f) =>
  f.from && f.to ? `מ-${f.from} ל-${f.to}` : f.from ? `מ-${f.from}` : f.to ? `ל-${f.to}` : '';

// שורות לוגיסטיקה (טיסות ורכב) שחלות על יום מסוים, להצגה בתוך היום
export const getDayLogistics = (trip, date) => {
  // order = הסדר בראש היום: הלוך (המראה, נחיתה), איסוף רכב, צ׳ק-אאוט, צ׳ק-אין, החזרת רכב, חזור (המראה, נחיתה)
  const lines = [];
  normalizeFlights(trip.flights || []).forEach((flight) => {
    getFlightLegs(flight).forEach((leg) => {
      const base = leg.label === 'הלוך' ? 0 : 6;
      const airline = leg.airline ? ` · ${leg.airline}` : '';
      if (leg.depDate === date) {
        lines.push({ key: `${leg.key}_dep`, icon: 'flight', order: base, time: leg.depTime, text: `טיסה ${leg.label} - המראה${airline}` });
      }
      if ((leg.arrDate || leg.depDate) === date && (leg.arrTime || leg.arrDate)) {
        lines.push({ key: `${leg.key}_arr`, icon: 'flight', order: base + 1, time: leg.arrTime, text: `טיסה ${leg.label} - נחיתה${airline}` });
      }
    });
  });
  getCars(trip).forEach((car) => {
    const company = car.company ? ` · ${car.company}` : '';
    if (car.pickupDate === date) lines.push({ key: `${car.id}_pickup`, icon: 'car', order: 2, time: car.pickupTime, text: `איסוף רכב${company}` });
    if (car.dropoffDate === date) lines.push({ key: `${car.id}_dropoff`, icon: 'car', order: 5, time: car.dropoffTime, text: `החזרת רכב${company}` });
  });
  // צ׳ק-אין וצ׳ק-אאוט של מלונות (רק כשהוזנה שעה)
  (trip.hotels || []).forEach((hotel) => {
    const name = hotel.name ? ` ${hotel.name}` : '';
    if (hotel.checkIn === date && hotel.checkInTime) {
      lines.push({ key: `${hotel.id}_checkin`, icon: 'hotel', order: 4, time: hotel.checkInTime, text: `צ׳ק-אין${name}` });
    }
    if (hotel.checkOut === date && hotel.checkOutTime) {
      lines.push({ key: `${hotel.id}_checkout`, icon: 'hotel', order: 3, time: hotel.checkOutTime, text: `צ׳ק-אאוט${name}` });
    }
  });
  return lines.sort((x, y) => x.order - y.order || (x.time || '99').localeCompare(y.time || '99'));
};

// ---------- מטבעות ושערים ----------

export const CURRENCIES = [
  { code: 'ILS', name: 'שקל' },
  { code: 'USD', name: 'דולר' },
  { code: 'EUR', name: 'אירו' },
  { code: 'GBP', name: 'לירה שטרלינג' },
  { code: 'CHF', name: 'פרנק שוויצרי' },
  { code: 'CZK', name: 'קורונה צ׳כית' },
  { code: 'HUF', name: 'פורינט הונגרי' },
  { code: 'PLN', name: 'זלוטי פולני' },
  { code: 'RON', name: 'לאו רומני' },
  { code: 'SEK', name: 'קרונה שוודית' },
  { code: 'NOK', name: 'קרונה נורווגית' },
  { code: 'DKK', name: 'קרונה דנית' },
];

export const currencyLabel = (code) => {
  const c = CURRENCIES.find((x) => x.code === code);
  return c ? `${c.name} (${c.code})` : code;
};

const daysBetweenStr = (a, b) => Math.abs(Math.round((parseLocalDateStr(a) - parseLocalDateStr(b)) / 86400000));

// השער השמור במפורש ליום הזה (או null)
export const getExactRate = (trip, currency, date) => {
  if (!currency || currency === 'ILS') return 1;
  const r = Number(trip.dayRates?.[date]?.[currency]);
  return r > 0 ? r : null;
};

// שער ליום: השמור ליום עצמו; אחרת של היום הקרוב ביותר שיש לו שער באותו מטבע; אחרת ברירת המחדל הישנה של הטיול
export const getRate = (trip, currency, date) => {
  if (!currency || currency === 'ILS') return 1;
  const exact = getExactRate(trip, currency, date);
  if (exact) return exact;
  const dated = Object.entries(trip.dayRates || {}).filter(([, rates]) => Number(rates?.[currency]) > 0);
  if (dated.length && date) {
    dated.sort((x, y) => daysBetweenStr(x[0], date) - daysBetweenStr(y[0], date));
    return Number(dated[0][1][currency]);
  }
  if (dated.length) return Number(dated[0][1][currency]);
  const legacy = Number(trip.rates?.[currency]);
  return legacy > 0 ? legacy : null;
};

// התאריך שלפיו נקבע שער ההוצאה
export const expenseRateDate = (trip, e) => e.rateDate || e.dayDate || trip.startDate || '';

// הוצאה עם השער האפקטיבי שלה. הוצאות ישנות שנשמר להן שער ממשיכות להשתמש בו כשאין שער ליום
export const resolveExpense = (trip, e) => {
  const currency = e.currency || 'ILS';
  const rateDate = expenseRateDate(trip, e);
  let rate = 1;
  if (currency !== 'ILS') {
    rate = getExactRate(trip, currency, rateDate) || (Number(e.rateToIls) > 0 ? Number(e.rateToIls) : 0) || getRate(trip, currency, rateDate) || 0;
  }
  return { ...e, currency, rateDate, rateToIls: rate, missingRate: currency !== 'ILS' && !(rate > 0) };
};

const rateCache = new Map();

// בקשה עם הגבלת זמן, כדי שמסך לא יישאר תקוע על "מביא שער" אם הרשת איטית או חסומה
const fetchJson = async (url, ms = 7000) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`request failed: ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

// שער עדכני מול השקל. מקור ראשי: Frankfurter (שערי בנקים מרכזיים). אם נכשל: מאגר currency-api דרך jsDelivr.
// לתאריך עתידי מחזיר את השער האחרון
export const fetchRateToIls = async (currency, date) => {
  if (!currency || currency === 'ILS') return 1;
  const useDate = date && date <= getTodayStr() ? date : '';
  const key = `${currency}:${useDate}`;
  if (rateCache.has(key)) return rateCache.get(key);

  const sources = [
    async () => (await fetchJson(`https://api.frankfurter.dev/v2/rate/${encodeURIComponent(currency)}/ILS${useDate ? `?date=${useDate}` : ''}`)).rate,
    async () => {
      const data = await fetchJson(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${useDate || 'latest'}/v1/currencies/${currency.toLowerCase()}.json`);
      return data?.[currency.toLowerCase()]?.ils;
    },
  ];
  let lastError = new Error('no rate source');
  for (const source of sources) {
    try {
      const rate = Math.round(Number(await source()) * 10000) / 10000;
      if (rate > 0) {
        rateCache.set(key, rate);
        return rate;
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
};

// ---------- משתתפי ההוצאות (נפרדים ממשתתפי הטיול, למשל משפחות) ----------

// המשתתפים בהוצאות מוגדרים ידנית בלבד (לא נלקחים אוטומטית ממשתתפי הטיול)
// משפחות הטיול הן הצדדים להוצאות ולהתחשבנות. טיולים ישנים שמרו אותן בשם expenseParties
export const getParties = (trip) => (trip.families && trip.families.length ? trip.families : trip.expenseParties) || [];

// המשפחה של המשתמש הנוכחי בטיול: זו שמופיעה בה ה-uid שלו. בעלי הטיול (לא אורחים) שייכים למשפחה הראשית
export const getMyFamilyId = (trip, uid, isGuest) => {
  const parties = getParties(trip);
  const mine = uid ? parties.find((p) => (p.uids || []).includes(uid)) : null;
  if (mine) return mine.id;
  if (isGuest) return '';
  return (parties.some((p) => p.id === trip.homeFamilyId) ? trip.homeFamilyId : parties[0]?.id) || '';
};

// משפחה "נתפסה" אם משתמש מחובר שייך אליה (אורח שבחר אותה). את המשפחה הראשית מנהל הטיול
export const isFamilyClaimed = (trip, familyId) =>
  (trip.claimedFamilyIds || []).includes(familyId) || (getParties(trip).find((p) => p.id === familyId)?.uids || []).length > 0;

// מי רשאי לשנות משפחה (משתתפים והוצאות שלה): המשפחה עצמה. מנהל הטיול רק במשפחות שאף משתמש עוד לא תפס
export const canManageFamily = (trip, familyId, myFamilyId, isGuest) =>
  Boolean(familyId) && (familyId === myFamilyId || (!isGuest && !isFamilyClaimed(trip, familyId)));

// משקל משפחה בחלוקה לפי מספר האנשים (ברירת מחדל 1)
export const familyWeight = (party) => Math.max(1, Math.round(Number(party?.memberCount) || 1));

// מחלק סכום באגורות בין משפחות לפי משקלים; השארית באגורות מתחלקת לראשונים כך שהסכום מדויק
export const splitShares = (total, ids, weightOf = () => 1) => {
  const order = ids.slice().sort();
  let weights = order.map((id) => Math.max(0, Number(weightOf(id)) || 0));
  if (!weights.some((w) => w > 0)) weights = order.map(() => 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = {};
  let given = 0;
  order.forEach((id, i) => {
    out[id] = Math.floor((total * weights[i]) / sum);
    given += out[id];
  });
  for (let i = 0, rest = total - given; rest > 0; i = (i + 1) % order.length, rest--) out[order[i]] += 1;
  return out;
};

export const partyName = (trip, id) =>
  getParties(trip).find((p) => p.id === id)?.name ||
  (trip.participants || []).find((p) => p.id === id)?.name ||
  'משתתף שהוסר';

// ---------- הוצאות ----------

// paidBy = המשפחה של המשתמש הנוכחי (לא נבחרת ידנית). splitMode: equal = שווה בין המשפחות, members = לפי מספר האנשים (weights = מספר לכל משפחה)
export const createEmptyExpense = (trip, link = {}, myFamilyId = '') => {
  const parties = getParties(trip);
  return {
    id: `exp_${Date.now()}`,
    title: '',
    amount: '',
    currency: 'ILS',
    shared: true,
    paidBy: myFamilyId || parties[0]?.id || '',
    splitBetween: parties.map((p) => p.id),
    splitMode: 'equal',
    weights: {},
    dayDate: '',
    activityId: '',
    hotelId: '',
    flightId: '',
    carId: '',
    rateDate: '',
    created_at: Date.now(),
    ...link,
  };
};

// הוצאה משותפת נכנסת להתחשבנות; הוצאה לא משותפת היא אישית ומוצגת בנפרד
export const isSharedExpense = (e) => e.shared !== false;

// לאיזה "מקום" בטיול שייכת ההוצאה: יום, פעילות, מלון, טיסה או רכב
export const expenseInScope = (e, scope) => {
  switch (scope.kind) {
    case 'day': return e.dayDate === scope.date && !e.hotelId && !e.flightId && !e.carId;
    case 'activity': return e.activityId === scope.id;
    case 'hotel': return e.hotelId === scope.id;
    case 'flight': return e.flightId === scope.id;
    case 'car': return e.carId === scope.id;
    default: return false;
  }
};

// השדות שנכתבים על הוצאה חדשה לפי המקום שממנו מוסיפים אותה, והתאריך שלפיו נקבע השער
export const scopeLink = (trip, scope) => {
  switch (scope.kind) {
    case 'day': return { dayDate: scope.date, rateDate: scope.date };
    case 'activity': return { dayDate: scope.date, activityId: scope.id, rateDate: scope.date };
    case 'hotel': return { hotelId: scope.id, rateDate: scope.date || trip.startDate || '' };
    case 'flight': return { flightId: scope.id, rateDate: scope.date || trip.startDate || '' };
    case 'car': return { carId: scope.id, rateDate: scope.date || trip.startDate || '' };
    default: return {};
  }
};

// סכום ההוצאה בשקלים, באגורות (מספר שלם, כדי למנוע טעויות עיגול). מצפה להוצאה אחרי resolveExpense
export const expenseAgorot = (e) => Math.round((Number(e.amount) || 0) * (Number(e.rateToIls) || 1) * 100);

export const formatMoney = (value, currency = 'ILS') => {
  const n = Number(value) || 0;
  const text = n.toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return currency === 'ILS' ? `${text} ₪` : `${text} ${currency}`;
};

export const formatAgorot = (agorot) => formatMoney(agorot / 100, 'ILS');

// סך הוצאות בשקלים, באגורות, לפי השערים של הטיול
export const sumAgorot = (trip, expenses) =>
  expenses.reduce((sum, e) => sum + expenseAgorot(resolveExpense(trip, e)), 0);

// פריטי קניות שנקנו, עם מחיר ואחראי, נספרים כהוצאה של האחראי, מחולקת בין כל המשתתפים
export const shoppingAsExpenses = (items = []) =>
  items
    .filter((i) => i.isBought && Number(i.price) > 0 && i.assignedTo)
    .map((i) => ({
      id: `shop_${i.id}`,
      title: `קנייה: ${i.title}`,
      amount: Number(i.price),
      currency: i.currency || 'ILS',
      paidBy: i.assignedTo,
      splitBetween: [],
      dayDate: '',
      rateDate: i.boughtDate || '',
      created_at: i.created_at || 0,
      fromShopping: true,
    }));

// כותרת הקבוצה בפירוט ההוצאות
export const expenseGroup = (trip, e) => {
  if (e.hotelId) {
    const h = (trip.hotels || []).find((x) => x.id === e.hotelId);
    return { key: `hotel:${e.hotelId}`, order: 1, label: `לינה${h ? `: ${h.name}` : ''}` };
  }
  if (e.flightId) return { key: 'flights', order: 2, label: 'טיסות' };
  if (e.carId) {
    const car = getCars(trip).find((x) => x.id === e.carId);
    return { key: `car:${e.carId}`, order: 3, label: `רכב${car?.company ? `: ${car.company}` : ''}` };
  }
  if (e.fromShopping) return { key: 'shopping', order: 4, label: 'קניות לטיול' };
  if (e.dayDate) return { key: e.dayDate, order: 5, label: formatDayLabel(e.dayDate), date: e.dayDate };
  return { key: 'general', order: 0, label: 'הוצאות כלליות' };
};

/**
 * מאזן לכל משתתף הוצאות, באגורות: מה ששילם פחות החלק ההוגן שלו.
 * חלוקה שווה בין המשתתפים בהוצאה; השארית באגורות מתחלקת לראשונים כך שהסכום מדויק.
 * מוחזרים גם משתתפים שאינם עוד ברשימה אם יש להם הוצאות.
 */
export const computeBalances = (expenses, participants) => {
  const rows = {};
  const ensure = (id) => (rows[id] = rows[id] || { id, paid: 0, share: 0 });
  participants.forEach((p) => ensure(p.id));
  const partyById = Object.fromEntries(participants.map((p) => [p.id, p]));
  expenses.forEach((e) => {
    if (!isSharedExpense(e)) return;
    const total = expenseAgorot(e);
    if (!total) return;
    const everyone = participants.map((p) => p.id);
    const split = e.splitBetween && e.splitBetween.length ? e.splitBetween : everyone;
    if (!split.length) return;
    if (e.paidBy) ensure(e.paidBy).paid += total;
    const weightOf = (id) => (e.splitMode === 'members' ? (Number(e.weights?.[id]) > 0 ? Number(e.weights[id]) : familyWeight(partyById[id])) : 1);
    const shares = splitShares(total, split, weightOf);
    Object.entries(shares).forEach(([id, share]) => { ensure(id).share += share; });
  });
  return Object.values(rows).map((r) => ({ ...r, net: r.paid - r.share }));
};

// מעט ככל האפשר העברות: תמיד החייב הגדול מול הזכאי הגדול
export const computeSettlements = (balances) => {
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.id, left: b.net }));
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.id, left: -b.net }));
  const transfers = [];
  for (;;) {
    const d = debtors.filter((x) => x.left > 0).sort((a, b) => b.left - a.left)[0];
    const c = creditors.filter((x) => x.left > 0).sort((a, b) => b.left - a.left)[0];
    if (!d || !c) break;
    const amount = Math.min(d.left, c.left);
    transfers.push({ from: d.id, to: c.id, amount });
    d.left -= amount;
    c.left -= amount;
  }
  return transfers;
};

// אירוע לו"ז (חד-פעמי) שנוצר מפעילות בטיול
export const activityToScheduleEvent = (trip, activity) => {
  const names = (trip.participants || []).filter((p) => p.memberId).map((p) => p.name);
  const assignees = names.length ? names : ['משפחה'];
  const id = `trip_event_${activity.id}`;
  return {
    id,
    title: activity.title,
    category: 'event',
    day_of_week: parseLocalDateStr(activity.date).getDay(),
    date: activity.date,
    time: activity.time || '',
    end_time: '',
    location: '',
    assignee: assignees.join(', '),
    assignees,
    affected_members: [],
    type: 'one-off',
    status: 'active',
    is_modified: false,
    template_id: null,
    notes: [`טיול: ${trip.title}`, activity.notes, activity.link].filter(Boolean).join('\n'),
    schedule_lessons: [],
    stages: [],
    trip_id: trip.id,
  };
};

export const createEmptyActivity = (date) => ({
  id: `act_${Date.now()}`,
  date,
  time: '',
  title: '',
  link: '',
  notes: '',
});

// הוספת ימים לתאריך (לפי שעון מקומי)
export const addDays = (dateStr, n) => {
  const d = parseLocalDateStr(dateStr);
  d.setDate(d.getDate() + n);
  return formatLocalDateStr(d);
};

// כל התאריכים מ-startDate עד endDate כולל
export const getTripDays = (startDate, endDate) => {
  if (!startDate) return [];
  const end = endDate && endDate >= startDate ? endDate : startDate;
  const days = [];
  for (let d = startDate; d <= end && days.length < 400; d = addDays(d, 1)) days.push(d);
  return days;
};

export const nightsBetween = (checkIn, checkOut) => {
  if (!checkIn || !checkOut) return 0;
  return Math.max(0, Math.round((parseLocalDateStr(checkOut) - parseLocalDateStr(checkIn)) / 86400000));
};

/**
 * שיוך כל יום בטיול למלון. מחושב בזמן תצוגה ולא נשמר.
 * - יום בין צ'ק-אין (כולל) לצ'ק-אאוט (לא כולל) שייך למלון הזה.
 *   יום מעבר בין מלון א' לב' שייך לב' (שם ישנים באותו לילה).
 * - יום היציאה (צ'ק-אאוט של המלון האחרון) שייך למלון שממנו יצאו.
 * - כל השאר: ימים ללא מלון משויך.
 */
export const assignDaysToHotels = (days, hotels = []) => {
  const valid = hotels.filter((h) => h.checkIn && h.checkOut && h.checkOut > h.checkIn);
  const byHotel = {};
  hotels.forEach((h) => { byHotel[h.id] = []; });
  const unassigned = [];

  days.forEach((day) => {
    const sleeping = valid.filter((h) => h.checkIn <= day && day < h.checkOut);
    let chosen = null;
    if (sleeping.length) {
      chosen = sleeping.reduce((a, b) => (b.checkIn > a.checkIn ? b : a));
    } else {
      const leaving = valid.filter((h) => h.checkOut === day);
      if (leaving.length) chosen = leaving.reduce((a, b) => (b.checkIn > a.checkIn ? b : a));
    }
    if (chosen) byHotel[chosen.id].push(day);
    else unassigned.push(day);
  });

  return { byHotel, unassigned };
};

// תווית יום: "יום א' · 13/12"
export const formatDayLabel = (dateStr) => {
  const d = parseLocalDateStr(dateStr);
  const name = DAYS_OF_WEEK[d.getDay()].name;
  return `יום ${name} · ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const formatShortDate = (dateStr) => {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y.slice(2)}`;
};

export const formatTripRange = (trip) => {
  if (!trip.startDate) return '';
  if (!trip.endDate || trip.endDate === trip.startDate) return formatShortDate(trip.startDate);
  return `${formatShortDate(trip.startDate)} – ${formatShortDate(trip.endDate)}`;
};

// מצב הטיול ביחס להיום: 'upcoming' | 'ongoing' | 'past', וכמה ימים עד ההתחלה
// ---------- תאריך אחרון לביטול (מלון, טיסה, רכב) ----------

export const CANCEL_ALERT_DAYS = 7;

// כמה ימים נשארו עד תאריך הביטול. urgent = בשבוע האחרון (כולל היום), passed = התאריך עבר
export const cancelInfo = (dateStr, todayStr = getTodayStr()) => {
  if (!dateStr) return null;
  const daysLeft = Math.round((parseLocalDateStr(dateStr) - parseLocalDateStr(todayStr)) / 86400000);
  return { daysLeft, passed: daysLeft < 0, urgent: daysLeft >= 0 && daysLeft <= CANCEL_ALERT_DAYS };
};

export const cancelDaysText = (daysLeft) =>
  daysLeft === 0 ? 'היום' : daysLeft === 1 ? 'מחר' : `בעוד ${daysLeft} ימים`;

// התראות על הזמנות שאפשר לבטל עד תאריך קרוב: מלונות, טיסות ורכבים. ממוין מהדחוף
export const getCancellationAlerts = (trip, todayStr = getTodayStr()) => {
  const items = [
    ...(trip.hotels || []).map((h) => ({ key: h.id, label: `מלון ${h.name || ''}`.trim(), date: h.cancelDate, alert: h.cancelAlert })),
    ...normalizeFlights(trip.flights || []).map((f) => ({ key: f.id, label: `טיסה${f.bookingRef ? ` ${f.bookingRef}` : ''}`, date: f.cancelDate, alert: f.cancelAlert })),
    ...getCars(trip).map((c) => ({ key: c.id, label: `רכב${c.company ? ` ${c.company}` : ''}`, date: c.cancelDate, alert: c.cancelAlert })),
  ];
  return items
    .map((i) => ({ ...i, info: cancelInfo(i.date, todayStr) }))
    .filter((i) => i.info?.urgent && i.alert !== false)
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft);
};

export const getTripStatus = (trip, todayStr = getTodayStr()) => {
  const end = trip.endDate || trip.startDate;
  if (!trip.startDate) return { status: 'upcoming', daysUntil: null };
  if (todayStr > end) return { status: 'past', daysUntil: null };
  if (todayStr >= trip.startDate) return { status: 'ongoing', daysUntil: 0 };
  const daysUntil = Math.round((parseLocalDateStr(trip.startDate) - parseLocalDateStr(todayStr)) / 86400000);
  return { status: 'upcoming', daysUntil };
};

// מחיקת טיול כולל כל תתי-האוספים שלו (Firestore לא מוחק אותם אוטומטית)
export const deleteTripCascade = async (db, familyRef, tripId, personalFamilyIds = []) => {
  const refs = [];
  for (const sub of TRIP_SUBCOLLECTIONS) {
    try {
      // הוצאות אישיות נקראות רק לפי משפחה (הכללים לא מאפשרים לקרוא את כולן)
      if (sub === 'personalExpenses') {
        for (const id of personalFamilyIds) {
          const snap = await getDocs(query(collection(familyRef, 'trips', tripId, sub), where('paidBy', '==', id)));
          snap.forEach((d) => refs.push(d.ref));
        }
      } else {
        const snap = await getDocs(collection(familyRef, 'trips', tripId, sub));
        snap.forEach((d) => refs.push(d.ref));
      }
    } catch (err) {
      console.error(`Could not list ${sub} for deletion:`, err);
    }
  }
  refs.push(doc(familyRef, 'trips', tripId));
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
};
