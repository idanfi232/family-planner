import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Plane, MapPin, Users, CalendarDays, ChevronLeft, X, Share2, AlarmClock, Sparkles } from 'lucide-react';
import { collection, onSnapshot, doc, setDoc } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { useSharedTrips } from '../utils/tripData';
import TripSheet, { Field, fieldClass } from './TripSheet';
import TripDetail from './TripDetail';
import {
  TRIP_TYPES,
  createEmptyTrip,
  getTripTypeName,
  getTripStatus,
  formatTripRange,
  getTripDays,
  getParties,
  getMyFamilyId,
  canManageFamily,
  isFamilyClaimed,
  getCancellationAlerts,
  cancelDaysText,
  getLogisticsNeeds,
} from '../utils/trips';
import { useBackHandler } from '../utils/backStack';
import { isPlannerEnabled } from '../utils/tripPlanner';

const TYPE_BADGE = {
  abroad: 'bg-sky-100 text-sky-800',
  domestic_overnight: 'bg-emerald-100 text-emerald-800',
  domestic_day: 'bg-amber-100 text-amber-800',
};

// בחירת אנשים: בני משפחה (לחיצה) ושמות חופשיים. משמש גם למשתתפי הטיול וגם למשתתפי ההוצאות
function PeoplePicker({ label, hint, members, value, onChange, placeholder, extraAction }) {
  const [name, setName] = useState('');
  const memberId = (m) => `p_${m.id}`;
  const isSelected = (m) => value.some((p) => p.id === memberId(m));
  const toggle = (m) =>
    onChange(isSelected(m) ? value.filter((p) => p.id !== memberId(m)) : [...value, { id: memberId(m), name: m.name, memberId: m.id }]);
  const free = value.filter((p) => !p.memberId);
  const add = () => {
    const text = name.trim();
    if (!text) return;
    onChange([...value, { id: `p_ext_${Date.now()}`, name: text }]);
    setName('');
  };
  return (
    <div>
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold text-slate-700">{label}</div>
        {extraAction}
      </div>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      <div className="mt-1 flex flex-wrap gap-1.5">
        {members.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => toggle(m)}
            className={`rounded-full border px-3 py-1 text-sm font-semibold ${
              isSelected(m) ? 'border-sky-500 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {m.name}
          </button>
        ))}
        {free.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-violet-50 px-3 py-1 text-sm font-semibold text-violet-800">
            {p.name}
            <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label={`הסר את ${p.name}`}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); add(); }
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
        <button type="button" onClick={add} className="shrink-0 rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
          הוסף
        </button>
      </div>
    </div>
  );
}

// טיול ישן (בלי families) מקבל משפחות מהצדדים להוצאות שהיו לו; משתתפים בלי משפחה שייכים למשפחה הראשית
const withFamilies = (trip, uid) => {
  let families = getParties(trip).map((f) => ({ memberCount: '', uids: [], ...f }));
  if (!families.length) families = [{ id: `fam_${Date.now()}`, name: '', memberCount: '', uids: uid ? [uid] : [] }];
  const homeFamilyId = families.some((f) => f.id === trip.homeFamilyId) ? trip.homeFamilyId : families[0].id;
  const participants = (trip.participants || []).map((p) => ({ ...p, familyId: p.familyId || homeFamilyId }));
  return { ...trip, families, homeFamilyId, participants };
};

// משפחה אחת בטופס הטיול: שם, מספר אנשים והמשתתפים שלה
function FamilyBlock({ family, isMine, editable, claimed, canRemove, members, participants, onChange, onParticipants, onRemove }) {
  // משפחה של מישהו אחר: רק צפייה. אי אפשר לשנות את המשתתפים שלה
  if (!editable) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-bold text-slate-800">{family.name}</span>
          <span className="text-xs font-semibold text-slate-500">{Number(family.memberCount) > 0 ? `${family.memberCount} אנשים` : ''}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {participants.map((p) => (
            <span key={p.id} className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-800">{p.name}</span>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-400">המשפחה מנוהלת על ידי חבריה. רק הם יכולים לשנות אותה.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
      <div className="flex items-end gap-2">
        <label className="block min-w-0 flex-1 text-xs font-semibold text-slate-600">
          שם המשפחה{isMine ? ' (שלכם)' : !claimed ? ' (ממתינה להצטרפות)' : ''}
          <input
            value={family.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="למשל: משפחת כהן"
            className={fieldClass}
          />
        </label>
        {/* מספר האנשים נגזר מרשימת המשתתפים. רק למשפחה בלי משתתפים (ממתינה להצטרפות) מזינים מספר ידנית */}
        {participants.length > 0 ? (
          <div className="mb-1 shrink-0 rounded-lg bg-white px-2.5 py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200">{participants.length} אנשים</div>
        ) : (
          <label className="block w-24 shrink-0 text-xs font-semibold text-slate-600">
            כמה אנשים
            <input
              type="number"
              inputMode="numeric"
              min="1"
              value={family.memberCount}
              onChange={(e) => onChange({ memberCount: e.target.value })}
              className={fieldClass}
            />
          </label>
        )}
        {canRemove && (
          <button type="button" onClick={onRemove} className="mb-1 shrink-0 rounded-lg p-2 text-rose-500 hover:bg-rose-50" aria-label="הסר משפחה">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <PeoplePicker
        label="משתתפים"
        members={isMine ? members : []}
        value={participants}
        onChange={onParticipants}
        placeholder="שם משתתף במשפחה"
      />
    </div>
  );
}

function TripForm({ initial, members, isGuest, canPlanAi, onClose, onSave }) {
  const uid = auth.currentUser?.uid;
  const [trip, setTrip] = useState(() => withFamilies(initial, uid));
  const myFamilyId = getMyFamilyId(trip, uid, isGuest);
  const isDay = trip.tripType === 'domestic_day';
  const needs = getLogisticsNeeds(trip);
  const set = (patch) => setTrip((prev) => ({ ...prev, ...patch }));

  const effectiveEnd = isDay ? trip.startDate : trip.endDate;
  const rangeInvalid = trip.startDate && effectiveEnd && effectiveEnd < trip.startDate;
  // המשפחה שלי חייבת מספר אנשים ולפחות משתתף אחד; משפחות שמחכות להצטרפות צריכות רק שם
  const myParticipants = trip.participants.filter((p) => p.familyId === myFamilyId);
  const myFamily = trip.families.find((f) => f.id === myFamilyId);
  const familiesValid =
    trip.families.length > 0 &&
    trip.families.every((f) => f.name.trim()) &&
    (!myFamily || myParticipants.length > 0);
  const canSave = trip.title.trim() && trip.startDate && effectiveEnd && !rangeInvalid && familiesValid;

  const updateFamily = (id, patch) => set({ families: trip.families.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const setFamilyParticipants = (id, list) =>
    set({ participants: [...trip.participants.filter((p) => p.familyId !== id), ...list.map((p) => ({ ...p, familyId: id }))] });
  const removeFamily = (id) => {
    const f = trip.families.find((x) => x.id === id);
    if (!window.confirm(`להסיר את ${f.name || 'המשפחה'}? המשתתפים שלה יוסרו מהטיול. הוצאות שנרשמו עליה יישארו.`)) return;
    set({ families: trip.families.filter((x) => x.id !== id), participants: trip.participants.filter((p) => p.familyId !== id) });
  };

  const submit = (planWithAi) => {
    if (!canSave) return;
    const { expenseParties: _legacy, ...rest } = trip;
    onSave({
      ...rest,
      title: trip.title.trim(),
      endDate: effectiveEnd,
      // מספר האנשים = מספר המשתתפים הרשומים; בלי משתתפים נשאר המספר שהוזן
      families: trip.families.map((f) => {
        const count = trip.participants.filter((p) => p.familyId === f.id).length;
        return { ...f, name: f.name.trim(), memberCount: count || Number(f.memberCount) || 0 };
      }),
    }, planWithAi);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submit(false);
  };
  // תכנון עם AI רלוונטי לטיול של כמה ימים עם לינה
  const showAiButton = canPlanAi && !isGuest && !isDay;

  return (
    <form onSubmit={handleSubmit}>
      <TripSheet
        title={initial.created_at && initial.title ? 'עריכת טיול' : 'טיול חדש'}
        onClose={onClose}
        footer={
          <>
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
              ביטול
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
            >
              שמור
            </button>
            {showAiButton && (
              <button
                type="button"
                disabled={!canSave}
                onClick={() => submit(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-700 disabled:bg-slate-300"
              >
                <Sparkles className="h-4 w-4" /> שמור ותכנן עם AI
              </button>
            )}
          </>
        }
      >
        <Field label="שם הטיול">
          <input
            value={trip.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="למשל: חופשה בצפון איטליה"
            className={fieldClass}
            autoFocus={!initial.title}
          />
        </Field>

        <div>
          <div className="text-sm font-semibold text-slate-700">סוג הטיול</div>
          <div className="mt-1 grid grid-cols-3 gap-1.5">
            {TRIP_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => set(initial.created_at && initial.title ? { tripType: t.id } : { tripType: t.id, needsFlight: t.id === 'abroad' })}
                className={`rounded-xl border px-2 py-2 text-center text-sm font-bold ${
                  trip.tripType === t.id
                    ? 'border-sky-500 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">{TRIP_TYPES.find((t) => t.id === trip.tripType)?.hint}</p>
        </div>

        <div>
          <div className="text-sm font-semibold text-slate-700">צריך בטיול הזה:</div>
          <div className="mt-1 grid grid-cols-2 gap-1.5">
            {[
              { key: 'needsFlight', name: 'טיסות', on: needs.flights },
              { key: 'needsCar', name: 'רכב', on: needs.car },
            ].map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => set({ needsFlight: needs.flights, needsCar: needs.car, [o.key]: !o.on })}
                className={`rounded-xl border px-2 py-2 text-center text-sm font-bold ${
                  o.on ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                }`}
              >
                {o.on ? '✓ ' : ''}{o.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">בלי טיסות ובלי רכב, חלונית "טיסות ורכב" לא מוצגת בטיול. נתונים שכבר הוזנו נשמרים.</p>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
          <input
            type="checkbox"
            checked={trip.showDayStrip !== false}
            onChange={(e) => set({ showDayStrip: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded text-sky-600 focus:ring-sky-500"
          />
          <span>
            <span className="block text-sm font-semibold text-slate-700">הצג פס ימים בתכנון</span>
            <span className="block text-xs text-slate-500">פס עם מבט על, סקירה וכל הימים לניווט מהיר. בלעדיו עוברים בין ימים בגלילה, בחצים או בלחיצה על כותרת היום.</span>
          </span>
        </label>

        <div className={`grid gap-2 ${isDay ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <Field label={isDay ? 'תאריך' : 'תאריך התחלה'}>
            <input type="date" value={trip.startDate} onChange={(e) => set({ startDate: e.target.value })} className={fieldClass} />
          </Field>
          {!isDay && (
            <Field label="תאריך סיום">
              <input type="date" value={trip.endDate} min={trip.startDate || undefined} onChange={(e) => set({ endDate: e.target.value })} className={fieldClass} />
            </Field>
          )}
        </div>
        {rangeInvalid && <p className="text-xs font-semibold text-rose-600">תאריך הסיום לפני תאריך ההתחלה</p>}

        <div className="space-y-2">
          <div>
            <div className="text-sm font-semibold text-slate-700">משפחות ומשתתפים</div>
            <p className="text-xs text-slate-500">
              קודם מגדירים משפחה, ומתחתיה את המשתתפים שלה. הוצאות והתחשבנות הן תמיד לפי משפחות, ואפשר לחלק לפי מספר האנשים בכל משפחה.
              משפחה אחרת מצטרפת דרך קישור שיתוף ובוחרת משפחה שהגדרתם כאן. כל משפחה מנהלת רק את המשתתפים וההוצאות של עצמה.
            </p>
          </div>
          {trip.families.map((f) => (
            <FamilyBlock
              key={f.id}
              family={f}
              isMine={f.id === myFamilyId}
              editable={canManageFamily(trip, f.id, myFamilyId, isGuest)}
              claimed={isFamilyClaimed(trip, f.id)}
              canRemove={!isGuest && f.id !== myFamilyId && !isFamilyClaimed(trip, f.id) && trip.families.length > 1}
              members={members}
              participants={trip.participants.filter((p) => p.familyId === f.id)}
              onChange={(patch) => updateFamily(f.id, patch)}
              onParticipants={(list) => setFamilyParticipants(f.id, list)}
              onRemove={() => removeFamily(f.id)}
            />
          ))}
          {!isGuest && (
          <button
            type="button"
            onClick={() => set({ families: [...trip.families, { id: `fam_${Date.now()}`, name: '', memberCount: '', uids: [] }] })}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
          >
            <Plus className="h-3.5 w-3.5" /> הוסף משפחה
          </button>
          )}
          {myFamily && !familiesValid && trip.families.every((f) => f.name.trim()) && (
            <p className="text-xs font-semibold text-rose-600">חובה להזין מספר אנשים ולפחות משתתף אחד במשפחה שלכם.</p>
          )}
        </div>
      </TripSheet>
    </form>
  );
}

function TripCard({ trip, onOpen }) {
  const { status, daysUntil } = getTripStatus(trip);
  const dayCount = getTripDays(trip.startDate, trip.endDate).length;
  const statusText =
    status === 'ongoing' ? 'מתרחש עכשיו' : status === 'upcoming' && daysUntil !== null
      ? (daysUntil === 1 ? 'מחר' : `בעוד ${daysUntil} ימים`)
      : status === 'past' ? 'הסתיים' : '';
  return (
    <button
      type="button"
      onClick={() => onOpen(trip.id)}
      className={`flex w-full items-center gap-3 rounded-2xl border bg-white p-3.5 text-start shadow-2xs hover:border-sky-300 ${
        status === 'past' ? 'border-slate-200 opacity-75' : 'border-slate-200'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-base font-bold text-slate-900">{trip.title}</span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${TYPE_BADGE[trip.tripType] || 'bg-slate-100 text-slate-700'}`}>
            {getTripTypeName(trip.tripType)}
          </span>
          {getCancellationAlerts(trip).length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800" title="מועד ביטול מתקרב">
              <AlarmClock className="h-3 w-3" /> ביטול {cancelDaysText(getCancellationAlerts(trip)[0].info.daysLeft)}
            </span>
          )}
          {trip._familyId && <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-800">שותף איתכם</span>}
          {!trip._familyId && trip.shareCode && <Share2 className="h-3.5 w-3.5 shrink-0 text-sky-500" aria-label="הטיול משותף" />}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{formatTripRange(trip)}{dayCount > 1 ? ` · ${dayCount} ימים` : ''}</span>
          {trip.participants?.length > 0 && (
            <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{trip.participants.length}</span>
          )}
        </div>
      </div>
      {statusText && (
        <span className={`shrink-0 text-xs font-bold ${status === 'ongoing' ? 'text-emerald-600' : 'text-sky-700'}`}>{statusText}</span>
      )}
      <ChevronLeft className="h-4 w-4 shrink-0 text-slate-400" />
    </button>
  );
}

// familyRef = null: משתמש בלי משפחה שרואה רק טיולים ששותפו איתו (userUid)
export default function TripsTab({ members, familyRef, userUid }) {
  const [ownTrips, setTrips] = useState([]);
  const shared = useSharedTrips(userUid);
  const trips = useMemo(() => [...ownTrips, ...shared.trips], [ownTrips, shared.trips]);
  const [isLoadingOwn, setIsLoadingOwn] = useState(Boolean(familyRef));
  const isLoading = isLoadingOwn || shared.loading;
  const [selectedId, setSelectedId] = useState(null);
  const [formTrip, setFormTrip] = useState(null);
  const [builderTripId, setBuilderTripId] = useState(null); // טיול שאחרי השמירה נפתח בו התכנון עם AI
  useBackHandler(trips.some((t) => t.id === selectedId), () => setSelectedId(null));

  useEffect(() => {
    if (!familyRef) return undefined;
    const unsubscribe = onSnapshot(
      collection(familyRef, 'trips'),
      (snapshot) => {
        setTrips(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        setIsLoadingOwn(false);
      },
      (error) => {
        console.error('Error fetching trips:', error);
        setIsLoadingOwn(false);
      }
    );
    return () => unsubscribe();
  }, [familyRef]);

  const { upcoming, past } = useMemo(() => {
    const withStatus = trips.map((t) => ({ trip: t, status: getTripStatus(t).status }));
    return {
      upcoming: withStatus.filter((x) => x.status !== 'past').map((x) => x.trip).sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '')),
      past: withStatus.filter((x) => x.status === 'past').map((x) => x.trip).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')),
    };
  }, [trips]);

  const selected = trips.find((t) => t.id === selectedId);
  // טיול משותף יושב אצל המשפחה הבעלים, לא אצל המשפחה שלנו
  const selectedFamilyId = selected ? selected._familyId : undefined;
  const selectedFamilyRef = useMemo(
    () => (selectedFamilyId ? doc(db, 'families', selectedFamilyId) : familyRef),
    [selectedFamilyId, familyRef]
  );

  const handleSaveTrip = async (trip, planWithAi = false) => {
    try {
      const { _familyId, ...data } = trip;
      await setDoc(doc(_familyId ? doc(db, 'families', _familyId) : familyRef, 'trips', trip.id), data);
      setFormTrip(null);
      if (planWithAi) {
        setBuilderTripId(trip.id);
        setSelectedId(trip.id);
      }
    } catch (err) {
      console.error('Error saving trip:', err);
      alert('שגיאה בשמירת הטיול.');
    }
  };

  if (selected) {
    return (
      <>
        <TripDetail
          trip={selected}
          members={members}
          familyRef={selectedFamilyRef}
          isGuest={Boolean(selected._familyId)}
          onBack={() => setSelectedId(null)}
          onEdit={() => setFormTrip({ ...selected })}
          openBuilder={builderTripId === selected.id}
          onBuilderOpened={() => setBuilderTripId(null)}
        />
        {formTrip && <TripForm initial={formTrip} members={members} isGuest={Boolean(selected?._familyId)} canPlanAi={Boolean(familyRef) && isPlannerEnabled(familyRef.id)} onClose={() => setFormTrip(null)} onSave={handleSaveTrip} />}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Plane className="h-5 w-5 text-sky-600" /> טיולים
        </h2>
        {familyRef && (
          <button
            type="button"
            onClick={() => setFormTrip(createEmptyTrip(auth.currentUser?.uid))}
            className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-sky-700"
          >
            <Plus className="h-4 w-4" /> טיול חדש
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="flex h-32 items-center justify-center text-sm text-slate-500">טוען...</div>
      ) : trips.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <MapPin className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">עוד לא הוספתם טיולים</p>
          <p className="mt-1 text-xs text-slate-500">פתחו טיול חדש כדי לתכנן מלונות, ימים ופעילויות.</p>
        </div>
      ) : (
        <>
          {upcoming.length > 0 && (
            <div className="space-y-2">
              {upcoming.map((t) => <TripCard key={t.id} trip={t} onOpen={setSelectedId} />)}
            </div>
          )}
          {past.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-bold text-slate-500">טיולים שהסתיימו</h3>
              {past.map((t) => <TripCard key={t.id} trip={t} onOpen={setSelectedId} />)}
            </div>
          )}
        </>
      )}

      {formTrip && <TripForm initial={formTrip} members={members} isGuest={Boolean(selected?._familyId)} canPlanAi={Boolean(familyRef) && isPlannerEnabled(familyRef.id)} onClose={() => setFormTrip(null)} onSave={handleSaveTrip} />}
    </div>
  );
}
