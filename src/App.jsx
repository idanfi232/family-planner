import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense, useLayoutEffect } from 'react';
import { CalendarCheck, Calendar as CalendarIcon, CheckSquare, ShoppingCart, Shield, ChevronRight, ChevronLeft, CopyPlus, Filter, Plus, Cloud, X, Search, GraduationCap, LogOut, Settings, Plane, CalendarClock } from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, deleteDoc, writeBatch, updateDoc, deleteField } from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'firebase/auth';
import { db, auth, googleProvider, popupResolver, preloadSignInPopup } from './firebase';
import { getUserProfile, leaveFamily } from './utils/families';
import FamilySetup from './components/FamilySetup';
import GuestTrips from './components/GuestTrips';
import { readPendingTripCode, clearPendingTripCode, joinTripByCode, countSharedTrips } from './utils/tripSharing';
import { DAYS_OF_WEEK, EVENT_CATEGORIES, normalizeCategory, createEmptyTask, CANCEL_REASONS, DEFAULT_CANCEL_REASON } from './types/models';
import { generateWeekSchedule } from './utils/smartMerge';
import { formatLocalDateStr, parseLocalDateStr, getTodayStr, getSundayOfWeek } from './utils/dates';
import { matchesMember, getItemAssignees } from './utils/assignees';
import { isMultiDay, eventsOnDate, compareDayTasks } from './utils/multiDay';
import DayColumn from './components/DayColumn';
import TaskModal from './components/TaskModal';
import MembersSettingsModal from './components/MembersSettingsModal';
import SettingsModal from './components/SettingsModal';
import { loadSettings, saveSettings } from './utils/settings';
import { markTiming } from './utils/loadTiming';
import { getStages, formatStageTime, stageAssignees } from './utils/stages';
import Toast, { OfflineBanner } from './components/Toast';
import HolidayBanner from './components/HolidayBanner';
import { useJewishHolidays, visibleHolidaysFor } from './utils/jewishHolidays';
import NowNextStrip from './components/NowNextStrip';
import { getPersonColor } from './utils/personColors';
import { useBackHandler } from './utils/backStack';
import ConfirmSignOut from './components/ConfirmSignOut';
import UpcomingEventsModal from './components/UpcomingEventsModal';

markTiming('code_ready');
// לשוניות ומסכים כבדים נטענים רק כשצריך (ונטענים מראש ברקע אחרי שהלו"ז כבר מוצג)
const loadTaskTracker = () => import('./components/TaskTrackerTab');
const loadShopping = () => import('./components/ShoppingAndPantryTab');
const loadAssets = () => import('./components/PersonalAssetsTab');
const loadTrips = () => import('./components/TripsTab');
const loadTimetable = () => import('./components/TimetableModal');
const TaskTrackerTab = lazy(loadTaskTracker);
const ShoppingAndPantryTab = lazy(loadShopping);
const PersonalAssetsTab = lazy(loadAssets);
const TripsTab = lazy(loadTrips);
const TimetableModal = lazy(loadTimetable);

// המשתמש האחרון והמשפחה שלו: מאפשר להציג את האפליקציה מיד בפתיחה, בלי לחכות לאימות המלא מול גוגל (שלוקח כשנייה).
// זו רק הצגה מקומית של נתונים שכבר שמורים במכשיר; ההרשאה האמיתית נבדקת בשרת (כללי Firestore), ואם האימות נכשל חוזרים למסך ההתחברות.
const LAST_USER_KEY = 'family-planner-last-user';
const readLastUser = () => {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.email && parsed?.familyId ? parsed : null;
  } catch {
    return null;
  }
};
const writeLastUser = (value) => {
  try {
    if (value) localStorage.setItem(LAST_USER_KEY, JSON.stringify(value));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // אחסון חסום: פשוט לא נשמר
  }
};

const TELEGRAM_BOT_TOKEN = (import.meta.env.VITE_TELEGRAM_BOT_TOKEN || '').trim();
const TELEGRAM_CHAT_ID = (import.meta.env.VITE_TELEGRAM_CHAT_ID || '').trim();
// התראות טלגרם נשלחות רק עבור המשפחה הזו (כדי שמשפחות אחרות לא ישלחו לקבוצה שלכם)
const TELEGRAM_FAMILY_ID = (import.meta.env.VITE_TELEGRAM_FAMILY_ID || '').trim();
let activeFamilyId = null;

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

const SHORT_DAY_HEADERS = [
  "יום א'",
  "יום ב'",
  "יום ג'",
  "יום ד'",
  "יום ה'",
  "יום ו'",
  'שבת',
];

const getFirstOfMonthStr = (date) => {
  const d = typeof date === 'string' ? parseLocalDateStr(date) : new Date(date);
  return formatLocalDateStr(new Date(d.getFullYear(), d.getMonth(), 1));
};

// שדות שמשותפים לתבנית שגרה ולמופעים שלה (שדות פר-מופע כמו is_completed, status, date לא עוברים)
const ROUTINE_FIELDS = [
  'title',
  'category',
  'time',
  'end_time',
  'location',
  'assignee',
  'assignees',
  'notes',
  'schedule_lessons',
  'stages',
];

const pickRoutineFields = (task) =>
  Object.fromEntries(ROUTINE_FIELDS.filter((key) => key in task).map((key) => [key, task[key]]));

const escapeHtml = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const sendTelegramNotification = async (task, actionType) => {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  if (!TELEGRAM_FAMILY_ID || activeFamilyId !== TELEGRAM_FAMILY_ID) return;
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
    ? '✨ <b>אירוע חדש נוסף ללו״ז</b>'
    : '✏️ <b>אירוע קיים עודכן בלו״ז</b>';

  const actionLine = actionType === 'added'
    ? `נוסף האירוע: <b>${escapeHtml(task.title)}</b>`
    : `עודכן האירוע: <b>${escapeHtml(task.title)}</b>`;

  const fmtShort = (s) => s.split('-').reverse().slice(0, 2).join('/');
  const timeLine = isMultiDay(task)
    ? `\n🗓 אירוע מתמשך: ${fmtShort(task.date)}${task.time ? ` ${task.time}` : ''} – ${fmtShort(task.end_date)}${task.end_time ? ` ${task.end_time}` : ''}`
    : task.time
    ? `\n🕒 שעה: ${task.end_time ? `${task.time} - ${task.end_time}` : task.time}`
    : '';

  const assigneeLine = task.assignee
    ? `\n👤 אחראי: ${escapeHtml(task.assignee)}`
    : '';

  const stages = getStages(task);
  const stagesLines = stages.length
    ? `\n${stages
        .map((s) => {
          const names = stageAssignees(s);
          const who = names.length ? ` – ${escapeHtml(names.join(', '))}` : '';
          return `▫️ ${formatStageTime(s)} ${escapeHtml(s.label || '')}${who}`.replace(/\s+/g, ' ').trim();
        })
        .join('\n')}`
    : '';

  const message = `${header}\n📅 יום ${dayName} (${formattedDate})\n${actionLine}${timeLine}${assigneeLine}${stagesLines}`;

  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text: message,
        parse_mode: 'HTML'
      })
    });
    if (!res.ok) {
      console.error('Telegram notification rejected:', res.status, await res.text());
    }
  } catch (err) {
    console.error('Failed to send Telegram notification:', err);
  }
};

