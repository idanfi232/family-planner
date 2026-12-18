// קטלוג המוצרים של המשפחה (families/{id}/product_catalog) משותף לקניות הבית ולקניות הטיול.
// כאן ההשוואה בין שמות, כדי ש"חלב", "חלב " ו-"חָלָב" יהיו אותו פריט ולא יוצרו כפילויות.

const FINAL_LETTERS = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

export const normalizeProductName = (name = '') =>
  String(name)
    .normalize('NFC')
    .replace(/[\u0591-\u05C7]/g, '') // ניקוד וטעמים
    .replace(/["'`״׳"”“’‘.,;:!?()[\]{}\-_/\\]/g, ' ')
    .replace(/[ךםןףץ]/g, (c) => FINAL_LETTERS[c])
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');

export const findProduct = (list, name) => {
  const key = normalizeProductName(name);
  return key ? list.find((item) => normalizeProductName(item.name) === key) : undefined;
};

// מזהה קבוע לפי השם: שתי הוספות מהירות של אותו מוצר כותבות לאותו מסמך ולא יוצרות כפילות
export const catalogIdForName = (name) => {
  const key = normalizeProductName(name);
  let h = 5381;
  for (let i = 0; i < key.length; i += 1) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return `cat_${h.toString(36)}_${key.length}`;
};

// הצעות להשלמה: קודם שמות שמתחילים בטקסט, אחריהם שמות שמכילים אותו. בלי כפילויות
export const suggestProducts = (names, query, limit = 6, allowEmpty = false) => {
  const q = normalizeProductName(query);
  if (!q && !allowEmpty) return [];
  const seen = new Set();
  const starts = [];
  const contains = [];
  names.forEach((raw) => {
    const name = typeof raw === 'string' ? raw : raw?.name;
    const key = normalizeProductName(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    if (!q) starts.push(name);
    else if (key.startsWith(q)) starts.push(name);
    else if (key.split(' ').some((w) => w.startsWith(q)) || key.includes(q)) contains.push(name);
  });
  const out = [...starts, ...contains];
  if (!q) out.sort((a, b) => a.localeCompare(b, 'he'));
  return out.slice(0, limit);
};
