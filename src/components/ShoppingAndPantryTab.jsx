import React, { useState, useEffect, useMemo, useRef, useCallback, Fragment } from 'react';
import { findProduct, catalogIdForName, normalizeProductName } from '../utils/productCatalog';
import ProductInput from './ProductInput';
import { useSharedNames, rememberSharedName } from '../utils/sharedCatalog';
import { collection, onSnapshot, doc, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { ShoppingCart, Home, Plus, Minus, Check, Trash2, AlertTriangle, X, CheckCircle2, Tag, FolderPlus, ChevronDown } from 'lucide-react';
import { useBackHandler } from '../utils/backStack';

const GENERAL_CATEGORY = 'כללי';

const DEFAULT_CATEGORIES = [
  'ירקות ופירות',
  'חלב, ביצים ומעדנייה',
  'בשר, עוף ודגים',
  'מאפים ולחם',
  'יבשים, פסטה ושימורים',
  'חטיפים, ממתקים ודגני בוקר',
  'משקאות',
  'קפואים',
  'ניקיון וכביסה',
  'פארם, תינוקות ובעלי חיים',
  GENERAL_CATEGORY,
];

// פירות וירקות נספרים בדרך כלל לא ביחידות: ברירת המחדל שלהם במלאי היא סימון יש / אין
const PRODUCE_CATEGORY = 'ירקות ופירות';

const COLLAPSED_KEY = 'family-planner-shopping-collapsed';

const normalizeItemName = (name = '') => name.trim().toLowerCase().replace(/\s+/g, ' ');

const normalizeCategoryName = (cat = '') => {
  const clean = String(cat || '').trim().replace(/\s+/g, ' ');
  if (!clean || clean === 'כללי / אחר') return GENERAL_CATEGORY;
  return clean;
};

// האם הפריט במלאי מנוהל כ"יש / אין" (ולא ככמות). אם נבחר מצב ידני - הוא קובע, אחרת לפי הקטגוריה
const isFlagItem = (item) =>
  item.track_mode ? item.track_mode === 'flag' : normalizeCategoryName(item.category) === PRODUCE_CATEGORY;

// פריט ברשימה לפי שם (בלי תלות ברווחים ובאותיות גדולות/קטנות)
const findByName = findProduct;

// מסמכי המוצרים מ-Firestore עם קטגוריה מנורמלת, ממוינים לפי שם
const toSortedItems = (snap) => {
  const list = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ...data,
      category: normalizeCategoryName(data.category),
    };
  });
  list.sort((a, b) => a.name.localeCompare(b.name, 'he'));
  return list;
};

// בזמן חיפוש מציגים רק את ההתאמות הראשונות, כדי שהתוצאות ייכנסו במסך שנשאר מעל המקלדת
const PANTRY_SEARCH_LIMIT = 6;

// מצב המלאי של פריט קובע את צבעי השורה, השם והכמות
const STOCK_STYLES = {
  out: { row: 'border-rose-200 bg-rose-50/70', name: 'text-rose-900', qty: 'text-rose-700' },
  low: { row: 'border-amber-300 bg-amber-50/70', name: 'text-amber-950', qty: 'text-amber-800' },
  ok: { row: 'border-slate-200/80 bg-white', name: 'text-slate-800', qty: 'text-slate-900' },
};

