import React, { useState, useMemo } from 'react';
import { Trash2, Receipt, ArrowLeft, Wallet, Info } from 'lucide-react';
import TripSheet, { Field, fieldClass } from './TripSheet';
import {
  CURRENCY_SUGGESTIONS,
  formatMoney,
  formatAgorot,
  expenseAgorot,
  computeBalances,
  computeSettlements,
  formatDayLabel,
  getTripDays,
  participantName,
} from '../utils/trips';

// טופס הוצאה. הכניסה אליו מתוך יום / פעילות, או כהוצאה כללית של הטיול
export function ExpenseForm({ initial, isNew, trip, activities, onClose, onSave, onDelete }) {
  const [exp, setExp] = useState({ ...initial, amount: initial.amount === '' ? '' : String(initial.amount) });
  const set = (patch) => setExp((prev) => ({ ...prev, ...patch }));
  const participants = trip.participants || [];
  const days = useMemo(() => getTripDays(trip.startDate, trip.endDate), [trip.startDate, trip.endDate]);
  const currency = (exp.currency || '').trim().toUpperCase();
  const isIls = currency === 'ILS';
  const dayActivities = useMemo(
    () => activities.filter((a) => exp.dayDate && a.date === exp.dayDate).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')),
    [activities, exp.dayDate]
  );

  const changeCurrency = (value) => {
    const code = value.toUpperCase();
    const saved = trip.rates?.[code];
    set({ currency: code, rateToIls: code === 'ILS' ? 1 : (saved ?? '') });
  };
  const toggleSplit = (id) =>
    set({ splitBetween: exp.splitBetween.includes(id) ? exp.splitBetween.filter((x) => x !== id) : [...exp.splitBetween, id] });

  const amountNum = Number(exp.amount);
  const rateNum = Number(exp.rateToIls);
  const canSave =
    exp.title.trim() && amountNum > 0 && currency && (isIls || rateNum > 0) && exp.paidBy && exp.splitBetween.length > 0;
  const preview = amountNum > 0 && rateNum > 0 && !isIls ? amountNum * rateNum : null;

  const handleSave = () =>
    onSave({
      ...exp,
      title: exp.title.trim(),
      amount: amountNum,
      currency,
      rateToIls: isIls ? 1 : rateNum,
    });

  return (
    <TripSheet
      title={isNew ? 'הוצאה חדשה' : 'עריכת הוצאה'}
      onClose={onClose}
      footer={
        <>
          {onDelete ? (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">
              <Trash2 className="h-4 w-4" /> מחק
            </button>
          ) : <span />}
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="על מה שילמתם?">
        <input value={exp.title} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: כרטיסים לפארק" className={fieldClass} autoFocus />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="סכום">
          <input type="number" inputMode="decimal" min="0" step="any" value={exp.amount} onChange={(e) => set({ amount: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="מטבע">
          <input list="trip-currencies" value={exp.currency} onChange={(e) => changeCurrency(e.target.value)} dir="ltr" className={fieldClass} />
          <datalist id="trip-currencies">
            {CURRENCY_SUGGESTIONS.map((c) => <option key={c} value={c} />)}
          </datalist>
        </Field>
      </div>
      {!isIls && (
        <Field label={`שער: כמה שקלים שווה 1 ${currency || 'יחידה'}`}>
          <input type="number" inputMode="decimal" min="0" step="any" value={exp.rateToIls} onChange={(e) => set({ rateToIls: e.target.value })} className={fieldClass} />
          <span className="mt-0.5 block text-xs font-normal text-slate-500">
            {preview ? `שווה בערך ${formatMoney(preview)}. ` : ''}השער נשמר כברירת מחדל להוצאות הבאות באותו מטבע.
          </span>
        </Field>
      )}

      <Field label="מי שילם?">
        <select value={exp.paidBy} onChange={(e) => set({ paidBy: e.target.value })} className={fieldClass}>
          {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          {exp.paidBy && !participants.some((p) => p.id === exp.paidBy) && <option value={exp.paidBy}>משתתף שהוסר</option>}
        </select>
      </Field>

      <div>
        <div className="flex items-center justify-between text-sm font-semibold text-slate-700">
          <span>מתחלקת בין</span>
          <button
            type="button"
            onClick={() => set({ splitBetween: exp.splitBetween.length === participants.length ? [] : participants.map((p) => p.id) })}
            className="text-xs font-bold text-sky-700 hover:underline"
          >
            {exp.splitBetween.length === participants.length ? 'נקה הכל' : 'בחר את כולם'}
          </button>
        </div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {participants.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => toggleSplit(p.id)}
              className={`rounded-full border px-3 py-1 text-sm font-semibold ${
                exp.splitBetween.includes(p.id) ? 'border-sky-500 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">חלוקה שווה בין המסומנים.</p>
      </div>

      <Field label="שייך ליום">
        <select value={exp.dayDate} onChange={(e) => set({ dayDate: e.target.value, activityId: '' })} className={fieldClass}>
          <option value="">הוצאה כללית של הטיול (טיסות, רכב, מלון)</option>
          {days.map((d) => <option key={d} value={d}>{formatDayLabel(d)}</option>)}
          {exp.dayDate && !days.includes(exp.dayDate) && <option value={exp.dayDate}>{formatDayLabel(exp.dayDate)} (מחוץ לטיול)</option>}
        </select>
      </Field>
      {exp.dayDate && dayActivities.length > 0 && (
        <Field label="שייך לפעילות (אופציונלי)">
          <select value={exp.activityId} onChange={(e) => set({ activityId: e.target.value })} className={fieldClass}>
            <option value="">ללא פעילות מסוימת</option>
            {dayActivities.map((a) => <option key={a.id} value={a.id}>{a.time ? `${a.time} · ` : ''}{a.title}</option>)}
          </select>
        </Field>
      )}
    </TripSheet>
  );
}

// שורת הוצאה קטנה בתוך יום / מתחת לפעילות
export function ExpenseLine({ expense, trip, onEdit }) {
  const foreign = expense.currency !== 'ILS';
  return (
    <button
      type="button"
      onClick={() => onEdit(expense)}
      className="flex w-full items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-start text-xs text-emerald-900 hover:bg-emerald-100"
    >
      <Wallet className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1 break-words font-semibold">{expense.title}</span>
      <span className="shrink-0 font-bold">
        {formatMoney(expense.amount, expense.currency)}
        {foreign && <span className="font-normal text-emerald-700"> ({formatAgorot(expenseAgorot(expense))})</span>}
      </span>
      <span className="shrink-0 text-emerald-700">· {participantName(trip, expense.paidBy)}</span>
    </button>
  );
}

const signed = (agorot) => (agorot > 0 ? '+' : agorot < 0 ? '−' : '') + formatAgorot(Math.abs(agorot));

// לשונית ההוצאות וההתחשבנות: תצוגה בלבד. הוספת הוצאות נעשית מתוך יום, פעילות או "הוצאה כללית"
export function ExpensesOverview({ trip, expenses, activities, onEdit }) {
  const participants = useMemo(() => trip.participants || [], [trip.participants]);
  const balances = useMemo(() => computeBalances(expenses, participants), [expenses, participants]);
  const transfers = useMemo(() => computeSettlements(balances), [balances]);
  const totalAgorot = useMemo(() => expenses.reduce((sum, e) => sum + expenseAgorot(e), 0), [expenses]);
  const [dayFilter, setDayFilter] = useState('all');

  const groups = useMemo(() => {
    const map = {};
    expenses.forEach((e) => { (map[e.dayDate || ''] = map[e.dayDate || ''] || []).push(e); });
    Object.values(map).forEach((list) => list.sort((a, b) => (a.created_at || 0) - (b.created_at || 0)));
    const keys = Object.keys(map).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
    return keys.map((k) => ({ date: k, items: map[k] }));
  }, [expenses]);
  const visibleGroups = dayFilter === 'all' ? groups : groups.filter((g) => g.date === dayFilter);
  const activityTitle = (id) => activities.find((a) => a.id === id)?.title;
  const nameOf = (id) => participantName(trip, id);

  if (expenses.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <Receipt className="mx-auto h-8 w-8 text-slate-300" />
        <p className="mt-2 text-sm font-semibold text-slate-700">עוד לא נרשמו הוצאות</p>
        <p className="mt-1 text-xs text-slate-500">הוסיפו הוצאה מתוך יום או פעילות בלשונית "תכנון", או הוצאה כללית (טיסות, רכב, מלון).</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>זו תצוגת סיכום. כדי להוסיף הוצאה, עברו ללשונית "תכנון" והוסיפו אותה ביום או בפעילות. לחיצה על הוצאה כאן פותחת אותה לעריכה.</span>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="text-xs font-semibold text-slate-500">סך כל ההוצאות</div>
        <div className="text-2xl font-bold text-slate-900">{formatAgorot(totalAgorot)}</div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <h3 className="border-b px-4 py-2.5 text-sm font-bold text-slate-900">מאזן לכל משתתף</h3>
        <div className="divide-y divide-slate-100">
          <div className="grid grid-cols-4 gap-1 px-4 py-1.5 text-[11px] font-bold text-slate-400">
            <span>משתתף</span><span>שילם</span><span>החלק שלו</span><span>מאזן</span>
          </div>
          {balances.map((b) => (
            <div key={b.id} className="grid grid-cols-4 items-center gap-1 px-4 py-2 text-xs">
              <span className="truncate font-bold text-slate-800">{nameOf(b.id)}</span>
              <span className="text-slate-700">{formatAgorot(b.paid)}</span>
              <span className="text-slate-700">{formatAgorot(b.share)}</span>
              <span className={`font-bold ${b.net > 0 ? 'text-emerald-600' : b.net < 0 ? 'text-rose-600' : 'text-slate-500'}`}>{signed(b.net)}</span>
            </div>
          ))}
        </div>
        <p className="border-t px-4 py-2 text-[11px] text-slate-500">פלוס: מגיע לו כסף. מינוס: הוא חייב.</p>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <h3 className="border-b px-4 py-2.5 text-sm font-bold text-slate-900">התחשבנות</h3>
        {transfers.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-500">הכל מסודר, אף אחד לא חייב כלום.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {transfers.map((t, i) => (
              <li key={i} className="flex items-center gap-2 px-4 py-2.5 text-sm">
                <span className="font-bold text-slate-900">{nameOf(t.from)}</span>
                <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="font-bold text-slate-900">{nameOf(t.to)}</span>
                <span className="ms-auto font-bold text-sky-700">{formatAgorot(t.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">כל ההוצאות</h3>
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
          >
            <option value="all">כל הימים</option>
            {groups.map((g) => <option key={g.date} value={g.date}>{g.date ? formatDayLabel(g.date) : 'כלליות'}</option>)}
          </select>
        </div>
        {visibleGroups.map((g) => (
          <div key={g.date} className="rounded-2xl border border-slate-200 bg-white p-2.5">
            <div className="px-1 pb-1.5 text-xs font-bold text-slate-500">{g.date ? formatDayLabel(g.date) : 'הוצאות כלליות של הטיול'}</div>
            <div className="space-y-1.5">
              {g.items.map((e) => {
                const split = e.splitBetween && e.splitBetween.length ? e.splitBetween : participants.map((p) => p.id);
                const everyone = split.length === participants.length;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onEdit(e)}
                    className="flex w-full items-start gap-2 rounded-xl border border-slate-100 px-3 py-2 text-start hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-bold text-slate-900">{e.title}</div>
                      <div className="text-xs text-slate-500">
                        שילם: {nameOf(e.paidBy)} · חלוקה: {everyone ? 'כולם' : split.map(nameOf).join(', ')}
                        {e.activityId && activityTitle(e.activityId) ? ` · ${activityTitle(e.activityId)}` : ''}
                      </div>
                    </div>
                    <div className="shrink-0 text-end">
                      <div className="text-sm font-bold text-slate-900">{formatMoney(e.amount, e.currency)}</div>
                      {e.currency !== 'ILS' && <div className="text-[11px] text-slate-500">{formatAgorot(expenseAgorot(e))}</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
