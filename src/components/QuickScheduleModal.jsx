import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, BookOpen, Sparkles, Clock, Calendar, Ban, ChevronRight, ChevronLeft } from 'lucide-react';
import { DAYS_OF_WEEK, EVENT_CATEGORIES, normalizeCategory } from '../types/models';
import { formatLocalDateStr, parseLocalDateStr, getTodayStr, getSundayOfWeek } from '../utils/dates';
import { FAMILY_ASSIGNEE, getItemAssignees, matchesMember as matchesQuickMember } from '../utils/assignees';
import { getStages, stageAssignees, deriveFromStages, formatStageTime } from '../utils/stages';

// אירוע עם שלבים: בתצוגה של משתתף מסוים מראים רק את השלבים שלו, והשעות הן של השלבים האלה
const adaptForMember = (item, member) => {
  const stages = getStages(item);
  if (stages.length === 0) return item;
  const mine = stages.filter(
    (st) =>
      !member ||
      member === 'all' ||
      stageAssignees(st).includes(member) ||
      stageAssignees(st).includes(FAMILY_ASSIGNEE)
  );
  const shown = mine.length > 0 ? mine : stages;
  const derived = deriveFromStages(shown);
  return { ...item, time: derived.time, end_time: derived.end_time, _stageLines: shown };
};

const StageLines = ({ stages, className = '' }) =>
  stages && stages.length > 0 ? (
    <div className={`mt-1 space-y-0.5 text-[11px] ${className}`}>
      {stages.map((st) => (
        <div key={st.id} className="flex items-center gap-1.5">
          {st.time && (
            <span dir="ltr" className="shrink-0 font-bold">
              {formatStageTime(st)}
            </span>
          )}
          <span className="truncate">{st.label}</span>
        </div>
      ))}
    </div>
  ) : null;

