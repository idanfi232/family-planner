import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Sparkles, Plus, Trash2, Check, Lock, Hotel, ChevronUp, ChevronDown, Car, Loader2, ExternalLink, Minus, Unlock, RefreshCw } from 'lucide-react';
import TripSheet, { fieldClass } from './TripSheet';
import { formatShortDate, formatTripRange } from '../utils/trips';
import { INTERESTS, DISTANCE_OPTIONS, distanceLabel, getPlannerMembers, defaultMemberIds, getPeople, describePeople } from '../utils/tripPlanner';
import {
  PACE_OPTIONS,
  MAX_DRIVE_OPTIONS,
  maxDriveLabel,
  TRANSPORT_OPTIONS,
  newStopId,
  newWantedId,
  formatDuration,
  getNightSegments,
  getFixedNotes,
  defaultPlaces,
  buildSequence,
  legKey,
  missingLegPairs,
  gapBalance,
  directionsUrl,
  buildApplyPlan,
  fetchRoute,
  fetchLegs,
  keepsLockedStops,
  buildDayGroups,
  fetchDays,
  newActivityItem,
} from '../utils/tripBuilder';

// בניית טיול עם AI, שלב 1: פרטים והעדפות, מסלול (ערים ולילות) עם עריכה והערכות נסיעה, והחלה על הטיול.
// מה שכבר בטיול (מלונות עם תאריכים, פעילויות) לא משתנה: ה-AI משלים רק את הלילות הפנויים.
const chip = (on, tone = 'sky') =>
  `inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
    on ? (tone === 'purple' ? 'border-purple-500 bg-purple-100 text-purple-800' : 'border-sky-500 bg-sky-100 text-sky-800') : 'border-slate-200 bg-white text-slate-600'
  }`;

const sectionTitle = 'text-xs font-semibold text-slate-500';

function LegRow({ leg, from, to, transport, loading, onChange }) {
  if (!leg) {
    return (
      <div className="flex items-center gap-1.5 ps-3 text-xs font-semibold text-slate-400">
        <Car className="h-3.5 w-3.5" /> {loading ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> מחשב נסיעה…</> : 'אין הערכת נסיעה עדיין'}
      </div>
    );
  }
  return (
    <div className="space-y-1 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-3 py-2 text-xs text-amber-900">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Car className="h-3.5 w-3.5 shrink-0" />
        <span className="font-bold">נסיעה</span>
        <span>{formatDuration(leg.minutes)}{leg.km ? ` · ${leg.km} ק״מ` : ''}</span>
        <label className="inline-flex items-center gap-1">
          <span className="font-semibold">יציאה</span>
          <input
            type="time"
            value={leg.departTime || ''}
            onChange={(e) => onChange({ departTime: e.target.value })}
            className="rounded-lg border border-amber-300 bg-white px-1.5 py-0.5 text-xs text-slate-800"
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <input
            type="number"
            min="1"
            value={leg.minutes}
            onChange={(e) => onChange({ minutes: Math.max(1, Math.round(Number(e.target.value)) || 1) })}
            className="w-16 rounded-lg border border-amber-300 bg-white px-1.5 py-0.5 text-xs text-slate-800"
            aria-label="דקות נסיעה"
          />
          <span>דק׳</span>
        </label>
        <a href={directionsUrl(from, to, transport)} target="_blank" rel="noopener noreferrer" className="ms-auto inline-flex items-center gap-1 font-bold text-sky-700 hover:underline">
          בדוק במפות <ExternalLink className="h-3 w-3" />
        </a>
      </div>
      {leg.note && <p className="text-[11px] leading-relaxed text-amber-800">{leg.note}</p>}
      <p className="text-[11px] text-amber-700">הערכה של AI, בלי נתוני תנועה חיים</p>
    </div>
  );
}

