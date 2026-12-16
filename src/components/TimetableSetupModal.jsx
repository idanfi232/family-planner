import React, { useState } from 'react';
import { X, ChevronUp, ChevronDown, Trash2, Plus } from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { SCHOOL_DAYS, DAY_SHORT, createEmptyTimetable, createNextSlot, lessonKey } from '../utils/timetable';
import { useBackHandler } from '../utils/backStack';

const DAY_NAMES_FULL = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'];

const inputClass =
  'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-800 focus:border-teal-500 focus:outline-none';

// הגדרת מערכת השעות הקבועה של בן משפחה: ימי לימוד, שעות, ושיעורים לכל יום
export default function TimetableSetupModal({
  familyRef,
  members,
  candidates,
  ownerId,
  timetable,
  initialDay = null,
  onMoveOwner,
  onSaved,
  onClose,
  showToast,
}) {
  // הבעלים: במערכת חדשה בוחרים מי שעדיין אין לו מערכת, ובעריכה אפשר גם להעביר את המערכת לבעלים אחר
  const ownerOptions = ownerId ? [members.find((m) => m.id === ownerId), ...candidates].filter(Boolean) : candidates;
  const [selectedOwner, setSelectedOwner] = useState(() => ownerId || candidates[0]?.id || '');
  const [draft] = useState(() => {
    const base = timetable || createEmptyTimetable('');
    return {
      activeDays: [...(base.activeDays || [])],
      timeSlots: (base.timeSlots || []).map((s) => ({ ...s })),
      lessons: JSON.parse(JSON.stringify(base.lessons || {})),
    };
  });
  const [activeDays, setActiveDays] = useState(draft.activeDays);
  const [slots, setSlots] = useState(draft.timeSlots);
  const [lessons, setLessons] = useState(draft.lessons);
  const [selectedDay, setSelectedDay] = useState(() =>
    initialDay !== null && draft.activeDays.includes(initialDay) ? initialDay : draft.activeDays[0] ?? 0
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useBackHandler(true, onClose);

  const sortedActiveDays = [...activeDays].sort((a, b) => a - b);
  const dayForEditor = sortedActiveDays.includes(selectedDay) ? selectedDay : sortedActiveDays[0];

  const toggleDay = (day) =>
    setActiveDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));

  const updateSlot = (id, patch) => setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const addSlot = () => setSlots((prev) => [...prev, createNextSlot(prev)]);
  const removeSlot = (id) => {
    setSlots((prev) => prev.filter((s) => s.id !== id));
    // השיעורים של השורה שנמחקה נמחקים איתה
    setLessons((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !key.endsWith(`_${id}`))));
  };
  const moveSlot = (index, delta) =>
    setSlots((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const updateLesson = (day, slotId, patch) =>
    setLessons((prev) => {
      const key = lessonKey(day, slotId);
      return { ...prev, [key]: { subject: '', teacher: '', notes: '', ...(prev[key] || {}), ...patch } };
    });

  const handleSave = async () => {
    if (!selectedOwner) {
      setError('בחר תלמיד למערכת');
      return;
    }
    if (sortedActiveDays.length === 0) {
      setError('בחר לפחות יום לימוד אחד');
      return;
    }
    if (slots.some((s) => !s.startTime)) {
      setError('לכל שורה צריכה להיות שעת התחלה');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const cleanLessons = {};
      Object.entries(lessons).forEach(([key, lesson]) => {
        const subject = (lesson.subject || '').trim();
        const teacher = (lesson.teacher || '').trim();
        const notes = (lesson.notes || '').trim();
        if (subject || teacher || notes) cleanLessons[key] = { subject, teacher, notes };
      });
      if (ownerId && selectedOwner !== ownerId) await onMoveOwner(ownerId, selectedOwner);
      await setDoc(doc(familyRef, 'timetables', selectedOwner), {
        memberId: selectedOwner,
        activeDays: sortedActiveDays,
        timeSlots: slots.map((s) => ({
          id: s.id,
          startTime: s.startTime,
          endTime: s.endTime || '',
          label: (s.label || '').trim(),
          isBreak: Boolean(s.isBreak),
        })),
        lessons: cleanLessons,
        updatedAt: new Date().toISOString(),
      });
      showToast?.('מערכת השעות נשמרה');
      onSaved?.(selectedOwner);
      onClose();
    } catch (err) {
      console.error('Error saving timetable:', err);
      setError('השמירה נכשלה. נסה שוב.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">מערכת שעות קבועה</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <section className="space-y-1.5">
            <div className="text-sm font-extrabold text-slate-800">תלמיד</div>
            {ownerOptions.length === 0 ? (
              <p className="text-xs text-slate-500">לכל בני המשפחה כבר יש מערכת. אפשר להוסיף בן משפחה בהגדרות.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="תלמיד">
                {ownerOptions.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={m.id === selectedOwner}
                    onClick={() => setSelectedOwner(m.id)}
                    className={`rounded-full px-4 py-1.5 text-sm font-bold ${
                      m.id === selectedOwner ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h4 className="text-sm font-extrabold text-slate-800">ימים ושעות</h4>

            <div>
              <div className="mb-1 text-xs font-semibold text-slate-600">ימי לימוד</div>
              <div className="flex flex-wrap gap-1.5">
                {SCHOOL_DAYS.map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    aria-pressed={activeDays.includes(day)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                      activeDays.includes(day) ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {DAY_SHORT[day]} {DAY_NAMES_FULL[day]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-semibold text-slate-600">שורות שעות</div>
              <div className="space-y-1.5">
                {slots.map((slot, index) => (
                  <div key={slot.id} className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                    <div className="flex items-center gap-1.5">
                    <div className="flex flex-col">
                      <button
                        type="button"
                        onClick={() => moveSlot(index, -1)}
                        disabled={index === 0}
                        aria-label="הזז למעלה"
                        className="rounded p-0.5 text-slate-500 hover:bg-white disabled:opacity-30"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSlot(index, 1)}
                        disabled={index === slots.length - 1}
                        aria-label="הזז למטה"
                        className="rounded p-0.5 text-slate-500 hover:bg-white disabled:opacity-30"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 sm:grid-cols-3">
                      <label className="block">
                        <span className="text-[10px] font-semibold text-slate-500">התחלה</span>
                        <input
                          type="time"
                          value={slot.startTime || ''}
                          onChange={(e) => updateSlot(slot.id, { startTime: e.target.value })}
                          className={inputClass}
                          dir="ltr"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-semibold text-slate-500">סיום (אופציונלי)</span>
                        <input
                          type="time"
                          value={slot.endTime || ''}
                          onChange={(e) => updateSlot(slot.id, { endTime: e.target.value })}
                          className={inputClass}
                          dir="ltr"
                        />
                      </label>
                      <label className="col-span-2 block sm:col-span-1">
                        <span className="text-[10px] font-semibold text-slate-500">שם השורה (אופציונלי)</span>
                        <input
                          type="text"
                          placeholder="למשל: הפסקה"
                          value={slot.label || ''}
                          onChange={(e) => updateSlot(slot.id, { label: e.target.value })}
                          className={inputClass}
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSlot(slot.id)}
                      aria-label="מחק שורה"
                      className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    </div>
                    <label className="flex w-fit cursor-pointer items-center gap-1.5 px-1 text-xs font-semibold text-slate-600">
                      <input
                        type="checkbox"
                        checked={Boolean(slot.isBreak)}
                        onChange={(e) => updateSlot(slot.id, { isBreak: e.target.checked })}
                        className="h-4 w-4 accent-teal-600"
                      />
                      הפסקה / שיעור חופשי
                    </label>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={addSlot}
                className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-teal-700 hover:bg-teal-50"
              >
                <Plus className="h-3.5 w-3.5" /> הוסף שורה
              </button>
            </div>
          </section>

          <section className="space-y-3">
            <h4 className="text-sm font-extrabold text-slate-800">שיעורים לפי יום</h4>
            {sortedActiveDays.length === 0 ? (
              <p className="text-xs text-slate-500">בחר ימי לימוד כדי להזין שיעורים.</p>
            ) : slots.filter((slot) => !slot.isBreak).length === 0 ? (
              <p className="text-xs text-slate-500">הוסף שורות שעות (שאינן הפסקה) כדי להזין שיעורים.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {sortedActiveDays.map((day) => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSelectedDay(day)}
                      className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                        day === dayForEditor ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {DAY_SHORT[day]}
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  {slots.filter((slot) => !slot.isBreak).map((slot) => {
                    const lesson = lessons[lessonKey(dayForEditor, slot.id)] || {};
                    return (
                      <div key={slot.id} className="rounded-xl border border-slate-200 p-2">
                        <div className="mb-1 text-xs font-bold text-slate-600" dir="ltr">
                          {(slot.label || '').trim() ? `${slot.label} · ` : ''}
                          {slot.startTime}
                          {slot.endTime ? `-${slot.endTime}` : ''}
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                          <input
                            type="text"
                            placeholder="מקצוע"
                            aria-label="מקצוע"
                            value={lesson.subject || ''}
                            onChange={(e) => updateLesson(dayForEditor, slot.id, { subject: e.target.value })}
                            className={inputClass}
                          />
                          <input
                            type="text"
                            placeholder="מורה"
                            aria-label="מורה"
                            value={lesson.teacher || ''}
                            onChange={(e) => updateLesson(dayForEditor, slot.id, { teacher: e.target.value })}
                            className={inputClass}
                          />
                          <input
                            type="text"
                            placeholder="הערה קבועה"
                            aria-label="הערה קבועה"
                            value={lesson.notes || ''}
                            onChange={(e) => updateLesson(dayForEditor, slot.id, { notes: e.target.value })}
                            className={inputClass}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-3">
          <span className="text-xs font-semibold text-rose-600">{error}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
            >
              ביטול
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-xl bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? 'שומר...' : 'שמור'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