export default function QuickScheduleModal({
  isOpen,
  onClose,
  members,
  weekStartDate,
  onChangeWeek,
  selectedMemberName,
  templates = [],
  allEvents = [],
  todayStr = getTodayStr(),
}) {
  const [activeMember, setActiveMember] = useState(selectedMemberName || '');
  const [localWeekStart, setLocalWeekStart] = useState(() =>
    getSundayOfWeek(weekStartDate || todayStr)
  );
  const scrollContainerRef = useRef(null);
  const dayCardRefs = useRef({});

  useEffect(() => {
    setLocalWeekStart(getSundayOfWeek(weekStartDate || todayStr));
  }, [weekStartDate, todayStr, isOpen]);

  useEffect(() => {
    if (selectedMemberName && selectedMemberName !== 'all') {
      setActiveMember(selectedMemberName);
    } else if (members.length > 0) {
      setActiveMember((prev) => (members.some((m) => m.name === prev) ? prev : members[0].name));
    } else {
      setActiveMember('');
    }
  }, [selectedMemberName, members, isOpen]);

  const handleShiftWeek = (offsetWeeks) => {
    const base = parseLocalDateStr(localWeekStart);
    base.setDate(base.getDate() + offsetWeeks * 7);
    const nextSundayStr = formatLocalDateStr(base);
    setLocalWeekStart(nextSundayStr);
    if (typeof onChangeWeek === 'function') {
      onChangeWeek(offsetWeeks);
    }
  };

  const activeWeekDays = useMemo(() => {
    const sunday = parseLocalDateStr(localWeekStart);
    return DAYS_OF_WEEK.map((day, index) => {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + index);
      const dateStr = formatLocalDateStr(d);
      const dayTasks = (allEvents || []).filter(
        (ev) => ev.date === dateStr && ev.status !== 'cancelled'
      );
      return {
        ...day,
        dateStr,
        tasks: dayTasks,
      };
    });
  }, [localWeekStart, allEvents]);

  const weekEndStr = activeWeekDays[6]?.dateStr || '';
  const formatShort = (str) => (str ? str.split('-').slice(1).reverse().join('/') : '');

  const getCategoryName = (catId) => {
    const normalized = normalizeCategory(catId);
    return EVENT_CATEGORIES.find((c) => c.id === normalized)?.name || 'אירוע';
  };

  const weeklyByDay = useMemo(() => {
    return activeWeekDays.map((day) => {
      const activeDayTasks = (day.tasks || [])
        .filter((item) => {
          if (item.status === 'cancelled') return false;
          return matchesQuickMember(item, activeMember);
        })
        .map((item) => adaptForMember(item, activeMember));

      const explicitCancelled = (allEvents || [])
        .filter((ev) => {
          if (ev.date !== day.dateStr || ev.status !== 'cancelled') return false;
          return matchesQuickMember(ev, activeMember);
        })
        .map((ev) => ({ ...ev, _isCancelled: true }));

      const cancelledTemplateIds = new Set(
        explicitCancelled.map((ev) => ev.template_id).filter(Boolean)
      );

      const activeTemplateIdsOnDay = new Set(
        activeDayTasks.map((ev) => ev.template_id).filter(Boolean)
      );

      // שבוע שעדיין לא נטענה אליו השגרה אינו "מבוטל" - מסיקים ביטול רק אם יש בשבוע מופעי שגרה
      const weekHasRoutineInstances = (allEvents || []).some(
        (ev) =>
          ev.template_id &&
          ev.date >= activeWeekDays[0].dateStr &&
          ev.date <= activeWeekDays[6].dateStr
      );

      const implicitCancelledTemplates = (templates || [])
        .filter((tpl) => {
          if (!weekHasRoutineInstances) return false;
          if (tpl.type !== 'routine') return false;
          if (tpl.day_of_week !== day.id) return false;
          // שגרה שנוצרה אחרי היום הזה לא יכולה להיחשב "מבוטלת" בו
          if (tpl.date && day.dateStr < tpl.date) return false;
          if (!matchesQuickMember(tpl, activeMember)) return false;
          if (cancelledTemplateIds.has(tpl.id) || activeTemplateIdsOnDay.has(tpl.id)) return false;

          const hasInstanceInWeek = (allEvents || []).some(
            (ev) => ev.date === day.dateStr && ev.template_id === tpl.id
          );
          return !hasInstanceInWeek;
        })
        .map((tpl) => ({
          ...tpl,
          id: `cancelled_tpl_${tpl.id}_${day.dateStr}`,
          date: day.dateStr,
          _isCancelled: true,
        }));

      const cancelledItems = [...explicitCancelled, ...implicitCancelledTemplates].sort((a, b) =>
        (a.time || '').localeCompare(b.time || '')
      );

      const lessons = [];
      activeDayTasks.forEach((item) => {
        if (normalizeCategory(item.category) === 'school_schedule' && Array.isArray(item.schedule_lessons)) {
          item.schedule_lessons.forEach((lesson) => {
            lessons.push({
              ...lesson,
              scheduleTitle: item.title,
              isFamily: getItemAssignees(item).includes(FAMILY_ASSIGNEE),
            });
          });
        }
      });

      lessons.sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));

      const classes = activeDayTasks
        .filter((item) => normalizeCategory(item.category) === 'class')
        .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

      const otherEvents = activeDayTasks
        .filter((item) => {
          const cat = normalizeCategory(item.category);
          // מערכת שעות מוצגת בנפרד (שיעורים), אלא אם יש בה שלבים (הסעה/איסוף) - אז היא מוצגת גם כאירוע
          return (cat !== 'school_schedule' || getStages(item).length > 0) && cat !== 'class';
        })
        .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

      return {
        ...day,
        lessons,
        classes,
        otherEvents,
        cancelledItems,
      };
    });
  }, [activeWeekDays, activeMember, templates, allEvents]);

  useEffect(() => {
    if (!isOpen) return;

    const frame = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      const todayEl = dayCardRefs.current[todayStr];

      if (container && todayEl) {
        const containerRect = container.getBoundingClientRect();
        const todayRect = todayEl.getBoundingClientRect();
        const targetTop = container.scrollTop + (todayRect.top - containerRect.top) - 56;
        container.scrollTo({ top: Math.max(0, targetTop), behavior: 'auto' });
      } else if (container) {
        container.scrollTo({ top: 0, behavior: 'auto' });
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [isOpen, activeMember, localWeekStart, todayStr, weeklyByDay.length]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b px-6 py-4 shrink-0">
          <div>
            <h3 className="text-lg sm:text-xl font-bold text-slate-900">מבט מהיר — מערכת שעות, חוגים ואירועים</h3>
            <p className="text-xs text-slate-500">תצוגה שבועית מלאה לפי משתתף/ילד (כולל אירועי משפחה)</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="border-b bg-slate-50 px-6 py-3 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <span className="text-xs font-semibold text-slate-600 shrink-0">בחר משתתף:</span>
            {members.length === 0 ? (
              <span className="text-xs text-slate-400">אין משתתפים מוגדרים</span>
            ) : (
              members.map((member) => {
                const isSelected = activeMember === member.name;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setActiveMember(member.name)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-all ${
                      isSelected
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {member.name}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 pb-4 sm:px-6 sm:pb-6">
          {/* סרגל בחירת שבוע מקובע בראש התצוגה */}
          <div className="sticky top-0 z-20 -mx-4 mb-3 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6">
            <button
              type="button"
              onClick={() => handleShiftWeek(-1)}
              className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1 shrink-0"
            >
              <ChevronRight className="h-4 w-4" /> שבוע קודם
            </button>

            <div className="text-xs font-extrabold text-slate-800 whitespace-nowrap">
              {formatShort(localWeekStart)} - {formatShort(weekEndStr)}
            </div>

            <button
              type="button"
              onClick={() => handleShiftWeek(1)}
              className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1 shrink-0"
            >
              שבוע הבא <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {weeklyByDay.map((day) => {
              const hasContent =
                day.lessons.length > 0 ||
                day.classes.length > 0 ||
                day.otherEvents.length > 0 ||
                day.cancelledItems.length > 0;

              return (
                <div
                  key={day.dateStr}
                  ref={(el) => {
                    if (el) {
                      dayCardRefs.current[day.dateStr] = el;
                    } else {
                      delete dayCardRefs.current[day.dateStr];
                    }
                  }}
                  className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-800">יום {day.name}</span>
                      {day.dateStr === todayStr && (
                        <span className="rounded-full bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          היום
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-slate-400">
                      {day.dateStr ? day.dateStr.split('-').slice(1).reverse().join('/') : ''}
                    </span>
                  </div>

                  {!hasContent ? (
                    <div className="py-4 text-center text-xs text-slate-400">אין שיעורים, חוגים או אירועים</div>
                  ) : (
                    <>
                      {day.lessons.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-teal-800">
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>מערכת שעות ({day.lessons.length})</span>
                          </div>
                          <ul className="space-y-1.5">
                            {day.lessons.map((lesson, i) => (
                              <li
                                key={lesson.id || `${day.dateStr}_l_${i}`}
                                className="rounded-xl border border-teal-200/80 bg-white px-2.5 py-2 text-xs shadow-2xs"
                              >
                                <div className="flex items-center justify-between gap-1 font-bold text-slate-800">
                                  <span className="truncate">{lesson.subject || 'שיעור'}</span>
                                  {(lesson.start_time || lesson.end_time) && (
                                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 shrink-0">
                                      <Clock className="h-3 w-3" />
                                      {lesson.start_time}
                                      {lesson.end_time ? `-${lesson.end_time}` : ''}
                                    </span>
                                  )}
                                </div>
                                {lesson.teacher && (
                                  <div className="mt-0.5 text-[11px] text-slate-500">מורה: {lesson.teacher}</div>
                                )}
                                {lesson.notes && (
                                  <div className="mt-0.5 text-[11px] text-amber-800 bg-amber-50 rounded-md px-1.5 py-0.5">
                                    {lesson.notes}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {day.classes.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-indigo-800">
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>חוגים ({day.classes.length})</span>
                          </div>
                          <ul className="space-y-1.5">
                            {day.classes.map((cls) => (
                              <li
                                key={cls.id}
                                className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-2.5 py-2 text-xs"
                              >
                                <div className="flex items-center justify-between gap-1 font-bold text-indigo-950">
                                  <span className="truncate">{cls.title}</span>
                                  {(cls.time || cls.end_time) && (
                                    <span className="text-[11px] font-semibold text-indigo-700 shrink-0">
                                      {cls.time}
                                      {cls.end_time ? `-${cls.end_time}` : ''}
                                    </span>
                                  )}
                                </div>
                                <StageLines stages={cls._stageLines} className="text-indigo-900" />
                                {cls.location && (
                                  <div className="mt-0.5 text-[11px] text-indigo-800/80">{cls.location}</div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {day.otherEvents.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-slate-700">
                            <Calendar className="h-3.5 w-3.5 text-amber-600" />
                            <span>אירועים נוספים ({day.otherEvents.length})</span>
                          </div>
                          <ul className="space-y-1.5">
                            {day.otherEvents.map((ev) => (
                              <li
                                key={ev.id}
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs shadow-2xs"
                              >
                                <div className="flex items-center justify-between gap-1 font-bold text-slate-800">
                                  <span className="truncate">{ev.title}</span>
                                  {(ev.time || ev.end_time) && (
                                    <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                                      {ev.time}
                                      {ev.end_time ? `-${ev.end_time}` : ''}
                                    </span>
                                  )}
                                </div>
                                <StageLines stages={ev._stageLines} className="text-slate-700" />
                                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                                      {getCategoryName(ev.category)}
                                    </span>
                                    {getItemAssignees(ev).includes(FAMILY_ASSIGNEE) && (
                                      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700">
                                        {FAMILY_ASSIGNEE}
                                      </span>
                                    )}
                                  </div>
                                  {ev.location && <span className="truncate">{ev.location}</span>}
                                </div>
                                {ev.notes && (
                                  <div className="mt-1 text-[11px] text-slate-600 bg-slate-50 rounded-md px-1.5 py-0.5">
                                    {ev.notes}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {day.cancelledItems.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-rose-800">
                            <Ban className="h-3.5 w-3.5" />
                            <span>בוטלו השבוע ({day.cancelledItems.length})</span>
                          </div>
                          <ul className="space-y-1.5">
                            {day.cancelledItems.map((item) => (
                              <li
                                key={item.id}
                                className="rounded-xl border border-rose-200/90 bg-rose-50/75 px-2.5 py-2 text-xs opacity-85"
                              >
                                <div className="flex items-center justify-between gap-1.5 font-bold text-rose-900">
                                  <span className="truncate line-through">{item.title}</span>
                                  <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white shrink-0">
                                    <Ban className="h-2.5 w-2.5" /> בוטל
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-rose-700/90">
                                  <span className="rounded bg-rose-100 px-1.5 py-0.5 font-medium text-rose-800">
                                    {getCategoryName(item.category)}
                                  </span>
                                  {(item.time || item.end_time) && (
                                    <span className="line-through shrink-0">
                                      {item.time}
                                      {item.end_time ? `-${item.end_time}` : ''}
                                    </span>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="border-t bg-slate-50 px-6 py-3.5 flex justify-end rounded-b-2xl shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-800 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-900"
          >
            סגור
          </button>
        </div>
      </div>
    </div>
  );
}