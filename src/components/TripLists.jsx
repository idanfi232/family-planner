import React, { useState, useMemo, useEffect } from 'react';
import { Plus, Minus, Trash2, CheckCircle2, Circle, Backpack, ShoppingBasket, Save, FolderOpen } from 'lucide-react';
import { doc, setDoc, updateDoc, deleteDoc, collection, onSnapshot } from 'firebase/firestore';
import ProductInput from './ProductInput';
import { findProduct, catalogIdForName, normalizeProductName } from '../utils/productCatalog';
import TripSheet, { Field, fieldClass } from './TripSheet';
import { getParties, partyName, getExactRate, fetchRateToIls, CURRENCIES, currencyLabel, formatMoney } from '../utils/trips';
import { getTodayStr } from '../utils/dates';
import { useTripCollection } from '../utils/tripData';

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

// שם משתתף בטיול לפי מזהה
const partyOrParticipant = (trip, id) => (trip.participants || []).find((p) => p.id === id)?.name || 'משתתף שהוסר';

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
            onClick={() => onSave({ ...item, title: item.title.trim(), quantity: String(item.quantity || '').trim(), category: (item.category || '').trim() })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="פריט">
        <input value={item.title} onChange={(e) => set({ title: e.target.value })} className={fieldClass} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="כמות">
          <input type="number" inputMode="numeric" min="1" value={item.quantity || ''} onChange={(e) => set({ quantity: e.target.value })} placeholder="1" className={fieldClass} />
        </Field>
        <Field label="של מי?">
          <select value={item.assignedTo || SHARED} onChange={(e) => set({ assignedTo: e.target.value })} className={fieldClass}>
            <option value={SHARED}>משותף</option>
            {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            {item.assignedTo && item.assignedTo !== SHARED && !participants.some((p) => p.id === item.assignedTo) && (
              <option value={item.assignedTo}>משתתף שהוסר</option>
            )}
          </select>
        </Field>
      </div>
      <Field label="קטגוריה (אופציונלי)">
        <input list="trip-pack-categories" value={item.category || ''} onChange={(e) => set({ category: e.target.value })} className={fieldClass} />
        <datalist id="trip-pack-categories">
          {PACKING_CATEGORIES.map((c) => <option key={c} value={c} />)}
        </datalist>
      </Field>
    </TripSheet>
  );
}

// שורה בטבלה שלחיצה עליה פותחת עריכה (הוי בתוכה לא פותח עריכה)
function TableRow({ gridCols, onOpen, children }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onOpen();
      }}
      className={`grid ${gridCols} cursor-pointer items-center gap-x-1.5 border-b border-slate-100 px-2 py-2 last:border-b-0 hover:bg-slate-50`}
    >
      {children}
    </div>
  );
}

function CheckCell({ checked, onToggle, labelOn, labelOff }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      aria-label={checked ? labelOn : labelOff}
      className="flex justify-center"
    >
      {checked ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5 text-slate-300" />}
    </button>
  );
}

