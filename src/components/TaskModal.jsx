import React, { useState, useEffect, useRef } from 'react';
import { X, Clock, MapPin, User, Tag, RefreshCw, BookOpen, Plus, Trash2, Calendar, Copy, ArrowRightLeft, AlertTriangle, CalendarRange } from 'lucide-react';
import { DAYS_OF_WEEK, EVENT_CATEGORIES, normalizeCategory, createEmptyLesson, CANCEL_REASONS, DEFAULT_CANCEL_REASON } from '../types/models';

import { FAMILY_ASSIGNEE, getItemAssignees, splitNames } from '../utils/assignees';
import { findConflictsForCandidate } from '../utils/conflicts';
import TimeRangePicker from './TimeRangePicker';
import NotesField from './NotesField';
import { createEmptyStage, getStages, deriveFromStages, stageAssignees } from '../utils/stages';
import { useBackHandler } from '../utils/backStack';

const getDayOfWeekFromDateStr = (dateStr) => {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [year, month, day] = parts;
  return new Date(year, month - 1, day).getDay();
};

// YYYY-MM-DD -> DD/MM/YYYY
const formatDisplayDate = (dateStr) => dateStr.split('-').reverse().join('/');

const extractInitialAssignees = (initialTask, members) => {
  const rawList = getItemAssignees(initialTask);
  const memberNames = (members || []).map((m) => m.name);
  const knownNames = new Set(memberNames);
  const selected = [];
  let customText = '';
  let hasOther = false;

  rawList.forEach((item) => {
    if (item === FAMILY_ASSIGNEE) {
      // אירוע ישן ששויך ל"משפחה": נחשב כאילו נבחרו כל בני המשפחה
      memberNames.forEach((name) => {
        if (!selected.includes(name)) selected.push(name);
      });
    } else if (knownNames.has(item)) {
      if (!selected.includes(item)) selected.push(item);
    } else {
      hasOther = true;
      customText = customText ? `${customText}, ${item}` : item;
    }
  });

  return { selected, hasOther, customText };
};

