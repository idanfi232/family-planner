import React, { useState, useEffect } from 'react';
import { Clock, PlayCircle, ArrowLeftCircle } from 'lucide-react';
import { getStages, stageAssignees } from '../utils/stages';

const toMinutes = (timeStr) => {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

const getNowMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

const formatCountdown = (diff) => {
  if (diff < 60) return `בעוד ${diff} דק׳`;
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  const hoursText = hours === 1 ? 'שעה' : `${hours} שעות`;
  return mins ? `בעוד ${hoursText} ו-${mins} דק׳` : `בעוד ${hoursText}`;
};

/**
 * פס "עכשיו / הבא" ליום הנוכחי: מציג את האירוע שמתקיים כרגע ואת האירוע הקרוב הבא.
 * מקבל את אירועי היום (אחרי סינון) ומתעדכן פעם בחצי דקה.
 */
export default function NowNextStrip({ tasks = [] }) {
  const [nowMinutes, setNowMinutes] = useState(getNowMinutes);

  useEffect(() => {
    const interval = setInterval(() => setNowMinutes(getNowMinutes()), 30000);
    return () => clearInterval(interval);
  }, []);

  // אירוע עם שלבים נספר שלב-שלב (למשל "בית ספר (איסוף) · מרי"), אחרת האירוע כולו
  const timed = tasks
    .filter(
      (t) =>
        !t.is_completed &&
        t.status !== 'cancelled' &&
        (t.category !== 'school_schedule' || getStages(t).length > 0)
    )
    .flatMap((t) => {
      const stages = getStages(t).filter((s) => toMinutes(s.time) !== null);
      const sources =
        stages.length > 0
          ? stages.map((s) => ({
              title: s.label ? `${t.title} (${s.label})` : t.title,
              time: s.time,
              end_time: s.end_time,
              people: stageAssignees(s).join(', '),
            }))
          : [{ title: t.title, time: t.time, end_time: t.end_time, people: t.assignee || '' }];
      return sources
        .filter((src) => toMinutes(src.time) !== null)
        .map((src) => {
          const start = toMinutes(src.time);
          const end = toMinutes(src.end_time);
          return { task: src, start, end: end !== null && end > start ? end : null };
        });
    });

  const active = timed.filter((i) => i.end !== null && i.start <= nowMinutes && nowMinutes < i.end);
  const next = timed.filter((i) => i.start > nowMinutes).sort((a, b) => a.start - b.start)[0];

  if (active.length === 0 && !next) return null;

  return (
    <div className="mb-3 space-y-1.5 rounded-2xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-sm text-blue-950">
      {active.length > 0 && (
        <div className="flex items-start gap-2">
          <PlayCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div className="min-w-0">
            <span className="font-bold">עכשיו: </span>
            {active.map((i) => i.task.title).join(', ')}
            <span className="text-blue-800/80"> · עד {active.map((i) => i.task.end_time).sort().pop()}</span>
          </div>
        </div>
      )}

      {next && (
        <div className="flex items-start gap-2">
          <ArrowLeftCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
          <div className="min-w-0">
            <span className="font-bold">הבא: </span>
            {next.task.title}
            {next.task.people && <span className="text-blue-800/80"> ({next.task.people})</span>}
            <span className="ms-1.5 inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-xs font-semibold text-blue-800">
              <Clock className="h-3 w-3" />
              {next.task.time} · {formatCountdown(next.start - nowMinutes)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
