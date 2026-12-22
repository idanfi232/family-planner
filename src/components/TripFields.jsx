import React, { useState } from 'react';
import { ExternalLink, X, Phone, Plus, Navigation, Trash2, UserRound, ChevronDown, ChevronUp, Pencil, Wallet, StickyNote } from 'lucide-react';
import NoteViewer from './NoteViewer';
import { useBackHandler } from '../utils/backStack';
import { fieldClass } from './TripSheet';
import { safeUrl, formatMoney } from '../utils/trips';
import { mapsSearchUrl, wazeUrl, telHref, createEmptyContact, cleanContacts } from '../utils/tripContacts';

// שדות משותפים לטפסי הטיול (מלון, פעילות, רכב, טיסה): קישור, כתובת עם ניווט ואנשי קשר

const labelClass = 'block text-sm font-semibold text-slate-700';

const iconBtn =
  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-slate-500 hover:bg-slate-50';

// פס של חלונית בתכנון (טיסות / רכב / לינה): לחיצה על הפס פותחת וסוגרת, ולחצן + בכותרת מוסיף פריט
const STRIP_TONES = {
  sky: { box: 'border-sky-300', head: 'bg-sky-100 text-sky-900', body: 'bg-sky-50/40' },
  purple: { box: 'border-purple-300', head: 'bg-purple-100 text-purple-900', body: 'bg-purple-50/40' },
  emerald: { box: 'border-emerald-300', head: 'bg-emerald-100 text-emerald-900', body: 'bg-emerald-50/40' },
  slate: { box: 'border-slate-200', head: 'bg-white text-slate-900', body: 'bg-slate-50' },
};
// חלונית בתכנון (טיסות / רכב / לינה): הכותרת והתוכן באותו מסגרת. לחיצה על הכותרת פותחת וסוגרת, ולחצן + מוסיף פריט.
// התוכן (children) מוצג בתוך החלונית כשהיא פתוחה
export function PanelStrip({ icon: Icon, title, open, onToggle, onAdd, addLabel, tone = 'slate', children }) {
  const t = STRIP_TONES[tone];
  return (
    <div className={`overflow-hidden rounded-2xl border-2 shadow-2xs ${t.box}`}>
      <div className={`flex items-center gap-1 px-1 ${t.head}`}>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-2.5 text-start">
          <Icon className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-base font-bold">{title}</span>
          {open ? <ChevronUp className="h-4 w-4 shrink-0 opacity-60" /> : <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />}
        </button>
        {onAdd && (
          <button type="button" onClick={onAdd} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/80 text-current shadow-2xs hover:bg-white" aria-label={addLabel} title={addLabel}>
            <Plus className="h-5 w-5" />
          </button>
        )}
      </div>
      {open && children && <div className={`space-y-2 border-t border-black/5 p-2.5 ${t.body}`}>{children}</div>}
    </div>
  );
}

const boxTitle = 'flex items-center gap-1 text-[11px] font-bold text-slate-600';

// פרטים פתוחים (מלון, פעילות): 85% לפרטים מימין, 15% קבועים משמאל לאייקון העריכה, בלי קשר לתוכן
// עורך הערה במסך גדול: שמירה או ביטול
function NoteEditor({ title, initial, onSave, onClose }) {
  const [text, setText] = useState(initial || '');
  useBackHandler(true, onClose);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
          <h4 className="flex min-w-0 items-center gap-1.5 text-base font-bold text-slate-800">
            <StickyNote className="h-4 w-4 shrink-0 text-amber-600" />
            <span className="truncate">{title || 'הערה'}</span>
          </h4>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="סגור">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="הוסף הערה..."
            autoFocus={!initial}
            className="h-[50vh] w-full resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-base leading-relaxed text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">ביטול</button>
          <button type="button" onClick={() => { onSave(text.trim()); onClose(); }} className="rounded-xl bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700">שמור</button>
        </div>
      </div>
    </div>
  );
}

