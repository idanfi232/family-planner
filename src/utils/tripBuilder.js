import { auth } from '../firebase';
import { addDays, createEmptyHotel, getCars, getFlightLegs, getTripDays, nightsBetween, normalizeFlights, formatShortDate } from './trips';
import { ERROR_TEXT } from './tripPlanner';

// בניית טיול עם AI (שלב 1): מסלול ברמת ערים ולילות, נסיעות בין ערים, והחלה על הטיול (מלונות זמניים + פעילויות נסיעה).
// לילות שכבר יש בהם מלון נשארים כמו שהם ("קבועים"); ה-AI מתכנן רק את הלילות הפנויים.

export const PACE_OPTIONS = [
  { id: 'relaxed', name: 'רגוע (1-2 ביום)' },
  { id: 'normal', name: 'רגיל (3-4 ביום)' },
  { id: 'packed', name: 'עמוס (5+ ביום)' },
];

// מקסימום נסיעה ביום מעבר, בדקות. null = בלי הגבלה
export const MAX_DRIVE_OPTIONS = [null, 120, 180, 240, 300];
export const maxDriveLabel = (m) => (m === null ? 'ללא הגבלה' : `עד ${m / 60} שעות`);

export const TRANSPORT_OPTIONS = [
  { id: 'car', name: 'רכב שכור' },
  { id: 'public', name: 'תחבורה ציבורית' },
];

export const newStopId = () => `st_${Math.random().toString(36).slice(2, 8)}`;
export const newWantedId = () => `w_${Math.random().toString(36).slice(2, 8)}`;

