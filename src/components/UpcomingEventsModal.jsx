import React from 'react';
import { CalendarClock, X } from 'lucide-react';
import { useBackHandler } from '../utils/backStack';
import { parseLocalDateStr } from '../utils/dates';
import { getItemAssignees } from '../utils/assignees';
import { isMultiDay } from '../utils/multiDay';
import { DAYS_OF_WEEK } from '../types/models';

const formatDate = (dateStr) => dateStr.split('-').reverse().join('/');

// אירועים חד-פעמיים מהשבוע הבא והלאה, לפי סדר התאריכים
export default function UpcomingEventsModal({ isOpen, onClose, events, onOpenEvent, isFiltered }) {
  useBackHandler(isOpen, onClose);
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[45] flex items-center justify-center bg-slate-900/40 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="אירועים קרובים"
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <CalendarClock className="h-4 w-4 text-violet-600" />
              אירועים קרובים
            </h2>
            <p className="text-[11px] text-slate-500">
              אירועים חד-פעמיים מהשבוע הבא ({events.length}){isFiltered ? ' · לפי הסינון הפעיל' : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="סגור" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 overflow-y-auto p-3">
          {events.length === 0 && <div className="py-8 text-center text-xs text-slate-400">אין אירועים חד-פעמיים מהשבוע הבא</div>}
          {events.map((ev) => {
            const people = getItemAssignees(ev);
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => onOpenEvent(ev)}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-start shadow-2xs hover:bg-slate-50"
              >
                <div className="w-[4.25rem] shrink-0 text-xs font-bold text-slate-700">
                  <div>{formatDate(ev.date)}</div>
                  <div className="font-medium text-slate-500">יום {DAYS_OF_WEEK[parseLocalDateStr(ev.date).getDay()].name}</div>
                  {isMultiDay(ev) && <div className="font-medium text-violet-700">עד {formatDate(ev.end_date).slice(0, 5)}</div>}
                  {ev.time && <div className="font-medium text-slate-500">{ev.time}</div>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-sm font-bold ${ev.is_completed ? 'text-slate-500 line-through' : 'text-violet-700'}`}>
                    {ev.title}
                  </div>
                  {(people.length > 0 || ev.location) && (
                    <div className="truncate text-[11px] text-slate-500">{[people.join(', '), ev.location].filter(Boolean).join(' · ')}</div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
