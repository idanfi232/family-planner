import React from 'react';

// שלדי טעינה: מראים את צורת המסך עד שהנתונים מגיעים
export function ScheduleSkeleton() {
  return (
    <div className="space-y-3.5 animate-pulse" aria-hidden="true">
      <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
        <div className="mb-2 flex items-center gap-2">
          <div className="h-8 w-8 rounded-xl bg-slate-200" />
          <div className="h-8 flex-1 rounded-xl bg-slate-200" />
          <div className="h-8 w-14 rounded-xl bg-slate-200" />
          <div className="h-8 w-8 rounded-xl bg-slate-200" />
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-10 rounded-xl bg-slate-100" />
          ))}
        </div>
      </div>
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="h-5 w-32 rounded bg-slate-200" />
          <div className="h-12 rounded-lg bg-slate-100" />
          <div className="h-12 rounded-lg bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function TabSkeleton() {
  return (
    <div className="space-y-2 animate-pulse" aria-hidden="true">
      <div className="h-16 rounded-2xl bg-slate-200/70" />
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-11 rounded-xl border border-slate-200 bg-white" />
      ))}
    </div>
  );
}
