import React, { useEffect, useMemo, useState } from 'react';
import { X, ChevronRight, ChevronLeft, StickyNote, Plus, Pencil, CalendarOff, Ban } from 'lucide-react';
import { collection, deleteDoc, doc, documentId, getDocs, onSnapshot, query, setDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { getSundayOfWeek, getTodayStr, timeToMinutes } from '../utils/dates';
import {
  DAY_SHORT,
  addDays,
  formatShortDate,
  formatSlotRange,
  overrideDocId,
  resolveDay,
  slotLabel,
} from '../utils/timetable';
import TimetableSetupModal from './TimetableSetupModal';
import { useBackHandler } from '../utils/backStack';

const LAST_MEMBER_KEY = 'family-planner-timetable-member';
const NO_OVERRIDES = {};
const NOTES_ROW_HEIGHT = 'h-[56px]';
const CELL_HEIGHT = 'h-[40px]';
const BREAK_HEIGHT = 'h-[24px]';

// שעות היום: מתחילת השיעור הראשון ועד סוף האחרון (בלי הפסקות, בלי שיעורים שבוטלו)
const getDayHours = (day) => {
  const lessons = day.cells.filter((c) => !c.slot.isBreak && c.status !== 'cancelled' && (c.subject || '').trim());
  if (lessons.length === 0) return '';
  const first = lessons[0].slot;
  const last = lessons[lessons.length - 1].slot;
  return `${first.startTime}-${last.endTime || last.startTime}`;
};

const getNowMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

// האם השורה מתרחשת עכשיו (עד סוף השורה, או עד תחילת הבאה אם אין שעת סיום)
const isSlotNow = (slot, nextSlot, nowMin) => {
  const start = timeToMinutes(slot.startTime);
  const end = timeToMinutes(slot.endTime) ?? timeToMinutes(nextSlot?.startTime);
  return start !== null && end !== null && nowMin >= start && nowMin < end;
};

const inputClass =
  'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-800 focus:border-teal-500 focus:outline-none';

// חלון קטן מעל הטבלה (בתחתית במובייל)
function Sheet({ title, subtitle, onClose, children }) {
  useBackHandler(true, onClose);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            <h4 className="truncate text-base font-extrabold text-slate-900">{title}</h4>
            {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור"
            className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}

const actionClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-start text-sm font-bold text-slate-700 hover:bg-slate-50';

export default function TimetableModal({ isOpen, onClose, members, familyRef, initialWeekStart, showToast }) {
  const [weekStart, setWeekStart] = useState(() => getSundayOfWeek(initialWeekStart || getTodayStr()));
  const [memberId, setMemberId] = useState(() => {
    const saved = localStorage.getItem(LAST_MEMBER_KEY);
    return saved || '';
  });
  const [ttAll, setTtAll] = useState({ ready: false, map: {} }); // כל המערכות במשפחה לפי בן משפחה
  const [ovState, setOvState] = useState({ key: '', map: {} });
  const [setup, setSetup] = useState(null); // { ownerId (null = מערכת חדשה), day }
  const [lessonSheet, setLessonSheet] = useState(null); // { dayIndex, dateStr, slotId, editing }
  const [dayDialog, setDayDialog] = useState(null); // { dayIndex, dateStr }
  const [notesDialog, setNotesDialog] = useState(null); // { dayIndex, dateStr }
  const [nowMin, setNowMin] = useState(getNowMinutes);
  const [draft, setDraft] = useState({ subject: '', teacher: '', notes: '', reason: '' });
  useBackHandler(isOpen, onClose);
  useBackHandler(isOpen && Boolean(lessonSheet?.editing), () => setLessonSheet((prev) => ({ ...prev, editing: false })));

  const todayStr = getTodayStr();
  const owners = members.filter((m) => ttAll.map[m.id]);
  const activeMember = owners.find((m) => m.id === memberId) || owners[0] || null;
  const activeId = activeMember?.id || '';
  const candidates = members.filter((m) => !ttAll.map[m.id]); // בני משפחה בלי מערכת

  useEffect(() => {
    const timer = setInterval(() => setNowMin(getNowMinutes()), 60000);
    return () => clearInterval(timer);
  }, []);

  // כל מערכות השעות של המשפחה (המערכת מוצגת לפי הבעלים שלה)
  useEffect(() => {
    if (!isOpen) return undefined;
    return onSnapshot(
      collection(familyRef, 'timetables'),
      (snap) => {
        const map = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data();
        });
        setTtAll({ ready: true, map });
      },
      (err) => {
        console.error('Error loading timetable:', err);
        showToast?.('שגיאה בטעינת מערכת השעות', { tone: 'error' });
      }
    );
  }, [isOpen, familyRef, showToast]);

  // השינויים לתאריכים של השבוע (טווח לפי מזהה המסמך, בלי צורך באינדקס)
  const weekEnd = addDays(weekStart, 5);
  useEffect(() => {
    if (!isOpen || !activeId) return undefined;
    const key = `${activeId}:${weekStart}`;
    const q = query(
      collection(familyRef, 'timetable_overrides'),
      where(documentId(), '>=', overrideDocId(activeId, weekStart)),
      where(documentId(), '<=', overrideDocId(activeId, weekEnd))
    );
    return onSnapshot(
      q,
      (snap) => {
        const map = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.memberId === activeId) map[data.dateStr] = data;
        });
        setOvState({ key, map });
      },
      (err) => console.error('Error loading timetable overrides:', err)
    );
  }, [isOpen, familyRef, activeId, weekStart, weekEnd]);

  const timetable = activeId ? ttAll.map[activeId] || null : null;
  const overrides = ovState.key === `${activeId}:${weekStart}` ? ovState.map : NO_OVERRIDES;

  const days = useMemo(() => {
    if (!timetable) return [];
    return [...(timetable.activeDays || [])]
      .sort((a, b) => a - b)
      .map((dayIndex) => {
        const dateStr = addDays(weekStart, dayIndex);
        return resolveDay(timetable, overrides[dateStr], dayIndex, dateStr);
      });
  }, [timetable, overrides, weekStart]);

  if (!isOpen) return null;

  const slots = timetable?.timeSlots || [];
  const currentWeek = getSundayOfWeek(todayStr);

  const chooseMember = (id) => {
    setMemberId(id);
    localStorage.setItem(LAST_MEMBER_KEY, id);
  };

  // כתיבת שינוי לתאריך; בלי יום חופש ובלי שורות ששונו המסמך נמחק
  const saveOverride = async (dateStr, mutate) => {
    const current = overrides[dateStr] || {
      memberId: activeId,
      dateStr,
      isDayOff: false,
      dayOffReason: '',
      slotOverrides: {},
    };
    const next = mutate({ ...current, slotOverrides: { ...(current.slotOverrides || {}) } });
    const ref = doc(familyRef, 'timetable_overrides', overrideDocId(activeId, dateStr));
    try {
      if (!next.isDayOff && Object.keys(next.slotOverrides).length === 0) await deleteDoc(ref);
      else await setDoc(ref, next);
    } catch (err) {
      console.error('Error saving timetable override:', err);
      showToast?.('השמירה נכשלה', { tone: 'error' });
    }
  };

  // העברת המערכת (והשינויים לתאריכים) לבעלים אחר; נקרא מחלון העריכה, ושגיאה מטופלת שם
  const moveTimetable = async (fromId, toId) => {
    const overridesSnap = await getDocs(
      query(
        collection(familyRef, 'timetable_overrides'),
        where(documentId(), '>=', `${fromId}_`),
        where(documentId(), '<=', `${fromId}_\uf8ff`)
      )
    );
    const batch = writeBatch(db);
    batch.set(doc(familyRef, 'timetables', toId), {
      ...ttAll.map[fromId],
      memberId: toId,
      updatedAt: new Date().toISOString(),
    });
    batch.delete(doc(familyRef, 'timetables', fromId));
    overridesSnap.docs.forEach((d) => {
      const data = d.data();
      if (data.memberId !== fromId) return;
      batch.set(doc(familyRef, 'timetable_overrides', overrideDocId(toId, data.dateStr)), { ...data, memberId: toId });
      batch.delete(d.ref);
    });
    await batch.commit();
  };

  const sheetDay = lessonSheet ? days.find((d) => d.dateStr === lessonSheet.dateStr) : null;
  const sheetCell = sheetDay?.cells.find((c) => c.slot.id === lessonSheet.slotId) || null;

  const openLesson = (day, cell) => {
    setLessonSheet({ dayIndex: day.dayIndex, dateStr: day.dateStr, slotId: cell.slot.id, editing: false });
  };

  const startEditLesson = () => {
    setDraft({ subject: sheetCell.subject, teacher: sheetCell.teacher, notes: sheetCell.notes, reason: '' });
    setLessonSheet((prev) => ({ ...prev, editing: true }));
  };

  const saveLesson = async () => {
    const { dateStr, slotId } = lessonSheet;
    await saveOverride(dateStr, (o) => {
      o.slotOverrides[slotId] = {
        status: 'modified',
        subject: draft.subject.trim(),
        teacher: draft.teacher.trim(),
        notes: draft.notes.trim(),
      };
      return o;
    });
    setLessonSheet(null);
  };

  const cancelLesson = async () => {
    const { dateStr, slotId } = lessonSheet;
    await saveOverride(dateStr, (o) => {
      o.slotOverrides[slotId] = { status: 'cancelled' };
      return o;
    });
    setLessonSheet(null);
  };

  const restoreLesson = async () => {
    const { dateStr, slotId } = lessonSheet;
    await saveOverride(dateStr, (o) => {
      delete o.slotOverrides[slotId];
      return o;
    });
    setLessonSheet(null);
  };

  const openDayDialog = (day) => {
    setDraft((prev) => ({ ...prev, reason: day.dayOffReason || '' }));
    setDayDialog({ dayIndex: day.dayIndex, dateStr: day.dateStr });
  };

  const setDayOff = async (isDayOff) => {
    const { dateStr } = dayDialog;
    await saveOverride(dateStr, (o) => ({ ...o, isDayOff, dayOffReason: isDayOff ? draft.reason.trim() : '' }));
    setDayDialog(null);
  };

  const dayDialogData = dayDialog ? days.find((d) => d.dateStr === dayDialog.dateStr) : null;
  const notesDay = notesDialog ? days.find((d) => d.dateStr === notesDialog.dateStr) : null;
  const stickyCell = 'sticky right-0 z-10 border-b border-l border-slate-200 bg-white';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 backdrop-blur-sm sm:p-4">
      <div className="flex h-full max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="shrink-0 text-lg font-bold text-slate-900">מערכת שעות</h3>
            {activeMember &&
              (owners.length > 1 ? (
                <div className="flex min-w-0 gap-1 overflow-x-auto" role="radiogroup" aria-label="תלמיד">
                  {owners.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={m.id === activeId}
                      onClick={() => chooseMember(m.id)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-sm font-bold ${
                        m.id === activeId ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="truncate rounded-lg bg-teal-50 px-2 py-1 text-sm font-bold text-teal-800">
                  {activeMember.name}
                </span>
              ))}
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

        {members.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">אין בני משפחה מוגדרים. הוסף בני משפחה בהגדרות.</div>
        ) : (
          <>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-white px-4 py-2">
              <button
                type="button"
                onClick={() => setWeekStart(addDays(weekStart, -7))}
                className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                <ChevronRight className="h-4 w-4" /> שבוע קודם
              </button>
              <div className="flex min-w-0 flex-col items-center">
                <span className="whitespace-nowrap text-xs font-extrabold text-slate-800">
                  {formatShortDate(weekStart)} - {formatShortDate(addDays(weekStart, 6))}
                </span>
                {weekStart !== currentWeek && (
                  <button
                    type="button"
                    onClick={() => setWeekStart(currentWeek)}
                    className="text-[11px] font-bold text-teal-700 hover:underline"
                  >
                    חזור להיום
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setWeekStart(addDays(weekStart, 7))}
                className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                שבוע הבא <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto">
              {!ttAll.ready ? (
                <div className="p-8 text-center text-sm text-slate-500">טוען...</div>
              ) : !timetable ? (
                <div className="space-y-3 p-8 text-center">
                  <p className="text-sm font-bold text-slate-700">אין עדיין מערכת שעות</p>
                  <button
                    type="button"
                    onClick={() => setSetup({ ownerId: null, day: null })}
                    className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700"
                  >
                    הוסף מערכת
                  </button>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto px-4 pb-4" dir="rtl">
                    <table className="w-full border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr>
                          <th className={`${stickyCell} w-12 min-w-12 border-t px-0.5 py-2 text-[11px] font-bold text-slate-500`}>
                            שעה
                          </th>
                          {days.map((day) => (
                            <th
                              key={day.dateStr}
                              className={`min-w-[92px] border-b border-t border-l border-slate-200 px-1 py-1.5 ${
                                day.dateStr === todayStr ? 'bg-teal-50' : 'bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center justify-center gap-1">
                                <span className="text-xs font-extrabold text-slate-800">
                                  יום {DAY_SHORT[day.dayIndex]} · {formatShortDate(day.dateStr)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openDayDialog(day)}
                                  aria-label="יום חופש"
                                  title="יום חופש"
                                  className={`rounded p-0.5 hover:bg-white ${day.isDayOff ? 'text-rose-600' : 'text-slate-400'}`}
                                >
                                  <CalendarOff className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {!day.isDayOff && getDayHours(day) && (
                                <div dir="ltr" className="text-[11px] font-semibold leading-tight text-slate-500">
                                  {getDayHours(day)}
                                </div>
                              )}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th className={`${stickyCell} px-0.5 text-[11px] font-bold text-slate-500`}>הערות</th>
                          {days.map((day) => (
                            <td key={day.dateStr} className="max-w-0 overflow-hidden border-b border-l border-slate-200 p-0">
                              {day.notes.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setNotesDialog({ dayIndex: day.dayIndex, dateStr: day.dateStr })}
                                  className={`${NOTES_ROW_HEIGHT} flex w-full flex-col justify-center overflow-hidden bg-amber-50/60 px-1.5 text-start hover:bg-amber-50`}
                                >
                                  {day.notes.slice(0, 3).map((line, i) => (
                                    <span key={i} className="block w-full truncate text-[11px] leading-[16px] text-amber-900">
                                      {i === 2 && day.notes.length > 3 ? `${line} …` : line}
                                    </span>
                                  ))}
                                </button>
                              ) : (
                                <div className={NOTES_ROW_HEIGHT} />
                              )}
                            </td>
                          ))}
                        </tr>

                        {slots.map((slot, slotIndex) => {
                          const live = isSlotNow(slot, slots[slotIndex + 1], nowMin);
                          return (
                            <tr key={slot.id}>
                              <th
                                className={`${stickyCell} px-0.5 text-center text-[12px] ${
                                  slot.isBreak ? 'font-normal text-slate-400' : 'font-bold text-slate-700'
                                }`}
                              >
                                <div dir="ltr" className="leading-tight">{slotLabel(slot)}</div>
                              </th>
                              {days.map((day) => {
                                if (day.isDayOff) {
                                  if (slotIndex > 0) return null;
                                  return (
                                    <td
                                      key={day.dateStr}
                                      rowSpan={slots.length}
                                      className="border-b border-l border-slate-200 bg-rose-50/70 p-2 text-center align-middle"
                                    >
                                      <div className="text-xs font-extrabold text-rose-700">
                                        {day.dayOffReason || 'יום חופש'}
                                      </div>
                                    </td>
                                  );
                                }
                                const cell = day.cells[slotIndex];
                                const isNow = live && day.dateStr === todayStr;
                                const cancelled = cell.status === 'cancelled';
                                return (
                                  <td
                                    key={day.dateStr}
                                    className={`border-b border-l border-slate-200 p-0 ${
                                      isNow ? 'bg-emerald-50' : day.dateStr === todayStr ? 'bg-teal-50/40' : ''
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => openLesson(day, cell)}
                                      className={`${slot.isBreak ? BREAK_HEIGHT : CELL_HEIGHT} flex w-full items-center gap-1 px-1.5 text-start hover:bg-slate-100/70`}
                                    >
                                      <span className="min-w-0 flex-1">
                                        <span
                                          className={`break-words leading-tight ${
                                            slot.isBreak ? 'line-clamp-1 text-[11px] font-normal' : 'line-clamp-2 text-[12px] font-bold'
                                          } ${cancelled ? 'text-rose-700 line-through' : slot.isBreak ? 'text-slate-500' : 'text-slate-900'}`}
                                        >
                                          {cell.subject || (slot.isBreak ? slot.label || 'הפסקה' : '')}
                                        </span>
                                        {cancelled && (
                                          <span className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-rose-600 px-1 text-[9px] font-extrabold text-white">
                                            <Ban className="h-2.5 w-2.5" /> בוטל
                                          </span>
                                        )}
                                      </span>
                                      {cell.status === 'modified' && (
                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" title="שונה לתאריך זה" />
                                      )}
                                      {!cancelled && (cell.notes || '').trim() && (
                                        <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                      )}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {ttAll.ready && timetable && (
              <div className="flex shrink-0 items-center justify-center gap-3 border-t bg-white px-4 py-2">
                <button
                  type="button"
                  onClick={() => setSetup({ ownerId: null, day: null })}
                  disabled={candidates.length === 0}
                  aria-label="מערכת נוספת"
                  title={candidates.length === 0 ? 'לכל בני המשפחה כבר יש מערכת' : 'מערכת נוספת'}
                  className="rounded-full border border-teal-200 bg-teal-50 p-2.5 text-teal-700 hover:bg-teal-100 disabled:opacity-40"
                >
                  <Plus className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSetup({ ownerId: activeId, day: null })}
                  aria-label="ערוך מערכת"
                  title="ערוך מערכת"
                  className="rounded-full bg-teal-600 p-2.5 text-white shadow-xs hover:bg-teal-700"
                >
                  <Pencil className="h-5 w-5" />
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {setup && (
        <TimetableSetupModal
          familyRef={familyRef}
          members={members}
          candidates={candidates}
          ownerId={setup.ownerId}
          timetable={setup.ownerId ? ttAll.map[setup.ownerId] || null : null}
          initialDay={setup.day}
          onMoveOwner={moveTimetable}
          onSaved={chooseMember}
          onClose={() => setSetup(null)}
          showToast={showToast}
        />
      )}

      {lessonSheet && sheetDay && sheetCell && (
        <Sheet
          title={sheetCell.subject || 'אין שיעור'}
          subtitle={`יום ${DAY_SHORT[sheetDay.dayIndex]} · ${formatShortDate(sheetDay.dateStr)} · ${formatSlotRange(sheetCell.slot)}`}
          onClose={() => setLessonSheet(null)}
        >
          {lessonSheet.editing ? (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">השינוי יחול רק על התאריך הזה ולא ישנה את המערכת הקבועה.</p>
              <input
                type="text"
                placeholder="מקצוע"
                aria-label="מקצוע"
                value={draft.subject}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                className={inputClass}
              />
              <input
                type="text"
                placeholder="מורה"
                aria-label="מורה"
                value={draft.teacher}
                onChange={(e) => setDraft({ ...draft, teacher: e.target.value })}
                className={inputClass}
              />
              <input
                type="text"
                placeholder="הערה (למשל: מבחן, הכתבה)"
                aria-label="הערה"
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                className={inputClass}
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setLessonSheet({ ...lessonSheet, editing: false })}
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  ביטול
                </button>
                <button
                  type="button"
                  onClick={saveLesson}
                  className="rounded-xl bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  שמור לתאריך זה
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <dl className="space-y-1.5 text-sm">
                {sheetCell.status === 'cancelled' && (
                  <div className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-xs font-extrabold text-white">
                    <Ban className="h-3 w-3" /> השיעור בוטל בתאריך זה
                  </div>
                )}
                {sheetCell.status === 'modified' && (
                  <div className="text-xs font-bold text-amber-700">שונה לתאריך זה</div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">מורה</dt>
                  <dd className="font-bold text-slate-900">{sheetCell.teacher || '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">הערות</dt>
                  <dd className="text-end font-bold text-slate-900">{sheetCell.notes || '—'}</dd>
                </div>
              </dl>

              <div className="space-y-1.5">
                <button type="button" onClick={startEditLesson} className={actionClass}>
                  עריכה לתאריך זה בלבד
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetup({ ownerId: activeId, day: sheetDay.dayIndex });
                    setLessonSheet(null);
                  }}
                  className={actionClass}
                >
                  עריכה במערכת הקבועה
                </button>
                {sheetCell.status !== 'cancelled' && (sheetCell.subject || '').trim() && (
                  <button type="button" onClick={cancelLesson} className={`${actionClass} text-rose-700`}>
                    סמן את השיעור כמבוטל
                  </button>
                )}
                {sheetCell.status !== 'normal' && (
                  <button type="button" onClick={restoreLesson} className={actionClass}>
                    חזור למערכת הקבועה
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    openDayDialog(sheetDay);
                    setLessonSheet(null);
                  }}
                  className={actionClass}
                >
                  סמן את כל היום כיום חופש
                </button>
              </div>
            </div>
          )}
        </Sheet>
      )}

      {dayDialog && dayDialogData && (
        <Sheet
          title="יום חופש"
          subtitle={`יום ${DAY_SHORT[dayDialog.dayIndex]} · ${formatShortDate(dayDialog.dateStr)}`}
          onClose={() => setDayDialog(null)}
        >
          <div className="space-y-3">
            <input
              type="text"
              placeholder="סיבה (למשל: חופשת חנוכה)"
              aria-label="סיבה"
              value={draft.reason}
              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
              className={inputClass}
            />
            <div className="flex flex-wrap justify-end gap-2">
              {dayDialogData.isDayOff && (
                <button
                  type="button"
                  onClick={() => setDayOff(false)}
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  בטל יום חופש
                </button>
              )}
              <button
                type="button"
                onClick={() => setDayOff(true)}
                className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-700"
              >
                {dayDialogData.isDayOff ? 'עדכן' : 'סמן כיום חופש'}
              </button>
            </div>
          </div>
        </Sheet>
      )}

      {notesDialog && notesDay && (
        <Sheet
          title="הערות היום"
          subtitle={`יום ${DAY_SHORT[notesDay.dayIndex]} · ${formatShortDate(notesDay.dateStr)}`}
          onClose={() => setNotesDialog(null)}
        >
          <ul className="space-y-2">
            {notesDay.notes.map((line, i) => (
              <li key={i} className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {line}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