export const formatDuration = (minutes) => {
  const m = Math.round(Number(minutes) || 0);
  if (m < 60) return `${m} דק׳`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${h}:${String(rest).padStart(2, '0')} שעות`;
};

// מקטעי הלילות של הטיול לפי הסדר: "fixed" = מלון שכבר קיים (נעול), "gap" = לילות פנויים לתכנון
export const getNightSegments = (trip) => {
  const days = getTripDays(trip.startDate, trip.endDate);
  const nights = days.slice(0, -1);
  const hotels = (trip.hotels || []).filter((h) => h.checkIn && h.checkOut && h.checkOut > h.checkIn);
  const segments = [];
  nights.forEach((d) => {
    const hotel = hotels.find((h) => h.checkIn <= d && d < h.checkOut);
    const last = segments[segments.length - 1];
    if (hotel) {
      if (last && last.kind === 'fixed' && last.hotelId === hotel.id) last.to = addDays(d, 1);
      else segments.push({ kind: 'fixed', hotelId: hotel.id, city: hotel.destination || hotel.name || '', name: hotel.name || '', from: d, to: addDays(d, 1) });
    } else if (last && last.kind === 'gap') {
      last.to = addDays(d, 1);
    } else {
      segments.push({ kind: 'gap', from: d, to: addDays(d, 1) });
    }
  });
  return segments.map((s, index) => ({ ...s, index, nights: nightsBetween(s.from, s.to) }));
};

// טיסות ורכב שכבר בטיול, כנתונים קבועים לבקשה (טקסט קצר)
export const getFixedNotes = (trip) => {
  const notes = [];
  normalizeFlights(trip.flights || []).forEach((f) => {
    getFlightLegs(f).forEach((leg) => {
      if (!leg.depDate) return;
      notes.push(
        `טיסת ${leg.label}: ${[leg.from, leg.to].filter(Boolean).join(' אל ')}, המראה ${formatShortDate(leg.depDate)}${leg.depTime ? ` ${leg.depTime}` : ''}${leg.arrDate ? `, נחיתה ${formatShortDate(leg.arrDate)}${leg.arrTime ? ` ${leg.arrTime}` : ''}` : ''}`
      );
    });
  });
  getCars(trip).forEach((c) => {
    if (c.pickupDate && c.dropoffDate) notes.push(`רכב שכור מ-${formatShortDate(c.pickupDate)} עד ${formatShortDate(c.dropoffDate)}`);
  });
  return notes.slice(0, 10);
};

// ברירות מחדל להתחלה וסיום: נחיתה בטיסת ההלוך והמראה בטיסת החזרה (אם יש)
export const defaultPlaces = (trip) => {
  const legs = normalizeFlights(trip.flights || []).flatMap(getFlightLegs);
  const out = legs.find((l) => l.label === 'הלוך' && l.to);
  const back = legs.find((l) => l.label === 'חזור' && l.from);
  return { startPlace: out?.to || '', endPlace: back?.from || '' };
};

// הרצף הרציף של העצירות עם תאריכים: מלון קבוע או עצירה של ה-AI
export const buildSequence = (segments, gapStops) => {
  const seq = [];
  segments.forEach((seg) => {
    if (seg.kind === 'fixed') {
      seq.push({ id: `fx_${seg.hotelId}_${seg.index}`, kind: 'fixed', city: seg.city, name: seg.name, checkIn: seg.from, checkOut: seg.to, nights: seg.nights, segment: seg.index });
      return;
    }
    let cursor = seg.from;
    (gapStops[seg.index] || []).forEach((s) => {
      const out = addDays(cursor, Number(s.nights) || 1);
      seq.push({ ...s, kind: 'ai', checkIn: cursor, checkOut: out, segment: seg.index });
      cursor = out;
    });
  });
  return seq;
};

export const legKey = (a, b) => `${a.id}>${b.id}`;

// זוגות עצירות סמוכות שחסרה להן הערכת נסיעה (ושתי הערים ידועות)
export const missingLegPairs = (seq, legs) => {
  const pairs = [];
  for (let i = 0; i < seq.length - 1; i += 1) {
    const a = seq[i];
    const b = seq[i + 1];
    if (!a.city?.trim() || !b.city?.trim()) continue;
    if (a.city.trim() === b.city.trim()) continue;
    if (legs[legKey(a, b)]) continue;
    pairs.push({ key: legKey(a, b), from: a.city.trim(), to: b.city.trim(), date: b.checkIn });
  }
  return pairs;
};

export const gapBalance = (seg, stops) => seg.nights - (stops || []).reduce((n, s) => n + (Number(s.nights) || 0), 0);

export const directionsUrl = (from, to, transport = 'car') =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=${transport === 'public' ? 'transit' : 'driving'}`;

// מה ייווצר בטיול: מלון זמני לכל עצירה של ה-AI, ופעילות נסיעה ביום המעבר בין כל שתי עצירות סמוכות
// (שאחת מהן חדשה). פעילות נסיעה שכבר קיימת באותו יום לא נוצרת שוב
export const buildApplyPlan = ({ seq, legs, planId, transport, existingActivities }) => {
  const hotels = [];
  const activities = [];
  seq.forEach((stop, i) => {
    if (stop.kind !== 'ai') return;
    const hotel = createEmptyHotel(stop.checkIn, stop.checkOut);
    hotels.push({
      ...hotel,
      id: `hotel_${planId}_${i}`,
      name: `מלון ב${stop.city.trim()} (להשלים)`,
      destination: stop.city.trim(),
      placeholder: true,
      aiPlanId: planId,
    });
  });
  for (let i = 0; i < seq.length - 1; i += 1) {
    const a = seq[i];
    const b = seq[i + 1];
    if (a.kind === 'fixed' && b.kind === 'fixed') continue;
    if (!a.city?.trim() || !b.city?.trim() || a.city.trim() === b.city.trim()) continue;
    const date = b.checkIn;
    if (existingActivities.some((x) => x.kind === 'drive' && x.date === date)) continue;
    const leg = legs[legKey(a, b)] || null;
    const from = a.city.trim();
    const to = b.city.trim();
    const notes = [
      `נסיעה מ${from} ל${to}`,
      leg ? `כ-${formatDuration(leg.minutes)}${leg.km ? ` · ${leg.km} ק״מ` : ''} (הערכה, בלי נתוני תנועה חיים)` : '',
      leg?.note || '',
    ].filter(Boolean).join('\n');
    activities.push({
      id: `act_${planId}_${i}`,
      date,
      time: leg?.departTime || '09:00',
      title: `נסיעה מ${from} ל${to}`,
      link: directionsUrl(from, to, transport),
      notes,
      kind: 'drive',
      drive: { from, to, minutes: leg?.minutes ?? null, km: leg?.km ?? null },
      aiPlanId: planId,
    });
  }
  return { hotels, activities };
};

const BUILDER_ERRORS = {
  ...ERROR_TEXT,
  nothing_to_plan: 'אין לילות פנויים לתכנון: בכל הלילות כבר יש מלון.',
  no_route: 'ה-AI לא הצליח לבנות מסלול. נסו לשנות את הבקשה.',
  bad_date: 'התאריכים של הטיול לא תקינים.',
};

async function call(body, signal) {
  const user = auth.currentUser;
  if (!user) throw new Error(ERROR_TEXT.unauthorized);
  const token = await user.getIdToken();
  let res;
  try {
    res = await fetch('/api/trip-builder', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('אין חיבור לשרת. בדקו את הרשת ונסו שוב.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(BUILDER_ERRORS[data.error] || 'משהו השתבש בבניית הטיול. נסו שוב.');
  return data;
}

// מסלול ברמת ערים ולילות למקטעים הפנויים. מחזיר { [segmentIndex]: [{id, city, nights, why}] }
export async function fetchRoute({ familyId, trip, segments, inputs, people, kidsFriendly, signal }) {
  const data = await call({
    familyId,
    mode: 'route',
    context: {
      tripType: trip.tripType,
      startDate: trip.startDate,
      endDate: trip.endDate,
      startPlace: inputs.startPlace,
      endPlace: inputs.endPlace,
      segments: segments.map((s) => ({ kind: s.kind, city: s.city || '', from: s.from, to: s.to })),
      wanted: inputs.wanted.map((w) => ({ name: w.name, nights: w.nights || null, must: w.must })),
      avoid: inputs.avoid.split(/[,\n]/).map((x) => x.trim()).filter(Boolean),
      interests: inputs.interests,
      kidsFriendly,
      people,
      pace: inputs.pace,
      maxDriveMinutes: inputs.maxDriveMinutes,
      transport: inputs.transport,
      notes: getFixedNotes(trip),
      userPrompt: inputs.userPrompt,
    },
  }, signal);
  const out = {};
  (data.gaps || []).forEach((g) => {
    out[g.segment] = g.stops.map((s) => ({ id: newStopId(), city: s.city, nights: s.nights, why: s.why || '' }));
  });
  return out;
}

// הערכת נסיעה לזוגות ערים. מחזיר { [key]: {minutes, km, departTime, note} }
export async function fetchLegs({ familyId, pairs, transport, signal }) {
  const data = await call({
    familyId,
    mode: 'legs',
    context: { pairs: pairs.map((p) => ({ from: p.from, to: p.to, date: p.date })), transport },
  }, signal);
  const out = {};
  (data.legs || []).forEach((l) => {
    const pair = pairs[l.index];
    if (pair) out[pair.key] = { minutes: l.minutes, km: l.km, departTime: l.departTime, note: l.note };
  });
  return out;
}
