import { collection, doc, getDocs, writeBatch } from 'firebase/firestore';
import { formatLocalDateStr, parseLocalDateStr, getTodayStr } from './dates';
import { DAYS_OF_WEEK } from '../types/models';

export const TRIP_TYPES = [
  { id: 'abroad', name: 'חו"ל', hint: 'טיסות, רכב שכור ומלונות' },
  { id: 'domestic_overnight', name: 'בארץ עם לינה', hint: 'מקומות לינה, רכב ולוגיסטיקה' },
  { id: 'domestic_day', name: 'יום טיול', hint: 'יום אחד, בלי לינה' },
];

export const getTripTypeName = (id) => TRIP_TYPES.find((t) => t.id === id)?.name || '';

// תת-אוספים של טיול (נמחקים יחד עם הטיול)
export const TRIP_SUBCOLLECTIONS = ['activities', 'expenses', 'packing', 'shopping'];

export const hasLodging = (trip) => trip?.tripType !== 'domestic_day';

export const createEmptyTrip = () => ({
  id: `trip_${Date.now()}`,
  title: '',
  tripType: 'abroad',
  startDate: '',
  endDate: '',
  participants: [],
  hotels: [],
  flights: [],
  car: {},
  dayNotes: {},
  created_at: Date.now(),
});

export const createEmptyHotel = (checkIn = '', checkOut = '') => ({
  id: `hotel_${Date.now()}`,
  name: '',
  destination: '',
  checkIn,
  checkOut,
  address: '',
  link: '',
  notes: '',
});

export const FLIGHT_DIRECTIONS = [
  { id: 'outbound', name: 'הלוך' },
  { id: 'return', name: 'חזור' },
  { id: 'internal', name: 'פנימית' },
];

export const createEmptyFlight = (date = '') => ({
  id: `flight_${Date.now()}`,
  direction: 'outbound',
  airline: '',
  flightNumber: '',
  from: '',
  to: '',
  depDate: date,
  depTime: '',
  arrDate: date,
  arrTime: '',
  bookingRef: '',
  link: '',
  notes: '',
});

export const createEmptyCar = () => ({
  type: 'rental',
  company: '',
  pickupLocation: '',
  pickupDate: '',
  pickupTime: '',
  dropoffLocation: '',
  dropoffDate: '',
  dropoffTime: '',
  bookingRef: '',
  link: '',
  notes: '',
});

// האם נשמר רכב בטיול (אובייקט עם תוכן)
export const hasCar = (trip) => !!(trip?.car && (trip.car.company || trip.car.pickupDate || trip.car.notes || trip.car.link));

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
  const lines = [];
  (trip.flights || [])
    .filter((f) => f.depDate === date)
    .sort((a, b) => (a.depTime || '').localeCompare(b.depTime || ''))
    .forEach((f) => {
      const route = formatFlightRoute(f);
      lines.push({
        key: f.id,
        icon: 'flight',
        time: f.depTime,
        text: ['טיסה', [f.airline, f.flightNumber].filter(Boolean).join(' '), route].filter(Boolean).join(' · '),
      });
    });
  const car = trip.car;
  if (car && car.type === 'rental') {
    if (car.pickupDate === date) {
      lines.push({ key: 'car_pickup', icon: 'car', time: car.pickupTime, text: `איסוף רכב${car.pickupLocation ? ` · ${car.pickupLocation}` : ''}` });
    }
    if (car.dropoffDate === date) {
      lines.push({ key: 'car_dropoff', icon: 'car', time: car.dropoffTime, text: `החזרת רכב${car.dropoffLocation ? ` · ${car.dropoffLocation}` : ''}` });
    }
  }
  return lines.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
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
export const getTripStatus = (trip, todayStr = getTodayStr()) => {
  const end = trip.endDate || trip.startDate;
  if (!trip.startDate) return { status: 'upcoming', daysUntil: null };
  if (todayStr > end) return { status: 'past', daysUntil: null };
  if (todayStr >= trip.startDate) return { status: 'ongoing', daysUntil: 0 };
  const daysUntil = Math.round((parseLocalDateStr(trip.startDate) - parseLocalDateStr(todayStr)) / 86400000);
  return { status: 'upcoming', daysUntil };
};

// מחיקת טיול כולל כל תתי-האוספים שלו (Firestore לא מוחק אותם אוטומטית)
export const deleteTripCascade = async (db, familyRef, tripId) => {
  const refs = [];
  for (const sub of TRIP_SUBCOLLECTIONS) {
    const snap = await getDocs(collection(familyRef, 'trips', tripId, sub));
    snap.forEach((d) => refs.push(d.ref));
  }
  refs.push(doc(familyRef, 'trips', tripId));
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
};