export default function App() {
  const [lastUser] = useState(readLastUser);
  const [user, setUser] = useState(() => (lastUser ? { email: lastUser.email } : null));
  const [familyId, setFamilyId] = useState(() => lastUser?.familyId || null);
  const [authChecking, setAuthChecking] = useState(() => !lastUser);
  const [profileLoading, setProfileLoading] = useState(() => !lastUser);
  const [authError, setAuthError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [pendingTripCode, setPendingTripCode] = useState(readPendingTripCode); // קוד מקישור שיתוף טיול, עד שמצטרפים
  const [sharedCount, setSharedCount] = useState(null); // כמה טיולים משותפים יש למשתמש בלי משפחה (null = נבדק)
  const [showFamilySetup, setShowFamilySetup] = useState(false);

  const [settings, setSettings] = useState(loadSettings);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const handleSettingsChange = (next) => {
    setSettings(next);
    saveSettings(next);
  };

  const [activeTab, setActiveTab] = useState(settings.defaultTab);
  const [currentWeekStart, setCurrentWeekStart] = useState(() => getSundayOfWeek(new Date()));
  const [currentMonthStr, setCurrentMonthStr] = useState(() => getFirstOfMonthStr(new Date()));
  const [templates, setTemplates] = useState([]);
  const [events, setEvents] = useState([]);
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  // הודעה קצרה למשתמש. אפשר להוסיף כפתור פעולה (למשל "בטל") שמופעל בלחיצה
  const showToast = useCallback((message, { tone = 'info', actionLabel, onAction, duration } = {}) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, tone, actionLabel, onAction });
    const ms = duration ?? (actionLabel ? 7000 : tone === 'error' ? 6000 : 3000);
    toastTimerRef.current = setTimeout(() => setToast(null), ms);
  }, []);

  // רק אחרי שנתוני הלו"ז הגיעו, מורידים ברקע את שאר הלשוניות (כדי שלא יתחרו על רוחב הפס)
  useEffect(() => {
    if (isLoading) return undefined;
    const timer = setTimeout(() => {
      loadTaskTracker();
      loadShopping();
      loadAssets();
      loadTimetable();
    }, 1500);
    return () => clearTimeout(timer);
  }, [isLoading]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // תצוגת שבוע כברירת מחדל בפתיחת הלו"ז
  const [viewMode, setViewMode] = useState(settings.defaultView);
  const [selectedDayIndex, setSelectedDayIndex] = useState(() => new Date().getDay());

  const [showFilters, setShowFilters] = useState(false);
  const [selectedMemberFilter, setSelectedMemberFilter] = useState(settings.defaultMember);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [searchCancelled, setSearchCancelled] = useState(false);
  const [cancelReasonFilter, setCancelReasonFilter] = useState('all');
  const [dayReturnView, setDayReturnView] = useState(null); // התצוגה שממנה נכנסו ליום, בשביל "חזור"

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const [isTimetableOpen, setIsTimetableOpen] = useState(false);
  const [isUpcomingOpen, setIsUpcomingOpen] = useState(false);
  // הגדרות ברמת המשפחה (מסונכרנות בין מכשירים), בניגוד להגדרות האישיות של המכשיר
  const [familySettings, setFamilySettings] = useState({});
  // לשונית טיולים: מוצגת כברירת מחדל, וכבויה לפי הגדרת המשפחה
  const showTripsTab = familySettings.showTripsTab !== false;
  // עם חמש לשוניות הטקסט קטן מעט והאייקון מוסתר בטלפון כדי שהכול ייכנס בשורה אחת
  const tabBase = `flex items-center justify-center gap-0.5 sm:gap-1 rounded-lg px-0.5 sm:px-1.5 py-1.5 ${
    showTripsTab ? 'text-xs leading-4' : 'text-[13px] leading-[17px]'
  } sm:text-base sm:leading-5 font-bold whitespace-nowrap transition-all`;
  const tabIcon = `${showTripsTab ? 'hidden sm:block ' : ''}h-3 w-3 sm:h-4 sm:w-4 shrink-0`;
  const [editingTask, setEditingTask] = useState(null);
  const [modalMode, setModalMode] = useState('edit'); // 'edit' | 'duplicate'

  const [headerHeight, setHeaderHeight] = useState(104);
  const headerRef = useRef(null);
  const dayScrollRef = useRef(null);
  const dayPageRefs = useRef([]);
  const weekDateInputRef = useRef(null);
  const weekScrollRef = useRef(null);
  const weekDayRefs = useRef({});
  const visibleRafRef = useRef(null);
  const [visibleDates, setVisibleDates] = useState([]);

  // "חזור" בטלפון: לשונית -> לשונית ברירת המחדל, יום -> שבוע/חודש, ואז חיפוש וסינון
  const onSchedule = activeTab === 'schedule';
  useBackHandler(activeTab !== settings.defaultTab, () => setActiveTab(settings.defaultTab));
  useBackHandler(onSchedule && viewMode === 'day' && dayReturnView !== null, () => {
    setViewMode(dayReturnView);
    setDayReturnView(null);
  });
  useBackHandler(onSchedule && showFilters, () => setShowFilters(false));
  useBackHandler(onSchedule && (searchText.trim() !== '' || searchCancelled), () => {
    setSearchText('');
    setSearchCancelled(false);
  });

  // אילו ימים נראים כרגע בגלילה האופקית של תצוגת השבוע (לסימון בפס הימים)
  const updateVisibleDates = useCallback(() => {
    if (visibleRafRef.current) return;
    visibleRafRef.current = requestAnimationFrame(() => {
      visibleRafRef.current = null;
      const container = weekScrollRef.current;
      if (!container) return;
      const c = container.getBoundingClientRect();
      const visible = Object.entries(weekDayRefs.current)
        .filter(([, el]) => {
          const r = el.getBoundingClientRect();
          const overlap = Math.min(r.right, c.right) - Math.max(r.left, c.left);
          return overlap >= r.width * 0.5;
        })
        .map(([dateStr]) => dateStr)
        .sort();
      setVisibleDates((prev) => (prev.join() === visible.join() ? prev : visible));
    });
  }, []);

  const todayStr = getTodayStr();
  const currentSystemWeekStart = getSundayOfWeek(new Date());
  const currentSystemMonthStr = getFirstOfMonthStr(new Date());

  const isAuthorizedUser = Boolean(user && familyId);
  const familyRef = useMemo(() => (familyId ? doc(db, 'families', familyId) : null), [familyId]);
  useEffect(() => {
    activeFamilyId = familyId;
  }, [familyId]);

  const passesFilters = useCallback(
    (e) => {
      if (!matchesMember(e, selectedMemberFilter)) return false;
      if (selectedCategoryFilter !== 'all' && normalizeCategory(e.category) !== selectedCategoryFilter) return false;
      return true;
    },
    [selectedMemberFilter, selectedCategoryFilter]
  );

  // חיפוש חופשי: רק באירועים חד-פעמיים (לא שגרה), בכל התאריכים כולל העבר, מהחדש לישן
  const searchResults = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const byReason = searchCancelled;
    if (!q && !byReason) return [];
    return events
      .filter((e) => {
        if (!e.date) return false;
        if (byReason) {
          // סינון לפי סיבת ביטול: רק אירועים שבוטלו עם הסיבה הזו
          if (e.status !== 'cancelled' || !e.cancel_reason) return false;
          if (cancelReasonFilter !== 'all' && e.cancel_reason !== cancelReasonFilter) return false;
        } else {
          if (e.status === 'cancelled') return false;
          if (e.type === 'routine' && e.template_id && !e.is_modified) return false;
        }
        if (!passesFilters(e)) return false;
        const categoryName = EVENT_CATEGORIES.find((c) => c.id === normalizeCategory(e.category))?.name || '';
        const haystack = [
          e.title,
          e.notes,
          e.location,
          e.assignee,
          ...getItemAssignees(e),
          categoryName,
          ...(Array.isArray(e.stages) ? e.stages.map((s) => s?.label) : []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return !q || haystack.includes(q);
      })
      .sort((x, y) => y.date.localeCompare(x.date) || (y.time || '').localeCompare(x.time || ''));
  }, [events, searchText, searchCancelled, cancelReasonFilter, passesFilters]);

  // אירועים חד-פעמיים מיום ראשון הבא והלאה (כולל אירוע מתמשך שנמשך לתוכו)
  const upcomingEvents = useMemo(() => {
    const nextSunday = parseLocalDateStr(currentSystemWeekStart);
    nextSunday.setDate(nextSunday.getDate() + 7);
    const from = formatLocalDateStr(nextSunday);
    return events
      .filter((e) => {
        if (!e.date || e.template_id || e.type === 'routine' || e.status === 'cancelled') return false;
        const lastDay = isMultiDay(e) ? e.end_date : e.date;
        return lastDay >= from && passesFilters(e);
      })
      .sort((x, y) => x.date.localeCompare(y.date) || (x.time || '').localeCompare(y.time || ''));
  }, [events, currentSystemWeekStart, passesFilters]);

  // תצוגת חודש: בלי אירועים מבוטלים
  const filterEvent = useCallback((e) => e.status !== 'cancelled' && passesFilters(e), [passesFilters]);

  // תצוגת יום/שבוע: אירוע שבוטל נשאר עם סימון "בוטל" עד שמסירים אותו מהתצוגה (show_cancelled)
  const filterEventWithCancelled = useCallback(
    (e) => (e.status !== 'cancelled' || e.show_cancelled === true) && passesFilters(e),
    [passesFilters]
  );

  // רצף הימים של השבוע הנבחר (א' עד ש')
  const weekSequenceDays = useMemo(() => {
    const baseSunday = parseLocalDateStr(currentWeekStart);
    const list = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(baseSunday);
      d.setDate(baseSunday.getDate() + i);
      const dateStr = formatLocalDateStr(d);
      const dayMeta = DAYS_OF_WEEK[d.getDay()];
      const dayTasks = eventsOnDate(events.filter(filterEventWithCancelled), dateStr);
      list.push({
        ...dayMeta,
        dateStr,
        tasks: dayTasks,
      });
    }

    return list;
  }, [currentWeekStart, events, filterEventWithCancelled]);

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
      const dayEvents = eventsOnDate(events.filter(filterEvent), dateStr).sort(compareDayTasks);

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

  // חגי ישראל: נטענים לשנים שמוצגות (שבוע וחודש), ומוצגים לפי ההגדרות
  const holidayDates = useMemo(
    () => [weekSequenceDays[0].dateStr, weekSequenceDays[6].dateStr, monthGridData.cells[0].dateStr, monthGridData.cells[41].dateStr],
    [weekSequenceDays, monthGridData]
  );
  const { holidaysByDate, catalog: holidayCatalog } = useJewishHolidays(holidayDates, settings.showHolidays, isSettingsOpen);
  const holidaysFor = (dateStr) => visibleHolidaysFor(holidaysByDate, dateStr, settings);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      markTiming('auth_ready');
      setUser(currentUser);
      setAuthChecking(false);
      setAuthError('');
      if (!currentUser) {
        writeLastUser(null);
        setFamilyId(null);
        setProfileLoading(false);
        return;
      }
      // הפרופיל קובע לאיזו משפחה המשתמש שייך
      getUserProfile(currentUser.uid)
        .then((profile) => {
          const id = profile?.familyId || null;
          setFamilyId(id);
          writeLastUser(id && currentUser.email ? { email: currentUser.email, familyId: id } : null);
        })
        .catch((err) => {
          // בלי רשת ובלי עותק מקומי של הפרופיל: נשארים עם המשפחה השמורה במכשיר (אם יש)
          console.error('Failed to load profile:', err);
        })
        .finally(() => setProfileLoading(false));
    });

    return () => unsubAuth();
  }, []);

  // הצטרפות לטיול משותף מקישור: רק אחרי שהמשתמש מחובר והפרופיל נטען
  const joiningRef = useRef(false);
  useEffect(() => {
    if (!pendingTripCode || !user?.uid || profileLoading || joiningRef.current) return;
    joiningRef.current = true;
    joinTripByCode(user, pendingTripCode, familyId)
      .then((result) => {
        if (result.own) showToast('הטיול הזה כבר שייך למשפחה שלכם.');
        else {
          showToast('הצטרפתם לטיול המשותף.', { tone: 'success' });
          setSharedCount((n) => (n || 0) + 1);
          setActiveTab('trips');
        }
      })
      .catch((err) => {
        console.error('Join trip failed:', err);
        showToast(
          err?.message === 'INVALID_CODE' || err?.code === 'permission-denied'
            ? 'קישור השיתוף לא תקין או שבוטל. בקשו קישור חדש.'
            : 'ההצטרפות לטיול נכשלה. נסו שוב.',
          { tone: 'error' }
        );
      })
      .finally(() => {
        clearPendingTripCode();
        setPendingTripCode('');
        joiningRef.current = false;
      });
  }, [pendingTripCode, user, profileLoading, familyId, showToast]);

  // משתמש בלי משפחה: האם יש לו טיולים משותפים (אז מראים אותם במקום מסך פתיחת משפחה)
  const familylessUid = user?.uid && !familyId && !profileLoading ? user.uid : null;
  useEffect(() => {
    if (!familylessUid) return;
    countSharedTrips(familylessUid)
      .then(setSharedCount)
      .catch(() => setSharedCount(0));
  }, [familylessUid]);

  // מסך ההתחברות מוצג: מכינים מראש את החלון הקופץ של גוגל
  useEffect(() => {
    if (!authChecking && !user) preloadSignInPopup();
  }, [authChecking, user]);

  // חזרה מהתחברות בהפניית דף מלא. אם לא הייתה הפניה, הקריאה לא טוענת כלום
  useEffect(() => {
    getRedirectResult(auth, popupResolver).catch((err) => {
      console.error('Google redirect sign-in error:', err);
      setAuthError('ההתחברות עם Google נכשלה. נסה שוב.');
    });
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider, popupResolver);
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        // החלון נחסם: עוברים להתחברות בהפניית דף מלא
        try {
          await signInWithRedirect(auth, googleProvider, popupResolver);
        } catch (redirectErr) {
          console.error('Google redirect sign-in error:', redirectErr);
          setAuthError('ההתחברות עם Google נכשלה. נסה שוב.');
        }
      } else if (err?.code !== 'auth/popup-closed-by-user') {
        console.error('Google sign-in error:', err);
        setAuthError('ההתחברות עם Google נכשלה. נסה שוב.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLeaveFamily = async () => {
    await leaveFamily(user, familyId);
    writeLastUser(null);
    setIsSettingsOpen(false);
    setFamilyId(null);
  };

  // כל כפתורי ההתנתקות פותחים קודם חלון אישור
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const handleSignOut = () => setConfirmSignOut(true);
  const doSignOut = async () => {
    setConfirmSignOut(false);
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign-out error:', err);
    }
  };
  const signOutDialog = <ConfirmSignOut isOpen={confirmSignOut} email={user?.email} onCancel={() => setConfirmSignOut(false)} onConfirm={doSignOut} />;

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;

    const updateHeight = () => {
      const height = Math.round(el.getBoundingClientRect().height);
      setHeaderHeight(height);
      // לרכיבים דביקים שלא מקבלים את הגובה כ-prop (כותרת הטיול)
      document.documentElement.style.setProperty('--app-header-h', `${height}px`);
    };

    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => {
        observer.disconnect();
        document.documentElement.style.removeProperty('--app-header-h');
      };
    }

    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [activeTab, showFilters, isAuthorizedUser]);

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

    const unsubTemplates = onSnapshot(
      collection(familyRef, 'templates'),
      (snapshot) => {
        setTemplates(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
      },
      (error) => {
        console.error('Error fetching templates:', error);
        showToast('שגיאה בטעינת הנתונים', { tone: 'error' });
      }
    );

    const unsubEvents = onSnapshot(
      collection(familyRef, 'events'),
      (snapshot) => {
        markTiming(snapshot.metadata.fromCache ? 'data_from_device' : 'data_from_server');
        setEvents(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        if (!loadedEvents) {
          loadedEvents = true;
          setIsLoading(false);
        }
      },
      (error) => {
        console.error('Error fetching events:', error);
        showToast('שגיאה בטעינת הנתונים', { tone: 'error' });
        setIsLoading(false);
      }
    );

    const unsubMembers = onSnapshot(
      collection(familyRef, 'members'),
      (snapshot) => {
        setMembers(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
      },
      (error) => {
        console.error('Error fetching members:', error);
        showToast('שגיאה בטעינת בני המשפחה', { tone: 'error' });
      }
    );

    const unsubFamilySettings = onSnapshot(
      doc(familyRef, 'settings', 'general'),
      (snapshot) => setFamilySettings(snapshot.exists() ? snapshot.data() : {}),
      (error) => console.error('Error fetching family settings:', error)
    );

    return () => {
      unsubFamilySettings();
      unsubTemplates();
      unsubEvents();
      unsubMembers();
    };
  }, [isAuthorizedUser, familyRef, showToast]);

  // ברצף השבועי (א' -> ש'): מציב את היום הנוכחי בראש התצוגה כך שגלילה שמאלה עוברת לימים הבאים וגלילה ימינה לימים הקודמים
  useEffect(() => {
    if (activeTab !== 'schedule' || viewMode !== 'week' || isLoading) return;

    const frame = requestAnimationFrame(() => {
      const container = weekScrollRef.current;
      // יום ראשון של השבוע (תחילת הרצף) או היום הנוכחי אם הוא בתוך השבוע
      const weekEnd = parseLocalDateStr(currentWeekStart);
      weekEnd.setDate(weekEnd.getDate() + 6);
      const todayInWeek = todayStr >= currentWeekStart && todayStr <= formatLocalDateStr(weekEnd);
      const targetDateStr = todayInWeek ? todayStr : currentWeekStart;
      const targetEl = targetDateStr ? weekDayRefs.current[targetDateStr] : null;

      if (container && targetEl) {
        const containerRect = container.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const deltaRight = targetRect.right - containerRect.right;
        container.scrollLeft += deltaRight;
      }
      updateVisibleDates();
    });

    return () => cancelAnimationFrame(frame);
  }, [activeTab, viewMode, isLoading, currentWeekStart, todayStr, updateVisibleDates]);

  // תצוגת יום: כל יום ברוחב המסך, בגלילה אופקית. היום הנבחר הוא זה שנמצא במרכז
  const getScrolledDayIndex = () => {
    const c = dayScrollRef.current.getBoundingClientRect();
    const distances = dayPageRefs.current.map((el) => {
      const r = el.getBoundingClientRect();
      return Math.abs(r.left + r.right - c.left - c.right);
    });
    return distances.indexOf(Math.min(...distances));
  };

  const handleDayScroll = () => setSelectedDayIndex(getScrolledDayIndex());

  // בחירת יום מפס הימים, מ"היום" או מתצוגת שבוע/חודש מגלילה אליו
  const isSearching = searchText.trim() !== '' || searchCancelled;
  useLayoutEffect(() => {
    const container = dayScrollRef.current;
    const target = dayPageRefs.current[selectedDayIndex];
    if (!container || !target || getScrolledDayIndex() === selectedDayIndex) return;
    // scrollTo ולא scrollBy: גלילה יחסית נעצרת בנקודת ההצמדה הראשונה (snap-always)
    container.scrollTo({ left: container.scrollLeft + target.getBoundingClientRect().right - container.getBoundingClientRect().right });
  }, [selectedDayIndex, viewMode, activeTab, isLoading, currentWeekStart, isSearching]);

  if (authChecking || (user && profileLoading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        בודק התחברות...
      </div>
    );
  }

  if (user && !familyId && (pendingTripCode || sharedCount === null)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        {pendingTripCode ? 'מצטרף לטיול...' : 'בודק התחברות...'}
      </div>
    );
  }

  if (user && !familyId && sharedCount > 0 && !showFamilySetup) {
    return (
      <>
        <GuestTrips user={user} onOpenFamilySetup={() => setShowFamilySetup(true)} onSignOut={handleSignOut} />
        {signOutDialog}
      </>
    );
  }

  if (user && !familyId) {
    return (
      <>
      {signOutDialog}
      <FamilySetup
        onBack={sharedCount > 0 ? () => setShowFamilySetup(false) : undefined}
        user={user}
        onDone={(id) => {
          setFamilyId(id);
          writeLastUser(user.email ? { email: user.email, familyId: id } : null);
        }}
        onSignOut={handleSignOut}
      />
      </>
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
              התחבר עם חשבון Google כדי לגשת ללו״ז, למשימות ולפיננסי של המשפחה.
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

  // גלילה אופקית בתצוגת השבוע כך שהיום המבוקש יהיה בקצה
  const scrollWeekToDate = (dateStr) => {
    const container = weekScrollRef.current;
    const target = weekDayRefs.current[dateStr];
    if (!container || !target) return;
    const delta = target.getBoundingClientRect().right - container.getBoundingClientRect().right;
    container.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleJumpToToday = () => {
    const now = new Date();
    setCurrentWeekStart(getSundayOfWeek(now));
    setCurrentMonthStr(getFirstOfMonthStr(now));
    setSelectedDayIndex(now.getDay());
    // באותו שבוע אין החלפת שבוע שתגלול בעצמה, אז גוללים ליום הנוכחי
    if (viewMode === 'week') requestAnimationFrame(() => scrollWeekToDate(getTodayStr()));
  };

  const handleOpenDayFromDate = (dateStr) => {
    if (!dateStr) return;
    const d = parseLocalDateStr(dateStr);
    setCurrentWeekStart(getSundayOfWeek(d));
    setCurrentMonthStr(getFirstOfMonthStr(d));
    setSelectedDayIndex(d.getDay());
    if (viewMode !== 'day') setDayReturnView(viewMode);
    setViewMode('day');
  };

  // אירועי שגרה שחסרים בשבוע הנבחר (עוד לא נוצרו ולא סומנו כמבוטלים)
  const getMissingRoutineEvents = () => {
    const mergedList = generateWeekSchedule(currentWeekStart, templates, events);
    const existingIds = new Set(events.map((e) => e.id));
    return mergedList.filter((e) => !existingIds.has(e.id));
  };

  const handlePopulateWeek = async () => {
    try {
      const newlyCreated = getMissingRoutineEvents();

      if (newlyCreated.length === 0) {
        showToast('השגרה כבר טעונה לשבוע הזה');
        return;
      }

      const batch = writeBatch(db);
      newlyCreated.forEach((item) => {
        batch.set(doc(familyRef, 'events', item.id), item);
      });
      await batch.commit();

      showToast(`נטענו ${newlyCreated.length} אירועי שגרה`, {
        tone: 'success',
        actionLabel: 'בטל',
        onAction: async () => {
          try {
            const undoBatch = writeBatch(db);
            newlyCreated.forEach((item) => undoBatch.delete(doc(familyRef, 'events', item.id)));
            await undoBatch.commit();
          } catch (err) {
            console.error('Error undoing populate:', err);
            showToast('לא הצלחנו לבטל', { tone: 'error' });
          }
        },
      });
    } catch (err) {
      console.error('Error populating week:', err);
      showToast('טעינת השגרה נכשלה. נסו שוב.', { tone: 'error' });
    }
  };

  const handleOpenAddModal = (dayIndex, dateStr) => {
    setModalMode('edit');
    const computedDay =
      dateStr ? parseLocalDateStr(dateStr).getDay() : (dayIndex ?? new Date().getDay());
    const newTask = createEmptyTask(computedDay);
    newTask.date = dateStr || todayStr;
    setEditingTask(newTask);
    setIsModalOpen(true);
  };

  // פתיחת חלון האירוע לעריכה או לשכפול (בלי מחיקה, לבחירת תאריך חדש)
  // אירוע מתמשך מוצג כעותק ליום; פותחים את המסמך המקורי (עם תאריך ושעת ההתחלה והסיום)
  const originalOf = (task) => (task._span ? events.find((e) => e.id === task.id) || task : task);

  const openTaskModal = (task, mode) => {
    setModalMode(mode);
    setEditingTask({ ...originalOf(task) });
    setIsModalOpen(true);
  };
  const handleOpenDuplicateModal = (task) => openTaskModal(task, 'duplicate');
  const handleOpenEditModal = (task) => openTaskModal(task, 'edit');

  const handleToggleCompleteTask = async (shownTask) => {
    const task = originalOf(shownTask);
    try {
      await setDoc(
        doc(familyRef, 'events', task.id),
        { ...task, is_completed: !task.is_completed },
        { merge: true }
      );
    } catch (err) {
      console.error('Error toggling complete status:', err);
      showToast('העדכון נכשל. נסו שוב.', { tone: 'error' });
    }
  };

  const handleSaveTask = async (savedTask, editScope) => {
    try {
      const { _dateAction, _previousDate, ...cleanTask } = savedTask;
      const isNew = !events.some((e) => e.id === cleanTask.id);
      let futureAdded = 0;

      if (isNew) {
        futureAdded = await handleNewTask(cleanTask);
      } else if (_dateAction === 'duplicate' && _previousDate && cleanTask.date) {
        await handleDateDuplicateTask(cleanTask, _previousDate);
      } else {
        // Default: edit existing task (template scope or instance edit)
        await handleExistingTaskEdit(cleanTask, _previousDate, editScope);
      }

      showToast(futureAdded > 0 ? `האירוע נשמר ונוסף גם ל-${futureAdded} שבועות עתידיים שכבר נטענו` : 'האירוע נשמר', {
        tone: 'success',
      });
    } catch (err) {
      console.error('Error saving event:', err);
      showToast('השמירה נכשלה. נסו שוב.', { tone: 'error' });
    }
  };

  // שבועות עתידיים שכבר נטענה אליהם השגרה (יש בהם מופעי שגרה) לא יקבלו שגרה חדשה לבד, אז מייצרים להם את המופע שלה
  const buildFutureInstances = (template, fromDate) => {
    const fromWeek = getSundayOfWeek(fromDate);
    const loadedWeeks = new Set(
      events.filter((e) => e.template_id && e.date > fromDate).map((e) => getSundayOfWeek(e.date))
    );
    const created = [];
    [...loadedWeeks]
      .filter((weekStart) => weekStart > fromWeek)
      .sort()
      .forEach((weekStart) => {
        generateWeekSchedule(weekStart, [template], events)
          .filter((e) => e.template_id === template.id)
          .forEach((e) => created.push(e));
      });
    return created;
  };

  // Handle creating a new task (routine or one-off)
  const handleNewTask = async (task) => {
    let futureCount = 0;
    if (task.type === 'routine') {
      const newTemplateId = `tpl_${Date.now()}`;
      const newTemplate = { ...task, id: newTemplateId };
      const newInstanceId = `instance_${Date.now()}`;
      const newInstance = { ...task, id: newInstanceId, template_id: newTemplateId, status: 'active' };

      const batch = writeBatch(db);
      batch.set(doc(familyRef, 'templates', newTemplateId), newTemplate);
      batch.set(doc(familyRef, 'events', newInstanceId), newInstance);
      const futureInstances = buildFutureInstances(newTemplate, task.date);
      futureInstances.forEach((ev) => batch.set(doc(familyRef, 'events', ev.id), ev));
      futureCount = futureInstances.length;
      await batch.commit();
    } else {
      const oneOffId = `oneoff_${Date.now()}`;
      await setDoc(doc(familyRef, 'events', oneOffId), { ...task, id: oneOffId, template_id: null, status: 'active' });
    }

    await sendTelegramNotification(task, 'added');
    return futureCount;
  };

  // Handle duplicating an event to a new date
  const handleDateDuplicateTask = async (task, previousDate) => {
    const now = Date.now();
    const duplicatedId = `dup_${now}`;
    const isRoutine = task.type === 'routine';
    const dupTemplateId = isRoutine ? `tpl_dup_${now}` : null;

    const duplicatedEvent = {
      ...task,
      id: duplicatedId,
      template_id: dupTemplateId,
      is_modified: false,
      status: 'active',
    };

    const batch = writeBatch(db);
    // Restore original event to its previous date
    const originalEvent = events.find((e) => e.id === task.id);
    if (originalEvent) {
      batch.set(doc(familyRef, 'events', originalEvent.id), {
        ...originalEvent,
        date: previousDate,
      });
    }
    // Create new template for duplicated routine if needed
    if (isRoutine && dupTemplateId) {
      const dupTemplate = { ...duplicatedEvent, id: dupTemplateId };
      batch.set(doc(familyRef, 'templates', dupTemplateId), dupTemplate);
      buildFutureInstances(dupTemplate, task.date).forEach((ev) => batch.set(doc(familyRef, 'events', ev.id), ev));
    }
    // Create the duplicated event
    batch.set(doc(familyRef, 'events', duplicatedId), duplicatedEvent);
    await batch.commit();

    await sendTelegramNotification(duplicatedEvent, 'added');
  };

  // Handle editing an existing task (template or instance)
  const handleExistingTaskEdit = async (task, previousDate, editScope) => {
    const batch = writeBatch(db);

    // Track if the date was moved (for cancelled marker logic)
    const dateMoved = Boolean(
      task.template_id && previousDate && task.date && task.date !== previousDate
    );

    if (task.template_id && editScope === 'template') {
      // Template-wide edit: update template and unmodified future instances
      batch.set(
        doc(familyRef, 'templates', task.template_id),
        {
          id: task.template_id,
          ...pickRoutineFields(task),
          day_of_week: task.day_of_week,
        },
        { merge: true }
      );

      events.forEach((e) => {
        if (e.id === task.id) {
          batch.set(doc(familyRef, 'events', e.id), { ...task, is_modified: false });
        } else if (
          e.template_id === task.template_id &&
          e.date >= task.date &&
          !e.is_modified &&
          e.status !== 'cancelled'
        ) {
          batch.set(doc(familyRef, 'events', e.id), { ...e, ...pickRoutineFields(task) });
        }
      });
    } else {
      // Instance edit: just mark as modified
      batch.set(doc(familyRef, 'events', task.id), { ...task, is_modified: true });
    }

    // Handle date move: leave cancelled marker at original date
    if (dateMoved) {
      const originalEvent = events.find((e) => e.id === task.id);
      const markerId = `cancelled_${Date.now()}`;
      batch.set(doc(familyRef, 'events', markerId), {
        ...(originalEvent || task),
        id: markerId,
        date: previousDate,
        status: 'cancelled',
        template_id: task.template_id,
      });
      // If returning a cancelled instance to a date that already has a cancel marker, remove it
      events.forEach((e) => {
        if (e.status === 'cancelled' && e.template_id === task.template_id && e.date === task.date) {
          batch.delete(doc(familyRef, 'events', e.id));
        }
      });
    }

    await batch.commit();
    await sendTelegramNotification(task, 'modified');
  };

  // שחזור מסמכים שנמחקו (פעולת "בטל")
  const restoreDocs = async ({ template = null, eventDocs = [], memberDoc = null }) => {
    try {
      const batch = writeBatch(db);
      if (template) batch.set(doc(familyRef, 'templates', template.id), template);
      eventDocs.forEach((e) => batch.set(doc(familyRef, 'events', e.id), e));
      if (memberDoc) batch.set(doc(familyRef, 'members', memberDoc.id), memberDoc);
      await batch.commit();
      showToast('הפעולה בוטלה', { tone: 'success' });
    } catch (err) {
      console.error('Error restoring documents:', err);
      showToast('לא הצלחנו לשחזר', { tone: 'error' });
    }
  };

  const handleDeleteTask = async (taskToDelete, editScope, cancelReason = DEFAULT_CANCEL_REASON) => {
    try {
      if (taskToDelete.template_id && editScope === 'template') {
        const template = templates.find((t) => t.id === taskToDelete.template_id) || null;
        const removedEvents = events.filter(
          (e) => e.template_id === taskToDelete.template_id && e.date >= taskToDelete.date
        );
        const batch = writeBatch(db);
        batch.delete(doc(familyRef, 'templates', taskToDelete.template_id));
        removedEvents.forEach((e) => batch.delete(doc(familyRef, 'events', e.id)));
        await batch.commit();
        showToast('השגרה נמחקה מכאן והלאה', {
          actionLabel: 'בטל',
          onAction: () => restoreDocs({ template, eventDocs: removedEvents }),
        });
      } else {
        const original = events.find((e) => e.id === taskToDelete.id) || taskToDelete;
        if (taskToDelete.template_id) {
          // מחיקת מופע בודד של שגרה: מסמנים כמבוטל (ולא מוחקים) כדי ש"טען שגרה" לא ייצור אותו מחדש
          await setDoc(doc(familyRef, 'events', taskToDelete.id), { ...taskToDelete, status: 'cancelled', show_cancelled: true, cancel_reason: cancelReason });
        } else {
          await deleteDoc(doc(familyRef, 'events', taskToDelete.id));
        }
        showToast(taskToDelete.template_id ? 'האירוע בוטל' : 'האירוע נמחק', {
          actionLabel: 'בטל',
          onAction: () => restoreDocs({ eventDocs: [original] }),
        });
      }
    } catch (err) {
      console.error('Error deleting event:', err);
      showToast('המחיקה נכשלה. נסו שוב.', { tone: 'error' });
    }
  };

  // החזרת אירוע שבוטל
  const handleRestoreCancelled = async (task) => {
    try {
      await setDoc(doc(familyRef, 'events', task.id), { ...task, status: 'active', show_cancelled: false, cancel_reason: null });
      showToast('האירוע שוחזר', { tone: 'success' });
    } catch (err) {
      console.error('Error restoring cancelled event:', err);
      showToast('השחזור נכשל. נסו שוב.', { tone: 'error' });
    }
  };

  // הסרת אירוע מבוטל מהתצוגה (נשאר כסימון מבוטל כדי ש"טען שגרה" לא ייצור אותו מחדש)
  const handleHideCancelled = async (task) => {
    try {
      await setDoc(doc(familyRef, 'events', task.id), { ...task, show_cancelled: false });
      showToast('הוסר מהתצוגה', {
        actionLabel: 'בטל',
        onAction: () => setDoc(doc(familyRef, 'events', task.id), { ...task, show_cancelled: true }),
      });
    } catch (err) {
      console.error('Error hiding cancelled event:', err);
      showToast('ההסרה נכשלה. נסו שוב.', { tone: 'error' });
    }
  };

  const handleAddMember = async (name) => {
    try {
      const id = `member_${Date.now()}`;
      await setDoc(doc(familyRef, 'members', id), { id, name });
    } catch (err) {
      console.error('Error adding member:', err);
      showToast('הוספת בן המשפחה נכשלה', { tone: 'error' });
    }
  };

  // עדכון פרטי בן משפחה (למשל תאריך לידה). שדה ריק מוסר מהמסמך, כי Firestore לא מקבל undefined
  const handleUpdateMember = async (id, fields) => {
    try {
      const clean = {};
      Object.entries(fields).forEach(([k, v]) => { clean[k] = v === '' ? deleteField() : v; });
      await updateDoc(doc(familyRef, 'members', id), clean);
    } catch (err) {
      console.error('Error updating member:', err);
      showToast('עדכון בן המשפחה נכשל', { tone: 'error' });
    }
  };

  const handleDeleteMember = async (id) => {
    try {
      const memberDoc = members.find((m) => m.id === id) || null;
      await deleteDoc(doc(familyRef, 'members', id));
      showToast('בן המשפחה הוסר', {
        actionLabel: 'בטל',
        onAction: () => memberDoc && restoreDocs({ memberDoc }),
      });
    } catch (err) {
      console.error('Error deleting member:', err);
      showToast('ההסרה נכשלה', { tone: 'error' });
    }
  };

  const allWeekDays = DAYS_OF_WEEK.map((day, index) => {
    const d = parseLocalDateStr(currentWeekStart);
    d.setDate(d.getDate() + index);
    const dateStr = formatLocalDateStr(d);
    const rawTasks = eventsOnDate(events, dateStr);
    return { ...day, dateStr, tasks: rawTasks };
  });

  const weekDays = allWeekDays.map((day) => ({
    ...day,
    tasks: day.tasks.filter(filterEventWithCancelled),
  }));

  const weekEndStr = allWeekDays[6]?.dateStr;

  // שבוע ריק שאפשר למלא מהשגרה: מציעים כפתור "טען שגרה" ישירות במסך
  const weekHasEvents = events.some(
    (e) => e.date >= currentWeekStart && e.date <= weekEndStr && e.status !== 'cancelled'
  );
  const routineEventsToLoad = !weekHasEvents && templates.length > 0 ? getMissingRoutineEvents().length : 0;
  const emptyWeekPrompt =
    routineEventsToLoad > 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-3.5 py-3 text-sm text-indigo-900">
        <span className="font-semibold">אין אירועים בשבוע הזה. אפשר לטעון את השגרה השבועית ({routineEventsToLoad} אירועים).</span>
        <button
          type="button"
          onClick={handlePopulateWeek}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
        >
          <CopyPlus className="h-3.5 w-3.5" />
          טען שגרה
        </button>
      </div>
    ) : null;
  const formatShort = (str) => (str ? str.split('-').slice(1).reverse().join('/') : '');
  const activeFiltersCount = (selectedMemberFilter !== 'all' ? 1 : 0) + (selectedCategoryFilter !== 'all' ? 1 : 0) + (searchText.trim() ? 1 : 0) + (searchCancelled ? 1 : 0);
  const isCurrentWeek = currentWeekStart === currentSystemWeekStart;

  const renderTodayButton = (disabled) => (
    <button
      type="button"
      onClick={handleJumpToToday}
      disabled={disabled}
      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl px-2 sm:px-2.5 text-xs font-bold transition-colors ${
        disabled
          ? 'cursor-default bg-slate-100 text-slate-400'
          : 'bg-blue-600 text-white shadow-xs hover:bg-blue-700 active:scale-95'
      }`}
    >
      <CalendarCheck className="hidden sm:block h-3.5 w-3.5" />
      היום
    </button>
  );

  const renderLoadRoutineButton = () => (
    <button
      type="button"
      onClick={handlePopulateWeek}
      title="טען את השגרה השבועית לשבוע הזה"
      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 active:scale-95"
    >
      <CopyPlus className="hidden sm:block h-3.5 w-3.5" />
      טען שגרה
    </button>
  );
  const isCurrentMonth = currentMonthStr === currentSystemMonthStr;

  // פס ניווט דביק אחד לתצוגות יום ושבוע: חיצי שבוע, טווח תאריכים, כפתור "היום" במקום קבוע, ופס ימים
  const renderScheduleNav = () => {
    const isWeekMode = viewMode === 'week';
    const todayDayIndex = parseLocalDateStr(todayStr).getDay();
    // "היום" כבוי כשכבר רואים את היום הנוכחי (ביום: היום נבחר, בשבוע: היום נראה במסך)
    const isViewingToday =
      isCurrentWeek && (isWeekMode ? visibleDates.includes(todayStr) : selectedDayIndex === todayDayIndex);

    const arrowClass =
      'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-95';

    return (
      <div
        style={{ top: `${headerHeight}px` }}
        className={`sticky z-20 bg-slate-50/95 pt-1.5 pb-1.5 backdrop-blur-md ${isWeekMode ? '' : 'mb-3'}`}
      >
        <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => changeWeek(-1)} title="שבוע קודם" aria-label="שבוע קודם" className={arrowClass}>
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="relative flex min-w-0 flex-1 items-center justify-center">
              <button
                type="button"
                onClick={openWeekCalendarPicker}
                title="לחץ לבחירת תאריך מלוח שנה"
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2 sm:px-3 py-1 text-[15px] sm:text-lg font-extrabold shadow-xs transition-colors ${
                  isCurrentWeek
                    ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                    : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                <CalendarIcon className={`hidden sm:block h-4 w-4 shrink-0 ${isCurrentWeek ? 'text-blue-100' : 'text-amber-600'}`} />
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
            </div>

            {renderTodayButton(isViewingToday)}
            {renderLoadRoutineButton()}

            <button type="button" onClick={() => changeWeek(1)} title="שבוע הבא" aria-label="שבוע הבא" className={arrowClass}>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {weekSequenceDays.map((day, i) => {
              const isToday = day.dateStr === todayStr;
              const isSelected = !isWeekMode && i === selectedDayIndex;
              const isVisible = isWeekMode && visibleDates.includes(day.dateStr);
              return (
                <button
                  key={day.dateStr}
                  type="button"
                  onClick={() => (isWeekMode ? scrollWeekToDate(day.dateStr) : setSelectedDayIndex(i))}
                  className={`flex flex-col items-center rounded-xl py-1 transition-colors ${
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : isVisible
                        ? 'bg-blue-100 text-blue-800'
                        : 'text-slate-600 hover:bg-slate-100'
                  } ${isToday && !isSelected ? 'ring-1 ring-blue-300' : ''}`}
                >
                  <span className="text-[11px] font-semibold leading-tight">
                    {SHORT_DAY_HEADERS[i].replace('יום ', '')}
                  </span>
                  <span className={`text-sm font-extrabold leading-tight ${isToday && !isSelected ? 'text-blue-600' : ''}`}>
                    {Number(day.dateStr.slice(8))}
                  </span>
                  <span
                    className={`mt-0.5 h-1 w-1 rounded-full ${
                      day.tasks.some((t) => t.status !== 'cancelled') ? (isSelected ? 'bg-white' : 'bg-blue-400') : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderMonthNavigationBar = () => {
    const arrowClass =
      'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-95';
    return (
      <div style={{ top: `${headerHeight}px` }} className="sticky z-20 bg-slate-50/95 pt-1.5 pb-1.5 backdrop-blur-md">
        <div className="flex items-center gap-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
          <button type="button" onClick={() => changeMonth(-1)} title="חודש קודם" aria-label="חודש קודם" className={arrowClass}>
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-center">
            <span className="truncate text-sm font-extrabold text-slate-900">{monthGridData.title}</span>
          </div>

          {renderTodayButton(isCurrentMonth)}

          <button type="button" onClick={() => changeMonth(1)} title="חודש הבא" aria-label="חודש הבא" className={arrowClass}>
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 pb-20">
      {!isOnline && <OfflineBanner />}
      {signOutDialog}
      <header
        ref={headerRef}
        className="sticky top-0 z-30 w-full border-b border-slate-200 bg-white/95 shadow-2xs backdrop-blur-md"
      >
        <div className="mx-auto max-w-7xl px-3 pt-2.5 pb-2 sm:px-6 sm:pt-3.5 sm:pb-2.5">

          {/* שורה 1: כותרת המערכת המשפחתית מעוצבת */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/logo1.png"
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
                onClick={() => setIsSettingsOpen(true)}
                title="הגדרות"
                aria-label="הגדרות"
                className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-600 shadow-2xs hover:bg-slate-50 hover:text-blue-700"
              >
                <Settings className="h-4 w-4" />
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
            <div className={`grid ${showTripsTab ? 'grid-cols-5' : 'grid-cols-4'} gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1`}>
              <button
                type="button"
                onClick={() => setActiveTab('schedule')}
                className={`${tabBase} ${
                  activeTab === 'schedule'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarIcon className={tabIcon} />
                <span>לו״ז</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('todos')}
                className={`${tabBase} ${
                  activeTab === 'todos'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CheckSquare className={tabIcon} />
                <span>משימות</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('shopping')}
                className={`${tabBase} ${
                  activeTab === 'shopping'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShoppingCart className={tabIcon} />
                <span>קניות ומלאי</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('assets')}
                className={`${tabBase} ${
                  activeTab === 'assets'
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Shield className={tabIcon} />
                <span>פיננסי</span>
              </button>
              {showTripsTab && (
                <button
                  type="button"
                  onClick={() => setActiveTab('trips')}
                  className={`${tabBase} ${
                    activeTab === 'trips'
                      ? 'bg-white text-sky-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Plane className={tabIcon} />
                  <span>טיולים</span>
                </button>
              )}
            </div>
          </nav>

          {activeTab === 'schedule' && (
            <div className="mt-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-1.5 min-w-0">

                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {familySettings.showTimetableButton !== false && (
                <button
                  type="button"
                  onClick={() => setIsTimetableOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-teal-800 shadow-2xs hover:bg-teal-100 shrink-0"
                >
                  <GraduationCap className="h-3.5 w-3.5 text-teal-700" />
                  <span>מערכת שעות</span>
                </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsUpcomingOpen(true)}
                  title="אירועים קרובים"
                  aria-label="אירועים קרובים"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-violet-800 shadow-2xs hover:bg-violet-100 shrink-0"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-violet-700" />
                  <span className="hidden sm:inline">אירועים קרובים</span>
                </button>
                </div>

                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDayReturnView(null);
                        setViewMode('day');
                      }}
                      className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold ${viewMode === 'day' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      יום
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentWeekStart(getSundayOfWeek(new Date()));
                        setDayReturnView(null);
                        setViewMode('week');
                      }}
                      className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold ${viewMode === 'week' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      שבוע
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDayReturnView(null);
                        setViewMode('month');
                      }}
                      className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold ${viewMode === 'month' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      חודש
                    </button>
                  </div>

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
                  <div className="flex w-full items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        placeholder="חיפוש אירוע חד פעמי"
                        aria-label="חיפוש אירוע חד פעמי"
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 ps-8 pe-2.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <select
                        value={selectedCategoryFilter}
                        onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                        aria-label="קטגוריה"
                        title="קטגוריה"
                        className="w-[5.5rem] shrink-0 truncate rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="all">קטגוריה</option>
                        {EVENT_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>{cat.name}</option>
                        ))}
                    </select>
                  </div>

                  <div className="flex w-full items-center gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={searchCancelled}
                        onChange={(e) => {
                          setSearchCancelled(e.target.checked);
                          if (!e.target.checked) setCancelReasonFilter('all');
                        }}
                        className="h-3.5 w-3.5 cursor-pointer rounded text-blue-600"
                      />
                      חפש אירועים שבוטלו
                    </label>
                    <select
                      value={cancelReasonFilter}
                      onChange={(e) => setCancelReasonFilter(e.target.value)}
                      disabled={!searchCancelled}
                      aria-label="סיבת ביטול"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="all">סיבת ביטול: הכל</option>
                      {CANCEL_REASONS.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                    <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                      <span className="text-xs font-medium text-slate-500">משתתף:</span>
                      <button
                        type="button"
                        onClick={() => setSelectedMemberFilter('all')}
                        className={`rounded-lg px-2 py-1 text-xs font-semibold ${selectedMemberFilter === 'all' ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
                      >
                        כולם
                      </button>
                      {members.map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => setSelectedMemberFilter(member.name)}
                          className={`rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap ${selectedMemberFilter === member.name ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
                        >
                          <span className={`ms-1 inline-block h-2 w-2 rounded-full align-middle ${getPersonColor(member.name, members).dot}`} />
                          {member.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                    {activeFiltersCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMemberFilter('all');
                          setSelectedCategoryFilter('all');
                          setSearchText('');
                          setCancelReasonFilter('all');
                          setSearchCancelled(false);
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

      <main className="mx-auto max-w-7xl px-2 pt-2.5 sm:px-6 sm:pt-4 min-w-0">
        {activeTab === 'schedule' ? (
          isLoading ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">טוען נתונים מהענן...</div>
          ) : searchText.trim() || searchCancelled ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-500">
                <span>
                  {searchResults.length === 0
                    ? 'לא נמצאו אירועים'
                    : `נמצאו ${searchResults.length} אירועים${searchCancelled ? ' שבוטלו' : ' חד-פעמיים'} (כולל עבר)${searchResults.length > 200 ? ', מוצגים 200 האחרונים' : ''}`}
                </span>
                <button type="button" onClick={() => { setSearchText(''); setCancelReasonFilter('all'); setSearchCancelled(false); }} className="font-semibold text-blue-600 hover:underline">
                  חזרה ללו"ז
                </button>
              </div>
              {searchResults.slice(0, 200).map((ev) => {
                const people = getItemAssignees(ev);
                const isCancelled = ev.status === 'cancelled';
                const reasonName = CANCEL_REASONS.find((r) => r.id === ev.cancel_reason)?.name;
                return (
                  <div
                    key={ev.id}
                    role={isCancelled ? undefined : 'button'}
                    tabIndex={isCancelled ? undefined : 0}
                    onClick={isCancelled ? undefined : () => handleOpenEditModal(ev)}
                    onKeyDown={isCancelled ? undefined : (e) => { if (e.key === 'Enter') handleOpenEditModal(ev); }}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-start shadow-2xs ${
                      isCancelled ? 'border-rose-200 bg-rose-50/70' : 'cursor-pointer border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="w-[4.25rem] shrink-0 text-xs font-bold text-slate-700">
                      <div>{ev.date.split('-').reverse().join('/')}</div>
                      {isMultiDay(ev) && <div className="font-medium text-violet-700">עד {ev.end_date.split('-').reverse().slice(0, 2).join('/')}</div>}
                      {ev.time && <div className="font-medium text-slate-500">{ev.time}</div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`truncate text-sm font-bold ${
                          isCancelled ? 'line-through text-rose-900' : ev.is_completed ? 'line-through text-slate-500' : 'text-violet-700'
                        }`}
                      >
                        {ev.title}
                      </div>
                      {(people.length > 0 || ev.location) && (
                        <div className="truncate text-[11px] text-slate-500">
                          {[people.join(', '), ev.location].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    {isCancelled && (
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {reasonName && (
                          <span className="rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">{reasonName}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRestoreCancelled(ev)}
                          className="rounded-lg border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                        >
                          שחזר
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : viewMode === 'week' ? (
            <div className="space-y-3.5">
              {renderScheduleNav()}

              {emptyWeekPrompt}

              {/* השבוע הנוכחי ברצף ימים (א'-ש'), מתחיל מהיום הנוכחי */}
              <div
                ref={weekScrollRef}
                onScroll={updateVisibleDates}
                className="flex gap-3 overflow-x-auto pb-2 scroll-smooth"
              >
                {weekSequenceDays.map((day) => (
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
                      onDuplicateTask={handleOpenDuplicateModal}
                      onToggleComplete={handleToggleCompleteTask}
                      onRestoreCancelled={handleRestoreCancelled}
                      onHideCancelled={handleHideCancelled}
                      showStatusLabels={settings.showStatusLabels}
                      highlightMember={selectedMemberFilter}
                      showAssignees={settings.showWeekAssignees}
                      showTimes={settings.showWeekTimes}
                      collapseCancelled={settings.collapseCancelled}
                      isToday={day.dateStr === todayStr}
                      repeatHeaderAtBottom
                      holidays={holidaysFor(day.dateStr)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : viewMode === 'month' ? (
            <div className="space-y-2">
              {renderMonthNavigationBar()}

              <div className="rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
                <div className="grid grid-cols-7 border-b border-slate-200 bg-white">
                  {SHORT_DAY_HEADERS.map((label, idx) => (
                    <div
                      key={idx}
                      className="py-1.5 text-center text-[10px] sm:text-xs font-bold text-slate-600"
                    >
                      {label}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 divide-x divide-x-reverse divide-slate-200/80">
                  {monthGridData.cells.map((cell) => {
                    // חגים סופרים במכסת 4 השורות של התא
                    const cellHolidays = holidaysFor(cell.dateStr).slice(0, 2);
                    const slots = 4 - cellHolidays.length;
                    const hasOverflow = cell.tasks.length > slots;
                    const visibleTasks = hasOverflow ? cell.tasks.slice(0, slots - 1) : cell.tasks.slice(0, slots);

                    return (
                      <div
                        key={cell.dateStr}
                        onClick={() => handleOpenDayFromDate(cell.dateStr)}
                        className={`h-[calc((100vh-225px)/6)] min-h-[76px] sm:min-h-[98px] p-0.5 sm:p-1 cursor-pointer transition-colors border-b border-slate-200/80 flex flex-col gap-0.5 min-w-0 overflow-hidden ${
                          cell.isCurrentMonth
                            ? 'bg-white hover:bg-slate-50'
                            : 'bg-slate-50/50 text-slate-400 hover:bg-slate-100/60'
                        }`}
                      >
                        <div className="flex items-center justify-start px-0.5">
                          <span
                            className={`inline-flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full text-[10px] sm:text-[11px] font-bold ${
                              cell.isToday
                                ? 'bg-blue-600 text-white'
                                : cell.isCurrentMonth
                                ? 'text-slate-800'
                                : 'text-slate-400'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                        </div>

                        <div className="space-y-0.5 w-full min-w-0">
                          {cellHolidays.map((h) => (
                            <div
                              key={h.title}
                              className="w-full truncate rounded-[3px] border border-amber-200 bg-amber-50 px-1 py-[1px] text-[9px] sm:text-[10px] leading-tight font-bold text-amber-800"
                            >
                              {h.title}
                            </div>
                          ))}
                          {visibleTasks.map((ev) => (
                            <div
                              key={ev.id}
                              className={`w-full truncate rounded-[3px] px-1 py-[1px] text-[9px] sm:text-[10px] leading-tight font-semibold ${
                                ev._span ? 'bg-violet-200 text-violet-950' : 'bg-blue-100/90 text-blue-950'
                              }`}
                            >
                              {ev._span ? `${ev._span.index}/${ev._span.count} ` : ''}{ev.title}
                            </div>
                          ))}
                          {hasOverflow && (
                            <div className="w-full truncate rounded-[3px] bg-slate-100 px-1 py-[1px] text-center text-[9px] sm:text-[10px] leading-tight font-extrabold text-slate-600">
                              •••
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
            <div className="max-w-xl mx-auto select-none sm:select-auto">
              {renderScheduleNav()}

              {emptyWeekPrompt && <div className="mb-3">{emptyWeekPrompt}</div>}

              <div
                ref={dayScrollRef}
                onScroll={handleDayScroll}
                className="flex items-start gap-3 overflow-x-auto pb-2 snap-x snap-mandatory"
              >
                {weekDays.map((day, i) => (
                  <div
                    key={day.dateStr}
                    ref={(el) => {
                      dayPageRefs.current[i] = el;
                    }}
                    className="w-full shrink-0 snap-center snap-always"
                  >
                    <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
                      <h2 className="text-xl font-extrabold text-slate-900">יום {day.name}</h2>
                      <span className="text-base font-semibold text-slate-500">{formatShort(day.dateStr)}</span>
                      {day.dateStr === todayStr && (
                        <span className="self-center rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-bold text-white">היום</span>
                      )}
                    </div>

                    <HolidayBanner holidays={holidaysFor(day.dateStr)} className="mb-2 rounded-xl border" />

                    {day.dateStr === todayStr && <NowNextStrip tasks={day.tasks} />}

                    <DayColumn
                      dayName={day.name}
                      dateStr={day.dateStr}
                      tasks={day.tasks}
                      members={members}
                      onAddTask={() => handleOpenAddModal(day.id, day.dateStr)}
                      onEditTask={handleOpenEditModal}
                      onDuplicateTask={handleOpenDuplicateModal}
                      onToggleComplete={handleToggleCompleteTask}
                      onRestoreCancelled={handleRestoreCancelled}
                      onHideCancelled={handleHideCancelled}
                      hideHeader={true}
                      collapseCancelled={settings.collapseCancelled}
                      showStatusLabels={settings.showStatusLabels}
                      highlightMember={selectedMemberFilter}
                      isToday={day.dateStr === todayStr}
                    />
                  </div>
                ))}
              </div>
            </div>
          )
        ) : activeTab === 'todos' ? (
          <Suspense fallback={<div className="flex h-48 items-center justify-center text-sm text-slate-500">טוען...</div>}>
            <TaskTrackerTab members={members} familyRef={familyRef} />
          </Suspense>
        ) : activeTab === 'shopping' ? (
          <Suspense fallback={<div className="flex h-48 items-center justify-center text-sm text-slate-500">טוען...</div>}>
            <ShoppingAndPantryTab familyRef={familyRef} />
          </Suspense>
        ) : activeTab === 'trips' && showTripsTab ? (
          <Suspense fallback={<div className="flex h-48 items-center justify-center text-sm text-slate-500">טוען...</div>}>
            <TripsTab members={members} familyRef={familyRef} userUid={user?.uid} />
          </Suspense>
        ) : (
          <Suspense fallback={<div className="flex h-48 items-center justify-center text-sm text-slate-500">טוען...</div>}>
            <PersonalAssetsTab members={members} familyRef={familyRef} />
          </Suspense>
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

      <UpcomingEventsModal
        isOpen={isUpcomingOpen && activeTab === 'schedule'}
        onClose={() => setIsUpcomingOpen(false)}
        events={upcomingEvents}
        onOpenEvent={handleOpenEditModal}
        isFiltered={selectedMemberFilter !== 'all' || selectedCategoryFilter !== 'all'}
      />

      {isModalOpen && editingTask && (
        <TaskModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveTask}
          onDelete={handleDeleteTask}
          initialTask={editingTask}
          members={members}
          events={events}
          mode={modalMode}
          showSchoolSchedule={familySettings.showSchoolSchedulePanel === true}
        />
      )}

      <MembersSettingsModal
        isOpen={isMembersModalOpen}
        onClose={() => setIsMembersModalOpen(false)}
        members={members}
        onAddMember={handleAddMember}
        onDeleteMember={handleDeleteMember}
        onUpdateMember={handleUpdateMember}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onChange={handleSettingsChange}
        members={members}
        familyRef={familyRef}
        holidayCatalog={holidayCatalog}
        familySettings={familySettings}
        onFamilySettingChange={(patch) => {
          if (patch.showTripsTab === false && activeTab === 'trips') setActiveTab('schedule');
          return setDoc(doc(familyRef, 'settings', 'general'), patch, { merge: true }).catch(() =>
            showToast('שמירת ההגדרה נכשלה', { tone: 'error' })
          );
        }}
        onLeaveFamily={handleLeaveFamily}
        onOpenMembers={() => { setIsSettingsOpen(false); setIsMembersModalOpen(true); }}
      />

      <Toast toast={toast} onClose={dismissToast} />

      {isTimetableOpen && (
        <Suspense fallback={null}>
          <TimetableModal
            isOpen={isTimetableOpen}
            onClose={() => setIsTimetableOpen(false)}
            members={members}
            familyRef={familyRef}
            initialWeekStart={currentWeekStart}
            showToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );
}