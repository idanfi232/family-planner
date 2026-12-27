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
      seq.push({ id: `fx_${seg.hotelId}_${seg.index}`, kind: 'fixed', hotelId: seg.hotelId, city: seg.city, name: seg.name, checkIn: seg.from, checkOut: seg.to, nights: seg.nights, segment: seg.index });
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

const addMinutesToTime = (time, minutes) => {
  const m = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!m || !Number.isFinite(minutes)) return '';
  const total = (Number(m[1]) * 60 + Number(m[2]) + Math.round(minutes)) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const actPlaceUrl = (title, city) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${title} ${city}`.trim())}`;

// קבוצות ימים לפי עצירה (מלון קבוע או עצירה של ה-AI): לכל יום סוג (הגעה/מעבר/יציאה/מלא), נתונים קבועים
// (טיסות, רכב, נסיעת המעבר) ופעילויות שכבר קיימות. יום שכבר יש בו פעילויות הוא נעול ולא מתוכנן
export const buildDayGroups = ({ trip, seq, legs, activities, startPlace = '', endPlace = '' }) => {
  const legsInfo = normalizeFlights(trip.flights || []).flatMap(getFlightLegs);
  const cars = getCars(trip);
  const groups = [];
  seq.forEach((stop, i) => {
    const city = (stop.city || '').trim();
    if (!city) return;
    const last = i === seq.length - 1;
    const dates = getTripDays(stop.checkIn, last ? trip.endDate : addDays(stop.checkOut, -1));
    const hotel = (trip.hotels || []).find((h) => h.id === stop.hotelId);
    const lodging = hotel ? [hotel.name, hotel.address].filter(Boolean).join(', ') : '';
    const days = dates.map((date) => {
      const notes = [];
      let kind = 'full';
      const prev = seq[i - 1];
      if (date === trip.startDate) kind = 'arrival';
      else if (date === trip.endDate) kind = 'departure';
      else if (date === stop.checkIn && prev && (prev.city || '').trim() !== city) kind = 'move';
      legsInfo.forEach((l) => {
        if (l.depDate === date) notes.push(`טיסת ${l.label}: המראה${l.depTime ? ` ב-${l.depTime}` : ''}`);
        if (l.arrDate === date) notes.push(`טיסת ${l.label}: נחיתה${l.arrTime ? ` ב-${l.arrTime}` : ''}${l.to ? ` ב${l.to}` : ''}`);
      });
      cars.forEach((c) => {
        if (c.pickupDate === date) notes.push(`איסוף רכב שכור${c.pickupTime ? ` ב-${c.pickupTime}` : ''}`);
        if (c.dropoffDate === date) notes.push(`החזרת רכב שכור${c.dropoffTime ? ` ב-${c.dropoffTime}` : ''}`);
      });
      if (kind === 'move' && prev) {
        const leg = legs[legKey(prev, stop)];
        if (leg) {
          const dep = leg.departTime || '09:00';
          notes.push(`נסיעה מ${prev.city.trim()} ביציאה ב-${dep}, כ-${formatDuration(leg.minutes)}${addMinutesToTime(dep, leg.minutes) ? ` (הגעה בערך ב-${addMinutesToTime(dep, leg.minutes)})` : ''}`);
        }
      }
      const existing = activities.filter((a) => a.date === date && !a.aiPlanId).map((a) => ({ time: a.time || '', title: a.title || '' }));
      const locked = existing.some((e) => !/^נסיעה מ/.test(e.title));
      // ימים עם נסיעה מקבלים קטע נפרד של עצירות בדרך: הגעה, מעבר בין עצירות ויציאה
      // ביום ההגעה וביום היציאה הקטע קיים תמיד, גם לפני שהוזנה נקודת ההתחלה או הסיום
      let drive = null;
      if (date === trip.startDate) drive = { from: startPlace.trim(), to: city, edit: 'startPlace' };
      else if (date === trip.endDate) drive = { from: city, to: endPlace.trim(), edit: 'endPlace' };
      else if (date === stop.checkIn && prev && (prev.city || '').trim() && prev.city.trim() !== city) drive = { from: prev.city.trim(), to: city };
      return { date, kind, notes, existing, locked, drive };
    });
    groups.push({ id: stop.id, city, stop, lodging, days });
  });
  return groups;
};

// בקשת פעילויות ליום אחד ולקטע אחד: section = 'stay' (באזור הלינה) או 'road' (עצירות בדרך).
// לכל יום בקשה נפרדת, עם הבקשה של מקום הלינה ושל היום עצמו. מחזיר [{id,section,time,title,durationMinutes,description,detourMinutes}]
export async function fetchDays({ familyId, trip, group, day, section, inputs, people, kidsFriendly, stayPrompt, dayPrompt, signal }) {
  const data = await call({
    familyId,
    mode: 'days',
    context: {
      city: group.city,
      lodging: group.lodging,
      section,
      route: section === 'road' ? day.drive : null,
      tripType: trip.tripType,
      days: [{ date: day.date, kind: day.kind, notes: day.notes, existing: day.existing, want: day.want || null, avoid: day.avoid || [] }],
      interests: inputs.interests,
      kidsFriendly,
      people,
      pace: inputs.pace,
      transport: inputs.transport,
      avoid: inputs.avoid.split(/[,\n]/).map((x) => x.trim()).filter(Boolean),
      maxMinutes: inputs.maxMinutes ?? null,
      stayPrompt,
      userPrompt: dayPrompt,
    },
  }, signal);
  return (data.days?.[day.date] || []).map((a) => ({
    id: newStopId(),
    section,
    time: a.time,
    title: a.title,
    durationMinutes: a.durationMinutes,
    description: a.description,
    detourMinutes: a.detourMinutes ?? null,
    distanceMinutes: a.distanceMinutes ?? null,
  }));
}