// בורר כמות קטן לשדה ההוספה (מינימום 1)
function NewItemQtyStepper({ qty, setQty }) {
  return (
    <div className="flex items-center rounded-xl border border-slate-300 bg-slate-50 p-0.5 shrink-0">
      <button
        type="button"
        onClick={() => setQty(q => Math.max(1, (Number(q) || 1) - 1))}
        title="הפחת כמות להוספה"
        className="flex h-7 w-6 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900"
      >
        <Minus className="h-3 w-3" />
      </button>
      <span className="min-w-[1.4rem] text-center text-xs sm:text-sm font-bold text-slate-900">
        {Math.max(1, Number(qty) || 1)}
      </span>
      <button
        type="button"
        onClick={() => setQty(q => Math.max(1, Number(q) || 1) + 1)}
        title="הוסף כמות להוספה"
        className="flex h-7 w-6 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900"
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}

// שורת "מסנן לפי" מתחת לשדה החיפוש, עם כפתור לניקוי הסינון
function FilterBanner({ query, onClear, clearClassName }) {
  return (
    <div className="mt-2.5 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 border border-slate-200/80">
      <span>
        מסנן לפי: <strong className="text-slate-800">&ldquo;{query}&rdquo;</strong>
      </span>
      <button type="button" onClick={onClear} className={clearClassName}>
        הצג הכל
      </button>
    </div>
  );
}

export default function ShoppingAndPantryTab({ familyRef }) {
  const [subTab, setSubTab] = useState('pantry'); // 'pantry' (ברירת מחדל) | 'shopping'

  const [pantryItems, setPantryItems] = useState([]);
  const [shoppingItems, setShoppingItems] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [customCategories, setCustomCategories] = useState([]);

  const addingRef = useRef(new Set());
  const sharedProducts = useSharedNames('product');
  const seededRef = useRef(false);
  const [newShoppingName, setNewShoppingName] = useState('');
  const [newShoppingQty, setNewShoppingQty] = useState(1);

  const [newPantryName, setNewPantryName] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [showAllPantry, setShowAllPantry] = useState(false);
  const [newPantryQty, setNewPantryQty] = useState(1);
  const [pantryError, setPantryError] = useState('');

  const [restockPrompt, setRestockPrompt] = useState(null);
  const [addedToast, setAddedToast] = useState(null);

  // ניהול פריט פתוח להצגת שם מלא + בחירה/הוספת קטגוריה
  const [expandedItemKey, setExpandedItemKey] = useState(null);
  // קטגוריות סגורות (נשמר במכשיר)
  const [collapsedCategories, setCollapsedCategories] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY)) || []);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsedCategories]));
  }, [collapsedCategories]);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [creatingCategoryForKey, setCreatingCategoryForKey] = useState(null);
  useBackHandler(subTab !== 'pantry', () => setSubTab('pantry'));
  useBackHandler(Boolean(restockPrompt), () => setRestockPrompt(null));

  // מעקב אחר נקודת התחלה של החלקה (Swipe) במובייל
  const touchStartRef = useRef(null);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showAddedFeedback = (itemName) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setAddedToast(itemName);
    toastTimerRef.current = setTimeout(() => {
      setAddedToast(null);
    }, 2500);
  };

  const handleTouchStart = (e) => {
    // צביטה לזום או גרירה של מסך מוגדל אינן החלקה בין מסכים
    if (e.touches.length !== 1 || window.visualViewport?.scale > 1.01) {
      touchStartRef.current = null;
      return;
    }
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchEnd = (e) => {
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const deltaX = e.changedTouches[0].clientX - touchStartRef.current.x;
    const deltaY = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY) * 1.5) {
      return;
    }

    if (deltaX < 0 && subTab === 'pantry') {
      setSubTab('shopping');
    } else if (deltaX > 0 && subTab === 'shopping') {
      setSubTab('pantry');
    }
  };

  useEffect(() => {
    const unsubPantry = onSnapshot(collection(familyRef, 'pantry_items'), (snap) => setPantryItems(toSortedItems(snap)));
    const unsubShopping = onSnapshot(collection(familyRef, 'shopping_items'), (snap) => setShoppingItems(toSortedItems(snap)));
    const unsubCatalog = onSnapshot(collection(familyRef, 'product_catalog'), (snap) => setCatalog(toSortedItems(snap)));

    const unsubCategories = onSnapshot(collection(familyRef, 'product_categories'), (snap) => {
      const names = snap.docs
        .map(d => normalizeCategoryName(d.data()?.name || d.id))
        .filter(Boolean);
      setCustomCategories(Array.from(new Set(names)));
    });

    return () => {
      unsubPantry();
      unsubShopping();
      unsubCatalog();
      unsubCategories();
    };
  }, [familyRef]);

  const allCategories = useMemo(() => {
    const baseWithoutGeneral = DEFAULT_CATEGORIES.filter(c => c !== GENERAL_CATEGORY);
    const extras = new Set([
      ...customCategories,
      ...pantryItems.map(i => normalizeCategoryName(i.category)),
      ...shoppingItems.map(i => normalizeCategoryName(i.category)),
      ...catalog.map(i => normalizeCategoryName(i.category)),
    ]);

    extras.delete(GENERAL_CATEGORY);
    baseWithoutGeneral.forEach(c => extras.delete(c));

    const sortedExtras = Array.from(extras).sort((a, b) => a.localeCompare(b, 'he'));
    return [...baseWithoutGeneral, ...sortedExtras, GENERAL_CATEGORY];
  }, [customCategories, pantryItems, shoppingItems, catalog]);

  const resolveCategoryForName = (rawName, explicitCategory = null) => {
    if (explicitCategory) {
      return normalizeCategoryName(explicitCategory);
    }
    for (const list of [pantryItems, shoppingItems, catalog]) {
      const match = findByName(list, rawName);
      if (match?.category) return normalizeCategoryName(match.category);
    }
    return GENERAL_CATEGORY;
  };

  const saveToCatalog = async (rawName, category = GENERAL_CATEGORY) => {
    const cleanName = rawName.trim();
    if (!cleanName) return;
    const cleanCategory = normalizeCategoryName(category);
    const existing = findByName(catalog, cleanName);
    rememberSharedName('product', cleanName, sharedProducts);

    if (!existing) {
      // מזהה לפי השם: הוספה כפולה מהירה של אותו מוצר לא יוצרת שני מסמכים
      const id = catalogIdForName(cleanName);
      await setDoc(doc(familyRef, 'product_catalog', id), { id, name: cleanName, category: cleanCategory }, { merge: true });
    } else if (cleanCategory !== GENERAL_CATEGORY || !existing.category) {
      await updateDoc(doc(familyRef, 'product_catalog', existing.id), { category: cleanCategory });
    }
  };

  const ensureCategoryExists = async (rawCategory) => {
    const cleanCat = normalizeCategoryName(rawCategory);
    if (!cleanCat || cleanCat === GENERAL_CATEGORY || DEFAULT_CATEGORIES.includes(cleanCat)) {
      return cleanCat || GENERAL_CATEGORY;
    }

    const alreadyInCustom = customCategories.some(
      c => normalizeItemName(c) === normalizeItemName(cleanCat)
    );
    if (!alreadyInCustom) {
      const docId = `cat_group_${encodeURIComponent(normalizeItemName(cleanCat))}`;
      await setDoc(doc(familyRef, 'product_categories', docId), {
        name: cleanCat,
        createdAt: Date.now(),
      }, { merge: true });
    }
    return cleanCat;
  };

  const handleAssignItemCategory = async (targetCollection, item, rawCategory) => {
    const cleanCat = await ensureCategoryExists(rawCategory);
    await updateDoc(doc(familyRef, targetCollection, item.id), {
      category: cleanCat,
    });
    await saveToCatalog(item.name, cleanCat);
  };

  const handleCreateAndAssignCategory = async (e, targetCollection, item, itemKey) => {
    e.preventDefault();
    const trimmed = newCategoryDraft.trim();
    if (!trimmed) return;
    await handleAssignItemCategory(targetCollection, item, trimmed);
    setNewCategoryDraft('');
    setCreatingCategoryForKey(null);
    setExpandedItemKey(itemKey);
  };

  const toggleItemExpansion = (itemKey) => {
    setCreatingCategoryForKey(null);
    setNewCategoryDraft('');
    setExpandedItemKey(prev => (prev === itemKey ? null : itemKey));
  };

  const handleAddShoppingItem = async (e, overrideName = null, overrideQty = 1, notifyUser = false, overrideCategory = null) => {
    if (e) e.preventDefault();
    const name = (overrideName !== null ? overrideName : newShoppingName).trim();
    const qty = Math.max(1, Number(overrideName !== null ? overrideQty : newShoppingQty) || 1);
    if (!name) return;
    // לחיצה כפולה מהירה לא מוסיפה את אותו פריט פעמיים (המצב מהשרת מתעדכן רק אחרי הכתיבה)
    const lockKey = normalizeProductName(name);
    if (addingRef.current.has(lockKey)) return;
    addingRef.current.add(lockKey);
    try {
    const existing = findByName(shoppingItems, name);
    const resolvedCat = resolveCategoryForName(name, overrideCategory || existing?.category);

    await saveToCatalog(name, resolvedCat);

    if (existing) {
      await updateDoc(doc(familyRef, 'shopping_items', existing.id), {
        quantity: (Number(existing.quantity) || 1) + qty,
        category: normalizeCategoryName(existing.category || resolvedCat),
      });
    } else {
      const id = `shop_${Date.now()}`;
      await setDoc(doc(familyRef, 'shopping_items', id), {
        id,
        name,
        quantity: qty,
        category: resolvedCat,
        createdAt: Date.now(),
      });
    }

    if (notifyUser) {
      showAddedFeedback(name);
    }

    if (overrideName === null) {
      setNewShoppingName('');
      setNewShoppingQty(1);
    }
    } finally {
      setTimeout(() => addingRef.current.delete(lockKey), 800);
    }
  };

  const handleIncreaseShoppingItemQty = async (item) => {
    await updateDoc(doc(familyRef, 'shopping_items', item.id), {
      quantity: (Number(item.quantity) || 1) + 1
    });
  };

  const handleDecreaseShoppingItemQty = async (item) => {
    const currentQty = Number(item.quantity) || 1;
    if (currentQty <= 1) return;
    await updateDoc(doc(familyRef, 'shopping_items', item.id), {
      quantity: currentQty - 1
    });
  };

  const handleAddPantryItem = async (e) => {
    e.preventDefault();
    setPantryError('');
    const name = newPantryName.trim();
    const qty = Math.max(1, Number(newPantryQty) || 1);
    if (!name) return;

    const existing = findByName(pantryItems, name);
    if (existing) {
      setPantryError(`הפריט "${existing.name}" כבר קיים במלאי — לא ניתן להוסיף כפילות.`);
      return;
    }

    const resolvedCat = resolveCategoryForName(name);
    await saveToCatalog(name, resolvedCat);

    // פרי/ירק נשמר כ"יש / אין", אלא אם נבחרה כמות גדולה מ-1
    const isFlag = qty === 1 && normalizeCategoryName(resolvedCat) === PRODUCE_CATEGORY;
    const id = `pantry_${Date.now()}`;
    await setDoc(doc(familyRef, 'pantry_items', id), {
      id,
      name,
      quantity: qty,
      category: resolvedCat,
      lowStock: false,
      track_mode: isFlag ? 'flag' : 'count',
    });

    setNewPantryName('');
    setNewPantryQty(1);
  };

  // פריט שנגמר במלאי: מציעים להוסיף אותו לרשימת הקניות
  const promptRestock = (item) => {
    setRestockPrompt({ name: item.name, category: item.category, isOutOfStock: true });
  };

  const handleDecreasePantry = async (item) => {
    const currentQty = Math.max(0, Number(item.quantity) || 0);
    if (currentQty <= 0) return;

    const nextQty = currentQty - 1;
    await updateDoc(doc(familyRef, 'pantry_items', item.id), {
      quantity: nextQty
    });

    if (nextQty === 0) {
      promptRestock(item);
    }
  };

  const handleIncreasePantry = async (item) => {
    const nextQty = (Number(item.quantity) || 0) + 1;
    await updateDoc(doc(familyRef, 'pantry_items', item.id), {
      quantity: nextQty
    });
  };

  // פריט יש / אין: "יש" = 1, "אין" = 0
  const handleSetPantryFlag = async (item, hasItem) => {
    await updateDoc(doc(familyRef, 'pantry_items', item.id), { quantity: hasItem ? 1 : 0 });
    if (!hasItem) {
      promptRestock(item);
    }
  };

  // מעבר בין מעקב בכמות למעקב יש / אין
  const handleSetTrackMode = async (item, mode) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    await updateDoc(doc(familyRef, 'pantry_items', item.id), {
      track_mode: mode,
      quantity: mode === 'flag' ? (qty > 0 ? 1 : 0) : qty,
    });
  };

  const clearPantrySearch = () => {
    setNewPantryName('');
    if (pantryError) setPantryError('');
  };

  const handleDeletePantryItem = async (id) => {
    await deleteDoc(doc(familyRef, 'pantry_items', id));
  };

  const handleToggleLowStock = async (item) => {
    await updateDoc(doc(familyRef, 'pantry_items', item.id), {
      lowStock: !item.lowStock
    });
  };

  const handleCompleteShoppingItem = async (shopItem) => {
    const boughtQty = Number(shopItem.quantity) || 1;
    const itemCategory = normalizeCategoryName(shopItem.category);
    const existingPantry = findByName(pantryItems, shopItem.name);

    if (existingPantry) {
      await updateDoc(doc(familyRef, 'pantry_items', existingPantry.id), {
        // פריט יש / אין: קנייה פשוט הופכת אותו ל"יש"
        quantity: isFlagItem(existingPantry) ? 1 : (Number(existingPantry.quantity) || 0) + boughtQty,
        category: itemCategory !== GENERAL_CATEGORY ? itemCategory : normalizeCategoryName(existingPantry.category),
        lowStock: false
      });
    } else {
      const id = `pantry_${Date.now()}`;
      const isFlag = itemCategory === PRODUCE_CATEGORY;
      await setDoc(doc(familyRef, 'pantry_items', id), {
        id,
        name: shopItem.name,
        quantity: isFlag ? 1 : boughtQty,
        category: itemCategory,
        lowStock: false,
        track_mode: isFlag ? 'flag' : 'count',
      });
    }

    await deleteDoc(doc(familyRef, 'shopping_items', shopItem.id));
  };

  const handleToggleShoppingChecked = async (item) => {
    await updateDoc(doc(familyRef, 'shopping_items', item.id), { checked: !item.checked });
  };

  // מעביר את כל הפריטים המסומנים למלאי ומסיר אותם מרשימת הקניות
  const handleMoveCheckedToPantry = async () => {
    const checked = shoppingItems.filter((item) => item.checked);
    for (const item of checked) {
      await handleCompleteShoppingItem(item);
    }
  };

  const handleDeleteShoppingItem = async (id) => {
    await deleteDoc(doc(familyRef, 'shopping_items', id));
  };

  const pantryFilterQuery = newPantryName.trim().toLowerCase();
  const filteredPantryItems = useMemo(() => {
    if (!pantryFilterQuery) return pantryItems;
    return pantryItems.filter(item => item.name.toLowerCase().includes(pantryFilterQuery));
  }, [pantryItems, pantryFilterQuery]);

  const limitedPantryItems =
    pantryFilterQuery && !showAllPantry ? filteredPantryItems.slice(0, PANTRY_SEARCH_LIMIT) : filteredPantryItems;
  const hiddenPantryCount = filteredPantryItems.length - limitedPantryItems.length;

  // כל השמות שהמשפחה מכירה: קטלוג + מלאי + קניות. מקור ההשלמה בשדה ההוספה
  const productNames = useMemo(
    () => [...sharedProducts, ...catalog.map((i) => i.name), ...pantryItems.map((i) => i.name), ...shoppingItems.map((i) => i.name)],
    [sharedProducts, catalog, pantryItems, shoppingItems]
  );
  // פעם אחת: מוצרים שכבר בקטלוג המשפחה ועוד לא במאגר המשותף עולים אליו (שאר המשפחות יראו אותם בהשלמה)
  const sharedRef = useRef(sharedProducts);
  useEffect(() => { sharedRef.current = sharedProducts; }, [sharedProducts]);
  useEffect(() => {
    if (seededRef.current || catalog.length === 0) return undefined;
    // מחכים רגע שהמאגר המשותף ייטען, כדי לא לנסות להוסיף מה שכבר קיים
    const t = setTimeout(() => {
      seededRef.current = true;
      catalog.slice(0, 400).forEach((c) => rememberSharedName('product', c.name, sharedRef.current));
    }, 3000);
    return () => clearTimeout(t);
  }, [catalog]);
  const shoppingFilterQuery = newShoppingName.trim().toLowerCase();
  const filteredShoppingItems = useMemo(() => {
    if (!shoppingFilterQuery) return shoppingItems;
    return shoppingItems.filter(item => item.name.toLowerCase().includes(shoppingFilterQuery));
  }, [shoppingItems, shoppingFilterQuery]);

  const checkedShoppingItems = useMemo(
    () => filteredShoppingItems.filter(item => item.checked),
    [filteredShoppingItems]
  );
  const checkedCount = shoppingItems.filter(item => item.checked).length;

  // קיבוץ לפי קטגוריה: הכותרות לפי א'-ב', ובתוך כל קטגוריה לפי א'-ב'
  const groupByCategory = useCallback((items) => {
    const map = new Map();
    items.forEach(item => {
      const cat = normalizeCategoryName(item.category);
      if (!map.has(cat)) {
        map.set(cat, []);
      }
      map.get(cat).push(item);
    });

    return Array.from(map.keys())
      .sort((a, b) => a.localeCompare(b, 'he'))
      .map(category => ({
        category,
        items: [...map.get(category)].sort((a, b) => a.name.localeCompare(b.name, 'he')),
      }));
  }, []);

  const groupedShoppingSections = useMemo(
    () => groupByCategory(filteredShoppingItems.filter(item => !item.checked)),
    [filteredShoppingItems, groupByCategory]
  );
  const groupedPantrySections = groupByCategory(limitedPantryItems);

  // בזמן חיפוש כל הקטגוריות פתוחות, כדי שהתוצאות לא יוסתרו
  const isCollapsed = (list, category, query) => !query && collapsedCategories.has(`${list}:${category}`);
  const toggleCategory = (list, category) => {
    const key = `${list}:${category}`;
    setCollapsedCategories(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };
  const setAllCollapsed = (list, groups, collapsed) => {
    setCollapsedCategories(prev => {
      const next = new Set(prev);
      groups.forEach(({ category }) => {
        if (collapsed) next.add(`${list}:${category}`);
        else next.delete(`${list}:${category}`);
      });
      return next;
    });
  };

  const renderCategoryHeader = (list, group, query) => {
    const collapsed = isCollapsed(list, group.category, query);
    return (
      <button
        type="button"
        onClick={() => toggleCategory(list, group.category)}
        disabled={Boolean(query)}
        aria-expanded={!collapsed}
        className="flex w-full items-center justify-between gap-2 py-1 text-right"
      >
        <span className="flex min-w-0 items-center gap-1">
          <ChevronDown
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${collapsed ? 'rotate-90' : ''}`}
          />
          <span className="truncate text-xs font-extrabold text-slate-800">{group.category}</span>
        </span>
        <span className="rounded-full bg-slate-100 px-2 text-[11px] font-bold text-slate-600">
          {group.items.length}
        </span>
      </button>
    );
  };

  const renderCollapseAll = (list, groups, query) => {
    if (query || groups.length < 2) return null;
    const allCollapsed = groups.every(g => isCollapsed(list, g.category, query));
    return (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setAllCollapsed(list, groups, !allCollapsed)}
          className="text-[11px] font-bold text-slate-500 hover:text-slate-800"
        >
          {allCollapsed ? 'פתח הכל' : 'סגור הכל'}
        </button>
      </div>
    );
  };

  const renderMoveToPantryButton = (className = '') =>
    checkedCount > 0 && (
      <button
        type="button"
        onClick={handleMoveCheckedToPantry}
        className={`inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 ${className}`}
      >
        <Home className="h-3.5 w-3.5" />
        הוסף למלאי ({checkedCount})
      </button>
    );

  const renderCategoryEditor = (targetCollection, item, itemKey, accent = 'emerald') => {
    const currentCat = normalizeCategoryName(item.category);
    const isCreatingHere = creatingCategoryForKey === itemKey;
    const focusRing = accent === 'blue' ? 'focus:border-blue-500' : 'focus:border-emerald-500';
    const addBtnStyle =
      accent === 'blue'
        ? 'bg-blue-600 hover:bg-blue-700 text-white'
        : 'bg-emerald-600 hover:bg-emerald-700 text-white';

    return (
      <div className="mt-2 pt-2 border-t border-slate-100 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Tag className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-500 shrink-0">קטגוריה:</span>
            <select
              value={currentCat}
              onChange={(e) => handleAssignItemCategory(targetCollection, item, e.target.value)}
              className={`min-w-0 flex-1 max-w-[230px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none ${focusRing}`}
            >
              {allCategories.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              setCreatingCategoryForKey(prev => (prev === itemKey ? null : itemKey));
              setNewCategoryDraft('');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
          >
            <FolderPlus className="h-3 w-3 text-slate-600" />
            <span>קטגוריה חדשה</span>
          </button>
        </div>

        {isCreatingHere && (
          <form
            onSubmit={(e) => handleCreateAndAssignCategory(e, targetCollection, item, itemKey)}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newCategoryDraft}
              onChange={(e) => setNewCategoryDraft(e.target.value)}
              placeholder="שם קטגוריה חדשה..."
              autoFocus
              className={`flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:outline-none ${focusRing}`}
            />
            <button
              type="submit"
              className={`rounded-lg px-2.5 py-1 text-xs font-bold shrink-0 ${addBtnStyle}`}
            >
              שמור
            </button>
          </form>
        )}
      </div>
    );
  };

  // בזמן הקלדה/חיפוש החלק העליון הדביק מצטמצם (בלי טאבים וכותרת) כדי שהתוצאות יישארו גלויות מעל המקלדת
  const compactHeader = searchFocused || (subTab === 'pantry' ? Boolean(pantryFilterQuery) : Boolean(shoppingFilterQuery));

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="mx-auto max-w-3xl w-full select-none sm:select-auto"
    >
      {/* כל החלק העליון שמעל רשימת המוצרים מקובע יחד בזמן גלילה */}
      <div className="sticky top-[88px] sm:top-[108px] z-20 space-y-3 bg-slate-50/95 pt-1 pb-3 backdrop-blur-md">
        {/* בורר טאבי משנה: מלאי (ברירת מחדל) / רשימת קניות */}
        {!compactHeader && (
        <div className="flex items-center justify-center">
          <div className="inline-flex w-full sm:w-auto rounded-2xl border border-slate-200 bg-slate-100 p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setSubTab('pantry')}
              className={`flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl px-5 py-2 text-xs sm:text-sm font-bold transition-all ${
                subTab === 'pantry'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Home className="h-4 w-4" />
              <span>מלאי בבית</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                subTab === 'pantry' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200/80 text-slate-600'
              }`}>
                {pantryItems.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('shopping')}
              className={`flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl px-5 py-2 text-xs sm:text-sm font-bold transition-all ${
                subTab === 'shopping'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingCart className="h-4 w-4" />
              <span>רשימת קניות</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                subTab === 'shopping' ? 'bg-blue-50 text-blue-700' : 'bg-slate-200/80 text-slate-600'
              }`}>
                {shoppingItems.length}
              </span>
            </button>
          </div>
        </div>
        )}

        {addedToast && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-emerald-900 shadow-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="truncate">הפריט &ldquo;{addedToast}&rdquo; נוסף לרשימת הקניות בהצלחה</span>
            </div>
            <button
              type="button"
              onClick={() => setAddedToast(null)}
              title="סגור הודעה"
              className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {restockPrompt && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 shadow-sm">
            <div className="text-xs sm:text-sm font-semibold text-amber-900">
              <span className="underline">{restockPrompt.name}</span> הסתיים במלאי (מסומן כחסר). להוסיף לרשימת הקניות?
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await handleAddShoppingItem(null, restockPrompt.name, 1, true, restockPrompt.category);
                  setRestockPrompt(null);
                }}
                className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
              >
                כן, הוסף לקניות
              </button>
              <button
                type="button"
                onClick={() => setRestockPrompt(null)}
                className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                לא צריך
              </button>
            </div>
          </div>
        )}

        {subTab === 'pantry' ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs">
            <div className={compactHeader ? 'hidden' : 'mb-3 flex items-center justify-between'}>
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Home className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">מה יש בבית (מלאי)</h2>
                  <p className="text-xs text-slate-500">חיפוש מהיר, סימון סיום ועדכון כמויות</p>
                </div>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                {pantryFilterQuery
                  ? `${filteredPantryItems.length} / ${pantryItems.length}`
                  : `${pantryItems.length} מוצרים`}
              </span>
            </div>

            <form onSubmit={handleAddPantryItem} className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <div className="relative flex-1 min-w-0">
                <ProductInput
                  names={productNames}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  value={newPantryName}
                  onChange={(text) => {
                    setNewPantryName(text);
                    setShowAllPantry(false);
                    if (pantryError) setPantryError('');
                  }}
                  placeholder="חפש במלאי או הוסף מוצר חדש..."
                  className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 py-2 pr-3 pl-7 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
                />
                {newPantryName && (
                  <button
                    type="button"
                    onClick={clearPantrySearch}
                    title="נקה חיפוש"
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <NewItemQtyStepper qty={newPantryQty} setQty={setNewPantryQty} />

              <button
                type="submit"
                title="הוסף למלאי"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            {pantryError && (
              <div
                role="alert"
                className="mt-2.5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>{pantryError}</span>
              </div>
            )}

            {pantryFilterQuery && (
              <FilterBanner
                query={newPantryName.trim()}
                onClear={clearPantrySearch}
                clearClassName="font-semibold text-emerald-700 hover:underline"
              />
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs">
            <div className={compactHeader ? 'hidden' : 'mb-3 flex items-center justify-between'}>
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <ShoppingCart className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">רשימת קניות</h2>
                  <p className="text-xs text-slate-500">מסודר לפי קטגוריה וא'-ב' • סמן V ואז "הוסף למלאי"</p>
                </div>
              </div>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                {shoppingFilterQuery
                  ? `${filteredShoppingItems.length} / ${shoppingItems.length}`
                  : `${shoppingItems.length} פריטים`}
              </span>
            </div>

            {renderMoveToPantryButton('mb-3 w-full justify-center')}

            <form onSubmit={(e) => handleAddShoppingItem(e)} className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <div className="relative flex-1 min-w-0">
                <ProductInput
                  names={productNames}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  value={newShoppingName}
                  onChange={setNewShoppingName}
                  placeholder="חפש בקניות או הוסף מוצר..."
                  className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 py-2 pr-3 pl-7 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
                {newShoppingName && (
                  <button
                    type="button"
                    onClick={() => setNewShoppingName('')}
                    title="נקה חיפוש"
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <NewItemQtyStepper qty={newShoppingQty} setQty={setNewShoppingQty} />

              <button
                type="submit"
                title="הוסף לרשימת קניות"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            {shoppingFilterQuery && (
              <FilterBanner
                query={newShoppingName.trim()}
                onClear={() => setNewShoppingName('')}
                clearClassName="font-semibold text-blue-700 hover:underline"
              />
            )}
          </div>
        )}
      </div>

      {/* רשימת הפריטים הנגללת מתחת לחלק העליון המקובע */}
      {subTab === 'pantry' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs">
          {pantryItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              עדיין לא הוזנו פריטים למלאי הבית
            </div>
          ) : filteredPantryItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              לא נמצאו פריטים במלאי התואמים ל- &ldquo;{newPantryName.trim()}&rdquo;
            </div>
          ) : (
            <ul className="space-y-1">
              <li>{renderCollapseAll('pantry', groupedPantrySections, pantryFilterQuery)}</li>
              {groupedPantrySections.map(group => (
              <Fragment key={group.category}>
              <li className="border-b border-slate-100 pt-1">
                {renderCategoryHeader('pantry', group, pantryFilterQuery)}
              </li>
              {!isCollapsed('pantry', group.category, pantryFilterQuery) && group.items.map(item => {
                const qty = Math.max(0, Number(item.quantity) || 0);
                const isFlag = isFlagItem(item);
                const isOutOfStock = qty === 0;
                const isLowStock = Boolean(item.lowStock) && !isOutOfStock;
                const itemKey = `pantry_${item.id}`;
                const isExpanded = expandedItemKey === itemKey;

                let stockStyle = STOCK_STYLES.ok;
                if (isOutOfStock) stockStyle = STOCK_STYLES.out;
                else if (isLowStock) stockStyle = STOCK_STYLES.low;

                return (
                  <li
                    key={item.id}
                    onClick={(e) => {
                      // לחיצה על כל הכרטיס פותחת/סוגרת את הפרטים (חוץ מכפתורים ואזור הפרטים עצמו)
                      if (e.target.closest('button, input, select, textarea, [data-stop]')) return;
                      toggleItemExpansion(itemKey);
                    }}
                    className={`cursor-pointer rounded-lg border px-2 py-1 transition-colors ${stockStyle.row}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {/* שם הפריט (לחיצה מציגה שם מלא ופותחת קטגוריה) */}
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => toggleItemExpansion(itemKey)}
                          title="לחץ להצגת פרטים"
                          className={`text-right text-[13px] font-semibold ${
                            isExpanded ? 'whitespace-normal break-words' : 'truncate'
                          } ${stockStyle.name}`}
                        >
                          {item.name}
                        </button>
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        />

                        {isOutOfStock && (
                          <span className="inline-flex shrink-0 items-center rounded-md border border-rose-300 bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                            חסר
                          </span>
                        )}
                      </div>

                      {/* כפתורי פעולה (אייקונים בלבד) וכמויות */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAddShoppingItem(null, item.name, 1, true, item.category)}
                          title="הוסף פריט לרשימת הקניות"
                          aria-label="הוסף פריט לרשימת הקניות"
                          className="flex h-6 w-6 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 transition-colors hover:bg-blue-100"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleLowStock(item)}
                          title={item.lowStock ? 'בטל סימון מתקרב לסיום' : 'סמן כמתקרב לסיום'}
                          aria-label={item.lowStock ? 'בטל סימון מתקרב לסיום' : 'סמן כמתקרב לסיום'}
                          className={`flex h-6 w-6 items-center justify-center rounded-lg border transition-colors ${
                            item.lowStock
                              ? 'border-amber-400 bg-amber-200/80 text-amber-950 hover:bg-amber-300/70'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
                          }`}
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                        </button>

                        {isFlag ? (
                          <div className="flex h-6 w-[5rem] items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50" role="group" aria-label="יש / אין">
                            <button
                              type="button"
                              onClick={() => handleSetPantryFlag(item, true)}
                              aria-pressed={!isOutOfStock}
                              className={`h-full flex-1 text-xs font-bold transition-colors ${
                                !isOutOfStock ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-white'
                              }`}
                            >
                              יש
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetPantryFlag(item, false)}
                              aria-pressed={isOutOfStock}
                              className={`h-full flex-1 text-xs font-bold transition-colors ${
                                isOutOfStock ? 'bg-rose-600 text-white' : 'text-slate-500 hover:bg-white'
                              }`}
                            >
                              אין
                            </button>
                          </div>
                        ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDecreasePantry(item)}
                            disabled={qty === 0}
                            title={qty === 0 ? 'הכמות כבר 0 (חסר)' : 'הפחת כמות'}
                            className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>

                          <span className={`min-w-[1.5rem] text-center text-sm font-bold ${stockStyle.qty}`}>
                            {qty}
                          </span>

                          <button
                            type="button"
                            onClick={() => handleIncreasePantry(item)}
                            title="הוסף יחידה"
                            className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div data-stop className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <span className="text-[11px] font-semibold text-slate-500">סוג מעקב במלאי</span>
                        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                          <button
                            type="button"
                            onClick={() => handleSetTrackMode(item, 'count')}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${!isFlag ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-white'}`}
                          >
                            כמות
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetTrackMode(item, 'flag')}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${isFlag ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-white'}`}
                          >
                            יש / אין
                          </button>
                        </div>
                      </div>
                    )}
                    {isExpanded && (
                      <div data-stop className="mt-2 flex justify-end border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => handleDeletePantryItem(item.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> מחק מהמלאי
                        </button>
                      </div>
                    )}
                    {isExpanded && (
                      <div data-stop>{renderCategoryEditor('pantry_items', item, itemKey, 'emerald')}</div>
                    )}
                  </li>
                );
              })}
              </Fragment>
              ))}
              {hiddenPantryCount > 0 && (
                <li>
                  <button
                    type="button"
                    onClick={() => setShowAllPantry(true)}
                    className="w-full rounded-xl border border-emerald-200 bg-emerald-50 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    הצג עוד ({hiddenPantryCount})
                  </button>
                </li>
              )}
            </ul>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          {shoppingItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-8 text-center text-xs text-slate-400">
              רשימת הקניות ריקה כרגע
            </div>
          ) : groupedShoppingSections.length === 0 && checkedShoppingItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-8 text-center text-xs text-slate-400">
              לא נמצאו פריטים ברשימת הקניות התואמים ל- &ldquo;{newShoppingName.trim()}&rdquo;
            </div>
          ) : (
            <>
            {renderCollapseAll('shopping', groupedShoppingSections, shoppingFilterQuery)}
            {groupedShoppingSections.map(group => (
              <div
                key={group.category}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-xs"
              >
                {renderCategoryHeader('shopping', group, shoppingFilterQuery)}

                {!isCollapsed('shopping', group.category, shoppingFilterQuery) && (
                <ul className="divide-y divide-slate-100">
                  {group.items.map(item => {
                    const qty = Math.max(1, Number(item.quantity) || 1);
                    const itemKey = `shop_${item.id}`;
                    const isExpanded = expandedItemKey === itemKey;

                    return (
                      <li key={item.id} className="py-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => handleToggleShoppingChecked(item)}
                              title="סמן כנקנה"
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-white text-emerald-600 transition-colors hover:bg-emerald-500 hover:text-white"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleItemExpansion(itemKey)}
                              title="לחץ להצגת שם מלא וניהול קטגוריה"
                              className={`text-right text-[13px] font-semibold text-slate-800 ${
                                isExpanded ? 'whitespace-normal break-words' : 'truncate'
                              }`}
                            >
                              {item.name}
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDecreaseShoppingItemQty(item)}
                              disabled={qty <= 1}
                              title={qty <= 1 ? 'כמות מינימלית 1' : 'הפחת כמות'}
                              className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>

                            <span className="min-w-[1.75rem] text-center text-sm font-bold text-blue-700">
                              {qty}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleIncreaseShoppingItemQty(item)}
                              title="הוסף יחידה"
                              className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteShoppingItem(item.id)}
                              title="הסר מהרשימה"
                              className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {isExpanded && renderCategoryEditor('shopping_items', item, itemKey, 'blue')}
                      </li>
                    );
                  })}
                </ul>
                )}
              </div>
            ))}
            </>
          )}

          {checkedShoppingItems.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3.5 sm:p-4 shadow-xs">
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-emerald-100 pb-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-emerald-800">
                  נקנו ({checkedShoppingItems.length})
                </h3>
                {renderMoveToPantryButton()}
              </div>

              <ul className="divide-y divide-emerald-100">
                {checkedShoppingItems.map(item => {
                  const qty = Math.max(1, Number(item.quantity) || 1);
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-2 py-2 first:pt-1 last:pb-1">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleToggleShoppingChecked(item)}
                          title="בטל סימון"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-emerald-500 text-white transition-colors hover:bg-emerald-600"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <span className="truncate text-sm font-semibold text-slate-400 line-through">{item.name}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="min-w-[1.75rem] text-center text-sm font-bold text-slate-400">{qty}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteShoppingItem(item.id)}
                          title="הסר מהרשימה"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}