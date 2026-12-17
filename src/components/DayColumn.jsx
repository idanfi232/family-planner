import React, { useState, useEffect } from 'react';
import { Plus, Clock, Users, CheckCircle2, Circle, StickyNote, ChevronDown, ChevronUp, AlertTriangle, Copy, Ban, RotateCcw, EyeOff, Repeat } from 'lucide-react';
import { EVENT_CATEGORIES, CANCEL_REASONS } from '../types/models';
import { findConflicts } from '../utils/conflicts';
import { FAMILY_ASSIGNEE, getItemAssignees } from '../utils/assignees';
import { getPersonColor } from '../utils/personColors';
import { timeToMinutes } from '../utils/dates';
import NoteViewer from './NoteViewer';
import HolidayBanner from './HolidayBanner';
import { getStages, stageAssignees, formatStageTime } from '../utils/stages';
import { compareDayTasks, spanTimeText } from '../utils/multiDay';

const ALL_LABEL = 'כולם';

const getColorNameFromClass = (colorClass = '') => {
  const match = colorClass.match(/bg-([a-z]+)-/);
  return match ? match[1] : 'sky';
};

const BORDER_BY_COLOR = {
  sky: 'border-r-4 border-r-sky-500',
  indigo: 'border-r-4 border-r-indigo-500',
  pink: 'border-r-4 border-r-pink-500',
  amber: 'border-r-4 border-r-amber-500',
  emerald: 'border-r-4 border-r-emerald-500',
  purple: 'border-r-4 border-r-purple-500',
  slate: 'border-r-4 border-r-slate-500',
};

// עיצוב מסגרת הכרטיס לפי מצב האירוע (בוצע / פעיל עכשיו / הבא), בתצוגה המלאה ובתצוגת השבוע הקומפקטית
const CARD_STATE_CLASS = {
  completed: 'border-emerald-200 bg-emerald-50/60 opacity-75',
  active: 'border-emerald-400 bg-emerald-50/40 ring-2 ring-emerald-500/20 shadow-xs',
  next: 'border-blue-400 bg-blue-50/30 ring-2 ring-blue-500/20 shadow-xs',
};
const COMPACT_CARD_STATE_CLASS = {
  completed: 'border-emerald-200 bg-emerald-50/60 opacity-75',
  active: 'border-emerald-400 bg-emerald-50/40 ring-1 ring-emerald-500/30',
  next: 'border-blue-400 bg-blue-50/30 ring-1 ring-blue-500/30',
};

// משך ברירת מחדל לאירוע בלי שעת סיום, עד שנחשב כאילו הסתיים
const DEFAULT_DURATION_MINUTES = 60;

const getNowMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

// האם טווח שעות (עם התחלה וסיום אחריה) מתקיים כרגע
const isRunningAt = (startMin, endMin, nowMin) =>
  startMin !== null && endMin !== null && endMin > startMin && startMin <= nowMin && nowMin < endMin;

// אירוע נחשב "הסתיים" רק אחרי שעת הסיום שלו. בלי שעת סיום: שעה מההתחלה. אירוע שחוצה חצות נשאר עד סוף היום
const getEffectiveEndMinutes = (task) => {
  const startMin = timeToMinutes(task.time);
  const endMin = timeToMinutes(task.end_time);
  if (endMin !== null && startMin !== null) return endMin > startMin ? endMin : 24 * 60;
  if (endMin !== null) return endMin;
  if (startMin !== null) return startMin + DEFAULT_DURATION_MINUTES;
  return null;
};

const formatTimeRange = (item, separator) =>
  item.end_time ? `${item.time}${separator}${item.end_time}` : item.time;

const hasNoteText = (task) => Boolean(task.notes && task.notes.trim().length > 0);

const formatDateShort = (str) => {
  if (!str) return '';
  const [, m, d] = str.split('-');
  return `${d}/${m}`;
};

