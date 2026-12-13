// הגדרות אישיות של המכשיר (נשמרות ב-localStorage, לא ב-Firestore)
import { FAMILY_ASSIGNEE } from './assignees';

const STORAGE_KEY = 'family-planner-settings';

export const DEFAULT_SETTINGS = {
  defaultTab: 'schedule', // 'schedule' | 'todos' | 'shopping' | 'assets'
  defaultView: 'week', // 'day' | 'week' | 'month'
  defaultMember: 'all', // 'all' | שם משתתף
  showWeekAssignees: true,
  showWeekTimes: true,
  showStatusLabels: true,
  showHolidays: true, // חגי ישראל בלו"ז (מ-Hebcal, בלי לשמור ב-Firestore)
  showCholHamoed: true,
  showHolidayEves: true,
  holidayGroups: null, // null = ברירת המחדל; אחרת מערך של קבוצות חג שנבחרו להצגה
  collapseCancelled: true, // אירוע שבוטל מוצג מכווץ (שם + אייקון ביטול) עד שלוחצים עליו
};

const VALID_TABS = ['schedule', 'todos', 'shopping', 'assets'];
const VALID_VIEWS = ['day', 'week', 'month'];

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    if (!VALID_TABS.includes(merged.defaultTab)) merged.defaultTab = DEFAULT_SETTINGS.defaultTab;
    if (!VALID_VIEWS.includes(merged.defaultView)) merged.defaultView = DEFAULT_SETTINGS.defaultView;
    if (!Array.isArray(merged.holidayGroups)) merged.holidayGroups = null;
    if (typeof merged.defaultMember !== 'string' || merged.defaultMember === FAMILY_ASSIGNEE) merged.defaultMember = 'all';
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // אחסון חסום (חלון פרטי וכד'): ההגדרות יחולו רק עד הרענון
  }
}
