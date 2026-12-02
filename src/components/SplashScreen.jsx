import React from 'react';
import { CalendarDays, CheckSquare, ShoppingCart, Wallet } from 'lucide-react';

const FEATURES = [
  { icon: CalendarDays, label: 'לו"ז' },
  { icon: CheckSquare, label: 'משימות' },
  { icon: ShoppingCart, label: 'קניות ומלאי' },
  { icon: Wallet, label: 'פיננסי' },
];

// מסך פתיחה קצר בזמן בדיקת ההתחברות (נראה כמו המסך הסטטי ב-index.html, כדי שלא יהיה הבהוב)
export default function SplashScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-slate-50 p-6">
      <img src="/logo.png" alt="" className="h-16 w-16 rounded-2xl shadow-sm" />
      <div className="text-center">
        <h1 className="text-xl font-extrabold text-slate-900">המערכת המשפחתית</h1>
        <p className="mt-1 text-xs text-slate-500">לו״ז, משימות, קניות ופיננסי במקום אחד</p>
      </div>
      <div className="flex gap-3 text-slate-400">
        {FEATURES.map(({ icon: Icon, label }) => (
          <div key={label} className="flex w-16 flex-col items-center gap-1">
            <Icon className="h-5 w-5" />
            <span className="text-[10px] font-semibold">{label}</span>
          </div>
        ))}
      </div>
      <div className="h-1 w-28 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-blue-500" />
      </div>
    </div>
  );
}