// אירוע קבוע: מקושר לתבנית ולא שונה בנפרד (שינוי בעלים/תאריך/שעה לאירוע בודד הופך אותו לחד-פעמי)
const isRoutineEvent = (task) => task.type === 'routine' && Boolean(task.template_id) && !task.is_modified;

// צבע שם האירוע: חד-פעמי בצבע בולט, קבוע וגמור בצבעים הרגילים
const titleColorClass = (task) =>
  task.is_completed ? 'line-through text-slate-500' : isRoutineEvent(task) ? 'text-slate-900' : 'text-violet-700';

const routineIcon = (task, className) =>
  isRoutineEvent(task) ? <Repeat className={`${className} text-sky-600`} aria-label="אירוע קבוע" title="אירוע קבוע" /> : null;

export default function DayColumn({
  dayName,
  dateStr,
  tasks,
  onAddTask,
  onEditTask,
  onDuplicateTask,
  onToggleComplete,
  onRestoreCancelled,
  onHideCancelled,
  collapseCancelled = true,
  highlightMember = 'all',
  showStatusLabels = true,
  showAssignees = true,
  showTimes = true,
  members = [],
  hideHeader = false,
  repeatHeaderAtBottom = false,
  holidays = [],
  isToday = false,
}) {
  const [showPastEvents, setShowPastEvents] = useState(false);
  const [viewedNote, setViewedNote] = useState(null);
  // אירועים שבוטלו שנפתחו ידנית (כשההגדרה "מכווץ" פעילה)
  const [expandedCancelled, setExpandedCancelled] = useState(() => new Set());
  const toggleCancelled = (id) =>
    setExpandedCancelled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [nowMinutes, setNowMinutes] = useState(getNowMinutes);

  useEffect(() => {
    if (!isToday) return;
    const interval = setInterval(() => setNowMinutes(getNowMinutes()), 60000);
    return () => clearInterval(interval);
  }, [isToday]);

  const conflicts = findConflicts(tasks);

  // כשכל בני המשפחה משויכים (או אירוע ישן של "משפחה") מציגים תווית אחת "כולם" במקום רשימת שמות ארוכה
  const compressAssignees = (list) => {
    const memberNames = members.map((m) => m.name);
    const coversAll = memberNames.length > 1 && memberNames.every((n) => list.includes(n));
    if (!coversAll && !list.includes(FAMILY_ASSIGNEE)) return list;
    return [ALL_LABEL, ...list.filter((n) => n !== FAMILY_ASSIGNEE && !memberNames.includes(n))];
  };
  const getDisplayAssignees = (task) => compressAssignees(getItemAssignees(task));
  const getAssigneeColor = (name) => getPersonColor(name === ALL_LABEL ? FAMILY_ASSIGNEE : name, members);

  // שם משתתף עם נקודת הצבע שלו
  const renderAssigneeLabel = (name, className, dotSizeClass) => (
    <span key={name} className={className}>
      <span className={`${dotSizeClass} shrink-0 rounded-full ${getAssigneeColor(name).dot}`} />
      {name}
    </span>
  );

  // אירועים מתמשכים (כמה ימים) בראש היום
  const sortedTasks = [...tasks].sort(compareDayTasks);

  const pastTasks = [];
  let upcomingTasks = sortedTasks;

  if (isToday) {
    upcomingTasks = [];
    sortedTasks.forEach((task) => {
      const effectiveEndMin = getEffectiveEndMinutes(task);
      if (effectiveEndMin !== null && effectiveEndMin <= nowMinutes) {
        pastTasks.push(task);
      } else {
        upcomingTasks.push(task);
      }
    });
  }

  const nextStartMinutes = isToday
    ? upcomingTasks
        .filter((t) => !t.is_completed && t.status !== 'cancelled')
        .map((t) => timeToMinutes(t.time))
        .filter((m) => m !== null && m > nowMinutes)
        .sort((a, b) => a - b)[0]
    : undefined;

  // סטטוס "עכשיו" לכל אירוע של היום: כל האירועים שמתקיימים כרגע מסומנים כפעילים (יכולים להיות כמה),
  // והאירוע/ים הקרובים ביותר שעוד לא התחילו מסומנים כ"הבא"
  const getLiveStatus = (task) => {
    if (!isToday || task.is_completed || task.status === 'cancelled') return null;
    const start = timeToMinutes(task.time);
    if (start === null) return null;
    if (isRunningAt(start, timeToMinutes(task.end_time), nowMinutes)) return 'active';
    if (start > nowMinutes && start === nextStartMinutes) return 'next';
    return null;
  };

  const getCardStateClass = (stateClasses, task, liveStatus, borderClass) => {
    if (task.is_completed) return stateClasses.completed;
    if (liveStatus) return stateClasses[liveStatus];
    if (task._span) return `border-violet-300 bg-violet-50/70 ${borderClass}`;
    return `border-slate-200 bg-white ${borderClass}`;
  };

  // אירוע מתמשך: "יום 2 מתוך 4", ובימים הראשון והאחרון גם שעת ההתחלה / הסיום
  const renderSpanInfo = (task, className = '') => {
    if (!task._span) return null;
    const timeText = spanTimeText(task._span);
    return (
      <span className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${className}`}>
        <span className="shrink-0 rounded-md bg-violet-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
          יום {task._span.index} מתוך {task._span.count}
        </span>
        {timeText && <span className="text-[12px] font-bold text-violet-900">{timeText}</span>}
      </span>
    );
  };

  const renderNoteButton = (task, className) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setViewedNote({ title: task.title, notes: task.notes });
      }}
      title="הצג הערה"
      aria-label="הצג הערה"
      className={className}
    >
      <StickyNote className="h-3.5 w-3.5" />
    </button>
  );

  // אירוע שבוטל: נשאר מוצג עם סימון "בוטל", אפשר לשחזר או להסיר מהתצוגה
  const renderCancelledCard = (task) => {
    const expanded = !collapseCancelled || expandedCancelled.has(task.id);
    if (!expanded) {
      return (
        <button
          key={task.id}
          type="button"
          onClick={() => toggleCancelled(task.id)}
          aria-expanded="false"
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-start opacity-90 hover:bg-rose-100/70"
        >
          <span className="min-w-0 truncate text-sm font-bold text-rose-900 line-through">{task.title}</span>
          <Ban className="h-4 w-4 shrink-0 text-rose-600" aria-label="בוטל" />
        </button>
      );
    }
    return renderExpandedCancelledCard(task);
  };

  const renderExpandedCancelledCard = (task) => (
    <div key={task.id} className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 opacity-90">
      <div
        className={`flex items-start justify-between gap-2 ${collapseCancelled ? 'cursor-pointer' : ''}`}
        onClick={collapseCancelled ? () => toggleCancelled(task.id) : undefined}
      >
        <h4 className="text-sm font-bold leading-snug break-words text-rose-900 line-through">{task.title}</h4>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
          <Ban className="h-2.5 w-2.5" /> בוטל{CANCEL_REASONS.find((r) => r.id === task.cancel_reason) ? ` · ${CANCEL_REASONS.find((r) => r.id === task.cancel_reason).name}` : ''}
        </span>
      </div>

      {(task.time || getItemAssignees(task).length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-rose-800">
          {task.time && (
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-1.5 py-0.5 font-medium line-through">
              <Clock className="h-3 w-3" />
              {formatTimeRange(task, ' - ')}
            </span>
          )}
          {getItemAssignees(task).map((name) => (
            <span key={name} className="font-semibold">{name}</span>
          ))}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {onRestoreCancelled && (
          <button
            type="button"
            onClick={() => onRestoreCancelled(task)}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
          >
            <RotateCcw className="h-3 w-3" /> שחזר
          </button>
        )}
        {onHideCancelled && (
          <button
            type="button"
            onClick={() => onHideCancelled(task)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
          >
            <EyeOff className="h-3 w-3" /> הסר מהתצוגה
          </button>
        )}
      </div>
    </div>
  );

  // כפתור שכפול קטן על הכרטיס: פותח חלון שכפול (בלי מחיקה) לבחירת תאריך חדש
  const renderDuplicateButton = (task, iconClass) =>
    onDuplicateTask ? (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDuplicateTask(task);
        }}
        title="שכפל לתאריך אחר"
        aria-label="שכפל לתאריך אחר"
        className="shrink-0 self-center rounded-md p-1 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600"
      >
        <Copy className={iconClass} />
      </button>
    ) : null;

  // שלבי האירוע (למשל הסעה / בית ספר / איסוף): שורה לכל שלב עם שעות ומשתתפים משלו
  const renderStageLines = (task, textClass, containerClass) => {
    const stages = getStages(task);
    if (stages.length === 0) return null;
    return (
      <div className={`space-y-0.5 ${containerClass}`}>
        {stages.map((stage) => {
          const activeNow =
            isToday && !task.is_completed && isRunningAt(timeToMinutes(stage.time), timeToMinutes(stage.end_time), nowMinutes);
          const stageNames = stageAssignees(stage);
          const names = compressAssignees(stageNames);
          const isMine = highlightMember !== 'all' && stageNames.includes(highlightMember);
          let highlightClass = '';
          if (activeNow) highlightClass = 'bg-emerald-100/80';
          else if (isMine) highlightClass = 'bg-blue-100/70';
          return (
            <div
              key={stage.id}
              className={`flex items-center gap-1.5 rounded-md px-1 py-0.5 ${textClass} ${highlightClass}`}
            >
              {showTimes && stage.time && (
                <span dir="ltr" className="shrink-0 font-bold text-slate-600">{formatStageTime(stage)}</span>
              )}
              <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{stage.label}</span>
              {showAssignees && names.length > 0 && (
                <span className="flex shrink-0 items-center gap-1.5 font-semibold text-slate-600">
                  {names.map((name) => renderAssigneeLabel(name, 'inline-flex items-center gap-1', 'h-1.5 w-1.5'))}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // תצוגת שבוע (עם כותרת): כרטיס קומפקטי בלי קטגוריה ובלי סימון "בוצע"
  const compact = !hideHeader;

  const renderCompactCard = (task, liveStatus, borderClass, taskConflicts) => {
    // באירוע עם שלבים המשתתפים מוצגים בכל שלב, לא ברצועה העליונה
    const assignees = showAssignees && getStages(task).length === 0 ? getDisplayAssignees(task) : [];
    const iconCount = (taskConflicts.length > 0 ? 1 : 0) + (hasNoteText(task) ? 1 : 0) + (isRoutineEvent(task) ? 1 : 0);
    return (
      <div
        key={task.id}
        onClick={() => onEditTask(task)}
        className={`cursor-pointer overflow-hidden rounded-lg border transition-all hover:shadow-md ${getCardStateClass(
          COMPACT_CARD_STATE_CLASS,
          task,
          liveStatus,
          borderClass
        )}`}
      >
        {/* שורה 1: שעה, סטטוס ואייקונים (הערה/חפיפה/שכפול) תמיד בשורה הראשונה; האחראי עובר לשורה הבאה כשאין מקום.
            האייקונים ממוקמים בפינה, והשוליים מאחוריהם שמורים לרוחבם */}
        <div
          className="relative flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-slate-200/80 bg-slate-100/80 px-2 py-1"
          style={{ paddingInlineEnd: `${8 + iconCount * 22}px`, minHeight: 28 }}
        >
          {showTimes && task.time && (
            <span className="shrink-0 text-[13px] font-bold text-slate-700" dir="ltr">
              {formatTimeRange(task, '-')}
            </span>
          )}
          {renderSpanInfo(task)}
          {liveStatus && showStatusLabels && (
            <span className={`rounded px-1 text-[10px] font-bold text-white ${liveStatus === 'active' ? 'bg-emerald-600' : 'bg-blue-600'}`}>
              {liveStatus === 'active' ? 'פעיל' : 'הבא'}
            </span>
          )}
          {assignees.map((name) =>
            renderAssigneeLabel(name, 'inline-flex items-center gap-1 text-[13px] font-semibold text-slate-600', 'h-2 w-2')
          )}
          <span className="absolute end-1.5 top-1 flex items-center gap-0.5">
            {taskConflicts.length > 0 && (
              <AlertTriangle
                className="h-3.5 w-3.5 text-amber-600"
                title={taskConflicts.map((c) => c.title).join(', ')}
              />
            )}
            {hasNoteText(task) && renderNoteButton(task, 'rounded-md p-1 text-amber-600 hover:bg-amber-50')}
            {routineIcon(task, 'm-1 h-3.5 w-3.5')}
          </span>
        </div>

        {/* שורה 2: שם האירוע ושכפול */}
        <div className="flex items-start justify-between gap-1 ps-2 pe-1">
          <h4 className={`py-1.5 text-[13px] font-extrabold leading-tight break-words ${titleColorClass(task)}`}>
            {task.title}
          </h4>
          {renderDuplicateButton(task, 'h-3.5 w-3.5')}
        </div>
        {renderStageLines(task, 'text-[12px]', 'px-2 pb-1.5')}
      </div>
    );
  };

  const renderTaskCard = (task) => {
    if (task.status === 'cancelled') return renderCancelledCard(task);
    const liveStatus = getLiveStatus(task);
    const cat = EVENT_CATEGORIES.find(c => c.id === (task.category || 'event')) || EVENT_CATEGORIES[0];
    const borderClass = BORDER_BY_COLOR[getColorNameFromClass(cat.color)] || BORDER_BY_COLOR.sky;
    const isCompleted = Boolean(task.is_completed);
    const taskConflicts = isCompleted ? [] : conflicts.get(task.id) || [];
    if (compact) return renderCompactCard(task, liveStatus, borderClass, taskConflicts);

    return (
      <div
        key={task.id}
        onClick={() => onEditTask(task)}
        className={`group relative cursor-pointer rounded-xl border p-2.5 transition-all hover:shadow-md ${getCardStateClass(
          CARD_STATE_CLASS,
          task,
          liveStatus,
          borderClass
        )}`}
      >
        {liveStatus && showStatusLabels && (
          <div
            className={`mb-1.5 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
              liveStatus === 'active' ? 'bg-emerald-600' : 'bg-blue-600'
            }`}
          >
            {liveStatus === 'active' ? 'פעיל עכשיו' : 'הבא'}
          </div>
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onToggleComplete) onToggleComplete(task);
              }}
              title={isCompleted ? 'סמן כלא בוצע' : 'סמן כבוצע'}
              className={`mt-0.5 shrink-0 transition-colors ${
                isCompleted ? 'text-emerald-600' : 'text-slate-300 hover:text-emerald-600'
              }`}
            >
              {isCompleted ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
            </button>

            <h4
              className={`text-sm font-extrabold leading-snug break-words ${titleColorClass(task)}`}
            >
              {routineIcon(task, 'me-1 inline h-3.5 w-3.5')}
              {task.title}
            </h4>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {hasNoteText(task) &&
              renderNoteButton(
                task,
                'inline-flex items-center justify-center rounded-md bg-amber-100 p-1 text-amber-700 hover:bg-amber-200'
              )}
            <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${cat.color}`}>
              {cat.name}
            </span>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600 pr-6">
          {renderSpanInfo(task)}
          {task.time && (
            <span className="inline-flex items-center gap-1 font-medium text-slate-700 bg-slate-100/80 px-1.5 py-0.5 rounded-md">
              <Clock className="h-3 w-3 text-slate-500" />
              {formatTimeRange(task, ' - ')}
            </span>
          )}

          {(getStages(task).length > 0 ? [] : getDisplayAssignees(task)).map((name) =>
            renderAssigneeLabel(
              name,
              `inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold ${getAssigneeColor(name).chip}`,
              'h-2 w-2'
            )
          )}

          {task.affected_members && task.affected_members.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Users className="h-3 w-3" />
              {task.affected_members.join(', ')}
            </span>
          )}

          <span className="ms-auto">{renderDuplicateButton(task, 'h-4 w-4')}</span>
        </div>

        {renderStageLines(task, 'text-xs', 'mt-1.5')}

        {taskConflicts.length > 0 && (
          <div
            className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800"
            title={taskConflicts
              .map((c) => `${c.title}${c.time ? ` (${c.time})` : ''} - ${c.people.join(', ')}`)
              .join('\n')}
          >
            <AlertTriangle className="mt-px h-3 w-3 shrink-0 text-amber-600" />
            <span className="min-w-0 break-words">
              חופף עם {taskConflicts.map((c) => c.title).join(', ')} ({[...new Set(taskConflicts.flatMap((c) => c.people))].join(', ')})
            </span>
          </div>
        )}
      </div>
    );
  };

  // כותרת היום (שם, תאריך וכפתור הוספה). בתצוגת שבוע חוזרת גם בתחתית העמודה
  const renderDayHeader = (position) => {
    const isBottom = position === 'bottom';
    // הכותרת התחתונה צבועה בצבע מלא כדי שלא תיראה כמו כרטיס אירוע
    const wrapClass = isBottom
      ? `border-t ${isToday ? 'bg-blue-600 border-blue-700' : 'bg-slate-600 border-slate-700'}`
      : `border-b ${isToday ? 'bg-blue-50/70 border-blue-200' : 'bg-slate-50/80 border-slate-100'}`;
    return (
      <div className={`flex items-center justify-between px-3.5 py-2.5 ${wrapClass}`}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <h3 className={`text-base font-extrabold ${isBottom ? 'text-white' : 'text-slate-800'}`}>יום {dayName}</h3>
          <span className={`text-sm font-semibold ${isBottom ? 'text-white/80' : 'text-slate-500'}`}>{formatDateShort(dateStr)}</span>
          {isToday && (
            <span
              className={`self-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isBottom ? 'bg-white text-blue-700' : 'bg-blue-600 text-white'}`}
            >
              היום
            </span>
          )}
        </div>
        <button
          onClick={onAddTask}
          title="הוסף אירוע ליום זה"
          className={`flex h-7 w-7 items-center justify-center rounded-lg border shadow-2xs transition-colors ${
            isBottom
              ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
              : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600'
          }`}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {!hideHeader && renderDayHeader('top')}
      {!hideHeader && <HolidayBanner holidays={holidays} className="border-b" />}

      <div className={`flex-1 ${compact ? 'space-y-1.5 p-1.5 min-h-[100px]' : 'space-y-2.5 p-2.5 min-h-[140px]'}`}>
        {isToday && pastTasks.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPastEvents(!showPastEvents)}
              className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100"
            >
              <span>אירועים שהסתיימו ({pastTasks.length})</span>
              {showPastEvents ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {showPastEvents && (
              <div className="space-y-2 border-t border-slate-200 p-2 bg-slate-50">
                {pastTasks.map(task => renderTaskCard(task))}
              </div>
            )}
          </div>
        )}

        {upcomingTasks.map((task) => renderTaskCard(task))}
        {upcomingTasks.length === 0 && pastTasks.length === 0 && (
          <div className="flex h-28 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center p-3">
            <span className="text-xs text-slate-400">אין אירועים מתוכננים</span>
          </div>
        )}
        {upcomingTasks.length === 0 && pastTasks.length > 0 && (
          <div className="flex h-20 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center p-3">
            <span className="text-xs text-slate-400">כל אירועי היום הסתיימו</span>
          </div>
        )}
      </div>

      {!hideHeader && repeatHeaderAtBottom && renderDayHeader('bottom')}

      {viewedNote && <NoteViewer title={viewedNote.title} notes={viewedNote.notes} onClose={() => setViewedNote(null)} />}
    </div>
  );
}