// מילוי פרטי מלון לפי שם וחדר (ידע של המודל, בלי חיפוש ברשת)
export async function fetchHotelDetails({ familyId, name, city, roomName, options, signal }) {
  const data = await call({ familyId, mode: 'hotel', context: { name, city, roomName, options } }, signal);
  return data.hotel;
}

// האם הצעה חדשה שמרה על כל העצירות הנעולות (אותה עיר, אותו מספר לילות)
export const keepsLockedStops = (oldStops, newStops) =>
  (oldStops || []).filter((s) => s.locked).every((s) => newStops.some((n) => n.city.trim() === s.city.trim() && n.nights === s.nights));

export const newActivityItem = (section = 'stay') => ({ id: newStopId(), section, time: '', title: '', durationMinutes: null, description: '' });

export const gapBalance = (seg, stops) => seg.nights - (stops || []).reduce((n, s) => n + (Number(s.nights) || 0), 0);

export const directionsUrl = (from, to, transport = 'car') =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=${transport === 'public' ? 'transit' : 'driving'}`;

// מה ייווצר בטיול: מלון זמני לכל עצירה של ה-AI, ופעילות נסיעה ביום המעבר בין כל שתי עצירות סמוכות
// (שאחת מהן חדשה). פעילות נסיעה שכבר קיימת באותו יום לא נוצרת שוב
export const buildApplyPlan = ({ seq, legs, planId, transport, existingActivities, dayPlans = {}, groups = [] }) => {
  const hotels = [];
  const activities = [];
  seq.forEach((stop, i) => {
    // manual = עיר שהוקלדה כשמדלגים על המסלול: בלי מלון זמני ובלי פעילות נסיעה
    if (stop.kind !== 'ai' || stop.manual) return;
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
    if ((a.kind === 'fixed' && b.kind === 'fixed') || a.manual || b.manual) continue;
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
  // פעילויות היום שתוכננו (רק ימים שהעיר שלהם עדיין תואמת, ושאין בהם כבר פעילויות של המשתמש)
  groups.forEach((g) => {
    g.days.forEach((d) => {
      const plan = dayPlans[d.date];
      if (!plan || plan.city !== g.city) return;
      // ביום עם פעילויות קיימות מוסיפים רק את העצירות בדרך
      plan.items.filter((a) => a.title.trim() && (!d.locked || a.section === 'road')).forEach((a, n) => {
        const onRoad = a.section === 'road' && d.drive;
        activities.push({
          ...(onRoad && a.detourMinutes ? { routeStop: { detourMinutes: a.detourMinutes } } : {}),
          id: `act_${planId}_${d.date}_${n}`,
          date: d.date,
          time: a.time || '',
          title: a.title.trim(),
          link: actPlaceUrl(a.title.trim(), g.city),
          notes: [onRoad ? `עצירה בדרך מ${d.drive.from} ל${d.drive.to}` : '', a.description, a.durationMinutes ? `משך משוער: ${formatDuration(a.durationMinutes)}` : '', 'הצעת AI: כדאי לבדוק שעות פתיחה ומחירים'].filter(Boolean).join('\n'),
          aiPlanId: planId,
        });
      });
    });
  });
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
// onlyGap: לתכנן מחדש רק את הקטע הזה (שאר הקטעים נשלחים כקבועים); current: המסלול הנוכחי (עם נעילות); extraPrompt: בקשה לקטע
export async function fetchRoute({ familyId, trip, segments, inputs, people, kidsFriendly, current = {}, onlyGap = null, extraPrompt = '', signal }) {
  const data = await call({
    familyId,
    mode: 'route',
    context: {
      tripType: trip.tripType,
      startDate: trip.startDate,
      endDate: trip.endDate,
      startPlace: inputs.startPlace,
      endPlace: inputs.endPlace,
      segments: segments.map((s) => {
        const now = current[s.index] || [];
        if (s.kind === 'gap' && onlyGap !== null && s.index !== onlyGap) {
          return { kind: 'fixed', city: now.map((x) => x.city).filter(Boolean).join(' ← '), from: s.from, to: s.to };
        }
        return {
          kind: s.kind,
          city: s.city || '',
          from: s.from,
          to: s.to,
          current: s.kind === 'gap' ? now.map((x) => ({ city: x.city, nights: x.nights, locked: Boolean(x.locked) })) : undefined,
        };
      }),
      wanted: inputs.wanted.map((w) => ({ name: w.name, nights: w.nights || null, must: w.must })),
      avoid: inputs.avoid.split(/[,\n]/).map((x) => x.trim()).filter(Boolean),
      interests: inputs.interests,
      kidsFriendly,
      people,
      pace: inputs.pace,
      maxDriveMinutes: inputs.maxDriveMinutes,
      transport: inputs.transport,
      notes: getFixedNotes(trip),
      userPrompt: [inputs.userPrompt, extraPrompt].filter(Boolean).join('. '),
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
