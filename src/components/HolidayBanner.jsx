import React from 'react';
import { Sparkles } from 'lucide-react';

// פס חג/מועד: צבע ענבר כדי שלא יתערבב עם אירועים של המשפחה
export default function HolidayBanner({ holidays = [], className = '' }) {
  if (!holidays.length) return null;
  return (
    <div className={`flex flex-col gap-0.5 border-amber-200 bg-amber-50 px-3 py-1.5 ${className}`}>
      {holidays.map((h) => (
        <div key={`${h.date}_${h.title}`} className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-amber-800">
          <Sparkles className="h-3 w-3 shrink-0 text-amber-500" />
          <span className="truncate">{h.title}</span>
        </div>
      ))}
    </div>
  );
}
