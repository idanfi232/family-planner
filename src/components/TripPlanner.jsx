import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Sparkles, Search, Plus, Check, MapPin, Clock, Route, Loader2, ExternalLink, Navigation } from 'lucide-react';
import TripSheet, { fieldClass } from './TripSheet';
import { formatDayLabel, formatMoney, getParties } from '../utils/trips';
import {
  CATEGORY_LABELS,
  STOP_TYPES,
  INTERESTS,
  DISTANCE_OPTIONS,
  distanceLabel,
  siteSearchUrl,
  mapsFromHotelUrl,
  getPlannerMembers,
  defaultMemberIds,
  getPeople,
  describePeople,
  fetchSuggestions,
  googleSearchUrl,
  mapsPlaceUrl,
  mapsRouteUrl,
} from '../utils/tripPlanner';

// מתכנן טיול (AI): רעיונות לאטרקציות באזור המלון או בדרך, והוספה ליום.
// ההצעות הן הערכות של המודל. שעות ומחירים בודקים בחיפוש גוגל (כפתור), לא נשמרים מהאינטרנט
function SuggestionCard({ s, date, searchType, origin, destination, hotelAddress, added, onAdd }) {
  const route = searchType === 'along_route';
  const placeName = destination.place || origin.place;
  return (
    <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 break-words text-sm font-bold text-slate-900" dir="auto">{s.name}</h4>
        <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">{CATEGORY_LABELS[s.category] || s.category}</span>
      </div>
      <p className="text-xs leading-relaxed text-slate-600">{s.description}</p>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
        {s.duration && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700"><Clock className="h-3 w-3" />{s.duration}</span>
        )}
        {s.estimate && (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
            {s.estimate.amount === 0 ? 'כניסה חינם (הערכה)' : `הערכה: ${formatMoney(s.estimate.amount, s.estimate.currency)}`}
          </span>
        )}
        {s.openingHours && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">שעות (הערכה): {s.openingHours}</span>}
        {route && s.detourMinutes !== null && s.detourMinutes !== undefined && (
          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-purple-800">כ-{s.detourMinutes} דק׳ סטייה</span>
        )}
        {!route && (s.distanceMinutes != null || s.distanceKm != null) && (
          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-purple-800">
            {[s.distanceMinutes != null ? `כ-${s.distanceMinutes} דק׳` : '', s.distanceKm != null ? `${s.distanceKm} ק״מ` : ''].filter(Boolean).join(' · ')} {hotelAddress ? 'מהמלון (הערכה)' : 'מהאזור (הערכה)'}
          </span>
        )}
      </div>
      {route && s.positionHint && <p className="text-[11px] font-semibold text-purple-800">{s.positionHint}</p>}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <a
          href={googleSearchUrl(s.name, placeName, date)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
        >
          <Search className="h-3.5 w-3.5" /> בדוק שעות ומחירים <ExternalLink className="h-3 w-3 opacity-60" />
        </a>
        <a
          href={siteSearchUrl(s.name, placeName)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <ExternalLink className="h-3.5 w-3.5" /> האתר
        </a>
        {!route && hotelAddress && (
          <a
            href={mapsFromHotelUrl(hotelAddress, s.name, placeName)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Route className="h-3.5 w-3.5" /> מהמלון במפות
          </a>
        )}
        <a
          href={route ? mapsRouteUrl(origin, destination, s) : mapsPlaceUrl(s.name, placeName)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <Navigation className="h-3.5 w-3.5" /> {route ? 'המסלול במפות' : 'במפות'}
        </a>
        <button
          type="button"
          disabled={added}
          onClick={onAdd}
          className={`ms-auto inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold ${
            added ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-600 text-white hover:bg-sky-700'
          }`}
        >
          {added ? <><Check className="h-3.5 w-3.5" /> נוסף</> : <><Plus className="h-3.5 w-3.5" /> הוסף ליום</>}
        </button>
      </div>
    </div>
  );
}

export default function TripPlanner({ trip, members = [], date, dayContext, activitiesToday, familyId, myFamilyId, onAdd, onClose }) {
  const parties = getParties(trip);
  const [searchType, setSearchType] = useState('around_stay'); // תמיד נפתח על "באזור"; מעבר ל"בדרך" ידני (המוצא והיעד כבר מלאים לפי היום)
  const [origin, setOrigin] = useState(dayContext.origin.place || dayContext.origin.name);
  const [destination, setDestination] = useState(dayContext.destination.place || dayContext.destination.name);
  const [stopType, setStopType] = useState('any');
  const [prompt, setPrompt] = useState('');
  const [interests, setInterests] = useState([]);
  const items = useMemo(() => getPlannerMembers(trip, members), [trip, members]);
  const [memberIds, setMemberIds] = useState(() => defaultMemberIds(items, myFamilyId));
  const [kidsOverride, setKidsOverride] = useState(null);
  const [maxMinutes, setMaxMinutes] = useState(null); // מרחק מהאזור / סטייה מהדרך, בדקות. null = בלי הגבלה
  const [suggestions, setSuggestions] = useState([]);
  const [added, setAdded] = useState(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const route = searchType === 'along_route';
  // המרחק מחושב מהמלון רק כשהאזור לא שונה ידנית ממיקום המלון
  const hotelForDistance = dayContext.hotel && destination.trim() === (dayContext.destination.place || dayContext.destination.name) ? dayContext.hotel : null;
  const people = getPeople(items, memberIds);
  const peopleLabel = describePeople(people);
  const kidsFriendly = kidsOverride ?? people.childAges.length > 0; // ברירת מחדל: מסומן כשיש ילדים בקבוצה
  // המשפחות של הנבחרים (נשמר על ההערכה בפעילות שנוספת)
  const familyIds = [...new Set(items.filter((i) => memberIds.includes(i.id)).map((i) => i.familyId))];
  const canSearch = !loading && people.adults + people.childAges.length > 0 && (route ? origin.trim() && destination.trim() : destination.trim());

  const toggleMember = (id) =>
    setMemberIds((prev) => (prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]));
  const toggleInterest = (id) => setInterests((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const search = async ({ more = false } = {}) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError('');
    try {
      const ctx = {
        searchType,
        origin: { name: route ? origin.trim() : '', place: route ? origin.trim() : '' },
        destination: { name: destination.trim(), place: destination.trim() },
        hotel: hotelForDistance,
      };
      const result = await fetchSuggestions({
        familyId,
        trip,
        date,
        dayContext: ctx,
        people,
        interests,
        kidsFriendly,
        maxMinutes,
        userPrompt: prompt.trim(),
        stopType: route ? stopType : 'any',
        exclude: more ? suggestions.map((s) => s.name) : [],
        existingActivities: activitiesToday.map((a) => a.title),
        signal: ctrl.signal,
      });
      setSuggestions((prev) => (more ? [...prev, ...result.suggestions.map((s, i) => ({ ...s, id: `m${prev.length + i}` }))] : result.suggestions));
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err.message || 'משהו השתבש במתכנן.');
    } finally {
      if (abortRef.current === ctrl) setLoading(false);
    }
  };

  const endpoints = {
    origin: { name: origin.trim(), place: origin.trim() },
    destination: { name: destination.trim(), place: destination.trim() },
  };

  return (
    <TripSheet title={`תכנון עם AI · ${formatDayLabel(date)}`} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
        <Sparkles className="h-3.5 w-3.5 text-sky-600" />
        <span>{peopleLabel || 'אין משתתפים'}</span>
        <span className="text-slate-400">· ההצעות הן הערכות של AI ולא נבדקו</span>
      </div>

      {items.length > 1 && (
        <div className="space-y-1">
          <span className="text-xs font-semibold text-slate-500">מי יוצא:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {items.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={memberIds.includes(m.id)}
                onClick={() => toggleMember(m.id)}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  memberIds.includes(m.id) ? 'border-sky-500 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                {m.name}{m.age !== null ? ` · ${m.age}` : ''}{parties.length > 1 && !m.id.startsWith('fam_') ? ` (${parties.find((p) => p.id === m.familyId)?.name || 'משפחה'})` : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
        {[{ id: 'around_stay', name: 'באזור' }, { id: 'along_route', name: 'בדרך' }].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setSearchType(t.id); setMaxMinutes(null); }}
            className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-sm font-bold ${
              searchType === t.id ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.id === 'along_route' ? <Route className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />} {t.name}
          </button>
        ))}
      </div>

      {route ? (
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs font-semibold text-slate-600">
            מוצא
            <input value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="עיר, מלון או שדה תעופה" className={fieldClass} />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            יעד
            <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="עיר או מלון" className={fieldClass} />
          </label>
        </div>
      ) : (
        <label className="block text-xs font-semibold text-slate-600">
          באיזה אזור?
          <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="עיר או אזור, למשל קרקוב" className={fieldClass} />
        </label>
      )}

      <div className="space-y-1">
        <span className="text-xs font-semibold text-slate-500">{route ? 'סטייה מהדרך:' : 'מרחק מהאזור:'}</span>
        <div className="flex flex-wrap gap-1.5">
          {DISTANCE_OPTIONS[searchType].map((m) => (
            <button
              key={String(m)}
              type="button"
              aria-pressed={maxMinutes === m}
              onClick={() => setMaxMinutes(m)}
              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                maxMinutes === m ? 'border-purple-500 bg-purple-100 text-purple-800' : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {distanceLabel(m)}
            </button>
          ))}
        </div>
      </div>

      {route && (
        <div className="flex flex-wrap gap-1.5">
          {STOP_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStopType(t.id)}
              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                stopType === t.id ? 'border-purple-500 bg-purple-100 text-purple-800' : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-slate-500">מילות חיפוש מהירות (אפשר לבחור כמה)</div>
        <div className="flex flex-wrap gap-1.5">
          {INTERESTS.map((q) => (
            <button
              key={q.id}
              type="button"
              aria-pressed={interests.includes(q.id)}
              onClick={() => toggleInterest(q.id)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                interests.includes(q.id) ? 'border-sky-500 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {interests.includes(q.id) && <Check className="h-3 w-3" />}{q.name}
            </button>
          ))}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={kidsFriendly} onChange={(e) => setKidsOverride(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-sky-600" />
          מתאים לילדים
        </label>
      </div>

      <div className="space-y-1.5">
        <label className="block text-xs font-semibold text-slate-500">
          חיפוש חופשי (אפשר להשאיר ריק)
          <textarea
            value={prompt}
            maxLength={300}
            rows={4}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="למשל: משהו רגוע ליד המים, בלי הרבה הליכה, עם מקום לאכול"
            className="mt-1 w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
          />
        </label>
        <button
          type="button"
          disabled={!canSearch}
          onClick={() => search()}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
        >
          {loading && suggestions.length === 0 ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} חפש
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>}

      {suggestions.length > 0 && (
        <div className="space-y-2">
          {suggestions.map((s) => (
            <SuggestionCard
              key={s.id}
              s={s}
              date={date}
              searchType={searchType}
              origin={endpoints.origin}
              destination={endpoints.destination}
              hotelAddress={hotelForDistance?.address || ''}
              added={added.has(s.id)}
              onAdd={() => {
                onAdd(s, { familyIds, searchType, place: route ? '' : destination.trim() });
                setAdded((prev) => new Set(prev).add(s.id));
              }}
            />
          ))}
          <button
            type="button"
            disabled={!canSearch}
            onClick={() => search({ more: true })}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} עוד רעיונות
          </button>
        </div>
      )}
    </TripSheet>
  );
}