// ציוד מהבית: רשימת אריזה אחת לכל הטיול, באותה תצוגה של קניות הטיול
export function PackingList({ trip, familyRef }) {
  const items = useTripCollection(familyRef, trip.id, 'packing');
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState(SHARED);
  const [quantity, setQuantity] = useState(1);
  const [editing, setEditing] = useState(null);
  const [listSheet, setListSheet] = useState(null); // 'save' | 'load'
  const [savedLists, setSavedLists] = useState([]);
  const [equipCatalog, setEquipCatalog] = useState([]);
  const participants = trip.participants || [];
  const isGuest = Boolean(trip._familyId);

  // רשימות ציוד שמורות (לא נגישות לאורח, בגלל ההרשאות)
  useEffect(() => {
    if (isGuest) return undefined;
    const u1 = onSnapshot(
      collection(familyRef, 'trip_packing_lists'),
      (snap) => setSavedLists(snap.docs.map((d) => d.data()).sort((a, b) => (b.created_at || 0) - (a.created_at || 0))),
      () => {}
    );
    const u2 = onSnapshot(collection(familyRef, 'equipment_catalog'), (snap) => setEquipCatalog(snap.docs.map((d) => d.data())), () => {});
    return () => { u1(); u2(); };
  }, [familyRef, isGuest]);

  // שמות ציוד להשלמה: כל מה שהוזן אי פעם (נשמר בנפרד, כך שמחיקת פריט לא מוחקת אותו מההצעות), רשימות שמורות והרשימה הנוכחית
  const equipNames = useMemo(
    () => [...equipCatalog.map((c) => c.name), ...savedLists.flatMap((l) => (l.items || []).map((i) => i.title)), ...items.map((i) => i.title)],
    [equipCatalog, savedLists, items]
  );
  const rememberEquip = (name) => {
    if (isGuest || !name || findProduct(equipCatalog, name)) return;
    const id = catalogIdForName(name);
    setDoc(doc(familyRef, 'equipment_catalog', id), { id, name }, { merge: true }).catch(() => {});
  };

  const done = items.filter((i) => i.isPacked).length;
  const { open, packed } = useMemo(() => {
    const byOrder = (a, b) => (a.category || '~').localeCompare(b.category || '~', 'he') || (a.created_at || 0) - (b.created_at || 0);
    return {
      open: items.filter((i) => !i.isPacked).sort(byOrder),
      packed: items.filter((i) => i.isPacked).sort(byOrder),
    };
  }, [items]);

  const addItem = (e) => {
    e.preventDefault();
    const typed = title.trim();
    if (!typed) return;
    const text = findProduct(equipNames.map((name) => ({ name })), typed)?.name || typed;
    const qtyNum = Math.max(1, Number(quantity) || 1);
    setTitle('');
    setQuantity(1);
    // אותו פריט שעדיין לא נארז: מגדילים כמות במקום שורה כפולה (באותו בעלים)
    const dup = open.find((i) => normalizeProductName(i.title) === normalizeProductName(text) && (i.assignedTo || SHARED) === owner);
    if (dup) {
      guard(() => updateDoc(doc(familyRef, 'trips', trip.id, 'packing', dup.id), { quantity: String((Number(dup.quantity) || 1) + qtyNum) }), 'שגיאה בעדכון הפריט.');
      return;
    }
    const id = newId('pack');
    const qty = qtyNum > 1 ? String(qtyNum) : '';
    rememberEquip(text);
    guard(
      () => setDoc(doc(familyRef, 'trips', trip.id, 'packing', id), { id, title: text, quantity: qty, category: '', assignedTo: owner, isPacked: false, created_at: Date.now() }),
      'שגיאה בהוספת הפריט.'
    );
  };

  // שומרים שם, כמות וקטגוריה. "של מי" והסימון "ארוז" לא נשמרים, כי המשתתפים משתנים בין טיולים
  const saveList = (name) =>
    guard(async () => {
      const id = newId('packlist');
      await setDoc(doc(familyRef, 'trip_packing_lists', id), {
        id,
        name,
        created_at: Date.now(),
        items: items.map((i) => ({ title: i.title, quantity: i.quantity || '', category: i.category || '' })),
      });
      items.forEach((i) => rememberEquip(i.title));
      setListSheet(null);
    }, 'שגיאה בשמירת הרשימה.');

  const loadList = (list) =>
    guard(async () => {
      const have = new Set(items.map((i) => normalizeProductName(i.title)));
      let n = 0;
      for (const it of list.items || []) {
        const key = normalizeProductName(it.title);
        if (!key || have.has(key)) continue;
        have.add(key);
        const id = newId('pack');
        await setDoc(doc(familyRef, 'trips', trip.id, 'packing', id), { id, title: it.title, quantity: it.quantity || '', category: it.category || '', assignedTo: SHARED, isPacked: false, created_at: Date.now() + n });
        n += 1;
      }
      setListSheet(null);
    }, 'שגיאה בטעינת הרשימה.');

  const deleteList = (list) => {
    if (!window.confirm(`למחוק את הרשימה "${list.name}"?`)) return;
    guard(() => deleteDoc(doc(familyRef, 'trip_packing_lists', list.id)), 'שגיאה במחיקת הרשימה.');
  };

  const toggle = (item) =>
    guard(() => updateDoc(doc(familyRef, 'trips', trip.id, 'packing', item.id), { isPacked: !item.isPacked }), 'שגיאה בעדכון הפריט.');

  const saveEdit = (item) =>
    guard(async () => {
      await setDoc(doc(familyRef, 'trips', trip.id, 'packing', item.id), item);
      rememberEquip(item.title);
      setEditing(null);
    }, 'שגיאה בשמירת הפריט.');

  const removeEdit = () => {
    if (!window.confirm('למחוק את הפריט?')) return;
    guard(async () => {
      await deleteDoc(doc(familyRef, 'trips', trip.id, 'packing', editing.id));
      setEditing(null);
    }, 'שגיאה במחיקת הפריט.');
  };

  // טבלה: וי | שם הפריט | כמות | של מי. לחיצה על שורה פותחת עריכה
  const gridCols = 'grid-cols-[1.5rem_minmax(0,1fr)_2.25rem_4.5rem]';
  const renderRow = (item) => {
    const own = item.assignedTo && item.assignedTo !== SHARED;
    return (
      <TableRow key={item.id} gridCols={gridCols} onOpen={() => setEditing({ ...item })}>
        <CheckCell checked={item.isPacked} onToggle={() => toggle(item)} labelOn="סמן כלא ארוז" labelOff="סמן כארוז" />
        <div className="min-w-0">
          <div className={`truncate text-sm font-bold ${item.isPacked ? 'text-slate-400 line-through' : 'text-slate-900'}`} title={item.title}>{item.title}</div>
          {item.category && <div className="truncate text-[11px] text-slate-500">{item.category}</div>}
        </div>
        <div className="text-center text-sm font-bold text-slate-700">{item.quantity || '1'}</div>
        <div className="truncate text-center text-[11px] font-semibold text-sky-800">
          {own ? partyOrParticipant(trip, item.assignedTo) : <span className="text-slate-400">משותף</span>}
        </div>
      </TableRow>
    );
  };

  const header = (
    <div className={`grid ${gridCols} items-center gap-x-1.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-500`}>
      <span />
      <span>פריט</span>
      <span className="text-center">כמות</span>
      <span className="text-center">של מי</span>
    </div>
  );

  return (
    <div className="space-y-3">
      {!isGuest && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setListSheet('load')} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <FolderOpen className="h-3.5 w-3.5" /> טען רשימה שמורה{savedLists.length ? ` (${savedLists.length})` : ''}
          </button>
          {items.length > 0 && (
            <button type="button" onClick={() => setListSheet('save')} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Save className="h-3.5 w-3.5" /> שמור כרשימה לטיולים הבאים
            </button>
          )}
        </div>
      )}
      {items.length > 0 && <ProgressBar done={done} total={items.length} />}

      <form onSubmit={addItem} className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <div className="relative min-w-0 flex-1">
          <ProductInput
            names={equipNames}
            value={title}
            onChange={setTitle}
            placeholder="הוסף פריט לאריזה..."
            className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          aria-label="של מי הפריט"
          className="w-20 shrink-0 rounded-xl border border-slate-300 bg-slate-50 px-1.5 py-2 text-xs font-semibold text-slate-700 sm:w-28 sm:text-sm"
        >
          <option value={SHARED}>משותף</option>
          {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <QtyStepper qty={quantity} setQty={setQuantity} />
        <button type="submit" disabled={!title.trim()} title="הוסף לרשימת הציוד" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-300" aria-label="הוסף">
          <Plus className="h-4 w-4" />
        </button>
      </form>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <Backpack className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">רשימת הציוד ריקה</p>
          <p className="mt-1 text-xs text-slate-500">הוסיפו פריטים לאריזה, עם כמות ושל מי הם.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {header}
          {open.map(renderRow)}
          {packed.length > 0 && (
            <>
              <div className="border-y border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold text-slate-400">ארוז ({packed.length})</div>
              {packed.map(renderRow)}
            </>
          )}
        </div>
      )}

      {listSheet === 'save' && <SaveListSheet kind="ציוד" note="'של מי' וסימוני 'ארוז' לא נשמרים." count={items.length} onClose={() => setListSheet(null)} onSave={saveList} />}
      {listSheet === 'load' && <LoadListSheet kind="ציוד" lists={savedLists} onClose={() => setListSheet(null)} onLoad={loadList} onDelete={deleteList} />}
      {editing && <PackingForm initial={editing} trip={trip} onClose={() => setEditing(null)} onSave={saveEdit} onDelete={removeEdit} />}
    </div>
  );
}

