import React, { useMemo, useState } from 'react';
import { suggestProducts } from '../utils/productCatalog';

// שדה שם מוצר עם השלמה מהקטלוג. חייב להיות בתוך אלמנט עם position: relative (התפריט נפתח מתחת לשדה).
// בחירה מהרשימה (לחיצה, או חצים + Enter) ממלאת את השם הקיים, כך שלא נוצר מוצר כפול בכתיב אחר
export default function ProductInput({ value, onChange, names, onPick, showOnEmpty = false, className, placeholder, onFocus, onBlur, ...rest }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const options = useMemo(() => (open ? suggestProducts(names, value, showOnEmpty && !value.trim() ? 8 : 6, showOnEmpty) : []), [open, names, value, showOnEmpty]);
  const listed = options.filter(Boolean);

  const pick = (name) => {
    onChange(name);
    setOpen(false);
    setActive(-1);
    onPick?.(name);
  };

  return (
    <>
      <input
        type="text"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        className={className}
        onFocus={(e) => { setOpen(true); onFocus?.(e); }}
        onBlur={(e) => { setOpen(false); setActive(-1); onBlur?.(e); }}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(-1); }}
        onKeyDown={(e) => {
          if (!listed.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % listed.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a <= 0 ? listed.length - 1 : a - 1)); }
          else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(listed[active]); }
          else if (e.key === 'Escape') setOpen(false);
        }}
        {...rest}
      />
      {listed.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg" role="listbox">
          {listed.map((name, i) => (
            <li key={name} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(name)}
                className={`block w-full px-3 py-2 text-start text-sm font-medium text-slate-800 ${i === active ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
