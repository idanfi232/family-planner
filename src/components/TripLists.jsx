import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, Pencil, CheckCircle2, Circle, Backpack, ShoppingBasket } from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import TripSheet, { Field, fieldClass } from './TripSheet';
import { participantName } from '../utils/trips';

const SHARED = 'shared';
const PACKING_CATEGORIES = ['בגדים', 'מסמכים', 'אלקטרוניקה', 'תרופות והיגיינה', 'ילדים', 'אחר'];

const newId = (prefix) => `${prefix}_${Date.now()}${Math.random().toString(36).slice(2, 5)}`;

const guard = async (fn, message) => {
  try {
    await fn();
  } catch (err) {
    console.error(message, err);
    alert(message);
  }
};

// מנוי לתת-אוסף של הטיול (רק כשהלשונית פתוחה)
function useTripCollection(familyRef, tripId, name) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(familyRef, 'trips', tripId, name),
      (snap) => setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.error(`Error fetching ${name}:`, error)
    );
    return () => unsubscribe();
  }, [familyRef, tripId, name]);
  return items;
}

function ProgressBar({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-xs font-bold text-slate-600">{done} מתוך {total}</span>
    </div>
  );
}

function PackingForm({ initial, trip, onClose, onSave, onDelete }) {
  const [item, setItem] = useState(initial);
  const set = (patch) => setItem((prev) => ({ ...prev, ...patch }));
  const participants = trip.participants || [];
  return (
    <TripSheet
      title="עריכת פריט"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">
            <Trash2 className="h-4 w-4" /> מחק
          </button>
          <button
            type="button"
            disabled={!item.title.trim()}
            onClick={() => onSave({ ...item, title: item.title.trim(), category: item.category.trim() })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="פריט">
        <input value={item.title} onChange={(e) => set({ title: e.target.value })} className={fieldClass} autoFocus />
      </Field>
      <Field label="של מי?">
        <select value={item.assignedTo} onChange={(e) => set({ assignedTo: e.target.value })} className={fieldClass}>
          <option value={SHARED}>משותף</option>
          {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          {item.assignedTo !== SHARED && !participants.some((p) => p.id === item.assignedTo) && (
            <option value={item.assignedTo}>משתתף שהוסר</option>
          )}
        </select>
      </Field>
      <Field label="קטגוריה (אופציונלי)">
        <input list="trip-pack-categories" value={item.category} onChange={(e) => set({ category: e.target.value })} className={fieldClass} />
        <datalist id="trip-pack-categories">
          {PACKING_CATEGORIES.map((c) => <option key={c} value={c} />)}
        </datalist>
      </Field>
    </TripSheet>
  );
}

// ציוד מהבית: רשימת אריזה, מסוננת לפי משתתף
export function PackingList({ trip, familyRef }) {
  const items = useTripCollection(familyRef, trip.id, 'packing');
  const [filter, setFilter] = useState('all'); // 'all' | 'shared' | participantId
  const [title, setTitle] = useState('');
  const [assignTo, setAssignTo] = useState(null); // null = לפי המסנן
  const [editing, setEditing] = useState(null);
  const participants = trip.participants || [];

  const effectiveAssign = assignTo ?? (filter === 'all' ? SHARED : filter);
  const visible = useMemo(
    () => items.filter((i) => filter === 'all' || i.assignedTo === (filter === 'shared' ? SHARED : filter)),
    [items, filter]
  );
  const done = visible.filter((i) => i.isPacked).length;

  const { open, packed } = useMemo(() => {
    const byOrder = (a, b) => (a.category || '~').localeCompare(b.category || '~', 'he') || (a.created_at || 0) - (b.created_at || 0);
    return {
      open: visible.filter((i) => !i.isPacked).sort(byOrder),
      packed: visible.filter((i) => i.isPacked).sort(byOrder),
    };
  }, [visible]);

  const countFor = (key) => items.filter((i) => key === 'all' || i.assignedTo === key).length;

  const addItem = (e) => {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    const id = newId('pack');
    setTitle('');
    guard(
      () => setDoc(doc(familyRef, 'trips', trip.id, 'packing', id), {
        id, title: text, category: '', assignedTo: effectiveAssign, isPacked: false, created_at: Date.now(),
      }),
      'שגיאה בהוספת הפריט.'
    );
  };

  const toggle = (item) =>
    guard(() => updateDoc(doc(familyRef, 'trips', trip.id, 'packing', item.id), { isPacked: !item.isPacked }), 'שגיאה בעדכון הפריט.');

  const saveEdit = (item) =>
    guard(async () => {
      await setDoc(doc(familyRef, 'trips', trip.id, 'packing', item.id), item);
      setEditing(null);
    }, 'שגיאה בשמירת הפריט.');

  const removeEdit = () => {
    if (!window.confirm('למחוק את הפריט?')) return;
    guard(async () => {
      await deleteDoc(doc(familyRef, 'trips', trip.id, 'packing', editing.id));
      setEditing(null);
    }, 'שגיאה במחיקת הפריט.');
  };

  const pills = [
    { key: 'all', name: 'הכל' },
    { key: 'shared', name: 'משותף', count: countFor(SHARED) },
    ...participants.map((p) => ({ key: p.id, name: p.name, count: countFor(p.id) })),
  ];

  const renderRow = (item) => {
    const owner = item.assignedTo === SHARED ? 'משותף' : participantName(trip, item.assignedTo);
    return (
      <div key={item.id} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <button type="button" onClick={() => toggle(item)} aria-label={item.isPacked ? 'סמן כלא ארוז' : 'סמן כארוז'} className="shrink-0">
          {item.isPacked ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5 text-slate-300" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className={`break-words text-sm font-bold ${item.isPacked ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{item.title}</div>
          <div className="text-[11px] text-slate-500">
            {filter === 'all' ? `${owner}${item.category ? ' · ' : ''}` : ''}{item.category}
          </div>
        </div>
        <button type="button" onClick={() => setEditing({ ...item, category: item.category || '' })} className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="עריכת פריט">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {pills.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => { setFilter(p.key); setAssignTo(null); }}
            className={`rounded-full border px-3 py-1 text-sm font-semibold ${
              filter === p.key ? 'border-sky-500 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {p.name}{p.count ? <span className="ms-1 text-xs opacity-70">{p.count}</span> : null}
          </button>
        ))}
      </div>

      {visible.length > 0 && <ProgressBar done={done} total={visible.length} />}

      <form onSubmit={addItem} className="flex gap-1.5">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="הוסף פריט לאריזה"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
        <select
          value={effectiveAssign}
          onChange={(e) => setAssignTo(e.target.value)}
          aria-label="של מי הפריט"
          className="w-24 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm font-semibold text-slate-700"
        >
          <option value={SHARED}>משותף</option>
          {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button type="submit" disabled={!title.trim()} className="inline-flex shrink-0 items-center rounded-xl bg-sky-600 px-3 text-white hover:bg-sky-700 disabled:bg-slate-300" aria-label="הוסף">
          <Plus className="h-4 w-4" />
        </button>
      </form>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <Backpack className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">רשימת הציוד ריקה</p>
          <p className="mt-1 text-xs text-slate-500">הוסיפו פריטים, ולכל אחד אפשר לשייך מי אורז אותו.</p>
        </div>
      ) : visible.length === 0 ? (
        <p className="px-1 text-sm text-slate-500">אין פריטים לסינון הזה.</p>
      ) : (
        <div className="space-y-1.5">
          {open.map(renderRow)}
          {packed.length > 0 && (
            <>
              <div className="px-1 pt-2 text-xs font-bold text-slate-400">ארוז ({packed.length})</div>
              {packed.map(renderRow)}
            </>
          )}
        </div>
      )}

      {editing && <PackingForm initial={editing} trip={trip} onClose={() => setEditing(null)} onSave={saveEdit} onDelete={removeEdit} />}
    </div>
  );
}

// רשימת קניות לטיול: נפרדת מהקניות הרגילות של הבית
export function TripShoppingList({ trip, familyRef }) {
  const items = useTripCollection(familyRef, trip.id, 'shopping');
  const [title, setTitle] = useState('');
  const [quantity, setQuantity] = useState('');

  const { open, bought } = useMemo(() => {
    const byOrder = (a, b) => (a.created_at || 0) - (b.created_at || 0);
    return {
      open: items.filter((i) => !i.isBought).sort(byOrder),
      bought: items.filter((i) => i.isBought).sort(byOrder),
    };
  }, [items]);

  const addItem = (e) => {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    const id = newId('shop');
    const qty = quantity.trim();
    setTitle('');
    setQuantity('');
    guard(
      () => setDoc(doc(familyRef, 'trips', trip.id, 'shopping', id), { id, title: text, quantity: qty, isBought: false, created_at: Date.now() }),
      'שגיאה בהוספת הפריט.'
    );
  };

  const toggle = (item) =>
    guard(() => updateDoc(doc(familyRef, 'trips', trip.id, 'shopping', item.id), { isBought: !item.isBought }), 'שגיאה בעדכון הפריט.');

  const remove = (item) => guard(() => deleteDoc(doc(familyRef, 'trips', trip.id, 'shopping', item.id)), 'שגיאה במחיקת הפריט.');

  const renderRow = (item) => (
    <div key={item.id} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <button type="button" onClick={() => toggle(item)} aria-label={item.isBought ? 'סמן כלא נקנה' : 'סמן כנקנה'} className="shrink-0">
        {item.isBought ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5 text-slate-300" />}
      </button>
      <div className={`min-w-0 flex-1 break-words text-sm font-bold ${item.isBought ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
        {item.title}
        {item.quantity && <span className="ms-2 text-xs font-semibold text-slate-500">{item.quantity}</span>}
      </div>
      <button type="button" onClick={() => remove(item)} className="shrink-0 rounded-lg p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600" aria-label="מחק פריט">
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">קניות לטיול בלבד (מזון, מתנות, ציוד שחסר). הרשימה הזו לא מתערבבת עם קניות הבית.</p>
      {items.length > 0 && <ProgressBar done={bought.length} total={items.length} />}

      <form onSubmit={addItem} className="flex gap-1.5">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="מה צריך לקנות?"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
        <input
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="כמות"
          className="w-20 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
        <button type="submit" disabled={!title.trim()} className="inline-flex shrink-0 items-center rounded-xl bg-sky-600 px-3 text-white hover:bg-sky-700 disabled:bg-slate-300" aria-label="הוסף">
          <Plus className="h-4 w-4" />
        </button>
      </form>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <ShoppingBasket className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">רשימת הקניות לטיול ריקה</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {open.map(renderRow)}
          {bought.length > 0 && (
            <>
              <div className="px-1 pt-2 text-xs font-bold text-slate-400">נקנה ({bought.length})</div>
              {bought.map(renderRow)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