export default function TripAIBuilder({ trip, members = [], familyId, myFamilyId, activities = [], onApply, onClose }) {
  const storeKey = `family-planner-ai-build-${trip.id}`;
  const segments = useMemo(() => getNightSegments(trip), [trip]);
  const segSig = JSON.stringify(segments.map((s) => [s.kind, s.from, s.to, s.hotelId || '']));
  const items = useMemo(() => getPlannerMembers(trip, members), [trip, members]);
  const gaps = segments.filter((s) => s.kind === 'gap');

  // טיוטה שמורה במכשיר (רק אם מבנה הלילות והמלונות לא השתנה מאז)
  const [saved] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem(storeKey) || 'null');
      return s && s.sig === segSig ? s : null;
    } catch {
      return null;
    }
  });
  const [inputs, setInputs] = useState(() => saved?.inputs || {
    ...defaultPlaces(trip),
    wanted: [],
    avoid: '',
    memberIds: defaultMemberIds(items, myFamilyId),
    interests: [],
    kidsOverride: null,
    pace: 'normal',
    maxDriveMinutes: null,
    transport: 'car',
    userPrompt: '',
  });
  const [gapStops, setGapStops] = useState(() => saved?.gapStops || {});
  const [legs, setLegs] = useState(() => saved?.legs || {});
  const [dayPlans, setDayPlans] = useState(() => saved?.dayPlans || {}); // { [date]: {city, items} }
  // עותק עדכני מיד, כדי שבקשות שרצות בזו אחר זו יראו את התוצאות של הקודמות
  const plansRef = useRef(dayPlans);
  const updatePlans = (fn) => {
    plansRef.current = fn(plansRef.current);
    setDayPlans(plansRef.current);
  };
  const [running, setRunning] = useState(false);
  const [picks, setPicks] = useState(() => saved?.picks || {}); // אטרקציות לכל יום וקטע (ברירת מחדל: הבחירה במסך הראשון)
  const [openPicks, setOpenPicks] = useState('');
  const [distances, setDistances] = useState(() => saved?.distances || {}); // מרחק / סטייה מקסימליים לכל יום וקטע
  const [skipRoute, setSkipRoute] = useState(() => Boolean(saved?.skipRoute)); // ישר לתכנון ימים, בלי שלב המסלול
  const [manualCities, setManualCities] = useState(() => saved?.manualCities || {}); // { [segmentIndex]: city }
  const [groupNotes, setGroupNotes] = useState(() => saved?.groupNotes || {}); // בקשות: לפי מקום לינה (id) ולפי יום וקטע (date:section)
  const [gapNotes, setGapNotes] = useState({}); // בקשה לקטע לילות בודד
  const [dayLoading, setDayLoading] = useState(''); // date:section או id של פעילות שמוחלפת
  const [step, setStep] = useState(() => (['route', 'days'].includes(saved?.step) && saved?.gapStops ? saved.step : 'inputs'));
  const [routeLoading, setRouteLoading] = useState(false);
  const [legsLoading, setLegsLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify({ sig: segSig, inputs, gapStops, legs, step, dayPlans, groupNotes, picks, skipRoute, manualCities, distances }));
    } catch {
      // אחסון מלא או חסום: ממשיכים בלי לשמור
    }
  }, [storeKey, segSig, inputs, gapStops, legs, step, dayPlans, groupNotes, picks, skipRoute, manualCities, distances]);

  const set = (patch) => setInputs((prev) => ({ ...prev, ...patch }));
  const people = getPeople(items, inputs.memberIds);
  const kidsFriendly = inputs.kidsOverride ?? people.childAges.length > 0;
  const seq = useMemo(() => buildSequence(segments, gapStops), [segments, gapStops]);
  const aiStops = seq.filter((s) => s.kind === 'ai');
  const missing = step === 'route' ? missingLegPairs(seq, legs) : [];
  const unbalanced = gaps.some((g) => gapBalance(g, gapStops[g.index]) !== 0);
  const canBuild = !routeLoading && gaps.length > 0 && people.adults + people.childAges.length > 0;
  const canApply = !routeLoading && !applying && aiStops.length > 0 && !unbalanced && aiStops.every((s) => s.city.trim());
  const fixedNotes = getFixedNotes(trip);
  const { startPlace, endPlace } = inputs;
  // בדילוג: כל קטע לילות בלי מלון הוא עצירה אחת, בעיר שהמשתמש מקליד
  const daysSeq = useMemo(() => {
    if (!skipRoute) return seq;
    const manual = {};
    segments.filter((s) => s.kind === 'gap').forEach((s) => {
      manual[s.index] = [{ id: `man_${s.index}`, city: manualCities[s.index] || '', nights: s.nights, manual: true }];
    });
    return buildSequence(segments, manual);
  }, [skipRoute, seq, segments, manualCities]);
  const groups = useMemo(
    () => (step === 'days' ? buildDayGroups({ trip, seq: daysSeq, legs, activities, startPlace, endPlace }) : []),
    [step, trip, daysSeq, legs, activities, startPlace, endPlace]
  );
  const hasDayItems = Object.values(dayPlans).some((p) => p.items.length > 0);
  const canApplyDays = !applying && (skipRoute ? hasDayItems : !unbalanced && seq.every((s) => s.city.trim()) && (aiStops.length > 0 || hasDayItems));

  // תכנון יום וקטע אחד (באזור הלינה / בדרך), או החלפת פעילות אחת. פעילויות נעולות נשארות ונשלחות כמידע קבוע
  const PACE_MAX = { relaxed: 2, normal: 4, packed: 6 };
  const sectionOf = (x) => x.section || 'stay';
  const itemsOf = (date, city) => (plansRef.current[date]?.city === city ? plansRef.current[date].items : []);
  const planSection = async (group, day, section, { replaceId = null } = {}) => {
    const items = itemsOf(day.date, group.city);
    const mine = items.filter((x) => sectionOf(x) === section);
    const kept = replaceId ? mine.filter((x) => x.id !== replaceId) : mine.filter((x) => x.locked);
    const max = section === 'road' ? 3 : PACE_MAX[inputs.pace];
    const want = replaceId ? 1 : kept.length ? max - kept.length : null;
    if (want !== null && want < 1) return true;
    const others = items.filter((x) => sectionOf(x) !== section);
    const elsewhere = group.days.filter((d) => d.date !== day.date).flatMap((d) => itemsOf(d.date, group.city));
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setDayLoading(replaceId || `${day.date}:${section}`);
    setError('');
    try {
      const result = await fetchDays({
        familyId,
        trip,
        group,
        section,
        day: {
          ...day,
          existing: [...day.existing, ...[...others, ...kept].map((x) => ({ time: x.time, title: x.title }))],
          want,
          avoid: [...mine, ...elsewhere].map((x) => x.title).filter(Boolean).slice(0, 40),
        },
        inputs: { ...inputs, interests: picks[`${day.date}:${section}`] ?? inputs.interests, maxMinutes: distances[`${day.date}:${section}`] ?? null },
        people,
        kidsFriendly,
        stayPrompt: groupNotes[group.id] || '',
        dayPrompt: groupNotes[`${day.date}:${section}`] || '',
        signal: ctrl.signal,
      });
      if (!result.length) return true;
      updatePlans((prev) => {
        const now = prev[day.date]?.city === group.city ? prev[day.date].items : [];
        const stay = now.filter((x) => (sectionOf(x) !== section ? true : replaceId ? x.id !== replaceId : x.locked));
        const next = [...stay, ...result].sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
        return { ...prev, [day.date]: { city: group.city, items: next } };
      });
      return true;
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err.message || 'לא הצלחנו לתכנן את היום.');
      return false;
    } finally {
      if (abortRef.current === ctrl) setDayLoading('');
    }
  };
  // כמה ימים בזה אחר זה, בקשה נפרדת לכל יום וקטע. עוצרים בכשל הראשון (למשל מכסה שנגמרה)
  const planMany = async (list) => {
    setRunning(true);
    for (const group of list) {
      for (const day of group.days) {
        const { drive } = day;
        const sections = [
          ...(drive?.from && drive.to && drive.from !== drive.to ? ['road'] : []),
          ...(day.locked ? [] : ['stay']),
        ];
        for (const section of sections) {
          // eslint-disable-next-line no-await-in-loop
          if (!(await planSection(group, day, section))) {
            setRunning(false);
            return;
          }
        }
      }
    }
    setRunning(false);
  };
  const setDayItems = (date, city, fn) => updatePlans((prev) => ({ ...prev, [date]: { city, items: fn(prev[date]?.city === city ? prev[date].items : []) } }));

  const toggleIn = (key, id) => set({ [key]: inputs[key].includes(id) ? inputs[key].filter((x) => x !== id) : [...inputs[key], id] });
  const toggleMember = (id) => {
    if (inputs.memberIds.includes(id) && inputs.memberIds.length === 1) return;
    toggleIn('memberIds', id);
  };
  const updateWanted = (id, patch) => set({ wanted: inputs.wanted.map((w) => (w.id === id ? { ...w, ...patch } : w)) });

  const loadLegs = async (pairs) => {
    if (!pairs.length) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLegsLoading(true);
    try {
      const result = await fetchLegs({ familyId, pairs, transport: inputs.transport, signal: ctrl.signal });
      setLegs((prev) => ({ ...prev, ...result }));
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err.message || 'לא הצלחנו להעריך את הנסיעות.');
    } finally {
      if (abortRef.current === ctrl) setLegsLoading(false);
    }
  };

  // תכנון מסלול: כולו, או רק קטע אחד (onlyGap) עם בקשה משלו. עצירות נעולות חייבות להישאר כמו שהן
  const buildRoute = async (onlyGap = null, extraPrompt = '') => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSkipRoute(false);
    setRouteLoading(true);
    setError('');
    try {
      const current = {};
      segments.forEach((sg) => {
        if (sg.kind !== 'gap') return;
        const list = gapStops[sg.index] || [];
        current[sg.index] = onlyGap === null ? list.filter((x) => x.locked) : list;
      });
      const result = await fetchRoute({ familyId, trip, segments, inputs, people, kidsFriendly, current, onlyGap, extraPrompt, signal: ctrl.signal });
      const merged = { ...gapStops };
      const keys = Object.keys(result);
      for (const key of keys) {
        const old = gapStops[key] || [];
        if (!keepsLockedStops(old, result[key])) throw new Error('ה-AI שינה עצירה נעולה. נסו שוב או שנו את הבקשה.');
        // עצירה נעולה שומרת את המזהה והנעילה שלה
        merged[key] = result[key].map((n) => {
          const same = old.find((o) => o.locked && o.city.trim() === n.city.trim() && o.nights === n.nights);
          return same ? { ...n, id: same.id, locked: true } : n;
        });
      }
      const nextSeq = buildSequence(segments, merged);
      const keep = {};
      nextSeq.slice(0, -1).forEach((a, i) => {
        const k = legKey(a, nextSeq[i + 1]);
        if (legs[k]) keep[k] = legs[k];
      });
      setGapStops(merged);
      setLegs(keep);
      setStep('route');
      setRouteLoading(false);
      await loadLegs(missingLegPairs(nextSeq, keep));
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err.message || 'משהו השתבש בבניית המסלול.');
    } finally {
      if (abortRef.current === ctrl) setRouteLoading(false);
    }
  };

  const updateStop = (segIndex, id, patch) => {
    setGapStops((prev) => ({ ...prev, [segIndex]: (prev[segIndex] || []).map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
    if (patch.city !== undefined) setLegs((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.split('>').includes(id))));
  };
  const moveStop = (segIndex, id, dir) =>
    setGapStops((prev) => {
      const list = [...(prev[segIndex] || [])];
      const i = list.findIndex((s) => s.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return prev;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...prev, [segIndex]: list };
    });
  const removeStop = (segIndex, id) => setGapStops((prev) => ({ ...prev, [segIndex]: (prev[segIndex] || []).filter((s) => s.id !== id) }));
  const addStop = (segIndex) => setGapStops((prev) => ({ ...prev, [segIndex]: [...(prev[segIndex] || []), { id: newStopId(), city: '', nights: 1, why: '' }] }));
  const setLeg = (key, patch) => setLegs((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const apply = async () => {
    if (missing.length && !window.confirm(`חסרות הערכות נסיעה (${missing.length}). נסיעות בלי הערכה ייווצרו בלי זמן ומרחק. להמשיך?`)) return;
    const planId = `ai${Date.now().toString(36)}`;
    const planSeq = step === 'days' ? daysSeq : seq;
    const plan = buildApplyPlan({ seq: planSeq, legs, planId, transport: inputs.transport, existingActivities: activities, dayPlans, groups: groups.length ? groups : buildDayGroups({ trip, seq: planSeq, legs, activities, startPlace, endPlace }) });
    const driveCount = plan.activities.filter((a) => a.kind === 'drive').length;
    if (!window.confirm(`ייווצרו ${plan.hotels.length} מקומות לינה זמניים, ${driveCount} נסיעות בין ערים ו-${plan.activities.length - driveCount} פעילויות. מה שכבר קיים בטיול לא ישתנה. להמשיך?`)) return;
    setApplying(true);
    const ok = await onApply(plan);
    setApplying(false);
    if (ok) {
      try {
        localStorage.removeItem(storeKey);
      } catch {
        // לא חשוב
      }
      onClose();
    }
  };

  // ---------- מסך 1: פרטים והעדפות ----------
  const inputsView = (
    <>
      <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
        <Sparkles className="me-1 inline h-3.5 w-3.5 text-sky-600" />
        {formatTripRange(trip)} · התאריכים נלקחים מהטיול (לשינוי: עריכת הטיול). הלילות שכבר יש בהם מלון לא ישתנו, ה-AI משלים רק את הפנויים ({gaps.reduce((n, g) => n + g.nights, 0)} לילות).
      </div>
      {fixedNotes.length > 0 && (
        <div className="space-y-0.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
          <div className={sectionTitle}>קבוע בטיול (ה-AI מתחשב בזה)</div>
          {fixedNotes.map((n) => <div key={n} className="flex items-start gap-1"><Lock className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />{n}</div>)}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-semibold text-slate-600">
          איפה מתחילים
          <input value={inputs.startPlace} onChange={(e) => set({ startPlace: e.target.value })} placeholder="עיר או שדה תעופה" className={fieldClass} />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          איפה מסיימים
          <input value={inputs.endPlace} onChange={(e) => set({ endPlace: e.target.value })} placeholder="עיר או שדה תעופה" className={fieldClass} />
        </label>
      </div>

      <div className="space-y-1.5">
        <div className={sectionTitle}>ערים ומקומות שרוצים לכלול</div>
        {inputs.wanted.map((w) => (
          <div key={w.id} className="flex items-center gap-1.5">
            <input value={w.name} onChange={(e) => updateWanted(w.id, { name: e.target.value })} placeholder="עיר או אזור" className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm" />
            <input
              type="number"
              min="1"
              max="30"
              value={w.nights || ''}
              onChange={(e) => updateWanted(w.id, { nights: Math.round(Number(e.target.value)) || null })}
              placeholder="לילות"
              className="w-16 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm"
              aria-label="לילות"
            />
            <button type="button" onClick={() => updateWanted(w.id, { must: !w.must })} className={chip(w.must)} aria-pressed={w.must}>
              {w.must ? 'חובה' : 'אם אפשר'}
            </button>
            <button type="button" onClick={() => set({ wanted: inputs.wanted.filter((x) => x.id !== w.id) })} className="rounded-lg p-1 text-rose-600 hover:bg-rose-50" aria-label="מחק">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => set({ wanted: [...inputs.wanted, { id: newWantedId(), name: '', nights: null, must: true }] })} className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100">
          <Plus className="h-3.5 w-3.5" /> הוסף מקום
        </button>
      </div>

      <label className="block text-xs font-semibold text-slate-600">
        מקומות להימנע מהם (מופרדים בפסיק)
        <input value={inputs.avoid} onChange={(e) => set({ avoid: e.target.value })} className={fieldClass} />
      </label>

      {items.length > 1 && (
        <div className="space-y-1">
          <div className={sectionTitle}>מי יוצא</div>
          <div className="flex flex-wrap gap-1.5">
            {items.map((m) => (
              <button key={m.id} type="button" aria-pressed={inputs.memberIds.includes(m.id)} onClick={() => toggleMember(m.id)} className={chip(inputs.memberIds.includes(m.id))}>
                {m.name}{m.age !== null ? ` · ${m.age}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
        <span>{describePeople(people) || 'אין משתתפים'}</span>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={kidsFriendly} onChange={(e) => set({ kidsOverride: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-sky-600" />
          מתאים לילדים
        </label>
      </div>

      <div className="space-y-1">
        <div className={sectionTitle}>מה חשוב (אפשר כמה)</div>
        <div className="flex flex-wrap gap-1.5">
          {INTERESTS.map((q) => (
            <button key={q.id} type="button" aria-pressed={inputs.interests.includes(q.id)} onClick={() => toggleIn('interests', q.id)} className={chip(inputs.interests.includes(q.id))}>
              {inputs.interests.includes(q.id) && <Check className="h-3 w-3" />}{q.name}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <div className={sectionTitle}>קצב</div>
        <div className="flex flex-wrap gap-1.5">
          {PACE_OPTIONS.map((p) => <button key={p.id} type="button" aria-pressed={inputs.pace === p.id} onClick={() => set({ pace: p.id })} className={chip(inputs.pace === p.id)}>{p.name}</button>)}
        </div>
      </div>
      <div className="space-y-1">
        <div className={sectionTitle}>מקסימום נסיעה ביום מעבר</div>
        <div className="flex flex-wrap gap-1.5">
          {MAX_DRIVE_OPTIONS.map((m) => <button key={String(m)} type="button" aria-pressed={inputs.maxDriveMinutes === m} onClick={() => set({ maxDriveMinutes: m })} className={chip(inputs.maxDriveMinutes === m, 'purple')}>{maxDriveLabel(m)}</button>)}
        </div>
      </div>
      <div className="space-y-1">
        <div className={sectionTitle}>תחבורה</div>
        <div className="flex flex-wrap gap-1.5">
          {TRANSPORT_OPTIONS.map((t) => <button key={t.id} type="button" aria-pressed={inputs.transport === t.id} onClick={() => set({ transport: t.id })} className={chip(inputs.transport === t.id)}>{t.name}</button>)}
        </div>
      </div>

      <label className="block text-xs font-semibold text-slate-500">
        בקשות למסלול: ערים ולילות (לימים יש בקשה נפרדת לכל יום)
        <textarea
          value={inputs.userPrompt}
          maxLength={400}
          rows={3}
          onChange={(e) => set({ userPrompt: e.target.value })}
          placeholder="למשל: רוצים כמה ימים רגועים ליד המים באמצע הטיול"
          className="mt-1 w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
      </label>
      {gaps.length === 0 && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">בכל הלילות של הטיול כבר יש מלון. אפשר לעבור ישר לתכנון הימים.</p>}
    </>
  );

  // ---------- מסך 2: מסלול ----------
  const renderLeg = (idx) => {
    const a = seq[idx];
    const b = seq[idx + 1];
    if (!b || !a.city?.trim() || !b.city?.trim() || a.city.trim() === b.city.trim()) return null;
    const key = legKey(a, b);
    return (
      <LegRow
        key={`leg_${key}`}
        leg={legs[key]}
        from={a.city.trim()}
        to={b.city.trim()}
        transport={inputs.transport}
        loading={legsLoading}
        onChange={(patch) => setLeg(key, patch)}
      />
    );
  };

  const routeView = (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={!canBuild} onClick={() => buildRoute()} className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50">
          {routeLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} הצע מסלול חדש
        </button>
        {missing.length > 0 && (
          <button type="button" disabled={legsLoading} onClick={() => loadLegs(missing)} className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50">
            {legsLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Car className="h-3.5 w-3.5" />} חשב נסיעות ({missing.length})
          </button>
        )}
      </div>
      <p className="text-xs text-slate-500">אפשר לשנות ערים, לילות וסדר, ולהוסיף או למחוק עצירות. מה שנעול (מלון שכבר בטיול) לא משתנה. ההצעות והנסיעות הן הערכות של AI.</p>

      {segments.map((seg) => {
        if (seg.kind === 'fixed') {
          const idx = seq.findIndex((s) => s.segment === seg.index);
          return (
            <React.Fragment key={`seg_${seg.index}`}>
              <div className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-100 px-3 py-2">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div className="min-w-0 flex-1">
                  <div className="break-words text-sm font-bold text-slate-800">{seg.name || seg.city || 'מלון קיים'}</div>
                  <div className="text-xs text-slate-500">{formatShortDate(seg.from)} – {formatShortDate(seg.to)} · {seg.nights} לילות · קיים בטיול</div>
                </div>
              </div>
              {renderLeg(idx)}
            </React.Fragment>
          );
        }
        const stops = gapStops[seg.index] || [];
        const balance = gapBalance(seg, stops);
        return (
          <div key={`seg_${seg.index}`} className="space-y-2 rounded-2xl border-2 border-sky-200 bg-sky-50/40 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-900">לילות לתכנון · {formatShortDate(seg.from)} – {formatShortDate(seg.to)}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${balance === 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                {stops.reduce((n, s) => n + (Number(s.nights) || 0), 0)}/{seg.nights} לילות
              </span>
            </div>
            {stops.map((s, i) => {
              const idx = seq.findIndex((x) => x.id === s.id);
              const st = seq[idx];
              return (
                <React.Fragment key={s.id}>
                  <div className="space-y-1.5 rounded-xl border border-sky-200 bg-white p-2.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        value={s.city}
                        onChange={(e) => updateStop(seg.index, s.id, { city: e.target.value })}
                        placeholder="עיר או אזור"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold"
                      />
                      <button type="button" onClick={() => updateStop(seg.index, s.id, { locked: !s.locked })} aria-pressed={Boolean(s.locked)} className={`rounded-lg p-1 ${s.locked ? 'bg-amber-100 text-amber-700' : 'text-slate-400 hover:bg-slate-100'}`} aria-label={s.locked ? 'בטל נעילה' : 'נעל עצירה'}>
                        {s.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                      </button>
                      <button type="button" disabled={i === 0} onClick={() => moveStop(seg.index, s.id, -1)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="הזז למעלה"><ChevronUp className="h-4 w-4" /></button>
                      <button type="button" disabled={i === stops.length - 1} onClick={() => moveStop(seg.index, s.id, 1)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="הזז למטה"><ChevronDown className="h-4 w-4" /></button>
                      <button type="button" onClick={() => removeStop(seg.index, s.id)} className="rounded-lg p-1 text-rose-600 hover:bg-rose-50" aria-label="מחק עצירה"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                      <span>{st ? `${formatShortDate(st.checkIn)} – ${formatShortDate(st.checkOut)}` : ''}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <button type="button" disabled={s.nights <= 1} onClick={() => updateStop(seg.index, s.id, { nights: s.nights - 1 })} className="rounded-lg border border-slate-300 p-1 hover:bg-slate-50 disabled:opacity-30" aria-label="פחות לילות"><Minus className="h-3.5 w-3.5" /></button>
                        <b className="min-w-12 text-center text-sm text-slate-900">{s.nights} {s.nights === 1 ? 'לילה' : 'לילות'}</b>
                        <button type="button" onClick={() => updateStop(seg.index, s.id, { nights: s.nights + 1 })} className="rounded-lg border border-slate-300 p-1 hover:bg-slate-50" aria-label="יותר לילות"><Plus className="h-3.5 w-3.5" /></button>
                      </span>
                    </div>
                    {s.why && <p className="text-[11px] leading-relaxed text-slate-500">{s.why}</p>}
                  </div>
                  {renderLeg(idx)}
                </React.Fragment>
              );
            })}
            <button type="button" onClick={() => addStop(seg.index)} className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100">
              <Plus className="h-3.5 w-3.5" /> הוסף עצירה
            </button>
            <div className="flex items-center gap-1.5">
              <input
                value={gapNotes[seg.index] || ''}
                maxLength={200}
                onChange={(e) => setGapNotes((prev) => ({ ...prev, [seg.index]: e.target.value }))}
                placeholder="בקשה לקטע הזה (למשל: פחות נסיעות, יותר ימים בים)"
                className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <button type="button" disabled={!canBuild} onClick={() => buildRoute(seg.index, gapNotes[seg.index] || '')} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:bg-slate-300">
                {routeLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} שנה קטע
              </button>
            </div>
            {balance !== 0 && (
              <p className="text-[11px] font-semibold text-rose-700">
                {balance > 0 ? `חסרים ${balance} לילות בקטע הזה` : `יש ${-balance} לילות יותר מדי בקטע הזה`}. סכום הלילות חייב להתאים.
              </p>
            )}
          </div>
        );
      })}
    </>
  );

  const kindLabel = { arrival: 'יום הגעה', departure: 'יום יציאה', move: 'יום מעבר', full: '' };
  const busy = running || Boolean(dayLoading);
  const setNote = (key, value) => setGroupNotes((prev) => ({ ...prev, [key]: value }));

  const renderPicks = (key) => {
    const chosen = picks[key] ?? inputs.interests;
    const open = openPicks === key;
    const names = INTERESTS.filter((q) => chosen.includes(q.id)).map((q) => q.name);
    return (
      <div className="space-y-1">
        <button type="button" onClick={() => setOpenPicks(open ? '' : key)} aria-expanded={open} className="flex w-full items-center gap-1 text-start text-xs font-bold text-sky-800">
          {open ? <ChevronUp className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
          <span className="shrink-0">אטרקציות ({chosen.length})</span>
          <span className="truncate font-normal text-slate-500">{names.join(', ')}</span>
        </button>
        {open && (
          <div className="flex flex-wrap gap-1.5">
            {INTERESTS.map((q) => {
              const on = chosen.includes(q.id);
              return (
                <button key={q.id} type="button" aria-pressed={on} onClick={() => setPicks((prev) => ({ ...prev, [key]: on ? chosen.filter((x) => x !== q.id) : [...chosen, q.id] }))} className={chip(on)}>
                  {on && <Check className="h-3 w-3" />}{q.name}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // קטע ביום: עצירות בדרך או פעילויות באזור הלינה, עם בקשה וכפתור תכנון משלו
  const renderSection = (g, d, section) => {
    const road = section === 'road';
    const key = `${d.date}:${section}`;
    const list = (dayPlans[d.date]?.city === g.city ? dayPlans[d.date].items : []).filter((x) => sectionOf(x) === section);
    const patchItem = (id, patch) => setDayItems(d.date, g.city, (items) => items.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    return (
      <div key={section} className={`space-y-1.5 rounded-xl border p-2 ${road ? 'border-amber-200 bg-amber-50/60' : 'border-emerald-200 bg-emerald-50/50'}`}>
        <div className={`flex items-center gap-1 text-xs font-bold ${road ? 'text-amber-900' : 'text-emerald-900'}`}>
          {road ? <Car className="h-3.5 w-3.5 shrink-0" /> : <Hotel className="h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 break-words">{!road ? `באזור הלינה: ${g.city}` : d.drive.edit ? 'בדרך' : `בדרך: מ${d.drive.from} ל${d.drive.to}`}</span>
        </div>
        {road && d.drive.edit && (
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <span className="shrink-0">{d.drive.edit === 'startPlace' ? `אל ${d.drive.to}, מ־` : `מ${d.drive.from} אל`}</span>
            <input
              value={inputs[d.drive.edit]}
              onChange={(e) => set({ [d.drive.edit]: e.target.value })}
              placeholder="שדה תעופה, עיר או כתובת"
              className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </label>
        )}
        {renderPicks(key)}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={sectionTitle}>{road ? 'סטייה מהדרך' : 'מרחק מהלינה'}</span>
          {DISTANCE_OPTIONS[road ? 'along_route' : 'around_stay'].map((m) => (
            <button key={String(m)} type="button" aria-pressed={(distances[key] ?? null) === m} onClick={() => setDistances((prev) => ({ ...prev, [key]: m }))} className={chip((distances[key] ?? null) === m, 'purple')}>
              {distanceLabel(m)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            value={groupNotes[key] || ''}
            maxLength={300}
            onChange={(e) => setNote(key, e.target.value)}
            placeholder={road ? 'בקשה לדרך (למשל: עצירה קצרה עם נוף)' : 'בקשה ליום הזה'}
            aria-label={road ? 'בקשה לדרך' : 'בקשה ליום הזה'}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
          <button type="button" disabled={busy || (road && !(d.drive.from && d.drive.to))} onClick={() => planSection(g, d, section)} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:bg-slate-300">
            {dayLoading === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} {list.length ? 'מחדש' : 'תכנן'}
          </button>
        </div>
        {list.map((a) => (
          <div key={a.id} className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2">
            <div className="flex items-center gap-1">
              <input type="time" value={a.time} onChange={(e) => patchItem(a.id, { time: e.target.value })} aria-label="שעה" className="w-28 shrink-0 rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-rose-600" />
              <button type="button" onClick={() => patchItem(a.id, { locked: !a.locked })} aria-pressed={Boolean(a.locked)} className={`ms-auto rounded-lg p-1.5 ${a.locked ? 'bg-amber-100 text-amber-700' : 'text-slate-400 hover:bg-slate-100'}`} aria-label={a.locked ? 'בטל נעילה' : 'נעל פעילות'}>
                {a.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
              </button>
              <button type="button" disabled={busy || a.locked || (road && !(d.drive.from && d.drive.to))} onClick={() => planSection(g, d, section, { replaceId: a.id })} className="rounded-lg p-1.5 text-sky-700 hover:bg-sky-50 disabled:opacity-30" aria-label="הצע פעילות אחרת במקומה">
                {dayLoading === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </button>
              <button type="button" onClick={() => setDayItems(d.date, g.city, (items) => items.filter((x) => x.id !== a.id))} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50" aria-label="מחק פעילות"><Trash2 className="h-4 w-4" /></button>
            </div>
            <textarea value={a.title} rows={1} onChange={(e) => patchItem(a.id, { title: e.target.value.replace(/\n/g, ' ') })} aria-label="שם המקום" className="block w-full resize-none rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-bold [field-sizing:content]" />
            {(a.description || a.durationMinutes || a.detourMinutes || a.distanceMinutes) && (
              <p className="text-xs leading-relaxed text-slate-600">
                {[
                  a.durationMinutes ? formatDuration(a.durationMinutes) : '',
                  a.detourMinutes ? `סטייה כ-${formatDuration(a.detourMinutes)}` : '',
                  a.distanceMinutes ? `כ-${formatDuration(a.distanceMinutes)} מהלינה` : '',
                  a.description,
                ].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        ))}
        <button type="button" onClick={() => setDayItems(d.date, g.city, (items) => [...items, newActivityItem(section)])} className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"><Plus className="h-3 w-3" /> {road ? 'עצירה' : 'פעילות'}</button>
      </div>
    );
  };

  const daysView = (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={busy} onClick={() => planMany(groups)} className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50">
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} תכנן את כל הימים
        </button>
      </div>
      <p className="text-xs text-slate-500">כל יום מתוכנן בנפרד, עם בקשה משלו ובקשה של מקום הלינה. בימי נסיעה יש קטע נפרד לעצירות בדרך. ימים שכבר יש בהם פעילויות נשארים כמו שהם. אין ארוחות. אלה הצעות, יש לבדוק שעות פתיחה ומחירים.</p>
      {skipRoute && gaps.map((s) => (
        <label key={s.index} className="block rounded-xl border border-sky-200 bg-sky-50/60 px-3 py-2 text-xs font-semibold text-slate-700">
          איפה ישנים {formatShortDate(s.from)} – {formatShortDate(s.to)}?
          <input value={manualCities[s.index] || ''} onChange={(e) => setManualCities((prev) => ({ ...prev, [s.index]: e.target.value }))} placeholder="עיר או אזור" className={fieldClass} />
        </label>
      ))}
      {groups.map((g) => (
        <div key={g.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-words text-sm font-bold text-slate-900">{g.stop.name || g.city} <span className="text-xs font-semibold text-slate-500">{formatShortDate(g.days[0].date)} – {formatShortDate(g.days[g.days.length - 1].date)}</span></span>
            <button type="button" disabled={busy || g.days.every((d) => d.locked && !d.drive)} onClick={() => planMany([g])} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50">
              <Sparkles className="h-3.5 w-3.5" /> תכנן את כולם
            </button>
          </div>
          <input
            value={groupNotes[g.id] || ''}
            maxLength={300}
            onChange={(e) => setNote(g.id, e.target.value)}
            placeholder="בקשה למקום הלינה הזה (למשל: יותר טבע, פחות מוזיאונים)"
            aria-label="בקשה למקום הלינה"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
          />
          {g.days.map((d) => (
            <div key={d.date} className="space-y-1.5 rounded-xl bg-slate-50 p-2">
              <div className="flex flex-wrap items-center gap-x-2 text-xs font-bold text-slate-700">
                {formatShortDate(d.date)}
                {kindLabel[d.kind] && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">{kindLabel[d.kind]}</span>}
                {d.locked && <span className="inline-flex items-center gap-0.5 text-slate-500"><Lock className="h-3 w-3" /> יש כבר פעילויות</span>}
              </div>
              {d.notes.map((n) => <div key={n} className="text-[11px] text-slate-500">{n}</div>)}
              {d.existing.map((e) => <div key={`${e.time}${e.title}`} className="flex items-center gap-1 text-[11px] font-semibold text-slate-600"><Lock className="h-3 w-3 text-slate-400" />{e.time || '—'} {e.title}</div>)}
              {d.drive && renderSection(g, d, 'road')}
              {!d.locked && renderSection(g, d, 'stay')}
            </div>
          ))}
        </div>
      ))}
    </>
  );

  return (
    <TripSheet
      title="בניית טיול עם AI"
      onClose={onClose}
      footer={
        step === 'inputs' ? (
          <>
            {gapStops && Object.keys(gapStops).length > 0 ? (
              <button type="button" onClick={() => { setSkipRoute(false); setStep('route'); }} className="rounded-xl px-3 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50">למסלול הקיים</button>
            ) : <span />}
            {gaps.length === 0 ? (
              <button type="button" onClick={() => { setSkipRoute(false); setStep('days'); }} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700">
                תכנון ימים
              </button>
            ) : (
            <span className="flex gap-1.5">
            <button type="button" onClick={() => { setSkipRoute(true); setStep('days'); }} className="rounded-xl border border-sky-300 px-3 py-2 text-sm font-bold text-sky-700 hover:bg-sky-50">
              דלג לימים
            </button>
            <button type="button" disabled={!canBuild} onClick={() => buildRoute()} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300">
              {routeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} בנה מסלול
            </button>
            </span>
            )}
          </>
        ) : step === 'route' ? (
          <>
            <button type="button" onClick={() => setStep('inputs')} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">חזרה לפרטים</button>
            <span className="flex gap-1.5">
              <button type="button" disabled={!canApply} onClick={apply} className="inline-flex items-center gap-1 rounded-xl border border-emerald-600 px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50 disabled:border-slate-300 disabled:text-slate-400">
                {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} החל
              </button>
              <button type="button" disabled={!canApply} onClick={() => setStep('days')} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300">
                תכנון ימים
              </button>
            </span>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setStep(gaps.length && !skipRoute ? 'route' : 'inputs')} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">{gaps.length && !skipRoute ? 'חזרה למסלול' : 'חזרה לפרטים'}</button>
            <button type="button" disabled={!canApplyDays || busy} onClick={apply} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300">
              {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} החל על הטיול
            </button>
          </>
        )
      }
    >
      {step === 'inputs' ? inputsView : step === 'route' ? routeView : daysView}
      {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>}
    </TripSheet>
  );
}