// בורר כמות קטן, כמו בלשונית הקניות הרגילה
function QtyStepper({ qty, setQty }) {
  return (
    <div className="flex shrink-0 items-center rounded-xl border border-slate-300 bg-slate-50 p-0.5">
      <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="הפחת כמות" className="flex h-7 w-6 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900">
        <Minus className="h-3 w-3" />
      </button>
      <span className="min-w-[1.4rem] text-center text-xs font-bold text-slate-900 sm:text-sm">{qty}</span>
      <button type="button" onClick={() => setQty((q) => q + 1)} aria-label="הוסף כמות" className="flex h-7 w-6 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900">
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}

function ShoppingForm({ initial, trip, onClose, onSave, onDelete }) {
  const [item, setItem] = useState({ ...initial, price: initial.price === undefined || initial.price === '' ? '' : String(initial.price) });
  const set = (patch) => setItem((prev) => ({ ...prev, ...patch }));
  const parties = getParties(trip);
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
            onClick={() => onSave({ ...item, title: item.title.trim(), quantity: (item.quantity || '').trim(), price: item.price === '' ? '' : Number(item.price) })}
            className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            שמור
          </button>
        </>
      }
    >
      <Field label="פריט">
        <input value={item.title} onChange={(e) => set({ title: e.target.value })} className={fieldClass} />
      </Field>
      <Field label="כמות">
        <input value={item.quantity || ''} onChange={(e) => set({ quantity: e.target.value })} className={fieldClass} />
      </Field>
      <Field label="מי אחראי לקנות ולשלם?">
        <select value={item.assignedTo || ''} onChange={(e) => set({ assignedTo: e.target.value })} className={fieldClass}>
          <option value="">ללא</option>
          {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="מחיר (אחרי שנקנה)">
          <input type="number" inputMode="decimal" min="0" step="any" value={item.price} onChange={(e) => set({ price: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="מטבע">
          <select value={item.currency || 'ILS'} onChange={(e) => set({ currency: e.target.value })} className={fieldClass}>
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyLabel(c.code)}</option>)}
          </select>
        </Field>
      </div>
      <p className="text-xs text-slate-500">פריט שנקנה, עם מחיר ואחראי, נספר אוטומטית בהוצאות הטיול: האחראי שילם, והסכום מתחלק שווה בין כל המשתתפים בהוצאות.</p>
    </TripSheet>
  );
}

