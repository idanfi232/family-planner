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
  shopping: 'קניות',
  beach: 'חוף',
  history: 'היסטוריה',
  amusement: 'לונה פארק',
};

export const STOP_TYPES = [
  { id: 'any', name: 'הכול' },
  { id: 'short_break', name: 'עצירה קצרה' },
  { id: 'half_day', name: 'חצי יום' },
  { id: 'food_picnic', name: 'אוכל / פיקניק' },
];

// מרחק מרבי מהאזור (באזור) או סטייה מרבית מהדרך (בדרך), בדקות נסיעה. null = בלי הגבלה
export const DISTANCE_OPTIONS = {
  around_stay: [null, 15, 30, 60],
  along_route: [null, 10, 20, 30, 45],
};
export const distanceLabel = (minutes) => (minutes === null ? 'ללא הגבלה' : `עד ${minutes} דק׳`);

// בחירות מהירות (אפשר כמה יחד). ה-id נשלח לשרת, שמתרגם אותו לתיאור בבקשה למודל
export const INTERESTS = [
  { id: 'shopping', name: 'קניות' },
  { id: 'mall', name: 'קניון' },
  { id: 'market', name: 'שוק' },
  { id: 'historical', name: 'אתר היסטורי' },
  { id: 'old_city', name: 'עיר עתיקה' },
  { id: 'beach', name: 'חוף' },
  { id: 'attraction', name: 'אטרקציה' },
  { id: 'luna_park', name: 'לונה פארק' },
  { id: 'safari', name: 'ספארי' },
  { id: 'rainy', name: 'מתאים ליום גשום' },
  { id: 'water_park', name: 'פארק מים' },
  { id: 'nature', name: 'טבע ונופים' },
  { id: 'museum', name: 'מוזיאון' },
  { id: 'free', name: 'משהו חינם' },
];

const hasAge = (p) => p.age !== undefined && p.age !== null && p.age !== '' && Number.isFinite(Number(p.age));

// מי אפשר לבחור ליציאה: כל משתתפי הטיול (שם מקומי בלבד, השם לא נשלח ל-AI). גיל מתחת ל-18 = ילד; בלי גיל = מבוגר.
// משפחה בלי משתתפים רשומים מופיעה כפריט אחד לפי "כמה אנשים" (מבוגרים)
export const getPlannerMembers = (trip, members = []) => {
  const parties = getParties(trip);
  const homeId = trip.homeFamilyId || parties[0]?.id;
  const items = [];
  parties.forEach((party) => {
    const mine = (trip.participants || []).filter((p) => (p.familyId || homeId) === party.id);
    if (mine.length === 0) {
      const count = Math.max(0, Math.round(Number(party.memberCount) || 0));
      if (count > 0) items.push({ id: `fam_${party.id}`, name: `${party.name || 'משפחה'} (${count})`, familyId: party.id, age: null, count });
      return;
    }
    mine.forEach((p) => {
      // הגיל נלקח מתאריך הלידה בהגדרות המשפחה (ביום תחילת הטיול); גיל ישן שנשמר בטיול משמש רק כגיבוי
      const member = p.memberId ? members.find((m) => m.id === p.memberId) : null;
      const fromBirth = member ? ageOnDate(member.birthDate, trip.startDate) : null;
      const age = fromBirth !== null ? fromBirth : hasAge(p) ? Math.round(Number(p.age)) : null;
      items.push({ id: p.id, name: p.name || 'משתתף', familyId: party.id, age: age !== null && age < 18 ? age : null, count: 1 });
    });
  });
  return items;
};

// ברירת המחדל: משתתפי המשפחה שלי (ואם אין, כולם)
export const defaultMemberIds = (items, myFamilyId) => {
  const mine = items.filter((i) => i.familyId === myFamilyId);
  return (mine.length ? mine : items).map((i) => i.id);
};

// הרכב הקבוצה שנבחרה: מבוגרים וגילאי ילדים (נשלח ל-AI)
export const getPeople = (items, selectedIds) => {
  let adults = 0;
  const childAges = [];
  items.filter((i) => selectedIds.includes(i.id)).forEach((i) => {
    if (i.age !== null) childAges.push(i.age);
    else adults += i.count;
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
  // נקודת המוצא למרחק מהמלון: הכתובת, ובלי כתובת שם המלון והעיר
  const hotelInfo = hotel ? { name: hotel.name || '', address: hotel.address || [hotel.name, hotel.destination].filter(Boolean).join(' ') } : null;
  const withHotel = (ctx) => ({ ...ctx, hotel: hotelInfo });

  if (hotel && prevHotel && hotel.id !== prevHotel.id) {
    return withHotel({ searchType: 'along_route', origin: { name: prevHotel.name, place: placeOf(prevHotel) }, destination: hotelPoint });
  }
  if (hotel && arrival) {
    return withHotel({ searchType: 'along_route', origin: { name: `שדה התעופה ${arrival.to}`, place: arrival.to }, destination: hotelPoint });
  }
  if (hotel && departure) {
    return withHotel({ searchType: 'along_route', origin: hotelPoint, destination: { name: `שדה התעופה ${departure.from}`, place: departure.from } });
  }
  return withHotel({ searchType: 'around_stay', origin: { name: '', place: '' }, destination: hotelPoint });
};

// חיפוש האתר הרשמי של המקום (בלי כתובת מומצאת: למודל אין גישה לרשת, אז פותחים חיפוש)
export const siteSearchUrl = (name, place) =>
  `https://www.google.com/search?q=${encodeURIComponent(`${name} ${place || ''} אתר רשמי`.replace(/\s+/g, ' ').trim())}`;

// בדיקה ידנית בחיפוש גוגל (בלי עלות ובלי לשמור תוצאות): שעות ומחירים לתאריך
export const googleSearchUrl = (name, place, date) => {
  const q = `${name} ${place || ''} שעות פתיחה ומחירי כניסה ${date ? date.split('-').reverse().join('/') : ''}`.replace(/\s+/g, ' ').trim();
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
};

// מסלול במפות מהמלון אל המקום: זמן ומרחק אמיתיים (ההערכה של ה-AI היא רק הערכה)
export const mapsFromHotelUrl = (hotelAddress, name, place) =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(hotelAddress)}&destination=${encodeURIComponent([name, place].filter(Boolean).join(' '))}&travelmode=driving`;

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
export const fetchSuggestions = async ({ familyId, trip, date, dayContext, people, interests, kidsFriendly, maxMinutes, userPrompt, stopType, exclude, existingActivities, signal }) => {
  const user = auth.currentUser;
  if (!user) throw new Error(ERROR_TEXT.unauthorized);
  const token = await user.getIdToken();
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
        interests,
        kidsFriendly: Boolean(kidsFriendly),
        maxMinutes: maxMinutes ?? null,
        context: {
          tripType: trip.tripType,
          date,
          origin: dayContext.origin,
          destination: dayContext.destination,
          hotel: dayContext.hotel || null,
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