export default function TaskModal({ isOpen, onClose, onSave, onDelete, initialTask, members, events = [], mode = 'edit', showSchoolSchedule = false }) {
  useBackHandler(isOpen, onClose);
  const isDuplicateMode = mode === 'duplicate';
  const [task, setTask] = useState(() => {
    const { affected_members: _ignored, ...rest } = initialTask || {};
    return {
      ...rest,
      category: normalizeCategory(initialTask?.category),
      schedule_lessons: Array.isArray(initialTask?.schedule_lessons) ? initialTask.schedule_lessons : [],
    };
  });
  // הרשימה נקראת בזמן איפוס הטופס, אבל שינוי ברשימת בני המשפחה לא אמור לאפס את מה שהמשתמש הקליד
  const membersRef = useRef(members);
  useEffect(() => {
    membersRef.current = members;
  }, [members]);

  const [updateAllFuture, setUpdateAllFuture] = useState(false);
  const [cancelReason, setCancelReason] = useState(DEFAULT_CANCEL_REASON);
  const [reasonOpen, setReasonOpen] = useState(false);
  useBackHandler(isOpen && reasonOpen, () => setReasonOpen(false));
  const [dateAction, setDateAction] = useState('move');
  // טקסט "מישהו אחר" לכל שלב (לפי מזהה שלב); קיים רק כשהשדה פתוח
  const [stageOther, setStageOther] = useState({});

  const initialExtracted = extractInitialAssignees(initialTask, members);
  const [selectedAssignees, setSelectedAssignees] = useState(initialExtracted.selected);
  const [includeOtherAssignee, setIncludeOtherAssignee] = useState(initialExtracted.hasOther);
  const [customAssigneeText, setCustomAssigneeText] = useState(initialExtracted.customText);

  useEffect(() => {
    const { affected_members: _ignored, ...restTask } = initialTask || {};
    const inferredDay =
      restTask.day_of_week !== undefined && restTask.day_of_week !== null
        ? restTask.day_of_week
        : getDayOfWeekFromDateStr(restTask.date) ?? 0;

    setTask({
      ...restTask,
      day_of_week: inferredDay,
      category: normalizeCategory(restTask?.category),
      schedule_lessons: Array.isArray(restTask?.schedule_lessons) ? restTask.schedule_lessons : [],
    });
    setUpdateAllFuture(false);
    setStageOther({});
    setDateAction(isDuplicateMode ? 'duplicate' : 'move');

    // שכפול מתחיל כעותק חד-פעמי באותו תאריך; אפשר לשנות תאריך או לסמן "כל השבועות הבאים" (שגרה)
    if (isDuplicateMode) {
      setTask((prev) => ({ ...prev, type: 'one-off' }));
    }

    const extracted = extractInitialAssignees(restTask, membersRef.current);
    setSelectedAssignees(extracted.selected);
    setIncludeOtherAssignee(extracted.hasOther);
    setCustomAssigneeText(extracted.customText);
  }, [initialTask, isOpen, isDuplicateMode]);

  if (!isOpen) return null;

  const isExistingEvent = Boolean(initialTask?.id && initialTask?.title);
  const originalDate = initialTask?.date || '';
  // Only track date change for existing events; for new events, use 'move' as default action
  const hasDateChanged = isExistingEvent && Boolean(task.date) && task.date !== originalDate;

  // שכפול כשגרה עם אותה כותרת ושעה כמו המקור: יצירת השגרה בשבועות הבאים תדלג עליו כאירוע זהה
  const duplicateNeedsChange =
    isDuplicateMode &&
    task.type === 'routine' &&
    (task.title || '').trim() === (initialTask?.title || '').trim() &&
    (task.time || '') === (initialTask?.time || '');

  const editScope = updateAllFuture ? 'template' : 'instance';

  const getDateActionForSave = () => {
    if (isDuplicateMode) return 'duplicate';
    return hasDateChanged ? dateAction : 'move';
  };

  let modalTitle = 'הוספת אירוע חדש';
  if (isDuplicateMode) modalTitle = 'שכפול אירוע';
  else if (isExistingEvent) modalTitle = 'עריכת אירוע';

  const isSchoolSchedule = normalizeCategory(task.category) === 'school_schedule';

  // אירוע מתמשך (כמה ימים): התחלה וסיום עם תאריך ושעה לכל אחד. לא אפשרי באירוע שגרה
  const isMulti = Boolean(task.multi_day);
  const canBeMulti = !task.template_id;
  const multiRangeError =
    isMulti && task.date && task.end_date
      ? task.end_date < task.date
        ? 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה'
        : task.end_date === task.date && task.time && task.end_time && task.end_time <= task.time
        ? 'שעת הסיום חייבת להיות אחרי שעת ההתחלה'
        : ''
      : '';
  const toggleMulti = (on) =>
    setTask((prev) =>
      on
        ? { ...prev, multi_day: true, type: 'one-off', end_date: prev.end_date && prev.end_date >= prev.date ? prev.end_date : prev.date, stages: [] }
        : { ...prev, multi_day: false, end_date: '' }
    );

  // שלבי האירוע (הסעה / בית ספר / איסוף וכד'): כשיש שלבים, השעה והמשתתפים נקבעים מהם
  const stagesList = Array.isArray(task.stages) ? task.stages : [];
  const hasStages = stagesList.length > 0;

  const assigneeOptions = (members || []).map((m) => m.name);
  const customNames = includeOtherAssignee ? splitNames(customAssigneeText) : [];

  // חפיפה עם אירועים קיימים של אותו בן משפחה באותו תאריך (אזהרה בלבד, לא חוסמת שמירה)
  const candidatePeople = [...selectedAssignees, ...customNames];
  const overlappingEvents = findConflictsForCandidate(
    {
      id: task.id,
      date: task.date,
      time: isMulti ? '' : task.time,
      end_time: isMulti ? '' : task.end_time,
      category: normalizeCategory(task.category),
      people: candidatePeople,
      stages: stagesList,
    },
    events
  );
  const lessons = Array.isArray(task.schedule_lessons) ? task.schedule_lessons : [];

  const toggleAssignee = (name) => {
    setSelectedAssignees((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const addStage = () => {
    setTask((prev) => {
      const current = Array.isArray(prev.stages) ? prev.stages : [];
      const stage = createEmptyStage();
      if (current.length === 0) {
        // השלב הראשון מתחיל מהשעות והמשתתפים שכבר הוגדרו לאירוע
        stage.time = prev.time || '';
        stage.end_time = prev.end_time || '';
        stage.assignees = [...candidatePeople];
      }
      return { ...prev, stages: [...current, stage] };
    });
  };

  const updateStage = (stageId, patch) => {
    setTask((prev) => ({
      ...prev,
      stages: (prev.stages || []).map((st) => (st.id === stageId ? { ...st, ...patch } : st)),
    }));
  };

  const removeStage = (stageId) => {
    setTask((prev) => ({ ...prev, stages: (prev.stages || []).filter((st) => st.id !== stageId) }));
  };

  const toggleStageAssignee = (stage, name) => {
    const current = stageAssignees(stage);
    updateStage(stage.id, {
      assignees: current.includes(name) ? current.filter((n) => n !== name) : [...current, name],
    });
  };

  const toggleStageAll = (stage, allNames) => {
    const current = stageAssignees(stage);
    const allOn = allNames.length > 0 && allNames.every((n) => current.includes(n));
    updateStage(stage.id, {
      assignees: allOn ? current.filter((n) => !allNames.includes(n)) : [...current, ...allNames.filter((n) => !current.includes(n))],
    });
  };

  // "מישהו אחר" בשלב: שמות חופשיים (מופרדים בפסיק) שנוספים לאחראים שנבחרו מהרשימה
  const changeStageOther = (stage, text) => {
    setStageOther((prev) => ({ ...prev, [stage.id]: text }));
    const memberPart = stageAssignees(stage).filter((n) => assigneeOptions.includes(n));
    const custom = splitNames(text);
    updateStage(stage.id, { assignees: [...memberPart, ...custom.filter((n) => !memberPart.includes(n))] });
  };

  const toggleStageOther = (stage, isOpen) => {
    if (isOpen) {
      setStageOther((prev) => {
        const next = { ...prev };
        delete next[stage.id];
        return next;
      });
      updateStage(stage.id, {
        assignees: stageAssignees(stage).filter((n) => assigneeOptions.includes(n)),
      });
    } else {
      setStageOther((prev) => ({ ...prev, [stage.id]: '' }));
    }
  };

  const handleDateChange = (newDateStr) => {
    const computedDay = getDayOfWeekFromDateStr(newDateStr);
    setTask((prev) => ({
      ...prev,
      date: newDateStr,
      day_of_week: computedDay !== null ? computedDay : prev.day_of_week,
      // באירוע מתמשך תאריך הסיום לא יכול להיות לפני ההתחלה
      ...(prev.multi_day && (!prev.end_date || prev.end_date < newDateStr) ? { end_date: newDateStr } : {}),
    }));
  };

  const handleDayOfWeekChange = (newDayIndex) => {
    setTask((prev) => ({
      ...prev,
      day_of_week: newDayIndex,
    }));
  };

  const handleAddLesson = () => {
    setTask((prev) => ({
      ...prev,
      schedule_lessons: [...(prev.schedule_lessons || []), createEmptyLesson()],
    }));
  };

  const updateLesson = (lessonId, patch) => {
    setTask((prev) => ({
      ...prev,
      schedule_lessons: (prev.schedule_lessons || []).map((lesson) =>
        lesson.id === lessonId ? { ...lesson, ...patch } : lesson
      ),
    }));
  };

  const handleLessonChange = (lessonId, field, value) => updateLesson(lessonId, { [field]: value });

  const handleRemoveLesson = (lessonId) => {
    setTask((prev) => ({
      ...prev,
      schedule_lessons: (prev.schedule_lessons || []).filter((lesson) => lesson.id !== lessonId),
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!task.title?.trim()) return;
    if (multiRangeError || (isMulti && !task.end_date)) return;
    if (!hasStages && includeOtherAssignee && customNames.length === 0) return;

    const finalAssigneesList = [...selectedAssignees];
    customNames.forEach((cName) => {
      if (!finalAssigneesList.includes(cName)) {
        finalAssigneesList.push(cName);
      }
    });

    // עם שלבים: השעה והמשתתפים של האירוע נגזרים מהם (ההתחלה המוקדמת, הסיום המאוחר וכל המשתתפים)
    const cleanStages = isMulti ? [] : getStages({ stages: stagesList });
    const derived = cleanStages.length > 0 ? deriveFromStages(cleanStages) : null;
    const savedAssignees = derived ? derived.assignees : finalAssigneesList;
    const finalAssigneeSummary = savedAssignees.join(', ');
    const normalizedCategory = normalizeCategory(task.category);
    const cleanedLessons =
      normalizedCategory === 'school_schedule'
        ? (task.schedule_lessons || []).filter(
            (l) => l.subject?.trim() || l.start_time || l.end_time || l.teacher?.trim() || l.notes?.trim()
          )
        : [];

    // שדות אירוע מתמשך נשמרים רק כשהאירוע מתמשך (אחרת לא משאירים שאריות במסמך)
    const { multi_day: _multi, end_date: _endDate, ...taskBase } = task;

    onSave(
      {
        ...taskBase,
        ...(isMulti ? { multi_day: true, end_date: task.end_date } : {}),
        category: normalizedCategory,
        assignee: finalAssigneeSummary,
        assignees: savedAssignees,
        time: derived ? derived.time : task.time,
        end_time: derived ? derived.end_time : task.end_time,
        stages: cleanStages,
        schedule_lessons: cleanedLessons,
        _dateAction: getDateActionForSave(),
        _previousDate: originalDate,
      },
      editScope
    );
    onClose();
  };

  const allMembersSelected = assigneeOptions.length > 0 && assigneeOptions.every((n) => selectedAssignees.includes(n));
  const toggleAllMembers = () => {
    setSelectedAssignees((prev) =>
      allMembersSelected
        ? prev.filter((n) => !assigneeOptions.includes(n))
        : [...prev, ...assigneeOptions.filter((n) => !prev.includes(n))]
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl transition-all">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <h3 className="text-xl font-bold text-slate-800">{modalTitle}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <form id="task-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">כותרת האירוע</label>
            <input
              type="text"
              required
              placeholder="למשל: מערכת שעות טל, אימון כדורגל..."
              value={task.title || ''}
              onChange={(e) => setTask({ ...task, title: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                <Tag className="h-4 text-slate-400" /> קטגוריית אירוע
              </label>
              <select
                value={normalizeCategory(task.category)}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setTask((prev) => ({
                    ...prev,
                    category: nextCat,
                    schedule_lessons:
                      nextCat === 'school_schedule' && (!prev.schedule_lessons || prev.schedule_lessons.length === 0)
                        ? [createEmptyLesson()]
                        : prev.schedule_lessons || [],
                  }));
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                {EVENT_CATEGORIES.filter(
                  (cat) => cat.id !== 'school_schedule' || showSchoolSchedule || isSchoolSchedule
                ).map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {!isMulti && (
            <div>
              <label className="block text-sm font-medium text-slate-700">סוג אירוע</label>
              <select
                value={task.type || 'routine'}
                onChange={(e) => setTask({ ...task, type: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="routine">שגרה קבועה בשבוע</option>
                <option value="one-off">אירוע חד-פעמי / מיוחד</option>
              </select>
            </div>
            )}
          </div>

          {canBeMulti && (
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/70 p-2.5 text-sm font-bold text-violet-900">
              <span className="flex items-center gap-1.5">
                <CalendarRange className="h-4 w-4 shrink-0 text-violet-600" />
                אירוע מתמשך (יום שלם או כמה ימים)
              </span>
              <input
                type="checkbox"
                checked={isMulti}
                onChange={(e) => toggleMulti(e.target.checked)}
                className="h-4 w-4 cursor-pointer rounded text-violet-600 focus:ring-violet-500"
              />
            </label>
          )}

          {isMulti && (
            <div className="space-y-2 rounded-xl border border-violet-200 bg-white p-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700">תאריך התחלה</label>
                  <input
                    type="date"
                    required
                    value={task.date || ''}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-2 text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">שעת התחלה</label>
                  <input
                    type="time"
                    value={task.time || ''}
                    onChange={(e) => setTask((prev) => ({ ...prev, time: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-2 text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">תאריך סיום</label>
                  <input
                    type="date"
                    required
                    min={task.date || undefined}
                    value={task.end_date || ''}
                    onChange={(e) => setTask((prev) => ({ ...prev, end_date: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-2 text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">שעת סיום</label>
                  <input
                    type="time"
                    value={task.end_time || ''}
                    onChange={(e) => setTask((prev) => ({ ...prev, end_time: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-2 text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-100"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                האירוע יוצג בראש כל יום בטווח, למשל &quot;יום 2 מתוך 4&quot;. שעות אפשר להשאיר ריקות (יום שלם).
              </p>
              {multiRangeError && <p className="text-xs font-semibold text-rose-600">{multiRangeError}</p>}
            </div>
          )}

          <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${isMulti ? 'hidden' : ''}`}>
            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                <Calendar className="h-4 text-slate-400" /> תאריך
              </label>
              <input
                type="date"
                value={task.date || ''}
                onChange={(e) => handleDateChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {task.type === 'routine' && (
              <div>
                <label className="block text-sm font-medium text-slate-700">יום בשבוע (לשגרה)</label>
                <select
                  value={task.day_of_week ?? 0}
                  onChange={(e) => handleDayOfWeekChange(parseInt(e.target.value, 10))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  {DAYS_OF_WEEK.map((day) => (
                    <option key={day.id} value={day.id}>
                      {day.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {isDuplicateMode && (
            <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/80 p-3 text-xs font-bold text-indigo-900">
              <div>
                האירוע המקורי ב-{formatDisplayDate(originalDate)} יישאר כמו שהוא. אפשר לבחור תאריך אחר או להשאיר את אותו תאריך (ולשנות שעה/משתתפים).
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-white/70 p-2 text-indigo-900">
                <span className="flex items-center gap-1.5">
                  <RefreshCw className="h-4 w-4 shrink-0 text-indigo-600" />
                  שכפל לכל השבועות הבאים (שגרה שבועית)
                </span>
                <input
                  type="checkbox"
                  checked={task.type === 'routine'}
                  onChange={(e) => setTask({ ...task, type: e.target.checked ? 'routine' : 'one-off' })}
                  className="h-4 w-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
              </label>
              {duplicateNeedsChange && (
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-800">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                  <span>כדי לשכפל כשגרה באותו יום, שנה את הכותרת או השעה, אחרת השבועות הבאים ידולגו כאירוע כפול.</span>
                </div>
              )}
            </div>
          )}

          {hasDateChanged && !isDuplicateMode && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-3 space-y-2">
              <div className="text-xs font-bold text-blue-950">
                שינית את התאריך מ-{formatDisplayDate(originalDate)} ל-{formatDisplayDate(task.date)}. מה תרצה לעשות?
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setDateAction('move')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    dateAction === 'move'
                      ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                      : 'border-blue-200 bg-white text-blue-900 hover:bg-blue-100/60'
                  }`}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>רק להעביר לתאריך החדש</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDateAction('duplicate')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    dateAction === 'duplicate'
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                      : 'border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-100/60'
                  }`}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>לשכפל גם לתאריך החדש</span>
                </button>
              </div>
            </div>
          )}

          {!hasStages && !isMulti && (
          <div>
            <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Clock className="h-4 text-slate-400" /> שעות האירוע
            </label>
            <TimeRangePicker
              start={task.time || ''}
              end={task.end_time || ''}
              onChange={(time, end_time) => setTask((prev) => ({ ...prev, time, end_time }))}
            />
          </div>
          )}

          <div>
            <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <MapPin className="h-4 text-slate-400" /> מיקום / כתובת
            </label>
            <input
              type="text"
              placeholder="למשל: בית ספר, ספורטק..."
              value={task.location || ''}
              onChange={(e) => setTask({ ...task, location: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {!hasStages && (
          <div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                <User className="h-4 text-slate-400" /> מי מבצע / אחראי? (ניתן לבחור כמה)
              </label>
              <button
                type="button"
                disabled={selectedAssignees.length === 0 && !includeOtherAssignee}
                onClick={() => {
                  setSelectedAssignees([]);
                  setIncludeOtherAssignee(false);
                  setCustomAssigneeText('');
                }}
                className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-40 disabled:hover:text-slate-500"
              >
                נקה בחירה
              </button>
            </div>

            <div className="mt-2 flex flex-wrap gap-2">
              {assigneeOptions.length > 1 && (
                <button
                  type="button"
                  onClick={toggleAllMembers}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                    allMembersSelected
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  <span>כולם</span>
                </button>
              )}
              {assigneeOptions.map((optionName) => {
                const isSelected = selectedAssignees.includes(optionName);
                return (
                  <button
                    key={optionName}
                    type="button"
                    onClick={() => toggleAssignee(optionName)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                      isSelected
                        ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{optionName}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setIncludeOtherAssignee((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                  includeOtherAssignee
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>מישהו אחר...</span>
              </button>
            </div>

            {includeOtherAssignee && (
              <input
                type="text"
                required
                placeholder="הקלד שם מבצע (אפשר מופרד בפסיק)..."
                value={customAssigneeText}
                onChange={(e) => setCustomAssigneeText(e.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            )}
          </div>
          )}

          {/* שלבים: למשל הסעה / בית ספר / איסוף, לכל שלב שעות ומשתתפים משלו (לא באירוע מתמשך) */}
          {!isMulti && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                <RefreshCw className="h-4 text-slate-400" /> שלבים באירוע
              </label>
              <button
                type="button"
                onClick={addStage}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100"
              >
                <Plus className="h-3.5 w-3.5" /> הוסף שלב
              </button>
            </div>

            {!hasStages ? (
              <p className="text-[11px] text-slate-500">
                אירוע אחד עם כמה שלבים ואחראים שונים בשעות שונות, למשל: הסעה, בית ספר, איסוף.
              </p>
            ) : (
              <>
                <p className="text-[11px] text-slate-500">השעה והמשתתפים של האירוע נקבעים לפי השלבים.</p>
                {stagesList.map((stage) => {
                  const stageNames = stageAssignees(stage);
                  const allOn = assigneeOptions.length > 1 && assigneeOptions.every((n) => stageNames.includes(n));
                  const stageCustomNames = stageNames.filter((n) => !assigneeOptions.includes(n));
                  const isOtherOpen = stageOther[stage.id] !== undefined || stageCustomNames.length > 0;
                  const otherText = stageOther[stage.id] ?? stageCustomNames.join(', ');
                  return (
                    <div key={stage.id} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="שם השלב (למשל: הסעה, בית ספר, איסוף)"
                          value={stage.label || ''}
                          onChange={(e) => updateStage(stage.id, { label: e.target.value })}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => removeStage(stage.id)}
                          title="הסר שלב"
                          aria-label="הסר שלב"
                          className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <TimeRangePicker
                        compact
                        start={stage.time || ''}
                        end={stage.end_time || ''}
                        onChange={(time, end_time) => updateStage(stage.id, { time, end_time })}
                      />

                      <div className="flex flex-wrap gap-1.5">
                        {assigneeOptions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => toggleStageAll(stage, assigneeOptions)}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-all ${
                              allOn
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            כולם
                          </button>
                        )}
                        {assigneeOptions.map((name) => {
                          const on = stageNames.includes(name);
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => toggleStageAssignee(stage, name)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-all ${
                                on
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {name}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => toggleStageOther(stage, isOtherOpen)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-all ${
                            isOtherOpen
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          מישהו אחר...
                        </button>
                      </div>

                      {isOtherOpen && (
                        <input
                          type="text"
                          placeholder="הקלד שם (אפשר כמה, מופרדים בפסיק)..."
                          value={otherText}
                          onChange={(e) => changeStageOther(stage, e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
                        />
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
          )}

          {overlappingEvents.length > 0 && (
            <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                האירוע חופף עם אירוע קיים באותו תאריך
              </div>
              <ul className="mt-1.5 space-y-0.5 pr-5 text-xs font-semibold">
                {overlappingEvents.map((c, idx) => (
                  <li key={idx}>
                    {c.title}
                    {c.time ? ` (${c.end_time ? `${c.time} - ${c.end_time}` : c.time})` : ''} · {c.people.join(', ')}
                  </li>
                ))}
              </ul>
              <div className="mt-1 text-[11px] text-amber-800/80">אפשר לשמור בכל זאת, או לשנות שעה או משתתפים.</div>
            </div>
          )}

          {isSchoolSchedule && showSchoolSchedule && (
            <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-teal-700" />
                  <h4 className="text-sm font-bold text-teal-950">שיעורים במערכת ({lessons.length})</h4>
                </div>
                <button
                  type="button"
                  onClick={handleAddLesson}
                  className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700"
                >
                  <Plus className="h-3.5 w-3.5" /> הוסף שיעור
                </button>
              </div>

              {lessons.length === 0 ? (
                <div className="rounded-xl border border-dashed border-teal-300 bg-white/80 py-4 text-center text-xs text-teal-800">
                  אין שיעורים עדיין. לחץ על &ldquo;הוסף שיעור&rdquo; להוספת שיעור.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {lessons.map((lesson, idx) => (
                    <div
                      key={lesson.id}
                      className="rounded-xl border border-teal-200 bg-white p-3 space-y-2.5 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-teal-800">שיעור #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveLesson(lesson.id)}
                          title="הסר שיעור"
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div className="sm:col-span-1">
                          <label className="block text-[11px] font-semibold text-slate-600">שם השיעור</label>
                          <input
                            type="text"
                            placeholder="למשל: מתמטיקה"
                            value={lesson.subject || ''}
                            onChange={(e) => handleLessonChange(lesson.id, 'subject', e.target.value)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-500 focus:outline-none"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600">שעות השיעור</label>
                          <TimeRangePicker
                            compact
                            start={lesson.start_time || ''}
                            end={lesson.end_time || ''}
                            onChange={(start_time, end_time) => updateLesson(lesson.id, { start_time, end_time })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">שם המורה</label>
                          <input
                            type="text"
                            placeholder="שם המורה..."
                            value={lesson.teacher || ''}
                            onChange={(e) => handleLessonChange(lesson.id, 'teacher', e.target.value)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-500 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">הערות לשיעור</label>
                          <NotesField
                            compact
                            title="הערות לשיעור"
                            placeholder="ציוד, מבחן, תזכורת..."
                            value={lesson.notes || ''}
                            onChange={(val) => handleLessonChange(lesson.id, 'notes', val)}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700">הערות נוספות</label>
            <NotesField
              title="הערות נוספות"
              placeholder="הערות חשובות..."
              value={task.notes || ''}
              onChange={(val) => setTask((prev) => ({ ...prev, notes: val }))}
            />
          </div>
        </form>

        <div className="border-t bg-slate-50 px-6 py-4 rounded-b-2xl space-y-3">
          {task.template_id && task.type === 'routine' && dateAction === 'move' && !isDuplicateMode && (
            <div className="flex items-center justify-between rounded-xl bg-amber-50 p-2.5 border border-amber-200">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                <RefreshCw className="h-4 w-4 text-amber-700 shrink-0" />
                <span>החל שינוי זה גם על כל הפעמים הבאות בשגרה</span>
              </div>
              <input
                type="checkbox"
                checked={updateAllFuture}
                onChange={(e) => setUpdateAllFuture(e.target.checked)}
                className="h-4 w-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
              />
            </div>
          )}

          <div className="flex items-center justify-between">
            {task.id && onDelete && !isDuplicateMode ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (task.template_id && editScope === 'instance') {
                      setCancelReason(DEFAULT_CANCEL_REASON);
                      setReasonOpen(true);
                      return;
                    }
                    onDelete(task, editScope, cancelReason);
                    onClose();
                  }}
                  className="rounded-xl px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
                >
                  מחק אירוע
                </button>
              </div>
            ) : (
              <div />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 bg-white border border-slate-200"
              >
                ביטול
              </button>
              <button
                type="submit"
                form="task-form"
                disabled={duplicateNeedsChange || Boolean(multiRangeError)}
                title={duplicateNeedsChange ? 'שנה כותרת או שעה כדי לשכפל כשגרה' : undefined}
                className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-medium text-white shadow-lg shadow-blue-200 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDuplicateMode || (hasDateChanged && dateAction === 'duplicate') ? 'שכפל אירוע' : 'שמור אירוע'}
              </button>
            </div>
          </div>
        </div>
        {reasonOpen && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setReasonOpen(false)}>
            <div className="w-full max-w-xs rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-base font-bold text-slate-800">למה מבטלים את האירוע?</h3>
              <div className="mt-3 space-y-2">
                {CANCEL_REASONS.map((r) => (
                  <label key={r.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${cancelReason === r.id ? 'border-red-300 bg-red-50 text-red-700' : 'border-slate-200 text-slate-700'}`}>
                    <input type="radio" name="cancel-reason" checked={cancelReason === r.id} onChange={() => setCancelReason(r.id)} className="text-red-600" />
                    {r.name}
                  </label>
                ))}
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setReasonOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">חזרה</button>
                <button
                  type="button"
                  onClick={() => { setReasonOpen(false); onDelete(task, editScope, cancelReason); onClose(); }}
                  className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                >
                  בטל אירוע
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}