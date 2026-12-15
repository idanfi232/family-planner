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
