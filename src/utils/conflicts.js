import { FAMILY_ASSIGNEE, getItemAssignees } from './assignees';

const toMinutes = (timeStr) => {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

/**
 * מוצאת חפיפות בלו"ז של יום אחד: שני אירועים חופפים בזמן שמשויכים לאותו בן משפחה.
 * - אירוע בלי שעת סיום נחשב כדקה אחת, כך ששני אירועים באותה שעה נחשבים חופפים.
 * - אירועים משויכים ל"משפחה" (כולם) ומערכת שעות לא נבדקים, כדי לא ליצור רעש.
 * מחזירה Map: מזהה אירוע -> רשימת האירועים שהוא מתנגש איתם ([{ title, time, people }]).
 */
export const findConflicts = (tasks = []) => {
  const items = tasks
    .filter((t) => t.status !== 'cancelled' && t.category !== 'school_schedule')
    .map((t) => {
      const start = toMinutes(t.time);
      if (start === null) return null;
      const rawEnd = toMinutes(t.end_time);
      const end = rawEnd !== null && rawEnd > start ? rawEnd : start + 1;
      const people = getItemAssignees(t).filter((name) => name !== FAMILY_ASSIGNEE);
      return { task: t, start, end, people };
    })
    .filter((item) => item && item.people.length > 0);

  const result = new Map();
  const addConflict = (item, other, people) => {
    const list = result.get(item.task.id) || [];
    list.push({ title: other.task.title, time: other.task.time, people });
    result.set(item.task.id, list);
  };

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (!(a.start < b.end && b.start < a.end)) continue;
      const shared = a.people.filter((name) => b.people.includes(name));
      if (shared.length === 0) continue;
      addConflict(a, b, shared);
      addConflict(b, a, shared);
    }
  }

  return result;
};
