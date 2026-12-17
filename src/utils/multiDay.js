import { parseLocalDateStr } from './dates';

// אירוע מתמשך: מסמך אחד עם date (התחלה), time (שעת התחלה), end_date ו-end_time (שעת סיום בתאריך הסיום).
// הוא מוצג בכל יום בין ההתחלה לסיום כ"יום X מתוך Y"

const daysBetween = (fromStr, toStr) =>
  Math.round((parseLocalDateStr(toStr) - parseLocalDateStr(fromStr)) / 86400000);

// האם האירוע נמשך יותר מיום אחד (תאריך הסיום אחרי ההתחלה)
export const isMultiDay = (e) => Boolean(e && e.multi_day && e.date && e.end_date && e.end_date > e.date);

// כל האירועים שמוצגים בתאריך: שהתחילו בו, או אירועים מתמשכים שהתאריך בתוך טווח הימים שלהם.
// העותק המוצג של אירוע מתמשך הוא מסמן יום (_span) בלי שעות רגילות, כדי שלא ייחשב בחפיפות, ב"הבא" וב"הסתיים".
// date נשאר תאריך ההתחלה האמיתי; לעריכה פותחים את המסמך המקורי לפי id
export const eventsOnDate = (events, dateStr) => {
  const result = [];
  events.forEach((e) => {
    if (isMultiDay(e)) {
      if (dateStr < e.date || dateStr > e.end_date) return;
      result.push({
        ...e,
        time: '',
        end_time: '',
        _span: {
          index: daysBetween(e.date, dateStr) + 1,
          count: daysBetween(e.date, e.end_date) + 1,
          isFirst: dateStr === e.date,
          isLast: dateStr === e.end_date,
          startTime: e.time || '',
          endTime: e.end_time || '',
        },
      });
    } else if (e.date === dateStr) {
      result.push(e);
    }
  });
  return result;
};

// מיון ליום: אירועים מתמשכים בראש, ואז לפי שעה (בלי שעה בסוף)
export const compareDayTasks = (a, b) => {
  if (Boolean(a._span) !== Boolean(b._span)) return a._span ? -1 : 1;
  if (!a.time && !b.time) return 0;
  if (!a.time) return 1;
  if (!b.time) return -1;
  return a.time.localeCompare(b.time);
};

// טקסט השעה של יום באירוע מתמשך: התחלה ביום הראשון, סיום ביום האחרון
export const spanTimeText = (span) => {
  const parts = [];
  if (span.isFirst && span.startTime) parts.push(`מתחיל ב-${span.startTime}`);
  if (span.isLast && span.endTime) parts.push(`מסתיים ב-${span.endTime}`);
  return parts.join(' · ');
};
