import React, { useState, useEffect, useMemo } from 'react';
import { Trash2, Receipt, ArrowLeft, Info, Plus, AlertTriangle, User } from 'lucide-react';
import TripSheet, { Field, fieldClass } from './TripSheet';
import {
  CURRENCIES,
  currencyLabel,
  formatMoney,
  formatAgorot,
  expenseAgorot,
  computeBalances,
  computeSettlements,
  resolveExpense,
  getExactRate,
  fetchRateToIls,
  getParties,
  partyName,
  expenseGroup,
  shoppingAsExpenses,
  sumAgorot,
  isSharedExpense,
  familyWeight,
  splitShares,
} from '../utils/trips';

// טופס הוצאה. השער נקבע ברמת היום ולא כאן: כאן רק רואים אותו, ואם אין שער ליום מביאים שער עדכני
export function ExpenseForm({ initial, isNew, trip, activities, onClose, onSave, onDelete }) {
  const [exp, setExp] = useState({ ...initial, amount: initial.amount === '' ? '' : String(initial.amount) });
  const [fetched, setFetched] = useState({ key: '', rate: 0, failed: false });
  const [rateText, setRateText] = useState(''); // שער שהוקלד ידנית (דריסה)
  const [attempt, setAttempt] = useState(0); // מספר ניסיונות להביא שער (לכפתור "נסה שוב")
  const set = (patch) => setExp((prev) => ({ ...prev, ...patch }));
  const parties = getParties(trip);
  const currency = exp.currency || 'ILS';
  const isIls = currency === 'ILS';
  const rateDate = exp.rateDate || exp.dayDate || trip.startDate || '';
  const exactRate = getExactRate(trip, currency, rateDate);
  const key = `${currency}:${rateDate}`;
  const legacyRate = Number(exp.rateToIls) > 0 ? Number(exp.rateToIls) : 0; // הוצאה ישנה ששמרה שער משלה
  const fetchedHere = fetched.key === key ? fetched : null;

  useEffect(() => {
    if (isIls) return undefined;
    let cancelled = false;
    fetchRateToIls(currency, rateDate)
      .then((rate) => { if (!cancelled) setFetched({ key, rate, failed: false }); })
      .catch(() => { if (!cancelled) setFetched({ key, rate: 0, failed: true }); });
    return () => { cancelled = true; };
  }, [isIls, currency, rateDate, key, attempt]);

  // השער המחושב תמיד מובא מהשירות. אם כבר נשמר שער ליום הזה (אולי ידני) הוא מוצג בשדה, ואפשר לחזור למחושב בלחיצה
  const calcRate = fetchedHere?.rate || 0;
  const savedRate = exactRate || legacyRate;
  const rateShown = rateText !== '' ? rateText : savedRate ? String(savedRate) : calcRate ? String(calcRate) : '';
  const rateToUse = isIls ? 1 : Number(rateShown) || 0;
  const differsFromCalc = !isIls && calcRate > 0 && rateToUse > 0 && Math.abs(rateToUse - calcRate) > 1e-9;
  const amountNum = Number(exp.amount);
  const toggleSplit = (id) =>
    set({ splitBetween: exp.splitBetween.includes(id) ? exp.splitBetween.filter((x) => x !== id) : [...exp.splitBetween, id] });
  // משפחה אחת בטיול: אין עם מי להתחשבן, אז לא מציגים הוצאה משותפת/אישית ולא חלוקה
  const single = parties.length <= 1;
  const shared = single ? true : isSharedExpense(exp);
  const splitIds = single ? parties.map((p) => p.id) : exp.splitBetween;
  const canSave = exp.title.trim() && amountNum > 0 && exp.paidBy && (!shared || splitIds.length > 0) && rateToUse > 0;

  // חלוקה בין משפחות: שווה, או לפי מספר האנשים (אפשר לשנות את המספר לכל משפחה בהוצאה הזו)
  const byMembers = exp.splitMode === 'members';
  const weightOf = (id) => (Number(exp.weights?.[id]) > 0 ? Number(exp.weights[id]) : familyWeight(parties.find((p) => p.id === id)));
  const previewShares =
    shared && amountNum > 0 && rateToUse > 0 && exp.splitBetween.length > 0
      ? splitShares(Math.round(amountNum * rateToUse * 100), exp.splitBetween, byMembers ? weightOf : () => 1)
      : null;

  const group = expenseGroup(trip, exp);
  const activityTitle = exp.activityId ? activities.find((a) => a.id === exp.activityId)?.title : '';

  const handleSave = () => {
    const { missingRate: _m, ...clean } = exp;
    onSave(
      {
        ...clean,
        title: exp.title.trim(),
        amount: amountNum,
        currency,
        rateDate,
        shared,
        splitBetween: shared ? splitIds : [],
        splitMode: shared && byMembers ? 'members' : 'equal',
        weights: shared && byMembers ? Object.fromEntries(exp.splitBetween.map((id) => [id, weightOf(id)])) : {},
      },
      !isIls && (!exactRate || rateToUse !== exactRate) ? { date: rateDate, currency, rate: rateToUse } : null
    );
  };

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
      <p className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
        משויכת ל: {group.label}{activityTitle ? ` · ${activityTitle}` : ''}
      </p>

      {!single && (
      <div className="grid grid-cols-2 gap-1.5">
        {[{ v: true, name: 'הוצאה משותפת', hint: 'נכנסת להתחשבנות' }, { v: false, name: 'הוצאה אישית', hint: 'לא נכנסת להתחשבנות' }].map((o) => (
          <button
            key={String(o.v)}
            type="button"
            onClick={() => set({ shared: o.v })}
            className={`rounded-xl border px-2 py-1.5 text-center ${
              shared === o.v ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <div className="text-sm font-bold">{o.name}</div>
            <div className="text-[11px] opacity-80">{o.hint}</div>
          </button>
        ))}
      </div>
      )}

      <Field label="על מה שילמתם?">
        <input value={exp.title} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: כרטיסים לפארק" className={fieldClass} autoFocus={isNew} />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="סכום">
          <input type="number" inputMode="decimal" min="0" step="any" value={exp.amount} onChange={(e) => set({ amount: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="מטבע">
          <select value={currency} onChange={(e) => { set({ currency: e.target.value }); setRateText(''); }} className={fieldClass}>
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyLabel(c.code)}</option>)}
          </select>
        </Field>
      </div>

      {!isIls && (
        <div className="space-y-1.5 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">
          <div className="flex items-center gap-2">
            <span className="font-bold">שער: 1 {currency} =</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={rateShown}
              onChange={(e) => setRateText(e.target.value)}
              placeholder={fetchedHere?.failed ? 'הקלידו שער' : '...'}
              className="w-24 rounded-lg border border-sky-300 bg-white px-2 py-1 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              aria-label={`שער ${currency}`}
            />
            <span className="font-bold">₪</span>
          </div>
          <div>
            {differsFromCalc ? (
              <>
                השער שונה מהשער המחושב ({calcRate}). בשמירה הוא יישמר ליום הזה ויחול על כל ההוצאות באותו מטבע ביום הזה.{' '}
                <button type="button" onClick={() => setRateText(String(calcRate))} className="font-bold text-sky-700 underline">
                  השתמש בשער המחושב
                </button>
              </>
            ) : rateToUse > 0 && calcRate > 0 ? (
              <>שער מחושב מהשירות. אפשר לשנות אותו בשדה.</>
            ) : fetchedHere?.failed ? (
              <span className="font-semibold text-rose-700">
                {rateToUse > 0 ? 'לא הצלחנו להביא שער מחושב, מוצג השער השמור.' : 'לא הצלחנו להביא שער עדכני. הקלידו שער ידנית.'}{' '}
                <button type="button" onClick={() => { setFetched({ key: '', rate: 0, failed: false }); setAttempt((n) => n + 1); }} className="font-bold text-sky-700 underline">
                  נסו שוב
                </button>
              </span>
            ) : rateToUse > 0 ? (
              <>מחשב שער עדכני...</>
            ) : (
              <>מביא שער עדכני...</>
            )}
          </div>
          {rateToUse > 0 && amountNum > 0 && <div className="font-bold">שווה בערך {formatMoney(amountNum * rateToUse)}</div>}
        </div>
      )}

      <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
        <span className="font-semibold text-slate-600">{shared ? 'שולם על ידי' : 'הוצאה אישית של'}: </span>
        <span className="font-bold text-slate-900">{partyName(trip, exp.paidBy)}</span>
      </div>

      {shared && !single && (
      <div>
        <div className="flex items-center justify-between text-sm font-semibold text-slate-700">
          <span>מתחלקת בין</span>
          <button
            type="button"
            onClick={() => set({ splitBetween: exp.splitBetween.length === parties.length ? [] : parties.map((p) => p.id) })}
            className="text-xs font-bold text-sky-700 hover:underline"
          >
            {exp.splitBetween.length === parties.length ? 'נקה הכל' : 'בחר את כולם'}
          </button>
        </div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {parties.map((p) => (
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
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => set({ splitMode: 'equal' })}
            className={`rounded-xl border px-2 py-2 text-center text-xs font-bold ${!byMembers ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            שווה בין המשפחות
          </button>
          <button
            type="button"
            onClick={() => set({ splitMode: 'members' })}
            className={`rounded-xl border px-2 py-2 text-center text-xs font-bold ${byMembers ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            לפי מספר האנשים
          </button>
        </div>
        {exp.splitBetween.length > 0 && (
          <div className="mt-2 space-y-1">
            {parties.filter((p) => exp.splitBetween.includes(p.id)).map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{p.name}</span>
                {byMembers && (
                  <label className="flex items-center gap-1 text-xs text-slate-500">
                    אנשים
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      value={exp.weights?.[p.id] ?? familyWeight(p)}
                      onChange={(e) => set({ weights: { ...(exp.weights || {}), [p.id]: e.target.value } })}
                      className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                      aria-label={`מספר האנשים ב${p.name}`}
                    />
                  </label>
                )}
                <span className="w-24 shrink-0 text-end text-xs font-bold text-slate-700">{previewShares ? formatAgorot(previewShares[p.id] || 0) : ''}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-1 text-xs text-slate-500">
          {byMembers ? 'החלוקה לפי מספר האנשים בכל משפחה. אפשר לשנות את המספר רק להוצאה הזו.' : 'חלוקה שווה בין המשפחות המסומנות.'}
        </p>
      </div>
      )}
    </TripSheet>
  );
}

// שורת הוצאה
export function ExpenseLine({ expense, trip, onEdit }) {
  const e = resolveExpense(trip, expense);
  const foreign = e.currency !== 'ILS';
  return (
    <button
      type="button"
      onClick={() => onEdit(expense)}
      className="flex w-full items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-start text-xs text-emerald-900 hover:bg-emerald-100"
    >
      <span className="min-w-0 flex-1 break-words font-semibold">
        {e.title}
        {!isSharedExpense(e) && <span className="ms-1.5 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">אישית</span>}
      </span>
      <span className="shrink-0 font-bold">
        {formatMoney(e.amount, e.currency)}
        {foreign && !e.missingRate && <span className="font-normal text-emerald-700"> ({formatAgorot(expenseAgorot(e))})</span>}
        {e.missingRate && <span className="ms-1 font-semibold text-amber-700">חסר שער</span>}
      </span>
      <span className="shrink-0 text-emerald-700">· {partyName(trip, e.paidBy)}</span>
    </button>
  );
}

// רשימת ההוצאות של מקום בטיול: סך הכל, רשימה וכפתור הוספה
export function ExpensesBlock({ trip, expenses, onAdd, onEdit, disabledAddHint }) {
  const total = sumAgorot(trip, expenses);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-slate-800">סך הוצאות: <span className="text-emerald-700">{formatAgorot(total)}</span></div>
        <button
          type="button"
          onClick={onAdd}
          disabled={!!disabledAddHint}
          className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> הוסף הוצאה
        </button>
      </div>
      {disabledAddHint && <p className="text-xs text-slate-500">{disabledAddHint}</p>}
      {expenses.length === 0 ? (
        <p className="text-xs text-slate-400">עוד לא נרשמו הוצאות.</p>
      ) : (
        <div className="space-y-1">
          {expenses.map((e) => <ExpenseLine key={e.id} expense={e} trip={trip} onEdit={onEdit} />)}
        </div>
      )}
    </div>
  );
}

const signed = (agorot) => (agorot > 0 ? '+' : agorot < 0 ? '−' : '') + formatAgorot(Math.abs(agorot));

// לשונית ההוצאות וההתחשבנות: תצוגה בלבד. הוספת הוצאות נעשית מתוך יום, פעילות, מלון, טיסה או רכב
export function ExpensesOverview({ trip, expenses, shoppingItems, activities, onEdit }) {
  const parties = useMemo(() => getParties(trip), [trip]);
  const resolved = useMemo(
    () => [...expenses, ...shoppingAsExpenses(shoppingItems)].map((e) => resolveExpense(trip, e)),
    [expenses, shoppingItems, trip]
  );
  // משפחה אחת: אין התחשבנות ואין הבחנה בין משותף לאישי, הכול נספר יחד
  const single = parties.length <= 1;
  const sharedList = useMemo(() => (single ? resolved : resolved.filter(isSharedExpense)), [resolved, single]);
  const personalList = useMemo(() => (single ? [] : resolved.filter((e) => !isSharedExpense(e))), [resolved, single]);
  const balances = useMemo(() => computeBalances(sharedList, parties), [sharedList, parties]);
  const transfers = useMemo(() => computeSettlements(balances), [balances]);
  const totalAgorot = useMemo(() => sharedList.reduce((sum, e) => sum + expenseAgorot(e), 0), [sharedList]);
  const personalTotal = useMemo(() => personalList.reduce((sum, e) => sum + expenseAgorot(e), 0), [personalList]);
  const personalByParty = useMemo(() => {
    const map = {};
    personalList.forEach((e) => { (map[e.paidBy] = map[e.paidBy] || { id: e.paidBy, total: 0, items: [] }); map[e.paidBy].total += expenseAgorot(e); map[e.paidBy].items.push(e); });
    return Object.values(map);
  }, [personalList]);
  const missing = resolved.filter((e) => e.missingRate).length;
  const [groupFilter, setGroupFilter] = useState('all');

  const groups = useMemo(() => {
    const map = {};
    sharedList.forEach((e) => {
      const g = expenseGroup(trip, e);
      (map[g.key] = map[g.key] || { ...g, items: [] }).items.push(e);
    });
    Object.values(map).forEach((g) => g.items.sort((a, b) => (a.created_at || 0) - (b.created_at || 0)));
    return Object.values(map).sort((a, b) => a.order - b.order || (a.date || a.label).localeCompare(b.date || b.label));
  }, [sharedList, trip]);
  const visibleGroups = groupFilter === 'all' ? groups : groups.filter((g) => g.key === groupFilter);
  const activityTitle = (id) => activities.find((a) => a.id === id)?.title;
  const nameOf = (id) => partyName(trip, id);

  if (resolved.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <Receipt className="mx-auto h-8 w-8 text-slate-300" />
        <p className="mt-2 text-sm font-semibold text-slate-700">עוד לא נרשמו הוצאות</p>
        <p className="mt-1 text-xs text-slate-500">הוסיפו הוצאה מתוך יום, פעילות, מלון, טיסה או רכב בלשונית "תכנון".</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>זו תצוגת סיכום. הוצאות מוסיפים בלשונית "תכנון": ביום, בפעילות, במלון, בטיסה או ברכב. לחיצה על הוצאה כאן פותחת אותה לעריכה. קניות שנקנו ושויכו למשתתף נספרות כאן אוטומטית.</span>
      </div>

      {missing > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>ב-{missing} הוצאות חסר שער המרה, ולכן הן לא נספרות. פתחו את ההוצאה ושמרו אותה, והשער יובא אוטומטית.</span>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="text-xs font-semibold text-slate-500">{single ? 'סך ההוצאות' : 'סך ההוצאות המשותפות'}</div>
        <div className="text-2xl font-bold text-slate-900">{formatAgorot(totalAgorot)}</div>
        {personalTotal > 0 && <div className="mt-0.5 text-xs text-slate-500">בנוסף הוצאות אישיות (לא בהתחשבנות): {formatAgorot(personalTotal)}</div>}
      </div>

      {!single && (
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
      )}

      {!single && (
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
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">כל ההוצאות</h3>
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
          >
            <option value="all">הכל</option>
            {groups.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
          </select>
        </div>
        {visibleGroups.map((g) => (
          <div key={g.key} className="rounded-2xl border border-slate-200 bg-white p-2.5">
            <div className="px-1 pb-1.5 text-xs font-bold text-slate-500">{g.label}</div>
            <div className="space-y-1.5">
              {g.items.map((e) => {
                const split = e.splitBetween && e.splitBetween.length ? e.splitBetween : parties.map((p) => p.id);
                const everyone = split.length === parties.length;
                const Row = e.fromShopping ? 'div' : 'button';
                return (
                  <Row
                    key={e.id}
                    {...(e.fromShopping ? {} : { type: 'button', onClick: () => onEdit(expenses.find((x) => x.id === e.id) || e) })}
                    className={`flex w-full items-start gap-2 rounded-xl border border-slate-100 px-3 py-2 text-start ${e.fromShopping ? '' : 'hover:bg-slate-50'}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-bold text-slate-900">{e.title}</div>
                      <div className="text-xs text-slate-500">
                        {single ? '' : `שילם: ${nameOf(e.paidBy)} · חלוקה: ${everyone ? 'כולם' : split.map(nameOf).join(', ')}${e.splitMode === 'members' ? ' (לפי מספר האנשים)' : ''}`}
                        {e.activityId && activityTitle(e.activityId) ? ` · ${activityTitle(e.activityId)}` : ''}
                      </div>
                    </div>
                    <div className="shrink-0 text-end">
                      <div className="text-sm font-bold text-slate-900">{formatMoney(e.amount, e.currency)}</div>
                      {e.currency !== 'ILS' && (
                        <div className="text-[11px] text-slate-500">{e.missingRate ? 'חסר שער' : formatAgorot(expenseAgorot(e))}</div>
                      )}
                    </div>
                  </Row>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      {personalByParty.length > 0 && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <User className="h-4 w-4 text-violet-600" /> הוצאות אישיות (לא נכנסות להתחשבנות)
          </h3>
          {personalByParty.map((g) => (
            <div key={g.id} className="rounded-2xl border border-violet-200 bg-white p-2.5">
              <div className="flex items-center justify-between px-1 pb-1.5 text-xs font-bold text-violet-800">
                <span>{nameOf(g.id)}</span>
                <span>{formatAgorot(g.total)}</span>
              </div>
              <div className="space-y-1.5">
                {g.items.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onEdit(expenses.find((x) => x.id === e.id) || e)}
                    className="flex w-full items-start gap-2 rounded-xl border border-slate-100 px-3 py-2 text-start hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-bold text-slate-900">{e.title}</div>
                      <div className="text-xs text-slate-500">{expenseGroup(trip, e).label}</div>
                    </div>
                    <div className="shrink-0 text-end">
                      <div className="text-sm font-bold text-slate-900">{formatMoney(e.amount, e.currency)}</div>
                      {e.currency !== 'ILS' && <div className="text-[11px] text-slate-500">{e.missingRate ? 'חסר שער' : formatAgorot(expenseAgorot(e))}</div>}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