function SaveListSheet({ count, onClose, onSave, kind = 'קניות', note = 'המחירים, האחראים וסימוני "נקנה" לא נשמרים.' }) {
  const [name, setName] = useState('');
  return (
    <TripSheet
      title={`שמירת רשימת ${kind}`}
      onClose={onClose}
      footer={
        <button
          type="button"
          disabled={!name.trim()}
          onClick={() => onSave(name.trim())}
          className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
        >
          שמור
        </button>
      }
    >
      <Field label="שם הרשימה">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: קניות לטיול משפחתי" className={fieldClass} autoFocus />
      </Field>
      <p className="text-xs text-slate-500">נשמרים {count} פריטים (שם וכמות). {note} אפשר לטעון את הרשימה בכל טיול.</p>
    </TripSheet>
  );
}

function LoadListSheet({ lists, onClose, onLoad, onDelete, kind = 'קניות' }) {
  return (
    <TripSheet title={`רשימות ${kind} שמורות`} onClose={onClose}>
      {lists.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">אין עדיין רשימות שמורות. בטיול עם רשימה אפשר ללחוץ "שמור כרשימה".</p>
      ) : (
        <div className="space-y-2">
          {lists.map((l) => (
            <div key={l.id} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-slate-900">{l.name}</div>
                  <div className="truncate text-xs text-slate-500">{(l.items || []).length} פריטים: {(l.items || []).slice(0, 4).map((i) => i.title).join(', ')}{(l.items || []).length > 4 ? '…' : ''}</div>
                </div>
                <button type="button" onClick={() => onLoad(l)} className="shrink-0 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700">טען</button>
                <button type="button" onClick={() => onDelete(l)} className="shrink-0 rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" aria-label={`מחק את ${l.name}`}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
          <p className="text-xs text-slate-500">הטעינה מוסיפה את הפריטים לרשימה הנוכחית, בלי כפילויות.</p>
        </div>
      )}
    </TripSheet>
  );
}

// רשימת קניות לטיול: נפרדת מהקניות הרגילות של הבית. פריט שנקנה עם מחיר ואחראי נספר בהוצאות
export function TripShoppingList({ trip, familyRef, items, onSaveRate, isGuest = false }) {
  const [title, setTitle] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [assignTo, setAssignTo] = useState('');
  const [editing, setEditing] = useState(null);
  const [listSheet, setListSheet] = useState(null); // 'save' | 'load'
  const [catalog, setCatalog] = useState([]);
  const [savedLists, setSavedLists] = useState([]);
  const parties = getParties(trip);

  // קטלוג המוצרים של המשפחה (אותם מוצרים כמו בקניות הבית) ורשימות קניות שמורות. אורח לא קורא אותם (הרשאות)
  useEffect(() => {
    if (isGuest) return undefined;
    const noop = () => {};
    const u1 = onSnapshot(collection(familyRef, 'product_catalog'), (snap) => setCatalog(snap.docs.map((d) => d.data())), noop);
    const u2 = onSnapshot(
      collection(familyRef, 'trip_shopping_lists'),
      (snap) => setSavedLists(snap.docs.map((d) => d.data()).sort((a, b) => (b.created_at || 0) - (a.created_at || 0))),
      noop
    );
    return () => { u1(); u2(); };
  }, [familyRef, isGuest]);
  const productNames = useMemo(() => [...catalog.map((c) => c.name), ...items.map((i) => i.title)], [catalog, items]);

  // המוצר נשמר גם בקטלוג המשפחתי, כדי שיופיע בהשלמה גם בקניות הבית
  const rememberProduct = (name) => {
    if (isGuest || findProduct(catalog, name)) return;
    const id = catalogIdForName(name);
    setDoc(doc(familyRef, 'product_catalog', id), { id, name, category: 'כללי' }, { merge: true }).catch(() => {});
  };

  const { open, bought } = useMemo(() => {
    const byOrder = (a, b) => (a.created_at || 0) - (b.created_at || 0);
    return {
      open: items.filter((i) => !i.isBought).sort(byOrder),
      bought: items.filter((i) => i.isBought).sort(byOrder),
    };
  }, [items]);

  const itemRef = (id) => doc(familyRef, 'trips', trip.id, 'shopping', id);

  // פריט במטבע זר שנקנה: דואגים שיהיה שער ליום הקנייה
  const ensureRate = async (item, date) => {
    const cur = item.currency || 'ILS';
    if (cur === 'ILS' || !(Number(item.price) > 0) || getExactRate(trip, cur, date)) return;
    try {
      const rate = await fetchRateToIls(cur, date);
      await onSaveRate(date, cur, rate);
    } catch {
      // בלי שער הפריט יסומן בלשונית ההוצאות כחסר שער
    }
  };

  const addItem = (e) => {
    e.preventDefault();
    const typed = title.trim();
    if (!typed) return;
    // שם קיים בקטלוג (בכתיב אחר) מוחלף בשם הקיים
    const text = findProduct(catalog, typed)?.name || typed;
    const qtyNum = Math.max(1, Number(quantity) || 1);
    setTitle('');
    setQuantity(1);
    // אותו פריט שעדיין לא נקנה ברשימה: מגדילים כמות במקום להוסיף שורה כפולה
    const dup = open.find((i) => normalizeProductName(i.title) === normalizeProductName(text));
    if (dup) {
      guard(() => updateDoc(itemRef(dup.id), { quantity: String((Number(dup.quantity) || 1) + qtyNum) }), 'שגיאה בעדכון הפריט.');
      return;
    }
    const id = newId('shop');
    const qty = qtyNum > 1 ? String(qtyNum) : '';
    rememberProduct(text);
    guard(
      () => setDoc(itemRef(id), { id, title: text, quantity: qty, assignedTo: assignTo, price: '', currency: 'ILS', isBought: false, created_at: Date.now() }),
      'שגיאה בהוספת הפריט.'
    );
  };

  // רשימות שמורות: שומרים את הפריטים (שם וכמות, בלי מחיר ובלי סימון "נקנה") וטוענים אותם לטיול אחר
  const saveList = (name) =>
    guard(async () => {
      const id = newId('shoplist');
      await setDoc(doc(familyRef, 'trip_shopping_lists', id), {
        id,
        name,
        created_at: Date.now(),
        items: items.map((i) => ({ title: i.title, quantity: i.quantity || '' })),
      });
      setListSheet(null);
    }, 'שגיאה בשמירת הרשימה.');

  const loadList = (list) =>
    guard(async () => {
      const have = new Set(items.map((i) => normalizeProductName(i.title)));
      let n = 0;
      for (const it of list.items || []) {
        const key = normalizeProductName(it.title);
        if (!key || have.has(key)) continue;
        have.add(key);
        const id = newId('shop');
        await setDoc(itemRef(id), { id, title: it.title, quantity: it.quantity || '', assignedTo: '', price: '', currency: 'ILS', isBought: false, created_at: Date.now() + n });
        n += 1;
      }
      setListSheet(null);
    }, 'שגיאה בטעינת הרשימה.');

  const deleteList = (list) => {
    if (!window.confirm(`למחוק את הרשימה "${list.name}"?`)) return;
    guard(() => deleteDoc(doc(familyRef, 'trip_shopping_lists', list.id)), 'שגיאה במחיקת הרשימה.');
  };

  const toggle = (item) =>
    guard(async () => {
      const nowBought = !item.isBought;
      const boughtDate = nowBought ? item.boughtDate || getTodayStr() : item.boughtDate || '';
      await updateDoc(itemRef(item.id), { isBought: nowBought, boughtDate });
      if (nowBought) await ensureRate(item, boughtDate);
    }, 'שגיאה בעדכון הפריט.');

  const saveEdit = (item) =>
    guard(async () => {
      const boughtDate = item.isBought ? item.boughtDate || getTodayStr() : item.boughtDate || '';
      const next = { ...item, boughtDate, currency: item.currency || 'ILS' };
      await setDoc(itemRef(item.id), next);
      rememberProduct(next.title);
      setEditing(null);
      if (next.isBought) await ensureRate(next, boughtDate);
    }, 'שגיאה בשמירת הפריט.');

  const removeEdit = () => {
    if (!window.confirm('למחוק את הפריט?')) return;
    guard(async () => {
      await deleteDoc(itemRef(editing.id));
      setEditing(null);
    }, 'שגיאה במחיקת הפריט.');
  };

  // טבלה: וי | שם הפריט | כמות | אחראי | מחיר. העמודות קבועות כדי שהכול יישר. לחיצה על שורה פותחת עריכה
  const hasPrice = items.some((i) => Number(i.price) > 0);
  const gridCols = hasPrice
    ? 'grid-cols-[1.5rem_minmax(0,1fr)_2.25rem_4.25rem_4rem]'
    : 'grid-cols-[1.5rem_minmax(0,1fr)_2.25rem_4.5rem]';

  const renderRow = (item) => {
    const counted = item.isBought && Number(item.price) > 0 && item.assignedTo;
    return (
      <TableRow key={item.id} gridCols={gridCols} onOpen={() => setEditing({ ...item })}>
        <CheckCell checked={item.isBought} onToggle={() => toggle(item)} labelOn="סמן כלא נקנה" labelOff="סמן כנקנה" />
        <div className="truncate text-sm font-bold text-slate-900" title={item.title}>
          {item.title}
        </div>
        <div className="text-center text-sm font-bold text-slate-700">{item.quantity || '1'}</div>
        <div className="truncate text-center text-[11px] font-semibold text-sky-800" title={item.assignedTo ? partyName(trip, item.assignedTo) : ''}>
          {item.assignedTo ? partyName(trip, item.assignedTo) : <span className="text-slate-300">—</span>}
        </div>
        {hasPrice && (
          <div className={`text-center text-[11px] font-semibold ${counted ? 'text-emerald-600' : 'text-slate-500'}`} title={counted ? 'נספר בהוצאות' : ''}>
            {Number(item.price) > 0 ? formatMoney(item.price, item.currency || 'ILS') : ''}
          </div>
        )}
      </TableRow>
    );
  };

  const header = (
    <div className={`grid ${gridCols} items-center gap-x-1.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-500`}>
      <span />
      <span>פריט</span>
      <span className="text-center">כמות</span>
      <span className="text-center">אחראי</span>
      {hasPrice && <span className="text-center">מחיר</span>}
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">קניות לטיול בלבד (מזון, מתנות, ציוד שחסר). הרשימה הזו לא מתערבבת עם קניות הבית.</p>
      {!isGuest && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setListSheet('load')} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <FolderOpen className="h-3.5 w-3.5" /> טען רשימה שמורה{savedLists.length ? ` (${savedLists.length})` : ''}
          </button>
          {items.length > 0 && (
            <button type="button" onClick={() => setListSheet('save')} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Save className="h-3.5 w-3.5" /> שמור כרשימה לטיולים הבאים
            </button>
          )}
        </div>
      )}
      {items.length > 0 && <ProgressBar done={bought.length} total={items.length} />}

      <form onSubmit={addItem} className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <div className="relative min-w-0 flex-1">
          <ProductInput
            names={productNames}
            value={title}
            onChange={setTitle}
            placeholder="הוסף מוצר לקנייה..."
            className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={assignTo}
          onChange={(e) => setAssignTo(e.target.value)}
          aria-label="מי אחראי"
          className="w-20 shrink-0 rounded-xl border border-slate-300 bg-slate-50 px-1.5 py-2 text-xs font-semibold text-slate-700 sm:w-28 sm:text-sm"
        >
          <option value="">מי?</option>
          {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <QtyStepper qty={quantity} setQty={setQuantity} />
        <button type="submit" disabled={!title.trim()} title="הוסף לרשימת קניות" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-300" aria-label="הוסף">
          <Plus className="h-4 w-4" />
        </button>
      </form>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <ShoppingBasket className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">רשימת הקניות לטיול ריקה</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {header}
          {open.map(renderRow)}
          {bought.length > 0 && (
            <>
              <div className="border-y border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold text-slate-400">נקנה ({bought.length})</div>
              {bought.map(renderRow)}
            </>
          )}
        </div>
      )}

      {listSheet === 'save' && <SaveListSheet count={items.length} onClose={() => setListSheet(null)} onSave={saveList} />}
      {listSheet === 'load' && <LoadListSheet lists={savedLists} onClose={() => setListSheet(null)} onLoad={loadList} onDelete={deleteList} />}
      {editing && <ShoppingForm initial={editing} trip={trip} onClose={() => setEditing(null)} onSave={saveEdit} onDelete={removeEdit} />}
    </div>
  );
}