// note + noteTitle + onSaveNote: מתחת לעיפרון אייקון הערה (תמיד, אם אפשר לערוך) שפותח את ההערה במסך גדול לעריכה ושמירה.
// בלי onSaveNote האייקון מופיע רק כשיש הערה ופותח אותה לקריאה
export function DetailsLayout({ onEdit, editLabel, children, noBorder = false, note = '', noteTitle = 'הערה', onSaveNote }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const showNoteButton = Boolean(note) || Boolean(onSaveNote);
  return (
    <div className={`flex px-3 py-2 text-sm text-slate-600 ${noBorder ? '' : 'border-t border-slate-100'}`}>
      <div className="w-[85%] min-w-0 space-y-1.5">{children}</div>
      <div className="flex w-[15%] flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={onEdit}
          className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
          aria-label={editLabel}
          title="עריכה"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        {showNoteButton && (
          <button
            type="button"
            onClick={() => setNoteOpen(true)}
            className={`rounded-lg border p-1.5 ${note ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100' : 'border-slate-300 bg-white text-slate-500 hover:bg-slate-50'}`}
            aria-label={note ? 'הצג הערה' : 'הוסף הערה'}
            title={note ? 'הערה' : 'הוסף הערה'}
          >
            <StickyNote className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {noteOpen && (onSaveNote
        ? <NoteEditor title={noteTitle} initial={note} onSave={onSaveNote} onClose={() => setNoteOpen(false)} />
        : <NoteViewer title={noteTitle} notes={note} onClose={() => setNoteOpen(false)} />)}
    </div>
  );
}

// תיבת הוצאות (פעילות, מלון): תמיד מוצגת, עם לחצן + להוספה, ולחיצה על הוצאה פותחת אותה לעריכה
// subLabel(e): טקסט קטן אופציונלי מתחת לשם ההוצאה (למשל שם הפעילות)
export function ExpenseBox({ expenses, onAdd, onEdit, subLabel }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
      <div className="flex items-center justify-between gap-1">
        <span className={boxTitle}><Wallet className="h-3 w-3" /> הוצאות</span>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            aria-label="הוסף הוצאה"
            title="הוסף הוצאה"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {expenses.length === 0 ? (
        <div className="text-sm text-slate-400">אין הוצאות</div>
      ) : (
        <div className="mt-1 space-y-0.5">
          {expenses.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => onEdit?.(e)}
              className="flex w-full items-center justify-between gap-2 text-start text-sm text-slate-700 hover:text-slate-900"
            >
              {subLabel?.(e) ? (
                // שם הפעילות באותה שורה של ההוצאה, וחתוך (…) אם ארוך
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="min-w-0 truncate font-semibold">{e.title}</span>
                  <span className="max-w-[45%] shrink-0 truncate text-[11px] font-semibold text-indigo-600">{subLabel(e)}</span>
                </span>
              ) : (
                <span className="min-w-0 break-words font-semibold">{e.title}</span>
              )}
              <span className="shrink-0 font-bold">{formatMoney(e.amount, e.currency || 'ILS')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// שדה קישור: אפשר לפתוח את הקישור (כשהוא תקין) ולנקות אותו
export function LinkField({ label, value, onChange, placeholder = 'https://' }) {
  const url = safeUrl(value);
  return (
    <div>
      <div className={labelClass}>{label}</div>
      <div className="mt-1 flex items-center gap-1.5">
        <input
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          dir="ltr"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
        />
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className={`${iconBtn} border-sky-300 text-sky-700`} aria-label="פתח את הקישור" title="פתח את הקישור">
            <ExternalLink className="h-4 w-4" />
          </a>
        )}
        {value && (
          <button type="button" onClick={() => onChange('')} className={`${iconBtn} border-slate-300 hover:text-rose-600`} aria-label="נקה את הקישור" title="נקה את הקישור">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

// קישורי ניווט למקום (מפות ו-Waze). place = כתובת או שם מקום
export function NavLinks({ place, className = '' }) {
  const q = (place || '').trim();
  if (!q) return null;
  const chip = 'inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100';
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      <a href={mapsSearchUrl(q)} target="_blank" rel="noopener noreferrer" className={chip}>
        <Navigation className="h-3 w-3" /> מפות
      </a>
      <a href={wazeUrl(q)} target="_blank" rel="noopener noreferrer" className={chip}>
        <Navigation className="h-3 w-3" /> Waze
      </a>
    </span>
  );
}

// שדה כתובת / מקום עם כפתורי ניווט (מופיעים כשיש טקסט)
export function AddressField({ label, value, onChange, placeholder, navPlace }) {
  return (
    <div>
      <div className={labelClass}>{label}</div>
      <input
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={fieldClass}
      />
      {(navPlace ?? value) && <NavLinks place={navPlace ?? value} className="mt-1.5" />}
    </div>
  );
}

// אנשי קשר: שם וטלפון, ואפשר להוסיף טלפון נוסף לכל איש קשר
export function ContactsField({ value, onChange }) {
  const list = Array.isArray(value) ? value : [];
  const update = (id, patch) => onChange(list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const setPhone = (c, i, text) => update(c.id, { phones: c.phones.map((p, j) => (j === i ? text : p)) });
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className={labelClass}>אנשי קשר</div>
        <button
          type="button"
          onClick={() => onChange([...list, createEmptyContact()])}
          className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100"
        >
          <Plus className="h-3.5 w-3.5" /> הוסף איש קשר
        </button>
      </div>
      {list.map((c) => {
        const phones = c.phones && c.phones.length ? c.phones : [''];
        return (
          <div key={c.id} className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
            <div className="flex items-center gap-1.5">
              <input
                value={c.name || ''}
                onChange={(e) => update(c.id, { name: e.target.value })}
                placeholder="שם איש הקשר"
                aria-label="שם איש הקשר"
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
              />
              <button type="button" onClick={() => onChange(list.filter((x) => x.id !== c.id))} className={`${iconBtn} border-slate-300 hover:text-rose-600`} aria-label="הסר איש קשר" title="הסר איש קשר">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            {phones.map((p, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  value={p}
                  onChange={(e) => setPhone({ ...c, phones }, i, e.target.value)}
                  placeholder="טלפון"
                  aria-label="טלפון"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
                {p && (
                  <a href={telHref(p)} className={`${iconBtn} border-emerald-300 text-emerald-700`} aria-label="התקשר" title="התקשר">
                    <Phone className="h-4 w-4" />
                  </a>
                )}
                {phones.length > 1 && (
                  <button type="button" onClick={() => update(c.id, { phones: phones.filter((_, j) => j !== i) })} className={`${iconBtn} border-slate-300 hover:text-rose-600`} aria-label="הסר טלפון" title="הסר טלפון">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => update(c.id, { phones: [...phones, ''] })}
              className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline"
            >
              <Plus className="h-3 w-3" /> הוסף טלפון נוסף
            </button>
          </div>
        );
      })}
      {list.length === 0 && <p className="text-xs text-slate-400">אפשר להוסיף שם וטלפון, למשל של המלון או של המשכיר.</p>}
    </div>
  );
}

// הצגת אנשי קשר בכרטיס: שם וטלפונים שלוחצים עליהם כדי להתקשר
export function ContactsView({ contacts }) {
  const list = cleanContacts(contacts);
  if (list.length === 0) return null;
  return (
    <div className="space-y-1.5 text-sm text-slate-600">
      {list.map((c) => (
        <div key={c.id}>
          <div className="flex items-center gap-1.5">
            <UserRound className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="font-semibold text-slate-700">{c.name || 'איש קשר'}</span>
          </div>
          {/* הטלפונים אחד מתחת לשני, מיושרים מתחת לשם */}
          <div className="ps-[22px]">
            {c.phones.map((p) => (
              <a key={p} href={telHref(p)} dir="ltr" className="flex w-fit items-center gap-1.5 py-0.5 font-semibold text-emerald-700 hover:underline">
                <Phone className="h-4 w-4 shrink-0" />{p}
              </a>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
