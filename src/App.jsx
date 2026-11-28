import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Calendar as CalendarIcon, CheckSquare, ShoppingCart, Shield, ChevronRight, ChevronLeft, CopyPlus, Filter, Plus, Cloud, Users, Tag, X, Eye, LogOut } from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { db, auth, googleProvider } from './firebase';
import { DAYS_OF_WEEK, EVENT_CATEGORIES, normalizeCategory, createEmptyTask } from './types/models';
import { generateWeekSchedule } from './utils/smartMerge';
import DayColumn from './components/DayColumn';
import TaskModal from './components/TaskModal';
import TaskTrackerTab from './components/TaskTrackerTab';
import ShoppingAndPantryTab from './components/ShoppingAndPantryTab';
import PersonalAssetsTab from './components/PersonalAssetsTab';
import MembersSettingsModal from './components/MembersSettingsModal';
import QuickScheduleModal from './components/QuickScheduleModal';

const AUTHORIZED_EMAILS = (import.meta.env.VITE_AUTHORIZED_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const TELEGRAM_BOT_TOKEN = (import.meta.env.VITE_TELEGRAM_BOT_TOKEN || '').trim();
const TELEGRAM_CHAT_ID = (import.meta.env.VITE_TELEGRAM_CHAT_ID || '').trim();

const HEBREW_MONTHS = [
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
];

const formatLocalDateStr = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const parseLocalDateStr = (dateStr) => {
  if (!dateStr) return new Date();
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const getTodayStr = () => formatLocalDateStr(new Date());

const getSundayOfWeek = (date) => {
  const d = typeof date === 'string' ? parseLocalDateStr(date) : new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return formatLocalDateStr(d);
};

const getFirstOfMonthStr = (date) => {
  const d = typeof date === 'string' ? parseLocalDateStr(date) : new Date(date);
  return formatLocalDateStr(new Date(d.getFullYear(), d.getMonth(), 1));
};

const getEventAssigneesList = (eventItem) => {
  if (Array.isArray(eventItem?.assignees) && eventItem.assignees.length > 0) {
    return eventItem.assignees;
  }
  if (!eventItem?.assignee) return [];
  return String(eventItem.assignee)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

const sendTelegramNotification = async (task, actionType) => {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  if (!task || !task.date) return;

  const todaySundayStr = getSundayOfWeek(new Date());
  const saturdayDate = parseLocalDateStr(todaySundayStr);
  saturdayDate.setDate(saturdayDate.getDate() + 6);
  const todaySaturdayStr = formatLocalDateStr(saturdayDate);

  if (task.date < todaySundayStr || task.date > todaySaturdayStr) {
    return;
  }

  const [year, month, day] = task.date.split('-').map(Number);
  const dateObj = new Date(year, month - 1, day);
  const dayName = DAYS_OF_WEEK[dateObj.getDay()]?.name || '';
  const formattedDate = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;

  const header = actionType === 'added'
    ? '✨ *אירוע חדש נוסף ללו״ז*'
    : '✏️ *אירוע קיים עודכן בלו״ז*';

  const actionLine = actionType === 'added'
    ? `נוסף האירוע: *${task.title}*`
    : `עודכן האירוע: *${task.title}*`;

  const timeLine = task.time
    ? `\n🕒 שעה: ${task.end_time ? `${task.time} - ${task.end_time}` : task.time}`
    : '';

  const assigneeLine = task.assignee
    ? `\n👤 אחראי: ${task.assignee}`
    : '';

  const message = `${header}\n📅 יום ${dayName} (${formattedDate})\n${actionLine}${timeLine}${assigneeLine}`;

  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text: message,
        parse_mode: 'Markdown'
      })
    });
  } catch (err) {
    console.error('Failed to send Telegram notification:', err);
  }
};

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState('schedule');
  const [currentWeekStart, setCurrentWeekStart] = useState(() => getSundayOfWeek(new Date()));
  const [currentMonthStr, setCurrentMonthStr] = useState(() => getFirstOfMonthStr(new Date()));
  const [templates, setTemplates] = useState([]);
  const [events, setEvents] = useState([]);
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // תצוגת שבוע כברירת מחדל בפתיחת הלו"ז
  const [viewMode, setViewMode] = useState('week');
  const [selectedDayIndex, setSelectedDayIndex] = useState(() => new Date().getDay());

  const [showFilters, setShowFilters] = useState(false);
  const [selectedMemberFilter, setSelectedMemberFilter] = useState('all');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const [isQuickScheduleOpen, setIsQuickScheduleOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);

  const [headerHeight, setHeaderHeight] = useState(104);
  const headerRef = useRef(null);
  const dayTouchStartRef = useRef(null);
  const weekDateInputRef = useRef(null);
  const weekScrollRef = useRef(null);
  const weekDayRefs = useRef({});

  const todayStr = getTodayStr();
  const currentSystemWeekStart = getSundayOfWeek(new Date());
  const currentSystemMonthStr = getFirstOfMonthStr(new Date());

  const isAuthorizedUser = Boolean(
    user?.email && AUTHORIZED_EMAILS.includes(user.email.trim().toLowerCase())
  );

  const filterEvent = useCallback(
    (e) => {
      if (e.status === 'cancelled') return false;
      if (selectedMemberFilter !== 'all') {
        const assignees = getEventAssigneesList(e);
        if (!assignees.includes(selectedMemberFilter)) return false;
      }
      if (selectedCategoryFilter !== 'all' && normalizeCategory(e.category) !== selectedCategoryFilter) return false;
      return true;
    },
    [selectedMemberFilter, selectedCategoryFilter]
  );

  // רצף ימים רחב לגלילה אופקית רציפה (שבוע קודם + השבוע הנוכחי + שבוע הבא)
  const continuousWeekDays = useMemo(() => {
    const baseSunday = parseLocalDateStr(currentWeekStart);
    baseSunday.setDate(baseSunday.getDate() - 7);
    const list = [];

    for (let i = 0; i < 21; i++) {
      const d = new Date(baseSunday);
      d.setDate(baseSunday.getDate() + i);
      const dateStr = formatLocalDateStr(d);
      const dayMeta = DAYS_OF_WEEK[d.getDay()];
      const dayTasks = events.filter((e) => e.date === dateStr && filterEvent(e));
      list.push({
        ...dayMeta,
        dateStr,
        tasks: dayTasks,
      });
    }

    return list;
  }, [currentWeekStart, events, filterEvent]);

  // תאי רשת חודשית (42 תאים - 6 שבועות א'-ש')
  const monthGridData = useMemo(() => {
    const firstDayObj = parseLocalDateStr(currentMonthStr);
    const year = firstDayObj.getFullYear();
    const month = firstDayObj.getMonth();
    const startOffset = firstDayObj.getDay();

    const gridStart = new Date(year, month, 1 - startOffset);
    const cells = [];

    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const dateStr = formatLocalDateStr(d);
      const dayEvents = events
        .filter((e) => e.date === dateStr && filterEvent(e))
        .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

      cells.push({
        dateStr,
        dayNumber: d.getDate(),
        isCurrentMonth: d.getMonth() === month,
        isToday: dateStr === todayStr,
        tasks: dayEvents,
      });
    }

    return {
      title: `${HEBREW_MONTHS[month]} ${year}`,
      cells,
    };
  }, [currentMonthStr, events, filterEvent, todayStr]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthChecking(false);
      if (currentUser && currentUser.email) {
        const allowed = AUTHORIZED_EMAILS.includes(currentUser.email.trim().toLowerCase());
        setAuthError(allowed ? '' : `החשבון ${currentUser.email} אינו מורשה לגשת למערכת.`);
      } else {
        setAuthError('');
      }
    });

    return () => unsubAuth();
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        console.error('Google sign-in error:', err);
        setAuthError('ההתחברות עם Google נכשלה. נסה שוב.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign-out error:', err);
    }
  };

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;

    const updateHeight = () => {
      setHeaderHeight(Math.round(el.getBoundingClientRect().height));
    };

    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [activeTab, showFilters, isAuthorizedUser]);

  const handleDayTouchStart = (e) => {
    if (activeTab !== 'schedule' || viewMode !== 'day') return;
    if (e.touches.length !== 1) return;
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      dayTouchStartRef.current = null;
      return;
    }
    dayTouchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleDayTouchEnd = (e) => {
    if (activeTab !== 'schedule' || viewMode !== 'day') return;
    if (!dayTouchStartRef.current || e.changedTouches.length !== 1) return;
    const deltaX = e.changedTouches[0].clientX - dayTouchStartRef.current.x;
    const deltaY = e.changedTouches[0].clientY - dayTouchStartRef.current.y;
    dayTouchStartRef.current = null;

    if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY) * 1.5) {
      return;
    }

    if (deltaX > 0) {
      setSelectedDayIndex((prev) => (prev < 6 ? prev + 1 : 0));
    } else if (deltaX < 0) {
      setSelectedDayIndex((prev) => (prev > 0 ? prev - 1 : 6));
    }
  };

  useEffect(() => {
    if (!isAuthorizedUser) {
      setTemplates([]);
      setEvents([]);
      setMembers([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    let loadedEvents = false;

    const unsubTemplates = onSnapshot(collection(db, 'templates'), (snapshot) => {
      setTemplates(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });

    const unsubEvents = onSnapshot(collection(db, 'events'), (snapshot) => {
      setEvents(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
      if (!loadedEvents) {
        loadedEvents = true;
        setIsLoading(false);
      }
    });

    const unsubMembers = onSnapshot(collection(db, 'members'), (snapshot) => {
      setMembers(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });

    return () => {
      unsubTemplates();
      unsubEvents();
      unsubMembers();
    };
  }, [isAuthorizedUser]);

  // מיקוד היום הנוכחי במרכז תצוגת השבוע בכניסה/שינוי שבוע
  useEffect(() => {
    if (activeTab !== 'schedule' || viewMode !== 'week' || isLoading) return;

    const frame = requestAnimationFrame(() => {
      const container = weekScrollRef.current;
      const centerDateStr = continuousWeekDays.some((d) => d.dateStr === todayStr)
        ? todayStr
        : continuousWeekDays[10]?.dateStr;
      const centerEl = centerDateStr ? weekDayRefs.current[centerDateStr] : null;

      if (container && centerEl) {
        const targetLeft =
          centerEl.offsetLeft - container.clientWidth / 2 + centerEl.clientWidth / 2;
        container.scrollTo({
          left: Math.max(0, targetLeft),
          behavior: 'auto',
        });
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [activeTab, viewMode, isLoading, currentWeekStart, todayStr, continuousWeekDays]);

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        בודק התחברות...
      </div>
    );
  }

  if (!isAuthorizedUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 border border-blue-200">
            <Shield className="h-6 w-6" />
          </div>

          <div className="space-y-1">
            <h1 className="text-xl font-extrabold text-slate-900">המערכת המשפחתית</h1>
            <p className="text-xs text-slate-500">
              התחבר עם חשבון Google המורשה כדי לגשת ללו״ז, למשימות ולפיננסי.
            </p>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-700">
              {authError}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={handleGoogleSignIn}
              className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
            >
              {isSigningIn ? 'מתחבר...' : 'התחבר עם Google'}
            </button>

            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                התנתק מ-{user.email}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const changeWeek = (offsetWeeks) => {
    const d = parseLocalDateStr(currentWeekStart);
    d.setDate(d.getDate() + offsetWeeks * 7);
    const nextSunday = formatLocalDateStr(d);
    setCurrentWeekStart(nextSunday);
    setCurrentMonthStr(getFirstOfMonthStr(nextSunday));
  };

  const changeMonth = (offsetMonths) => {
    const d = parseLocalDateStr(currentMonthStr);
    const nextFirst = new Date(d.getFullYear(), d.getMonth() + offsetMonths, 1);
    const nextFirstStr = formatLocalDateStr(nextFirst);
    setCurrentMonthStr(nextFirstStr);
    setCurrentWeekStart(getSundayOfWeek(nextFirst));
  };

  const handleSelectWeekDate = (pickedDateStr) => {
    if (!pickedDateStr) return;
    setCurrentWeekStart(getSundayOfWeek(pickedDateStr));
    setCurrentMonthStr(getFirstOfMonthStr(pickedDateStr));
    const pickedObj = parseLocalDateStr(pickedDateStr);
    if (!isNaN(pickedObj.getTime())) {
      setSelectedDayIndex(pickedObj.getDay());
    }
  };

  const openWeekCalendarPicker = () => {
    const input = weekDateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    input.focus();
    input.click();
  };

  const handleJumpToToday = () => {
    const now = new Date();
    setCurrentWeekStart(getSundayOfWeek(now));
    setCurrentMonthStr(getFirstOfMonthStr(now));
    setSelectedDayIndex(now.getDay());
  };

  const handleOpenDayFromDate = (dateStr) => {
    if (!dateStr) return;
    const d = parseLocalDateStr(dateStr);
    setCurrentWeekStart(getSundayOfWeek(d));
    setCurrentMonthStr(getFirstOfMonthStr(d));
    setSelectedDayIndex(d.getDay());
    setViewMode('day');
  };

  const handlePopulateWeek = async () => {
    try {
      const mergedList = generateWeekSchedule(currentWeekStart, templates, events);
      const existingIds = new Set(events.map((e) => e.id));
      const newlyCreated = mergedList.filter((e) => !existingIds.has(e.id));

      if (newlyCreated.length === 0) return;

      const batch = writeBatch(db);
      newlyCreated.forEach((item) => {
        batch.set(doc(db, 'events', item.id), item);
      });
      await batch.commit();
    } catch (err) {
      console.error('Error populating week:', err);
    }
  };

  const handleOpenAddModal = (dayIndex, dateStr) => {
    const computedDay =
      dateStr ? parseLocalDateStr(dateStr).getDay() : (dayIndex ?? new Date().getDay());
    const newTask = createEmptyTask(computedDay);
    newTask.date = dateStr || todayStr;
    setEditingTask(newTask);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (task) => {
    setEditingTask({ ...task });
    setIsModalOpen(true);
  };

  const handleToggleCompleteTask = async (task) => {
    try {
      await setDoc(
        doc(db, 'events', task.id),
        { ...task, is_completed: !task.is_completed },
        { merge: true }
      );
    } catch (err) {
      console.error('Error toggling complete status:', err);
    }
  };

  const handleSaveTask = async (savedTask, editScope) => {
    try {
      const { _dateAction, _previousDate, ...cleanTask } = savedTask;
      const isNew = !events.some((e) => e.id === cleanTask.id);

      if (isNew) {
        if (cleanTask.type === 'routine') {
          const newTemplateId = `tpl_${Date.now()}`;
          const newTemplate = { ...cleanTask, id: newTemplateId };
          const newInstanceId = `instance_${Date.now()}`;
          const newInstance = { ...cleanTask, id: newInstanceId, template_id: newTemplateId, status: 'active' };

          const batch = writeBatch(db);
          batch.set(doc(db, 'templates', newTemplateId), newTemplate);
          batch.set(doc(db, 'events', newInstanceId), newInstance);
          await batch.commit();
        } else {
          const oneOffId = `oneoff_${Date.now()}`;
          await setDoc(doc(db, 'events', oneOffId), { ...cleanTask, id: oneOffId, template_id: null, status: 'active' });
        }

        await sendTelegramNotification(cleanTask, 'added');
      } else if (_dateAction === 'duplicate' && _previousDate && cleanTask.date && cleanTask.date !== _previousDate) {
        const originalEvent = events.find((e) => e.id === cleanTask.id);
        const now = Date.now();
        const duplicatedId = `dup_${now}`;
        const isRoutine = cleanTask.type === 'routine';
        const dupTemplateId = isRoutine ? `tpl_dup_${now}` : null;

        const duplicatedEvent = {
          ...cleanTask,
          id: duplicatedId,
          template_id: dupTemplateId,
          is_modified: false,
          status: 'active',
        };

        const batch = writeBatch(db);
        if (originalEvent) {
          batch.set(doc(db, 'events', originalEvent.id), {
            ...originalEvent,
            date: _previousDate,
          });
        }
        if (isRoutine && dupTemplateId) {
          batch.set(doc(db, 'templates', dupTemplateId), {
            ...duplicatedEvent,
            id: dupTemplateId,
          });
        }
        batch.set(doc(db, 'events', duplicatedId), duplicatedEvent);
        await batch.commit();

        await sendTelegramNotification(duplicatedEvent, 'added');
      } else {
        if (cleanTask.template_id && editScope === 'template') {
          const batch = writeBatch(db);
          batch.set(doc(db, 'templates', cleanTask.template_id), { ...cleanTask, id: cleanTask.template_id }, { merge: true });

          events.forEach((e) => {
            if (e.id === cleanTask.id) {
              batch.set(doc(db, 'events', e.id), { ...cleanTask, is_modified: false });
            } else if (e.template_id === cleanTask.template_id && e.date >= cleanTask.date && !e.is_modified) {
              batch.set(doc(db, 'events', e.id), { ...e, ...cleanTask, id: e.id, date: e.date });
            }
          });
          await batch.commit();
        } else {
          await setDoc(doc(db, 'events', cleanTask.id), { ...cleanTask, is_modified: true });
        }

        await sendTelegramNotification(cleanTask, 'modified');
      }
    } catch (err) {
      console.error('Error saving event:', err);
    }
  };

  const handleDeleteTask = async (taskToDelete, editScope) => {
    try {
      if (taskToDelete.template_id && editScope === 'template') {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'templates', taskToDelete.template_id));
        events.forEach((e) => {
          if (e.template_id === taskToDelete.template_id && e.date >= taskToDelete.date) {
            batch.delete(doc(db, 'events', e.id));
          }
        });
        await batch.commit();
      } else {
        await deleteDoc(doc(db, 'events', taskToDelete.id));
      }
    } catch (err) {
      console.error('Error deleting event:', err);
    }
  };

  const handleAddMember = async (name) => {
    const id = `member_${Date.now()}`;
    await setDoc(doc(db, 'members', id), { id, name });
  };

  const handleDeleteMember = async (id) => {
    await deleteDoc(doc(db, 'members', id));
  };

  const allWeekDays = DAYS_OF_WEEK.map((day, index) => {
    const d = parseLocalDateStr(currentWeekStart);
    d.setDate(d.getDate() + index);
    const dateStr = formatLocalDateStr(d);
    const rawTasks = events.filter((e) => e.date === dateStr);
    return { ...day, dateStr, tasks: rawTasks };
  });

  const weekDays = allWeekDays.map((day) => ({
    ...day,
    tasks: day.tasks.filter(filterEvent),
  }));

  const weekEndStr = weekDays[6]?.dateStr;
  const formatShort = (str) => (str ? str.split('-').slice(1).reverse().join('/') : '');
  const activeFiltersCount = (selectedMemberFilter !== 'all' ? 1 : 0) + (selectedCategoryFilter !== 'all' ? 1 : 0);
  const isCurrentWeek = currentWeekStart === currentSystemWeekStart;
  const isCurrentMonth = currentMonthStr === currentSystemMonthStr;

  const renderWeekNavigationBar = (compact = false) => (
    <div
      style={compact ? undefined : { top: `${headerHeight}px` }}
      className={
        compact
          ? 'flex items-center justify-between gap-2'
          : 'sticky z-20 flex items-center justify-between gap-2 bg-white/95 p-2.5 sm:p-3 rounded-2xl border border-slate-200 shadow-xs backdrop-blur-md'
      }
    >
      <button
        type="button"
        onClick={() => changeWeek(-1)}
        className="rounded-xl px-2.5 sm:px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1 shrink-0"
      >
        <ChevronRight className="h-4 w-4" /> שבוע קודם
      </button>

      <div className="relative flex flex-col items-center justify-center min-w-0">
        <button
          type="button"
          onClick={openWeekCalendarPicker}
          title="לחץ לבחירת תאריך מלוח שנה"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-800 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition-colors"
        >
          <CalendarIcon className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          <span className="whitespace-nowrap">{formatShort(currentWeekStart)} - {formatShort(weekEndStr)}</span>
        </button>

        <input
          ref={weekDateInputRef}
          type="date"
          aria-label="בחר תאריך מתוך לוח שנה"
          value={viewMode === 'day' ? (weekDays[selectedDayIndex]?.dateStr || currentWeekStart) : currentWeekStart}
          onChange={(e) => handleSelectWeekDate(e.target.value)}
          className="sr-only"
          tabIndex={-1}
        />

        {!isCurrentWeek && (
          <button
            type="button"
            onClick={handleJumpToToday}
            className="mt-0.5 text-[10px] font-bold text-blue-600 hover:underline"
          >
            חזור להיום
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => changeWeek(1)}
        className="rounded-xl px-2.5 sm:px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1 shrink-0"
      >
        שבוע הבא <ChevronLeft className="h-4 w-4" />
      </button>
    </div>
  );

  const renderMonthNavigationBar = () => (
    <div
      style={{ top: `${headerHeight}px` }}
      className="sticky z-20 flex items-center justify-between gap-2 bg-white/95 p-2.5 sm:p-3 rounded-2xl border border-slate-200 shadow-xs backdrop-blur-md"
    >
      <button
        type="button"
        onClick={() => changeMonth(-1)}
        className="rounded-xl px-2.5 sm:px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1 shrink-0"
      >
        <ChevronRight className="h-4 w-4" /> חודש קודם
      </button>

      <div className="flex flex-col items-center justify-center">
        <span className="text-sm font-extrabold text-slate-900">{monthGridData.title}</span>
        {!isCurrentMonth && (
          <button
            type="button"
            onClick={handleJumpToToday}
            className="mt-0.5 text-[10px] font-bold text-blue-600 hover:underline"
          >
            חזור להיום
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => changeMonth(1)}
        className="rounded-xl px-2.5 sm:px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1 shrink-0"
      >
        חודש הבא <ChevronLeft className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 pb-24">
      <header
        ref={headerRef}
        className="sticky top-0 z-30 w-full border-b border-slate-200 bg-white/95 shadow-2xs backdrop-blur-md"
      >
        <div className="mx-auto max-w-7xl px-3 pt-2.5 pb-2 sm:px-6 sm:pt-3.5 sm:pb-2.5">

          {/* שורה 1: כותרת המערכת המשפחתית מעוצבת */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/logo.png"
                alt="לוגו"
                onError={(e) => { e.target.style.display = 'none'; }}
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl object-cover shadow-xs ring-1 ring-slate-200 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="bg-gradient-to-l from-blue-700 via-indigo-700 to-slate-900 bg-clip-text text-base sm:text-xl font-extrabold tracking-tight text-transparent leading-tight truncate">
                    המערכת המשפחתית
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200 shrink-0">
                    <Cloud className="h-2.5 w-2.5" />
                    <span className="hidden sm:inline">מסונכרן</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsMembersModalOpen(true)}
                title="ניהול משתתפים"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
              >
                <Users className="h-4 w-4 text-blue-600" />
                <span>משתתפים</span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">
                  {members.length}
                </span>
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                title={`התנתק (${user?.email || ''})`}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 shadow-2xs hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">התנתק</span>
              </button>
            </div>
          </div>

          {/* שורה 2: טאבים ראשיים */}
          <nav aria-label="ניווט ראשי" className="mt-2.5">
            <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('schedule')}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] sm:text-sm font-bold whitespace-nowrap transition-all ${
                  activeTab === 'schedule'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>לו״ז</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('todos')}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] sm:text-sm font-bold whitespace-nowrap transition-all ${
                  activeTab === 'todos'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>משימות</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('shopping')}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] sm:text-sm font-bold whitespace-nowrap transition-all ${
                  activeTab === 'shopping'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShoppingCart className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>קניות ומלאי</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('assets')}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] sm:text-sm font-bold whitespace-nowrap transition-all ${
                  activeTab === 'assets'
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Shield className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>פיננסי</span>
              </button>
            </div>
          </nav>

          {activeTab === 'schedule' && (
            <div className="mt-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-1.5 min-w-0">

                <button
                  type="button"
                  onClick={() => setIsQuickScheduleOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-teal-800 shadow-2xs hover:bg-teal-100 shrink-0"
                >
                  <Eye className="h-3.5 w-3.5 text-teal-700" />
                  <span>מבט מהיר</span>
                </button>

                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode('day')}
                      className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold ${viewMode === 'day' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      יום
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentWeekStart(getSundayOfWeek(new Date()));
                        setViewMode('week');
                      }}
                      className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold ${viewMode === 'week' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      שבוע
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('month')}
                      className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold ${viewMode === 'month' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      חודש
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handlePopulateWeek}
                    title="טען שגרה שבועית"
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 border border-indigo-200 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <CopyPlus className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">טען שגרה</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowFilters(!showFilters)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                      showFilters || activeFiltersCount > 0
                        ? 'border-blue-300 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Filter className="h-3.5 w-3.5" />
                    <span className="hidden xs:inline sm:inline">סינון</span>
                    {activeFiltersCount > 0 && (
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-[10px] text-white">
                        {activeFiltersCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {showFilters && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                  <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
                        <Tag className="h-3.5 w-3.5" /> קטגוריה:
                      </span>
                      <select
                        value={selectedCategoryFilter}
                        onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="all">הכל</option>
                        {EVENT_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>{cat.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                      <span className="text-xs font-medium text-slate-500">משתתף:</span>
                      <button
                        type="button"
                        onClick={() => setSelectedMemberFilter('all')}
                        className={`rounded-lg px-2 py-1 text-xs font-semibold ${selectedMemberFilter === 'all' ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
                      >
                        כולם
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedMemberFilter('משפחה')}
                        className={`rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap ${selectedMemberFilter === 'משפחה' ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
                      >
                        משפחה
                      </button>
                      {members.map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => setSelectedMemberFilter(member.name)}
                          className={`rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap ${selectedMemberFilter === member.name ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
                        >
                          {member.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                    <button
                      type="button"
                      onClick={() => setIsMembersModalOpen(true)}
                      className="inline-flex sm:hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Users className="h-3.5 w-3.5 text-blue-600" />
                      <span>משתתפים</span>
                      <span className="text-[11px] text-slate-500">({members.length})</span>
                    </button>

                    {activeFiltersCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMemberFilter('all');
                          setSelectedCategoryFilter('all');
                        }}
                        className="text-xs font-semibold text-red-600 hover:underline flex items-center gap-0.5"
                      >
                        <X className="h-3 w-3" /> נקה סינון
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-3 pt-3.5 sm:px-6 sm:pt-5 min-w-0">
        {activeTab === 'schedule' ? (
          isLoading ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">טוען נתונים מהענן...</div>
          ) : viewMode === 'week' ? (
            <div className="space-y-4">
              {renderWeekNavigationBar(false)}

              {/* גלילה אופקית רציפה וחופשית של 3 ימים נראים במרכז */}
              <div
                ref={weekScrollRef}
                className="flex gap-3 overflow-x-auto pb-2 scroll-smooth"
              >
                {continuousWeekDays.map((day) => (
                  <div
                    key={day.dateStr}
                    ref={(el) => {
                      if (el) {
                        weekDayRefs.current[day.dateStr] = el;
                      } else {
                        delete weekDayRefs.current[day.dateStr];
                      }
                    }}
                    className="w-[calc((100%-1.5rem)/3)] min-w-[210px] sm:min-w-[260px] shrink-0"
                  >
                    <DayColumn
                      dayName={day.name}
                      dateStr={day.dateStr}
                      tasks={day.tasks}
                      members={members}
                      onAddTask={() => handleOpenAddModal(day.id, day.dateStr)}
                      onEditTask={handleOpenEditModal}
                      onToggleComplete={handleToggleCompleteTask}
                      isToday={day.dateStr === todayStr}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : viewMode === 'month' ? (
            <div className="space-y-3.5">
              {renderMonthNavigationBar()}

              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
                  {DAYS_OF_WEEK.map((d) => (
                    <div
                      key={d.id}
                      className="py-2 text-center text-[11px] sm:text-xs font-extrabold text-slate-600"
                    >
                      {d.name}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 divide-x divide-x-reverse divide-slate-100">
                  {monthGridData.cells.map((cell) => {
                    const visibleTasks = cell.tasks.slice(0, 3);
                    const extraCount = cell.tasks.length - visibleTasks.length;

                    return (
                      <div
                        key={cell.dateStr}
                        onClick={() => handleOpenDayFromDate(cell.dateStr)}
                        className={`min-h-[86px] sm:min-h-[112px] p-1 sm:p-1.5 cursor-pointer transition-colors border-b border-slate-100 flex flex-col gap-1 min-w-0 ${
                          cell.isToday
                            ? 'bg-blue-50/70 hover:bg-blue-100/60'
                            : cell.isCurrentMonth
                            ? 'bg-white hover:bg-slate-50'
                            : 'bg-slate-50/60 text-slate-400 hover:bg-slate-100/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`inline-flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full text-[11px] sm:text-xs font-bold ${
                              cell.isToday
                                ? 'bg-blue-600 text-white'
                                : cell.isCurrentMonth
                                ? 'text-slate-800'
                                : 'text-slate-400'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                          {cell.tasks.length > 0 && (
                            <span className="text-[10px] font-semibold text-slate-400 hidden sm:inline">
                              {cell.tasks.length}
                            </span>
                          )}
                        </div>

                        <div className="space-y-0.5 w-full min-w-0">
                          {visibleTasks.map((ev) => (
                            <div
                              key={ev.id}
                              className="w-full rounded bg-blue-50 border border-blue-100 px-1 py-0.5 text-[10px] leading-tight font-semibold text-blue-900 break-words"
                            >
                              {ev.title}
                            </div>
                          ))}
                          {extraCount > 0 && (
                            <div className="w-full text-[9px] leading-tight font-bold text-slate-500 px-1">
                              +{extraCount} עוד
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div
              onTouchStart={handleDayTouchStart}
              onTouchEnd={handleDayTouchEnd}
              className="max-w-xl mx-auto select-none sm:select-auto"
            >
              <div
                style={{ top: `${headerHeight}px` }}
                className="sticky z-20 mb-3 bg-slate-50/95 pt-1.5 pb-1.5 backdrop-blur-md"
              >
                <div className="w-full bg-white p-2.5 sm:p-3 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
                  {renderWeekNavigationBar(true)}

                  <div className="border-t border-slate-100 pt-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setSelectedDayIndex((prev) => (prev > 0 ? prev - 1 : 6))}
                      className="rounded-xl px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                    >
                      <ChevronRight className="h-4 w-4" /> יום קודם
                    </button>
                    <div className="text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <h2 className="text-sm font-bold text-slate-800">יום {weekDays[selectedDayIndex].name}</h2>
                        {weekDays[selectedDayIndex].dateStr === todayStr && (
                          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">היום</span>
                        )}
                      </div>
                      <span className="text-xs text-slate-400">{formatShort(weekDays[selectedDayIndex].dateStr)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedDayIndex((prev) => (prev < 6 ? prev + 1 : 0))}
                      className="rounded-xl px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                    >
                      יום הבא <ChevronLeft className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <DayColumn
                dayName={weekDays[selectedDayIndex].name}
                dateStr={weekDays[selectedDayIndex].dateStr}
                tasks={weekDays[selectedDayIndex].tasks}
                members={members}
                onAddTask={() => handleOpenAddModal(weekDays[selectedDayIndex].id, weekDays[selectedDayIndex].dateStr)}
                onEditTask={handleOpenEditModal}
                onToggleComplete={handleToggleCompleteTask}
                hideHeader={true}
                isToday={weekDays[selectedDayIndex].dateStr === todayStr}
              />
            </div>
          )
        ) : activeTab === 'todos' ? (
          <TaskTrackerTab members={members} />
        ) : activeTab === 'shopping' ? (
          <ShoppingAndPantryTab />
        ) : (
          <PersonalAssetsTab members={members} />
        )}
      </main>

      {activeTab === 'schedule' && (
        <button
          type="button"
          onClick={() => {
            const defaultDate =
              viewMode === 'day'
                ? weekDays[selectedDayIndex]?.dateStr || todayStr
                : viewMode === 'month'
                ? (currentMonthStr.slice(0, 7) === todayStr.slice(0, 7) ? todayStr : currentMonthStr)
                : todayStr;
            const defaultDayIdx = defaultDate ? parseLocalDateStr(defaultDate).getDay() : new Date().getDay();
            handleOpenAddModal(defaultDayIdx, defaultDate);
          }}
          title="הוסף אירוע"
          className="fixed bottom-6 left-6 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 text-white shadow-xl shadow-blue-300 transition-transform hover:scale-105 hover:bg-blue-700 active:scale-95"
        >
          <Plus className="h-7 w-7" />
        </button>
      )}

      {isModalOpen && editingTask && (
        <TaskModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveTask}
          onDelete={handleDeleteTask}
          initialTask={editingTask}
          members={members}
        />
      )}

      <MembersSettingsModal
        isOpen={isMembersModalOpen}
        onClose={() => setIsMembersModalOpen(false)}
        members={members}
        onAddMember={handleAddMember}
        onDeleteMember={handleDeleteMember}
      />

      <QuickScheduleModal
        isOpen={isQuickScheduleOpen}
        onClose={() => setIsQuickScheduleOpen(false)}
        members={members}
        weekStartDate={currentWeekStart}
        onChangeWeek={changeWeek}
        selectedMemberName={selectedMemberFilter}
        templates={templates}
        allEvents={events}
      />
    </div>
  );
}