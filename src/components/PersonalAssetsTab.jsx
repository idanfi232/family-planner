import React, { useState, useEffect, useMemo } from 'react';
import {
  Shield,
  PiggyBank,
  CreditCard,
  Trophy,
  Briefcase,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertTriangle,
  Search,
  User,
  Calendar,
  Hash,
  Percent,
  Building2,
  FileText,
  Home,
  ArrowUpDown,
  SlidersHorizontal,
} from 'lucide-react';
import TrackPerformance, {
  AutoTrackName,
  BlendedReturn,
  DEFAULT_SORT_DIR,
  FundListLegend,
  FundRow,
  PeriodChips,
  canBlend,
  useFundMetrics,
} from './TrackPerformance';
import { collection, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { useBackHandler } from '../utils/backStack';

const ASSET_CATEGORIES = [
  {
    id: 'insurance',
    name: 'ביטוחים',
    icon: Shield,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    examples: 'ביטוח בריאות, חיים, משכנתא, רכב, דירה...',
  },
  {
    id: 'pension_savings',
    name: 'פנסיה וגמל',
    icon: PiggyBank,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    examples: 'קרן פנסיה, קופת גמל, קרן השתלמות, גמל להשקעה...',
  },
  {
    id: 'subscriptions',
    name: 'מנויים',
    icon: CreditCard,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    examples: 'נטפליקס, ספוטיפיי, ענן, חדר כושר, עיתון...',
  },
  {
    id: 'activities',
    name: 'חוגים',
    icon: Trophy,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    examples: 'שחייה, כדורגל, רובוטיקה, פסנתר, ג׳ודו...',
  },
  {
    id: 'home_expenses',
    name: 'הוצאות בית',
    icon: Home,
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    examples: 'ארנונה, חשמל, מים, גז, ועד בית, אינטרנט...',
  },
  {
    id: 'other',
    name: 'אחר',
    icon: Briefcase,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    examples: 'נכס או התחייבות נוספת...',
  },
];

const OTHER_CATEGORY = ASSET_CATEGORIES.find((c) => c.id === 'other');

// הלשונית "הוצאות חודשיות קבועות" מציגה את כל הקטגוריות חוץ מפנסיה וגמל, שיש להן לשונית משלהן
const MONTHLY_CATEGORIES = ASSET_CATEGORIES.filter((c) => c.id !== 'pension_savings');

const PENSION_TYPES = [
  { id: 'pension', name: 'פנסיה' },
  { id: 'gemel', name: 'גמל' },
  { id: 'study_fund', name: 'השתלמות' },
  { id: 'investment_gemel', name: 'גמל להשקעה' },
  { id: 'other', name: 'אחר' },
];

// לרשומות פנסיה ישנות אין סוג שמור, לכן מנחשים אותו לפי השם והחברה (אפשר לשנות בעריכה)
const getPensionType = (item) => {
  if (PENSION_TYPES.some((t) => t.id === item.pension_type)) return item.pension_type;
  const text = `${item.title || ''} ${item.provider || ''}`;
  if (text.includes('השתלמות')) return 'study_fund';
  if (text.includes('גמל להשקעה')) return 'investment_gemel';
  if (text.includes('גמל')) return 'gemel';
  if (text.includes('פנסיה')) return 'pension';
  return 'other';
};

const getCategoryMeta = (categoryId) => ASSET_CATEGORIES.find((c) => c.id === categoryId) || OTHER_CATEGORY;

// שדה מספרי בטופס: ריק נשאר ריק, אחרת נשמר כמספר
const numberOrEmpty = (value) => (value === '' ? '' : Number(value));

// מסלולי הטופס: תמיד לפחות בלוק אחד; רשומות ישנות מקבלות את שם המסלול מהשדה הישן
const getFormTracks = (item) => {
  const list = getTracks(item);
  if (!list.length) return [{ code: '', percent: '', name: item.investment_track || '' }];
  return list.map((t) => ({ ...t, name: t.name || (list.length === 1 ? item.investment_track || '' : '') }));
};

// מסלולי ההשקעה של קופה: מערך {code, percent}; רשומות ישנות עם track_code בודד נחשבות למסלול אחד
const getTracks = (item) => {
  if (Array.isArray(item.tracks)) return item.tracks;
  return item.track_code ? [{ code: item.track_code, percent: '' }] : [];
};

const formatShekel = (value) => `₪${Number(value).toLocaleString('he-IL')}`;

// סכום הערכים החיוביים בשדה מספרי (מתעלם מריקים ומערכים לא תקינים)
const sumPositive = (items, field) =>
  items.reduce((sum, item) => {
    const val = Number(item[field]);
    return Number.isFinite(val) && val > 0 ? sum + val : sum;
  }, 0);

const isPension = (item) => item.category === 'pension_savings';
const isActiveItem = (item) => item.is_active !== false;

// אמצעי תשלום להוצאות חודשיות
const PAY_METHODS = [
  { id: 'credit', name: 'אשראי' },
  { id: 'bank', name: 'בנק' },
];
const PAY_NONE = 'none';
const NO_SOURCE_LABEL = 'ללא שם';

const matchesPayment = (item, method, source) => {
  if (method === 'all') return true;
  if (method === PAY_NONE) return !item.payment_method;
  if (item.payment_method !== method) return false;
  return source === 'all' || (item.payment_source || '') === source;
};

const OWNER_FAMILY = 'משפחה';
const OWNER_NONE = '__none__';
const UNASSIGNED_LABEL = 'לא משויך';
const COMPANY_NONE = '__none__';
const NO_COMPANY_LABEL = 'ללא חברה';

// החברה לסינון: מה שהוזן בשדה "חברה / ספק", ואם ריק בקופה, החברה לפי מספר המסלול
const getCompany = (item, fundMetrics) =>
  (item.provider || '').trim() || (isPension(item) ? fundMetrics[item.id]?.company || '' : '');

const matchesCompany = (item, selected, fundMetrics) =>
  selected === 'all' || (getCompany(item, fundMetrics) || COMPANY_NONE) === selected;

const createEmptyAsset = () => ({
  id: '',
  category: 'insurance',
  title: '',
  provider: '',
  owner: '',
  payment_method: '',
  payment_source: '',
  policy_or_account_number: '',
  monthly_cost: '',
  deposit_fee_pct: '',
  accumulation_fee_pct: '',
  current_balance: '',
  investment_track: '',
  track_code: '',
  tracks: [],
  pension_type: '',
  is_active: true,
  is_liquid: null,
  deposit_amount: '',
  end_date: '',
  is_installments: false,
  installments_count: '',
  installments_total: '',
  installments_end_date: '',
  notes: '',
});

const getDaysUntil = (dateStr) => {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [y, m, d] = parts;
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
};

// תשלומים שהסתיימו: מתאריך הסיום אין עלות חודשית והפריט מסומן "שולם".
// זה חישוב לתצוגה בלבד: הנתונים בענן לא משתנים עד שפותחים את ההוצאה ושומרים. תאריך הסיום הרגיל (end_date) לא מושפע.
const applyInstallmentStatus = (item) => {
  if (isPension(item) || !item.is_installments || !item.installments_end_date) return item;
  const days = getDaysUntil(item.installments_end_date);
  if (days === null || days > 0) return item;
  return { ...item, monthly_cost: '', installments_paid: true };
};

// סכום תשלום חודשי מוצע: הסכום הכולל חלקי מספר התשלומים
const suggestedInstallment = (total, count) => {
  const t = Number(total);
  const c = Number(count);
  return t > 0 && c > 0 ? Math.round((t / c) * 100) / 100 : '';
};

const formatDisplayDate = (dateStr) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const hasPolicyNumberField = (category) =>
  category === 'insurance' || category === 'pension_savings' || category === 'other';

// 4 הספרות האחרונות של מספר הפוליסה/חשבון (להבדלה בין קופות בעלות שם זהה)
const policyLast4 = (item) => String(item.policy_or_account_number || '').replace(/\D/g, '').slice(-4);

const hasEndDateField = (category) => category !== 'activities' && category !== 'pension_savings';

const EXPIRING_SOON_DAYS = 45;

const isExpiringSoon = (item) => {
  if (!hasEndDateField(item.category)) return false;
  const days = getDaysUntil(item.end_date);
  // days < 0 means already expired; show those too with "פג תוקף" status
  return days !== null && days <= EXPIRING_SOON_DAYS;
};

// סינון לפי אחראי וחיפוש חופשי (משותף לשתי הלשוניות ולגרף)
const matchesOwnerAndSearch = (item, selectedOwner, query, inPensionTab) => {
  if (selectedOwner === OWNER_NONE) {
    if (item.owner) return false;
  } else if (selectedOwner !== 'all' && item.owner !== selectedOwner) {
    return false;
  }
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    item.title,
    item.provider,
    item.owner,
    item.payment_source,
    item.policy_or_account_number,
    item.investment_track,
    inPensionTab ? PENSION_TYPES.find((t) => t.id === getPensionType(item))?.name : '',
    item.notes,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
};

// השוואת שמות: עברית קודם, אחר כך שאר התווים, ואנגלית בסוף; בתוך כל קבוצה לפי סדר אלפביתי
const nameGroup = (name) => {
  const ch = (name || '').trim().charAt(0);
  if (/[\u0590-\u05FF]/.test(ch)) return 0;
  if (/[A-Za-z]/.test(ch)) return 2;
  return 1;
};
const compareNames = (a, b) =>
  nameGroup(a) - nameGroup(b) || (a || '').localeCompare(b || '', nameGroup(a) === 2 ? 'en' : 'he');

// מיון לפי חידוש: פריטים עם תאריך (פג תוקף ראשון, אחר כך הקרובים), ואז פריטים בלי תאריך לפי שם
const compareByRenewal = (a, b) => {
  const aDate = hasEndDateField(a.category) ? a.end_date || '' : '';
  const bDate = hasEndDateField(b.category) ? b.end_date || '' : '';
  if (aDate && bDate) return aDate.localeCompare(bDate);
  if (aDate) return -1;
  if (bDate) return 1;
  return compareNames(a.title, b.title);
};

export default function PersonalAssetsTab({ members = [], familyRef }) {
  const [rawAssets, setRawAssets] = useState([]);
  const assets = useMemo(() => rawAssets.map(applyInstallmentStatus), [rawAssets]);
  const [activeTab, setActiveTab] = useState('monthly'); // 'monthly' | 'pension'
  const [sortMode, setSortMode] = useState('name'); // 'renewal' | 'name'
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedPensionType, setSelectedPensionType] = useState('all');
  const [selectedOwner, setSelectedOwner] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  // סינון לפי חברה, בנפרד לכל לשונית (רשימת החברות שונה)
  const [companyByTab, setCompanyByTab] = useState({ monthly: 'all', pension: 'all' });
  const selectedCompany = companyByTab[activeTab];
  const chooseCompany = (value) => setCompanyByTab((prev) => ({ ...prev, [activeTab]: value }));
  const [showExpiringOnly, setShowExpiringOnly] = useState(false);
  const [selectedPayMethod, setSelectedPayMethod] = useState('all'); // 'all' | 'credit' | 'bank' | 'none'
  const [selectedPaySource, setSelectedPaySource] = useState('all');
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  // התקופה שמוצגת בשורות הפנסיה/גמל (נשמרת במכשיר)
  const [trackPeriod, setTrackPeriod] = useState(() => localStorage.getItem('family-planner-track-period') || 'ytd');
  const [pensionSort, setPensionSort] = useState({ key: 'name', dir: 'asc' });
  const changePensionSort = (key) =>
    setPensionSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: DEFAULT_SORT_DIR[key] }
    );
  const changeTrackPeriod = (id) => {
    setTrackPeriod(id);
    localStorage.setItem('family-planner-track-period', id);
  };

  const [viewingAsset, setViewingAsset] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState(createEmptyAsset());
  useBackHandler(activeTab !== 'monthly', () => setActiveTab('monthly'));
  useBackHandler(isFilterOpen, () => setIsFilterOpen(false));
  useBackHandler(Boolean(viewingAsset), () => setViewingAsset(null));
  useBackHandler(isModalOpen, () => setIsModalOpen(false));

  useEffect(() => {
    const unsub = onSnapshot(collection(familyRef, 'personal_assets'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => compareNames(a.title, b.title));
      setRawAssets(list);
    });
    return () => unsub();
  }, [familyRef]);

  const updateEditing = (patch) => {
    const next = { ...editingAsset, ...patch };
    // סכום כולל / מספר תשלומים משנים את התשלום החודשי, כל עוד המשתמש לא הזין סכום משלו
    if ('installments_total' in patch || 'installments_count' in patch) {
      const prevAuto = suggestedInstallment(editingAsset.installments_total, editingAsset.installments_count);
      const monthly = editingAsset.monthly_cost;
      if (monthly === '' || monthly == null || Number(monthly) === prevAuto) {
        next.monthly_cost = suggestedInstallment(next.installments_total, next.installments_count);
      }
    }
    setEditingAsset(next);
  };
  const formTracks = getFormTracks(editingAsset);
  const updateTracks = (tracks) => updateEditing({ tracks });
  const updateTrack = (index, patch) =>
    updateTracks(formTracks.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  const addTrack = () => updateTracks([...formTracks, { code: '', percent: '', name: '' }]);
  const removeTrack = (index) => updateTracks(formTracks.filter((_, i) => i !== index));
  const tracksPercentTotal =
    Math.round(formTracks.reduce((sum, t) => sum + (Number(t.percent) || 0), 0) * 100) / 100;

  const handleOpenAdd = () => {
    if (activeTab === 'pension') {
      setEditingAsset({
        ...createEmptyAsset(),
        category: 'pension_savings',
        pension_type: selectedPensionType === 'all' ? 'pension' : selectedPensionType,
      });
    } else {
      setEditingAsset({
        ...createEmptyAsset(),
        category: selectedCategory === 'all' ? 'insurance' : selectedCategory,
      });
    }
    setIsModalOpen(true);
  };

  const handleOpenEdit = (asset) => {
    setViewingAsset(null);
    setEditingAsset({
      ...createEmptyAsset(),
      ...asset,
      ...(isPension(asset) ? { pension_type: getPensionType(asset) } : {}),
    });
    setIsModalOpen(true);
  };

  const handleSaveAsset = async (e) => {
    e.preventDefault();
    const title = (editingAsset.title || '').trim();
    if (!title) return;

    const id = editingAsset.id || `asset_${Date.now()}`;
    const showPolicy = hasPolicyNumberField(editingAsset.category);
    const showEndDate = hasEndDateField(editingAsset.category);

    const cleanedTracks = getFormTracks(editingAsset)
      .map((t) => ({
        code: String(t.code || '').replace(/\D/g, ''),
        percent: numberOrEmpty(t.percent),
        name: (t.name || '').trim(),
        use_custom_name: Boolean(t.use_custom_name),
      }))
      .filter((t) => t.code || t.name);

    const { installments_paid: _derived, ...editingFields } = editingAsset;
    const withInstallments = !isPension(editingAsset) && Boolean(editingAsset.is_installments);

    const payload = {
      ...editingFields,
      id,
      title,
      provider: (editingAsset.provider || '').trim(),
      owner: (editingAsset.owner || '').trim(),
      payment_method: isPension(editingAsset) ? '' : editingAsset.payment_method || '',
      payment_source:
        isPension(editingAsset) || !editingAsset.payment_method ? '' : (editingAsset.payment_source || '').trim(),
      policy_or_account_number: showPolicy
        ? (editingAsset.policy_or_account_number || '').trim()
        : '',
      monthly_cost: isPension(editingAsset) ? '' : numberOrEmpty(editingAsset.monthly_cost),
      deposit_fee_pct: numberOrEmpty(editingAsset.deposit_fee_pct),
      accumulation_fee_pct: numberOrEmpty(editingAsset.accumulation_fee_pct),
      current_balance: numberOrEmpty(editingAsset.current_balance),
      investment_track:
        isPension(editingAsset)
          ? cleanedTracks.map((t) => t.name).filter(Boolean).join(', ')
          : (editingAsset.investment_track || '').trim(),
      tracks: isPension(editingAsset) ? cleanedTracks : [],
      track_code: isPension(editingAsset) ? cleanedTracks.find((t) => t.code)?.code || '' : '',
      pension_type: isPension(editingAsset) ? getPensionType(editingAsset) : '',
      deposit_amount:
        !isPension(editingAsset) || editingAsset.deposit_amount === '' || editingAsset.deposit_amount == null
          ? ''
          : Number(editingAsset.deposit_amount),
      is_active: editingAsset.is_active !== false,
      end_date: showEndDate ? editingAsset.end_date || '' : '',
      is_installments: withInstallments,
      installments_count: withInstallments ? numberOrEmpty(editingAsset.installments_count) : '',
      installments_total: withInstallments ? numberOrEmpty(editingAsset.installments_total) : '',
      installments_end_date: withInstallments ? editingAsset.installments_end_date || '' : '',
      notes: (editingAsset.notes || '').trim(),
      updated_at: Date.now(),
    };

    await setDoc(doc(familyRef, 'personal_assets', id), payload);
    setIsModalOpen(false);
  };

  const handleDeleteAsset = async (asset) => {
    if (!asset?.id) return;
    await deleteDoc(doc(familyRef, 'personal_assets', asset.id));
    setIsModalOpen(false);
    setViewingAsset(null);
  };

  const monthlyAssets = useMemo(() => assets.filter((a) => !isPension(a)), [assets]);
  const pensionAssets = useMemo(() => assets.filter(isPension), [assets]);
  const fundMetrics = useFundMetrics(
    pensionAssets.map((a) => ({ id: a.id, title: a.title, tracks: getTracks(a), pensionType: getPensionType(a) }))
  );

  // פריטי ההוצאות אחרי סינון אחראי/חיפוש/חידושים (בלי סינון קטגוריה), כדי שהגרף ימשיך להציג את כל הקטגוריות
  const monthlyOwnerBase = useMemo(
    () =>
      monthlyAssets.filter(
        (item) =>
          matchesOwnerAndSearch(item, selectedOwner, searchQuery, false) &&
          matchesCompany(item, companyByTab.monthly, fundMetrics) &&
          (!showExpiringOnly || isExpiringSoon(item))
      ),
    [monthlyAssets, selectedOwner, searchQuery, showExpiringOnly, companyByTab.monthly, fundMetrics]
  );

  // החברות שקיימות בלשונית הנוכחית
  const companyOptions = (() => {
    const items = activeTab === 'pension' ? pensionAssets : monthlyAssets;
    const names = new Set(items.map((i) => getCompany(i, fundMetrics)));
    if (selectedCompany !== 'all') names.add(selectedCompany === COMPANY_NONE ? '' : selectedCompany);
    return {
      names: [...names].filter(Boolean).sort(compareNames),
      hasEmpty: names.has(''),
    };
  })();

  const monthlyBase = useMemo(
    () => monthlyOwnerBase.filter((item) => matchesPayment(item, selectedPayMethod, selectedPaySource)),
    [monthlyOwnerBase, selectedPayMethod, selectedPaySource]
  );

  // סכומים חודשיים לפי אמצעי תשלום / שם בנק או אשראי (לפני סינון התשלום, כדי שהפירוט יישאר גלוי)
  const payBreakdown = useMemo(() => {
    const methodRows = [...PAY_METHODS, { id: PAY_NONE, name: 'ללא אמצעי תשלום' }]
      .map((m) => ({
        id: m.id,
        name: m.name,
        total: sumPositive(
          monthlyOwnerBase.filter((i) => (m.id === PAY_NONE ? !i.payment_method : i.payment_method === m.id)),
          'monthly_cost'
        ),
      }))
      .filter((r) => r.total > 0);
    const sourceRows = [];
    if (selectedPayMethod === 'credit' || selectedPayMethod === 'bank') {
      const groups = new Map();
      monthlyOwnerBase
        .filter((i) => i.payment_method === selectedPayMethod)
        .forEach((i) => {
          const key = i.payment_source || '';
          groups.set(key, [...(groups.get(key) || []), i]);
        });
      groups.forEach((items, key) =>
        sourceRows.push({ id: key, name: key || NO_SOURCE_LABEL, total: sumPositive(items, 'monthly_cost') })
      );
      sourceRows.sort((a, b) => compareNames(a.name, b.name));
    }
    return { methodRows, sourceRows };
  }, [monthlyOwnerBase, selectedPayMethod]);

  const activeFilterCount =
    (selectedOwner !== 'all' ? 1 : 0) +
    (selectedCompany !== 'all' ? 1 : 0) +
    (activeTab === 'monthly' && selectedPayMethod !== 'all' ? 1 : 0) +
    (activeTab === 'monthly' && selectedPaySource !== 'all' ? 1 : 0);

  const clearFilters = () => {
    setSelectedOwner('all');
    setSelectedPayMethod('all');
    setSelectedPaySource('all');
    chooseCompany('all');
  };

  const choosePayMethod = (id) => {
    setSelectedPayMethod(id);
    setSelectedPaySource('all');
  };

  const filteredAssets = useMemo(() => {
    if (activeTab === 'pension') {
      const visible = pensionAssets.filter(
        (item) =>
          (selectedPensionType === 'all' || getPensionType(item) === selectedPensionType) &&
          matchesOwnerAndSearch(item, selectedOwner, searchQuery, true) &&
          matchesCompany(item, companyByTab.pension, fundMetrics)
      );
      // מיון לפי עמודה; פריטים בלי נתון (למשל בלי מספר מסלול) תמיד בסוף
      const sign = pensionSort.dir === 'asc' ? 1 : -1;
      const metric = (item) => fundMetrics[item.id]?.byPeriod?.[trackPeriod] || null;
      const numeric = { return: 'value', rank: 'rank', gap: 'spread' }[pensionSort.key];
      return [...visible].sort((a, b) => {
        if (pensionSort.key === 'name') return sign * compareNames(fundMetrics[a.id]?.name || a.title, fundMetrics[b.id]?.name || b.title);
        if (pensionSort.key === 'owner') return sign * compareNames(a.owner || '', b.owner || '');
        const av = metric(a)?.[numeric];
        const bv = metric(b)?.[numeric];
        const aMissing = av === null || av === undefined;
        const bMissing = bv === null || bv === undefined;
        if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
        return sign * (av - bv);
      });
    }
    const list = monthlyBase.filter((item) => selectedCategory === 'all' || item.category === selectedCategory);
    return sortMode === 'renewal' ? [...list].sort(compareByRenewal) : list;
  }, [
    activeTab,
    pensionAssets,
    monthlyBase,
    selectedCategory,
    selectedPensionType,
    selectedOwner,
    searchQuery,
    sortMode,
    pensionSort,
    trackPeriod,
    fundMetrics,
    companyByTab.pension,
  ]);

  // גרף עלות חודשית לפי קטגוריה
  const categoryChart = useMemo(() => {
    const rows = MONTHLY_CATEGORIES.map((cat) => ({
      cat,
      total: sumPositive(
        monthlyBase.filter((i) => i.category === cat.id),
        'monthly_cost'
      ),
    })).filter((r) => r.total > 0);
    rows.sort((a, b) => b.total - a.total);
    return { rows, total: rows.reduce((sum, r) => sum + r.total, 0) };
  }, [monthlyBase]);

  const summary = useMemo(() => {
    const totalMonthly = activeTab === 'monthly' ? sumPositive(filteredAssets, 'monthly_cost') : 0;

    // סה"כ הפקדות: רק קופות שמסומן בהן שיש הפקדות
    const totalDeposits =
      activeTab === 'pension' ? sumPositive(filteredAssets.filter(isActiveItem), 'deposit_amount') : 0;

    return {
      totalMonthly,
      totalDeposits,
      activeCount: filteredAssets.length,
      expiringSoonCount: monthlyAssets.filter(isExpiringSoon).length,
    };
  }, [filteredAssets, monthlyAssets, activeTab]);

  const activeCategoryMeta =
    ASSET_CATEGORIES.find((c) => c.id === editingAsset.category) || ASSET_CATEGORIES[0];

  const viewingCatMeta = viewingAsset ? getCategoryMeta(viewingAsset.category) : null;
  const ViewingIcon = viewingCatMeta?.icon;
  const viewingDaysLeft = viewingAsset ? getDaysUntil(viewingAsset.end_date) : null;

  return (
    <div className="mx-auto max-w-5xl w-full space-y-3.5">
      {/* כותרת קומפקטית ודביקה: לשוניות, סינון וחיפוש */}
      <div className="sticky top-[88px] sm:top-[108px] z-20 space-y-2 rounded-2xl border border-slate-200 bg-white/95 p-2.5 shadow-2xs backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-extrabold text-slate-900">פיננסי</h2>
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
              {summary.activeCount}
            </span>
            {activeTab === 'monthly' && summary.totalMonthly > 0 && (
              <span className="truncate text-[11px] font-bold text-slate-700">
                ₪{summary.totalMonthly.toLocaleString('he-IL')} / חודש
              </span>
            )}
            {activeTab === 'pension' && summary.totalDeposits > 0 && (
              <span className="truncate text-[11px] font-bold text-slate-700">
                ₪{summary.totalDeposits.toLocaleString('he-IL')} הפקדות
              </span>
            )}
            {activeTab === 'monthly' && summary.expiringSoonCount > 0 && (
              <button
                type="button"
                onClick={() => setShowExpiringOnly((prev) => !prev)}
                aria-pressed={showExpiringOnly}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                  showExpiringOnly
                    ? 'border-amber-500 bg-amber-200 text-amber-900'
                    : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <AlertTriangle className="h-3 w-3 text-amber-600" />
                {summary.expiringSoonCount}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-violet-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>הוסף</span>
          </button>
        </div>

        {/* לשוניות ראשיות */}
        <div className="flex items-center gap-0.5 rounded-xl bg-slate-100 p-0.5">
          {[
            { id: 'monthly', label: 'הוצאות חודשיות קבועות' },
            { id: 'pension', label: 'פנסיה וגמל' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                activeTab === tab.id ? 'bg-violet-600 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* צ'יפים קטנים לסינון לפי קטגוריה / סוג */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {(() => {
            const inPension = activeTab === 'pension';
            const options = inPension
              ? PENSION_TYPES.map((t) => ({
                  id: t.id,
                  name: t.name,
                  icon: null,
                  count: pensionAssets.filter((a) => getPensionType(a) === t.id).length,
                }))
              : MONTHLY_CATEGORIES.map((c) => ({
                  id: c.id,
                  name: c.name,
                  icon: c.icon,
                  count: monthlyAssets.filter((a) => a.category === c.id).length,
                }));
            const current = inPension ? selectedPensionType : selectedCategory;
            const setCurrent = inPension ? setSelectedPensionType : setSelectedCategory;
            const total = inPension ? pensionAssets.length : monthlyAssets.length;
            const chipClass = (isSelected) =>
              `inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold whitespace-nowrap transition-all ${
                isSelected ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
              }`;
            return (
              <>
                <button type="button" onClick={() => setCurrent('all')} className={chipClass(current === 'all')}>
                  הכל ({total})
                </button>
                {options
                  .filter((opt) => opt.count > 0 || opt.id === current)
                  .map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCurrent(opt.id)}
                      className={chipClass(current === opt.id)}
                    >
                      {Icon && <Icon className="h-3 w-3" />}
                      <span>{opt.name}</span>
                      <span className="opacity-70">{opt.count}</span>
                    </button>
                  );
                })}
              </>
            );
          })()}
        </div>

        {/* חיפוש וסינון לפי משויך, בשורה אחת */}
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="חיפוש..."
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-1 pr-8 pl-7 text-xs text-slate-800 focus:border-violet-500 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsFilterOpen(true)}
            title="סינון"
            aria-label="סינון"
            className={`relative inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
              activeFilterCount > 0
                ? 'border-violet-500 bg-violet-50 text-violet-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            סינון
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-violet-600 px-1.5 text-[10px] font-bold text-white">{activeFilterCount}</span>
            )}
          </button>

          {activeTab === 'monthly' && (
            <button
              type="button"
              onClick={() => setSortMode((prev) => (prev === 'renewal' ? 'name' : 'renewal'))}
              title="החלף בין מיון לפי חידוש למיון לפי שם"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowUpDown className="h-3 w-3" />
              {sortMode === 'renewal' ? 'לפי חידוש' : 'לפי שם'}
            </button>
          )}
        </div>
      </div>

      {/* גרף עלות חודשית לפי קטגוריה (גולל יחד עם הרשימה) */}
      {activeTab === 'monthly' && categoryChart.total > 0 && (
        <div className="space-y-1 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500">עלות חודשית לפי קטגוריה</div>
          {categoryChart.rows.map(({ cat, total }) => {
            const Icon = cat.icon;
            const isSelected = selectedCategory === cat.id;
            const share = Math.max(3, (total / categoryChart.total) * 100);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(isSelected ? 'all' : cat.id)}
                className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)_3.75rem] items-center gap-2 text-right"
              >
                <span className="flex items-center gap-1 truncate text-[11px] font-semibold text-slate-700">
                  <Icon className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="truncate">{cat.name}</span>
                </span>
                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <span
                    className={`block h-full rounded-full ${
                      selectedCategory === 'all' || isSelected ? 'bg-violet-500' : 'bg-violet-200'
                    }`}
                    style={{ width: `${share}%` }}
                  />
                </span>
                <span className="truncate text-left text-[11px] font-extrabold text-slate-800">
                  ₪{total.toLocaleString('he-IL')}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* רשימת שורות קומפקטיות (שורה אחת לכל רשומה) */}
      {filteredAssets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-1.5">
          <div className="text-sm font-bold text-slate-700">אין פריטים להצגה</div>
          <p className="text-xs text-slate-500">
            {activeTab === 'pension'
              ? 'לחץ על "הוסף" כדי להוסיף פנסיה, גמל, קרן השתלמות או גמל להשקעה.'
              : 'לחץ על "הוסף" כדי להוסיף ביטוח, מנוי, חוג, הוצאות בית או פריט אחר.'}
          </p>
        </div>
      ) : (
        <>
        {activeTab === 'pension' && (
          <div className="mb-2">
            <PeriodChips period={trackPeriod} onChange={changeTrackPeriod} />
          </div>
        )}
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          {activeTab === 'pension' && (
            <FundListLegend period={trackPeriod} sort={pensionSort} onSort={changePensionSort} />
          )}
          {filteredAssets.map((item) => {
            if (isPension(item)) {
              const hasBalance =
                item.current_balance !== '' && item.current_balance !== undefined && item.current_balance !== null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewingAsset(item)}
                  className="block w-full px-3 py-2 text-start hover:bg-slate-50/90 active:bg-violet-50/40 transition-colors"
                >
                  <FundRow
                    title={item.title}
                    owner={item.owner || UNASSIGNED_LABEL}
                    balance={hasBalance ? formatShekel(item.current_balance) : ''}
                    tracks={getTracks(item)}
                    pensionType={getPensionType(item)}
                    nameSuffix={policyLast4(item)}
                    period={trackPeriod}
                  />
                </button>
              );
            }

            const catMeta = getCategoryMeta(item.category);
            const CatIcon = catMeta.icon;
            const daysLeft = hasEndDateField(item.category) ? getDaysUntil(item.end_date) : null;
            const isAlertDate = daysLeft !== null && daysLeft <= EXPIRING_SOON_DAYS;
            const hasMonthly =
              item.monthly_cost !== '' &&
              item.monthly_cost !== undefined &&
              Number(item.monthly_cost) > 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setViewingAsset(item)}
                className="grid w-full grid-cols-[1.5rem_minmax(0,1fr)_3.5rem_3.75rem] sm:grid-cols-[1.5rem_minmax(0,1fr)_6rem_5rem] items-center gap-1.5 sm:gap-2 px-3 py-2 text-right hover:bg-slate-50/90 active:bg-violet-50/40 transition-colors"
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${catMeta.badgeClass}`}
                  title={catMeta.name}
                >
                  <CatIcon className="h-3.5 w-3.5" />
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-bold text-slate-900">{item.title}</span>
                  {isAlertDate && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" title="חידוש בקרוב" />
                  )}
                </span>
                <span className="truncate text-left text-[11px] text-slate-500">{item.owner || UNASSIGNED_LABEL}</span>
                <span className="truncate text-left text-sm font-extrabold text-slate-900">
                  {hasMonthly ? (
                    formatShekel(item.monthly_cost)
                  ) : item.installments_paid ? (
                    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-extrabold text-emerald-700">שולם</span>
                  ) : (
                    ''
                  )}
                </span>
              </button>
            );
          })}
        </div>
        </>
      )}

      {/* חלונית תצוגה מורחבת בלחיצה על פריט */}
      {isFilterOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setIsFilterOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-5 py-3.5">
              <h3 className="text-lg font-bold text-slate-800">סינון</h3>
              <button
                type="button"
                onClick={() => setIsFilterOpen(false)}
                aria-label="סגור"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">אחראי / משויך</label>
                <select
                  value={selectedOwner}
                  onChange={(e) => setSelectedOwner(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 focus:border-violet-500 focus:outline-none"
                >
                  <option value="all">כל האחראים</option>
                  <option value={OWNER_NONE}>{UNASSIGNED_LABEL}</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                  <option value={OWNER_FAMILY}>{OWNER_FAMILY}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">חברה / ספק</label>
                <select
                  value={selectedCompany}
                  onChange={(e) => chooseCompany(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 focus:border-violet-500 focus:outline-none"
                >
                  <option value="all">כל החברות</option>
                  {companyOptions.hasEmpty && <option value={COMPANY_NONE}>{NO_COMPANY_LABEL}</option>}
                  {companyOptions.names.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              {activeTab === 'monthly' && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">אמצעי תשלום</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', name: 'הכל' },
                      ...PAY_METHODS,
                      { id: PAY_NONE, name: 'ללא' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => choosePayMethod(opt.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                          selectedPayMethod === opt.id
                            ? 'bg-violet-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                        }`}
                      >
                        {opt.name}
                      </button>
                    ))}
                  </div>

                  {selectedPayMethod === 'all' && payBreakdown.methodRows.length > 0 && (
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                      {payBreakdown.methodRows.map((row) => (
                        <li key={row.id}>
                          <button
                            type="button"
                            onClick={() => choosePayMethod(row.id)}
                            className="flex w-full items-center justify-between px-3 py-2 hover:bg-slate-50"
                          >
                            <span className="font-semibold text-slate-700">{row.name}</span>
                            <span className="font-extrabold text-slate-900">{formatShekel(row.total)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {(selectedPayMethod === 'credit' || selectedPayMethod === 'bank') && (
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                      <li>
                        <button
                          type="button"
                          onClick={() => setSelectedPaySource('all')}
                          className={`flex w-full items-center justify-between px-3 py-2 hover:bg-slate-50 ${
                            selectedPaySource === 'all' ? 'bg-violet-50' : ''
                          }`}
                        >
                          <span className="font-semibold text-slate-700">
                            כל ה{selectedPayMethod === 'credit' ? 'אשראי' : 'בנקים'}
                          </span>
                          <span className="font-extrabold text-slate-900">
                            {formatShekel(payBreakdown.sourceRows.reduce((sum, r) => sum + r.total, 0))}
                          </span>
                        </button>
                      </li>
                      {payBreakdown.sourceRows.map((row) => (
                        <li key={row.id || '__empty__'}>
                          <button
                            type="button"
                            onClick={() => setSelectedPaySource(row.id)}
                            className={`flex w-full items-center justify-between px-3 py-2 hover:bg-slate-50 ${
                              selectedPaySource === row.id ? 'bg-violet-50' : ''
                            }`}
                          >
                            <span className="font-semibold text-slate-700">{row.name}</span>
                            <span className="font-extrabold text-slate-900">{formatShekel(row.total)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                <span className="text-xs font-bold text-slate-600">
                  {activeTab === 'monthly' ? 'סה"כ חודשי בסינון' : 'סה"כ הפקדות בסינון'} ({summary.activeCount})
                </span>
                <span className="text-sm font-extrabold text-slate-900">
                  {formatShekel(activeTab === 'monthly' ? summary.totalMonthly : summary.totalDeposits)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between border-t px-5 py-3">
              <button
                type="button"
                onClick={clearFilters}
                disabled={activeFilterCount === 0}
                className="text-xs font-semibold text-slate-500 underline disabled:opacity-40"
              >
                נקה סינון
              </button>
              <button
                type="button"
                onClick={() => setIsFilterOpen(false)}
                className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-bold text-white hover:bg-violet-700"
              >
                סגור
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingAsset && viewingCatMeta && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setViewingAsset(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${viewingCatMeta.badgeClass}`}
                >
                  {ViewingIcon && <ViewingIcon className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-slate-500">{viewingCatMeta.name}</span>
                  <h3 className="text-base font-extrabold text-slate-900 truncate">
                    {viewingAsset.title}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setViewingAsset(null)}
                aria-label="סגור"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-xs sm:text-sm">
              {viewingAsset.owner && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <User className="h-4 w-4 text-slate-400" />
                    אחראי / משויך
                  </span>
                  <span className="font-bold text-slate-900">{viewingAsset.owner}</span>
                </div>
              )}

              {!isPension(viewingAsset) && viewingAsset.payment_method && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <CreditCard className="h-4 w-4 text-slate-400" />
                    אמצעי תשלום
                  </span>
                  <span className="font-bold text-slate-900">
                    {viewingAsset.payment_method === 'credit' ? 'אשראי' : 'בנק'}
                    {viewingAsset.payment_source ? ` · ${viewingAsset.payment_source}` : ''}
                  </span>
                </div>
              )}

              {viewingAsset.provider && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <Building2 className="h-4 w-4 text-slate-400" />
                    חברה / ספק
                  </span>
                  <span className="font-bold text-slate-900">{viewingAsset.provider}</span>
                </div>
              )}

              {!isPension(viewingAsset) && viewingAsset.monthly_cost !== '' && viewingAsset.monthly_cost !== undefined && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">עלות חודשית</span>
                  <span className="font-extrabold text-slate-900">{formatShekel(viewingAsset.monthly_cost)}</span>
                </div>
              )}

              {!isPension(viewingAsset) && viewingAsset.installments_paid && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">עלות חודשית</span>
                  <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[11px] font-extrabold text-white">שולם</span>
                </div>
              )}

              {!isPension(viewingAsset) && viewingAsset.is_installments && (
                <div className="flex items-center justify-between gap-3 py-1 border-b border-slate-100">
                  <span className="text-slate-500">תשלומים</span>
                  <span className="text-end font-bold text-slate-900">
                    {[
                      viewingAsset.installments_count ? `${viewingAsset.installments_count} תשלומים` : '',
                      viewingAsset.installments_total !== '' && viewingAsset.installments_total != null
                        ? `סה״כ ${formatShekel(viewingAsset.installments_total)}`
                        : '',
                      viewingAsset.installments_end_date ? `עד ${formatDisplayDate(viewingAsset.installments_end_date)}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              )}

              {hasPolicyNumberField(viewingAsset.category) &&
                viewingAsset.policy_or_account_number && (
                  <div className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <Hash className="h-4 w-4 text-slate-400" />
                      מספר פוליסה / חשבון
                    </span>
                    <span className="font-bold text-slate-900 select-all">
                      {viewingAsset.policy_or_account_number}
                    </span>
                  </div>
                )}

              {viewingAsset.category === 'pension_savings' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">הפקדות</div>
                    <div
                      className={`text-sm font-extrabold ${
                        isActiveItem(viewingAsset) ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {isActiveItem(viewingAsset) ? 'כן' : 'לא'}
                    </div>
                  </div>

                  {viewingAsset.deposit_amount !== '' &&
                    viewingAsset.deposit_amount !== undefined &&
                    viewingAsset.deposit_amount !== null && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                        <div className="text-[11px] font-semibold text-slate-500">סכום הפקדה</div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {formatShekel(viewingAsset.deposit_amount)}
                        </div>
                      </div>
                    )}

                  {typeof viewingAsset.is_liquid === 'boolean' && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                      <div className="text-[11px] font-semibold text-slate-500">נזילות</div>
                      <div className="text-sm font-bold text-slate-900">
                        {viewingAsset.is_liquid ? 'נזיל' : 'לא נזיל'}
                      </div>
                    </div>
                  )}

                  {viewingAsset.accumulation_fee_pct !== '' &&
                    viewingAsset.accumulation_fee_pct !== undefined && (
                      <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-2.5">
                        <div className="text-[11px] font-semibold text-emerald-800">
                          דמי ניהול מצבירה
                        </div>
                        <div className="text-sm font-extrabold text-emerald-950">
                          {viewingAsset.accumulation_fee_pct}%
                        </div>
                      </div>
                    )}

                  {viewingAsset.deposit_fee_pct !== '' &&
                    viewingAsset.deposit_fee_pct !== undefined && (
                      <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-2.5">
                        <div className="text-[11px] font-semibold text-emerald-800">
                          דמי ניהול מהפקדה
                        </div>
                        <div className="text-sm font-extrabold text-emerald-950">
                          {viewingAsset.deposit_fee_pct}%
                        </div>
                      </div>
                    )}

                  {viewingAsset.current_balance !== '' &&
                    viewingAsset.current_balance !== undefined && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                        <div className="text-[11px] font-semibold text-slate-500">יתרה / צבירה</div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {formatShekel(viewingAsset.current_balance)}
                        </div>
                      </div>
                    )}

                  {viewingAsset.investment_track && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                      <div className="text-[11px] font-semibold text-slate-500">מסלול השקעה</div>
                      <div className="text-sm font-bold text-slate-900">
                        {viewingAsset.investment_track}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isPension(viewingAsset) && canBlend(getTracks(viewingAsset)) && (
                <BlendedReturn
                  key={getTracks(viewingAsset).map((t) => `${t.code}:${t.percent}`).join('|')}
                  tracks={getTracks(viewingAsset)}
                  pensionType={getPensionType(viewingAsset)}
                />
              )}
              {isPension(viewingAsset) &&
                getTracks(viewingAsset).filter((t) => t.code).map((t) => (
                  <TrackPerformance
                    key={t.code}
                    code={t.code}
                    percent={t.percent}
                    track={t}
                    pensionType={getPensionType(viewingAsset)}
                  />
                ))}

              {hasEndDateField(viewingAsset.category) && viewingAsset.end_date && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <Calendar className="h-4 w-4 text-slate-400" />
                    תאריך סיום / חידוש
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900">
                      {formatDisplayDate(viewingAsset.end_date)}
                    </span>
                    {viewingDaysLeft !== null && viewingDaysLeft < 0 && (
                      <span className="rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                        פג תוקף
                      </span>
                    )}
                    {viewingDaysLeft !== null && viewingDaysLeft >= 0 && viewingDaysLeft <= EXPIRING_SOON_DAYS && (
                      <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                        בעוד {viewingDaysLeft} ימים
                      </span>
                    )}
                  </div>
                </div>
              )}

              {viewingAsset.notes && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-700 whitespace-pre-wrap">
                  {viewingAsset.notes}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between border-t bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => handleDeleteAsset(viewingAsset)}
                className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>מחק</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenEdit(viewingAsset)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-700"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>ערוך</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* מודאל הוספה / עריכה */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b px-6 py-4">
              <h3 className="text-lg font-extrabold text-slate-900">
                {editingAsset.id ? 'עריכת פריט' : 'הוספת פריט חדש'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={handleSaveAsset} className="flex-1 overflow-y-auto p-6 space-y-4">
              {isPension(editingAsset) ? (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">סוג</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {PENSION_TYPES.map((type) => {
                      const isSelected = getPensionType(editingAsset) === type.id;
                      return (
                        <button
                          key={type.id}
                          type="button"
                          onClick={() => updateEditing({ pension_type: type.id })}
                          className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {type.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">קטגוריה</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {MONTHLY_CATEGORIES.map((cat) => {
                      const Icon = cat.icon;
                      const isSelected = editingAsset.category === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => updateEditing({ category: cat.id })}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                            isSelected
                              ? 'border-violet-600 bg-violet-600 text-white shadow-2xs'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{cat.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">כותרת / שם הפריט *</label>
                  <input
                    type="text"
                    required
                    placeholder={activeCategoryMeta.examples}
                    value={editingAsset.title}
                    onChange={(e) => updateEditing({ title: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">אחראי / משויך</label>
                  <select
                    value={editingAsset.owner}
                    onChange={(e) => updateEditing({ owner: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                  >
                    <option value="">{UNASSIGNED_LABEL}</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                    <option value={OWNER_FAMILY}>{OWNER_FAMILY}</option>
                  </select>
                </div>
              </div>

              {!isPension(editingAsset) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">אמצעי תשלום</label>
                    <div className="mt-1 flex gap-1 rounded-xl bg-slate-100 p-1">
                      {[{ id: '', name: 'ללא' }, ...PAY_METHODS].map((opt) => (
                        <button
                          key={opt.id || 'none'}
                          type="button"
                          onClick={() => updateEditing({ payment_method: opt.id })}
                          className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${
                            (editingAsset.payment_method || '') === opt.id
                              ? 'bg-violet-600 text-white shadow-2xs'
                              : 'text-slate-600 hover:bg-white'
                          }`}
                        >
                          {opt.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  {editingAsset.payment_method && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        {editingAsset.payment_method === 'credit' ? 'שם האשראי / הכרטיס' : 'שם הבנק'}
                      </label>
                      <input
                        type="text"
                        placeholder={editingAsset.payment_method === 'credit' ? 'למשל: ויזה כאל 1234' : 'למשל: בנק הפועלים'}
                        value={editingAsset.payment_source}
                        onChange={(e) => updateEditing({ payment_source: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">חברה / ספק / מדריך</label>
                  <input
                    type="text"
                    placeholder="למשל: הראל, מגדל, נטפליקס, מועדון שחייה..."
                    value={editingAsset.provider}
                    onChange={(e) => updateEditing({ provider: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                  />
                </div>

                {hasPolicyNumberField(editingAsset.category) && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700">מספר פוליסה / חשבון</label>
                    <input
                      type="text"
                      placeholder="מספר זיהוי מול הספק..."
                      value={editingAsset.policy_or_account_number}
                      onChange={(e) => updateEditing({ policy_or_account_number: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* שדות מותאמים לפנסיה וגמל */}
              {editingAsset.category === 'pension_savings' ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="flex items-center gap-1 text-xs font-bold text-emerald-800">
                        <Percent className="h-3.5 w-3.5" /> דמי ניהול מצבירה (%)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="למשל: 0.15"
                        value={editingAsset.accumulation_fee_pct}
                        onChange={(e) => updateEditing({ accumulation_fee_pct: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="flex items-center gap-1 text-xs font-bold text-emerald-800">
                        <Percent className="h-3.5 w-3.5" /> דמי ניהול מהפקדה (%)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="למשל: 1.0"
                        value={editingAsset.deposit_fee_pct}
                        onChange={(e) => updateEditing({ deposit_fee_pct: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700">יתרה / צבירה (₪)</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      placeholder="אופציונלי"
                      value={editingAsset.current_balance}
                      onChange={(e) => updateEditing({ current_balance: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="flex items-center gap-1 text-xs font-bold text-slate-700">
                      <Hash className="h-3.5 w-3.5 text-slate-400" /> מסלולי השקעה
                    </label>
                    <div className="mt-1 space-y-2">
                      {formTracks.map((t, index) => (
                        <div key={index} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              placeholder="השם שלי למסלול (למשל: מניות, S&P 500)"
                              aria-label="מסלול השקעה"
                              value={t.name || ''}
                              onChange={(e) => updateTrack(index, { name: e.target.value })}
                              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                            />
                            {formTracks.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeTrack(index)}
                                aria-label="הסר מסלול"
                                className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="מספר מסלול"
                              aria-label="מספר מסלול"
                              value={t.code || ''}
                              onChange={(e) => updateTrack(index, { code: e.target.value.replace(/\D/g, '') })}
                              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                            />
                            <div className="relative w-28 shrink-0">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                placeholder="% בתיק"
                                aria-label="אחוז בתיק הכולל"
                                value={t.percent ?? ''}
                                onChange={(e) => updateTrack(index, { percent: e.target.value })}
                                className="w-full rounded-xl border border-slate-300 bg-white py-2 pe-6 ps-3 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                              />
                              <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                            </div>
                          </div>
                          <AutoTrackName code={t.code || ''} pensionType={getPensionType(editingAsset)} />
                          {t.code && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] font-semibold text-slate-500">השם שמוצג ברשימה:</span>
                              {[
                                { custom: false, label: 'שם אוטומטי' },
                                { custom: true, label: 'השם שלי' },
                              ].map((opt) => (
                                <button
                                  key={opt.label}
                                  type="button"
                                  disabled={opt.custom && !(t.name || '').trim()}
                                  onClick={() => updateTrack(index, { use_custom_name: opt.custom })}
                                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-40 ${
                                    Boolean(t.use_custom_name) === opt.custom
                                      ? 'bg-violet-600 text-white'
                                      : 'bg-white text-slate-600'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={addTrack}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                    >
                      <Plus className="h-3.5 w-3.5" /> הוסף מסלול
                    </button>
                    {formTracks.length > 1 && (
                      <p className={`mt-1 text-[11px] font-semibold ${tracksPercentTotal === 100 ? 'text-emerald-700' : 'text-amber-700'}`}>
                        סה"כ {tracksPercentTotal}% {tracksPercentTotal === 100 ? '' : '(מומלץ שהסכום יהיה 100%)'}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500">
                      מספר המסלול מופיע בדוח השנתי כ"מספר קופה" או "מספר מסלול". עבור כל מסלול נשלפים תשואה ודירוג מול שאר המסלולים בקטגוריה.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700">סכום הפקדה (₪)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="אופציונלי"
                      value={editingAsset.deposit_amount ?? ''}
                      onChange={(e) => updateEditing({ deposit_amount: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">הפקדות</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: true, label: 'כן' },
                        { value: false, label: 'לא' },
                      ].map((opt) => {
                        const isSelected = (editingAsset.is_active !== false) === opt.value;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => updateEditing({ is_active: opt.value })}
                            className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                              isSelected
                                ? opt.value
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-slate-500 bg-slate-500 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">נזילות</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: true, label: 'נזיל' },
                        { value: false, label: 'לא נזיל' },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => updateEditing({ is_liquid: opt.value })}
                          className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                            editingAsset.is_liquid === opt.value
                              ? 'border-sky-600 bg-sky-600 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">עלות חודשית (₪)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="למשל: 119"
                      value={editingAsset.monthly_cost}
                      onChange={(e) => updateEditing({ monthly_cost: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                    />
                  </div>

                  {hasEndDateField(editingAsset.category) && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        {editingAsset.category === 'insurance'
                          ? 'תאריך חידוש / סיום פוליסה'
                          : 'תאריך סיום / חידוש'}
                      </label>
                      <input
                        type="date"
                        value={editingAsset.end_date}
                        onChange={(e) => updateEditing({ end_date: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              {!isPension(editingAsset) && (
                <div className="space-y-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(editingAsset.is_installments)}
                      onChange={(e) => updateEditing({ is_installments: e.target.checked })}
                      className="h-4 w-4 cursor-pointer rounded text-violet-600"
                    />
                    תשלומים
                  </label>

                  {editingAsset.is_installments && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700">מספר תשלומים</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          placeholder="למשל: 12"
                          value={editingAsset.installments_count ?? ''}
                          onChange={(e) => updateEditing({ installments_count: e.target.value })}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700">סכום כולל (₪)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="למשל: 1200"
                          value={editingAsset.installments_total ?? ''}
                          onChange={(e) => updateEditing({ installments_total: e.target.value })}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700">תאריך סיום תשלומים</label>
                        <input
                          type="date"
                          value={editingAsset.installments_end_date ?? ''}
                          onChange={(e) => updateEditing({ installments_end_date: e.target.value })}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 sm:col-span-3">
                        כשמגיע תאריך סיום התשלומים, העלות החודשית מתאפסת וההוצאה מסומנת "שולם". תאריך הסיום/חידוש למעלה נשאר של הפוליסה.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="flex items-center gap-1 text-xs font-bold text-slate-700">
                  <FileText className="h-3.5 w-3.5 text-slate-400" /> הערות
                </label>
                <textarea
                  rows="2"
                  placeholder="פרטים נוספים, ימים/שעות, תנאי ביטול..."
                  value={editingAsset.notes}
                  onChange={(e) => updateEditing({ notes: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                />
              </div>
            </form>

            <div className="border-t bg-slate-50 px-6 py-4 rounded-b-2xl flex items-center justify-between">
              {editingAsset.id ? (
                <button
                  type="button"
                  onClick={() => handleDeleteAsset(editingAsset)}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>מחק</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  ביטול
                </button>
                <button
                  type="submit"
                  onClick={handleSaveAsset}
                  className="rounded-xl bg-violet-600 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-violet-700"
                >
                  שמור
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}