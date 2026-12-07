import { FAMILY_ASSIGNEE, getItemAssignees } from './assignees';
import { getStages, stageAssignees } from './stages';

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

// מערכת שעות לא נבדקת, אלא אם יש בה שלבים (הסעה/איסוף וכד'), שהם התחייבות אמיתית של אדם בשעה מסוימת
const isCheckable = (task) =>
  task.status !== 'cancelled' && (task.category !== 'school_schedule' || getStages(task).length > 0);

// שני טווחי זמן חופפים אם ההתחלה של כל אחד לפני הסיום של השני (אירועים צמודים לא נחשבים חופפים)
const rangesOverlap = (a, b) => a.start < b.end && b.start < a.end;

// פריטים לבדיקת חפיפה: אירוע עם שלבים נבדק שלב-שלב (לכל שלב המשתתפים והשעות שלו), אחרת האירוע כולו
const toItems = (entity) => {
  const stages = getStages(entity);
  if (stages.length > 0) {
    return stages.map((stage) => ({
      title: stage.label ? `${entity.title} (${stage.label})` : entity.title,
      time: stage.time,
      end_time: stage.end_time,
      people: namedPeople(stageAssignees(stage)),
    }));
  }
  return [
    {
      title: entity.title,
      time: entity.time,
      end_time: entity.end_time,
      people: namedPeople(entity.people || getItemAssignees(entity)),
    },
  ];
};

/**
 * מוצאת חפיפות בלו"ז של יום אחד: שני אירועים חופפים בזמן שמשויכים לאותו בן משפחה.
 * אירועים משויכים ל"משפחה" (כולם), מבוטלים ומערכת שעות לא נבדקים, כדי לא ליצור רעש.
 * באירוע עם שלבים כל שלב נבדק בנפרד, ושלבים של אותו אירוע לא נחשבים חופפים זה לזה.
 * מחזירה Map: מזהה אירוע -> רשימת האירועים שהוא מתנגש איתם ([{ title, time, end_time, people }]).
 */
export const findConflicts = (tasks = []) => {
  const items = tasks
    .filter(isCheckable)
    .flatMap((task) =>
      toItems(task).map((item) => {
        const range = buildInterval(item.time, item.end_time);
        return range && item.people.length > 0 ? { task, ...item, ...range } : null;
      })
    )
    .filter(Boolean);

  const result = new Map();
  const addConflict = (item, other, people) => {
    const list = result.get(item.task.id) || [];
    list.push({ title: other.title, time: other.time, end_time: other.end_time, people });
    result.set(item.task.id, list);
  };

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a.task.id === b.task.id) continue;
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
 * candidate: { id, date, time, end_time, category, people: string[], stages?: [] }
 * מחזירה רשימת אירועים חופפים עם בן/בני המשפחה המשותפים: [{ title, time, end_time, people }]
 */
export const findConflictsForCandidate = (candidate, events = []) => {
  if (!candidate?.date || !isCheckable(candidate)) return [];

  const mine = toItems(candidate)
    .map((item) => {
      const range = buildInterval(item.time, item.end_time);
      return range && item.people.length > 0 ? { ...item, ...range } : null;
    })
    .filter(Boolean);
  if (mine.length === 0) return [];

  const found = [];
  events
    .filter((e) => e.id !== candidate.id && e.date === candidate.date && isCheckable(e))
    .forEach((e) => {
      toItems(e).forEach((other) => {
        const otherRange = buildInterval(other.time, other.end_time);
        if (!otherRange) return;
        const shared = new Set();
        mine.forEach((m) => {
          if (rangesOverlap(m, otherRange)) m.people.filter((n) => other.people.includes(n)).forEach((n) => shared.add(n));
        });
        if (shared.size > 0) {
          found.push({ title: other.title, time: other.time, end_time: other.end_time, people: [...shared] });
        }
      });
    });

  return found.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
};
