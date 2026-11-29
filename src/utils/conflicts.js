import { FAMILY_ASSIGNEE, getItemAssignees } from './assignees';

const toMinutes = (timeStr) => {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

// אירוע בלי שעת סיום (או עם סיום לפני ההתחלה) נחשב כדקה אחת, כך ששני אירועים באותה שעה נחשבים חופפים
const buildInterval = (time, endTime) => {
  const start = toMinutes(time);
  if (start === null) return null;
  const rawEnd = toMinutes(endTime);
  return { start, end: rawEnd !== null && rawEnd > start ? rawEnd : start + 1 };
};

const namedPeople = (assignees) => assignees.filter((name) => name !== FAMILY_ASSIGNEE);

const isCheckable = (task) => task.status !== 'cancelled' && task.category !== 'school_schedule';

// שני טווחי זמן חופפים אם ההתחלה של כל אחד לפני הסיום של השני (אירועים צמודים לא נחשבים חופפים)
const rangesOverlap = (a, b) => a.start < b.end && b.start < a.end;

/**
 * מוצאת חפיפות בלו"ז של יום אחד: שני אירועים חופפים בזמן שמשויכים לאותו בן משפחה.
 * אירועים משויכים ל"משפחה" (כולם), מבוטלים ומערכת שעות לא נבדקים, כדי לא ליצור רעש.
 * מחזירה Map: מזהה אירוע -> רשימת האירועים שהוא מתנגש איתם ([{ title, time, end_time, people }]).
 */
export const findConflicts = (tasks = []) => {
  const items = tasks
    .filter(isCheckable)
    .map((task) => {
      const range = buildInterval(task.time, task.end_time);
      const people = namedPeople(getItemAssignees(task));
      return range && people.length > 0 ? { task, ...range, people } : null;
    })
    .filter(Boolean);

  const result = new Map();
  const addConflict = (item, other, people) => {
    const list = result.get(item.task.id) || [];
    list.push({ title: other.task.title, time: other.task.time, end_time: other.task.end_time, people });
    result.set(item.task.id, list);
  };

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (!rangesOverlap(a, b)) continue;
      const shared = a.people.filter((name) => b.people.includes(name));
      if (shared.length === 0) continue;
      addConflict(a, b, shared);
      addConflict(b, a, shared);
    }
  }

  return result;
};

/**
 * בודקת אירוע שעוד לא נשמר (או שנערך) מול כל האירועים הקיימים באותו תאריך.
 * candidate: { id, date, time, end_time, category, people: string[] }
 * מחזירה רשימת אירועים חופפים עם בן/בני המשפחה המשותפים: [{ title, time, end_time, people }]
 */
export const findConflictsForCandidate = (candidate, events = []) => {
  if (!candidate?.date || !isCheckable(candidate)) return [];

  const range = buildInterval(candidate.time, candidate.end_time);
  const people = namedPeople(candidate.people || []);
  if (!range || people.length === 0) return [];

  return events
    .filter((e) => e.id !== candidate.id && e.date === candidate.date && isCheckable(e))
    .map((e) => {
      const otherRange = buildInterval(e.time, e.end_time);
      if (!otherRange || !rangesOverlap(range, otherRange)) return null;
      const shared = namedPeople(getItemAssignees(e)).filter((name) => people.includes(name));
      if (shared.length === 0) return null;
      return { title: e.title, time: e.time, end_time: e.end_time, people: shared };
    })
    .filter(Boolean)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
};
