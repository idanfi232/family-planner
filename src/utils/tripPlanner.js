import { auth } from '../firebase';
import { ageOnDate } from './dates';
import { CURRENCIES, getParties, normalizeFlights, getFlightLegs } from './trips';

// מתכנן הטיול (AI): בניית ההקשר ליום, קריאה לשרת וקישורי בדיקה. התוצאות הן הערכות של המודל, לא נתונים מאומתים

// המתכנן מופעל רק למשפחה אחת (בנוסף לבדיקה בשרת): כמו VITE_TELEGRAM_FAMILY_ID
export const isPlannerEnabled = (familyId) =>
  Boolean(familyId) && String(import.meta.env.VITE_AI_PLANNER_FAMILY_ID || '').split(',').map((s) => s.trim()).includes(familyId);

export const CATEGORY_LABELS = {
  nature: 'טבע',
  museum: 'מוזיאון',
  adventure: 'אטרקציה',
  city: 'עיר',
  food: 'אוכל',
  indoor: 'מקורה',
};

export const STOP_TYPES = [
  { id: 'any', name: 'הכול' },
  { id: 'short_break', name: 'עצירה קצרה' },
  { id: 'half_day', name: 'חצי יום' },
  { id: 'food_picnic', name: 'אוכל / פיקניק' },
];

export const QUICK_PROMPTS = ['מתאים ליום גשום', 'פארק מים', 'טבע ונופים', 'מוזיאון לילדים', 'משהו חינם'];

const hasAge = (p) => p.age !== undefined && p.age !== null && p.age !== '' && Number.isFinite(Number(p.age));

// מי יוצא: משתתפים של המשפחות שנבחרו. גיל מתחת ל-18 = ילד; בלי גיל = מבוגר.
// משפחה בלי משתתפים רשומים נספרת לפי "כמה אנשים" (מבוגרים)
export const getPeople = (trip, familyIds, members = []) => {
  const parties = getParties(trip);
  const homeId = trip.homeFamilyId || parties[0]?.id;
  let adults = 0;
  const childAges = [];
  familyIds.forEach((fid) => {
    const mine = (trip.participants || []).filter((p) => (p.familyId || homeId) === fid);
    if (mine.length === 0) {
      adults += Math.max(0, Math.round(Number(parties.find((p) => p.id === fid)?.memberCount) || 0));
      return;
    }
    mine.forEach((p) => {
      // הגיל נלקח מתאריך הלידה בהגדרות המשפחה (ביום תחילת הטיול); גיל ישן שנשמר בטיול משמש רק כגיבוי
      const member = p.memberId ? members.find((m) => m.id === p.memberId) : null;
      const fromBirth = member ? ageOnDate(member.birthDate, trip.startDate) : null;
      const age = fromBirth !== null ? fromBirth : hasAge(p) ? Math.round(Number(p.age)) : null;
      if (age !== null && age < 18) childAges.push(age);
      else adults += 1;
    });
  });
  return { adults, childAges };
};

export const describePeople = ({ adults, childAges }) =>
  [
    adults ? (adults === 1 ? 'מבוגר' : `${adults} מבוגרים`) : '',
    ...childAges.map((a) => `ילד/ה בגיל ${a}`),
  ].filter(Boolean).join(', ');

const placeOf = (h) => (h ? h.destination || h.address || h.name || '' : '');

// ברירת המחדל ליום: בדרך (מעבר מלון, נחיתה, יציאה) או באזור המלון
export const getDayPlannerContext = (trip, date, { days, hotels, byHotel }) => {
  const idx = days.indexOf(date);
  const hotelOn = (d) => hotels.find((h) => (byHotel[h.id] || []).includes(d));
  const hotel = hotelOn(date);
  const prevHotel = idx > 0 ? hotelOn(days[idx - 1]) : null;
  const legs = normalizeFlights(trip.flights || []).flatMap(getFlightLegs);
  const arrival = legs.find((l) => l.arrDate === date && l.to);
  const departure = idx === days.length - 1 ? legs.find((l) => l.depDate === date && l.from) : null;
  const hotelPoint = hotel ? { name: hotel.name, place: placeOf(hotel) } : { name: '', place: '' };

  if (hotel && prevHotel && hotel.id !== prevHotel.id) {
    return { searchType: 'along_route', origin: { name: prevHotel.name, place: placeOf(prevHotel) }, destination: hotelPoint };
  }
  if (hotel && arrival) {
    return { searchType: 'along_route', origin: { name: `שדה התעופה ${arrival.to}`, place: arrival.to }, destination: hotelPoint };
  }
  if (hotel && departure) {
    return { searchType: 'along_route', origin: hotelPoint, destination: { name: `שדה התעופה ${departure.from}`, place: departure.from } };
  }
  return { searchType: 'around_stay', origin: { name: '', place: '' }, destination: hotelPoint };
};

// בדיקה ידנית בחיפוש גוגל (בלי עלות ובלי לשמור תוצאות): שעות ומחירים לתאריך
export const googleSearchUrl = (name, place, date) => {
  const q = `${name} ${place || ''} שעות פתיחה ומחירי כניסה ${date ? date.split('-').reverse().join('/') : ''}`.replace(/\s+/g, ' ').trim();
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
};

export const mapsPlaceUrl = (name, place) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, place].filter(Boolean).join(' '))}`;

// מסלול אמיתי במפות עם העצירה כנקודת ביניים: כך רואים את הסטייה האמיתית
export const mapsRouteUrl = (origin, destination, stop) => {
  const o = origin.place || origin.name;
  const d = destination.place || destination.name;
  if (!o || !d) return mapsPlaceUrl(stop.name, destination.place);
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o)}&destination=${encodeURIComponent(d)}&waypoints=${encodeURIComponent(stop.name)}`;
};

export const ERROR_TEXT = {
  unauthorized: 'צריך להתחבר מחדש.',
  not_enabled: 'המתכנן לא מופעל למשפחה הזו.',
  not_member: 'אין הרשאה למתכנן.',
  quota: 'המכסה של היום נגמרה. נסו שוב מאוחר יותר.',
  server_not_configured: 'המתכנן עוד לא הוגדר בשרת.',
  no_suggestions: 'לא התקבלו הצעות. נסו לנסח אחרת.',
};

const supportedCurrency = (code) => CURRENCIES.some((c) => c.code === code);

// קריאה לשרת. מחזיר { suggestions: [...] } או זורק Error עם הודעה בעברית
export const fetchSuggestions = async ({ familyId, trip, date, dayContext, familyIds, members, userPrompt, stopType, exclude, existingActivities, signal }) => {
  const user = auth.currentUser;
  if (!user) throw new Error(ERROR_TEXT.unauthorized);
  const token = await user.getIdToken();
  const people = getPeople(trip, familyIds, members);
  let res;
  try {
    res = await fetch('/api/trip-planner', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        familyId,
        mode: 'discover',
        searchType: dayContext.searchType,
        stopType,
        userPrompt,
        context: {
          tripType: trip.tripType,
          date,
          origin: dayContext.origin,
          destination: dayContext.destination,
          people,
          existingActivities,
          exclude,
        },
      }),
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('אין חיבור לשרת. בדקו את הרשת ונסו שוב.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(ERROR_TEXT[data.error] || 'משהו השתבש במתכנן. נסו שוב.');
  return {
    suggestions: (data.suggestions || []).map((s) => ({ ...s, estimate: s.estimate && supportedCurrency(s.estimate.currency) ? s.estimate : null })),
  };
};
