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
  Wallet,
  Building2,
  FileText,
  Home,
  ArrowUpDown,
} from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';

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

const isPension = (item) => item.category === 'pension_savings';
const isActiveItem = (item) => item.is_active !== false;

const OWNER_FAMILY = 'משפחה';
const OWNER_NONE = '__none__';
const UNASSIGNED_LABEL = 'לא משויך';

const createEmptyAsset = () => ({
  id: '',
  category: 'insurance',
  title: '',
  provider: '',
  owner: '',
  policy_or_account_number: '',
  monthly_cost: '',
  deposit_fee_pct: '',
  accumulation_fee_pct: '',
  current_balance: '',
  investment_track: '',
  pension_type: '',
  is_active: true,
  is_liquid: null,
  deposit_amount: '',
  end_date: '',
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

const formatDisplayDate = (dateStr) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const hasPolicyNumberField = (category) =>
  category === 'insurance' || category === 'pension_savings' || category === 'other';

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

// מיון לפי חידוש: פריטים עם תאריך (פג תוקף ראשון, אחר כך הקרובים), ואז פריטים בלי תאריך לפי שם
const compareByRenewal = (a, b) => {
  const aDate = hasEndDateField(a.category) ? a.end_date || '' : '';
  const bDate = hasEndDateField(b.category) ? b.end_date || '' : '';
  if (aDate && bDate) return aDate.localeCompare(bDate);
  if (aDate) return -1;
  if (bDate) return 1;
  return (a.title || '').localeCompare(b.title || '', 'he');
};

export default function PersonalAssetsTab({ members = [] }) {
  const [assets, setAssets] = useState([]);
  const [activeTab, setActiveTab] = useState('monthly'); // 'monthly' | 'pension'
  const [sortMode, setSortMode] = useState('renewal'); // 'renewal' | 'name'
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedPensionType, setSelectedPensionType] = useState('all');
  const [selectedOwner, setSelectedOwner] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showExpiringOnly, setShowExpiringOnly] = useState(false);

  const [viewingAsset, setViewingAsset] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState(createEmptyAsset());

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'personal_assets'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'he'));
      setAssets(list);
    });
    return () => unsub();
  }, []);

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

    const payload = {
      ...editingAsset,
      id,
      title,
      provider: (editingAsset.provider || '').trim(),
      owner: (editingAsset.owner || '').trim(),
      policy_or_account_number: showPolicy
        ? (editingAsset.policy_or_account_number || '').trim()
        : '',
      monthly_cost:
        isPension(editingAsset) || editingAsset.monthly_cost === '' ? '' : Number(editingAsset.monthly_cost),
      deposit_fee_pct: editingAsset.deposit_fee_pct === '' ? '' : Number(editingAsset.deposit_fee_pct),
      accumulation_fee_pct:
        editingAsset.accumulation_fee_pct === '' ? '' : Number(editingAsset.accumulation_fee_pct),
      current_balance:
        editingAsset.current_balance === '' ? '' : Number(editingAsset.current_balance),
      investment_track: (editingAsset.investment_track || '').trim(),
      pension_type: isPension(editingAsset) ? getPensionType(editingAsset) : '',
      deposit_amount:
        !isPension(editingAsset) || editingAsset.deposit_amount === '' || editingAsset.deposit_amount == null
          ? ''
          : Number(editingAsset.deposit_amount),
      is_active: editingAsset.is_active !== false,
      end_date: showEndDate ? editingAsset.end_date || '' : '',
      notes: (editingAsset.notes || '').trim(),
      updated_at: Date.now(),
    };

    await setDoc(doc(db, 'personal_assets', id), payload);
    setIsModalOpen(false);
  };

  const handleDeleteAsset = async (asset) => {
    if (!asset?.id) return;
    await deleteDoc(doc(db, 'personal_assets', asset.id));
    setIsModalOpen(false);
    setViewingAsset(null);
  };

  const monthlyAssets = useMemo(() => assets.filter((a) => !isPension(a)), [assets]);
  const pensionAssets = useMemo(() => assets.filter(isPension), [assets]);

  // פריטי ההוצאות אחרי סינון אחראי/חיפוש/חידושים (בלי סינון קטגוריה), כדי שהגרף ימשיך להציג את כל הקטגוריות
  const monthlyBase = useMemo(
    () =>
      monthlyAssets.filter(
        (item) =>
          matchesOwnerAndSearch(item, selectedOwner, searchQuery, false) &&
          (!showExpiringOnly || isExpiringSoon(item))
      ),
    [monthlyAssets, selectedOwner, searchQuery, showExpiringOnly]
  );

  const filteredAssets = useMemo(() => {
    if (activeTab === 'pension') {
      return pensionAssets.filter(
        (item) =>
          (selectedPensionType === 'all' || getPensionType(item) === selectedPensionType) &&
          matchesOwnerAndSearch(item, selectedOwner, searchQuery, true)
      );
    }
    const list = monthlyBase.filter((item) => selectedCategory === 'all' || item.category === selectedCategory);
    return sortMode === 'renewal' ? [...list].sort(compareByRenewal) : list;
  }, [activeTab, pensionAssets, monthlyBase, selectedCategory, selectedPensionType, selectedOwner, searchQuery, sortMode]);

  // גרף עלות חודשית לפי קטגוריה
  const categoryChart = useMemo(() => {
    const rows = MONTHLY_CATEGORIES.map((cat) => ({
      cat,
      total: monthlyBase
        .filter((i) => i.category === cat.id)
        .reduce((sum, i) => {
          const val = Number(i.monthly_cost);
          return Number.isFinite(val) && val > 0 ? sum + val : sum;
        }, 0),
    })).filter((r) => r.total > 0);
    rows.sort((a, b) => b.total - a.total);
    return { rows, total: rows.reduce((sum, r) => sum + r.total, 0) };
  }, [monthlyBase]);

  const summary = useMemo(() => {
    const totalMonthly =
      activeTab === 'monthly'
        ? filteredAssets.reduce((sum, item) => {
            const val = Number(item.monthly_cost);
            return Number.isFinite(val) && val > 0 ? sum + val : sum;
          }, 0)
        : 0;

    // סה"כ הפקדות: רק קופות שמסומן בהן שיש הפקדות
    const totalDeposits =
      activeTab === 'pension'
        ? filteredAssets.reduce((sum, item) => {
            const val = Number(item.deposit_amount);
            return isActiveItem(item) && Number.isFinite(val) && val > 0 ? sum + val : sum;
          }, 0)
        : 0;

    return {
      totalMonthly,
      totalDeposits,
      activeCount: filteredAssets.length,
      expiringSoonCount: monthlyAssets.filter(isExpiringSoon).length,
    };
  }, [filteredAssets, monthlyAssets, activeTab]);

  const activeCategoryMeta =
    ASSET_CATEGORIES.find((c) => c.id === editingAsset.category) || ASSET_CATEGORIES[0];

  const viewingCatMeta = viewingAsset
    ? ASSET_CATEGORIES.find((c) => c.id === viewingAsset.category) || OTHER_CATEGORY
    : null;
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
            { id: 'monthly', label: 'הוצאות חודשיות קבועות', count: monthlyAssets.length },
            { id: 'pension', label: 'פנסיה וגמל', count: pensionAssets.length },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                activeTab === tab.id ? 'bg-violet-600 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {tab.label} <span className="opacity-80">{tab.count}</span>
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

          <select
            value={selectedOwner}
            onChange={(e) => setSelectedOwner(e.target.value)}
            className="max-w-[45%] shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 focus:border-violet-500 focus:outline-none"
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
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          {filteredAssets.map((item) => {
            if (isPension(item)) {
              const hasBalance =
                item.current_balance !== '' && item.current_balance !== undefined && item.current_balance !== null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewingAsset(item)}
                  className="grid w-full grid-cols-[minmax(0,13fr)_minmax(0,2fr)_minmax(0,2.4fr)_minmax(0,2.4fr)] sm:grid-cols-[minmax(0,1fr)_6rem_7rem_7rem] items-center gap-1.5 sm:gap-2 px-3 py-2 text-start hover:bg-slate-50/90 active:bg-violet-50/40 transition-colors"
                >
                  {/* עמודה 1 (כ-65%): שם + יתרה בקצה שלה */}
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{item.title}</span>
                    <span className="w-14 shrink-0 truncate text-start text-xs font-extrabold text-slate-900">
                      {hasBalance ? `₪${Number(item.current_balance).toLocaleString('he-IL')}` : ''}
                    </span>
                  </span>
                  <span className="truncate text-start text-[11px] text-slate-500" title="אחראי">
                    {item.owner || UNASSIGNED_LABEL}
                  </span>
                  <span className="truncate text-start text-[11px] font-semibold text-slate-600" title={item.provider || ''}>
                    {item.provider}
                  </span>
                  <span className="truncate text-start text-[11px] text-slate-500" title={item.investment_track || ''}>
                    {item.investment_track}
                  </span>
                </button>
              );
            }

            const catMeta = ASSET_CATEGORIES.find((c) => c.id === item.category) || OTHER_CATEGORY;
            const CatIcon = catMeta.icon;
            const daysLeft = hasEndDateField(item.category) ? getDaysUntil(item.end_date) : null;
            const isAlertDate = daysLeft !== null && daysLeft <= 45;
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
                  {hasMonthly ? `₪${Number(item.monthly_cost).toLocaleString('he-IL')}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* חלונית תצוגה מורחבת בלחיצה על פריט */}
      {viewingAsset && viewingCatMeta && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setViewingAsset(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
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
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs sm:text-sm">
              {viewingAsset.owner && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <User className="h-4 w-4 text-slate-400" />
                    אחראי / משויך
                  </span>
                  <span className="font-bold text-slate-900">{viewingAsset.owner}</span>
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
                  <span className="font-extrabold text-slate-900">
                    ₪{Number(viewingAsset.monthly_cost).toLocaleString('he-IL')}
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
                          ₪{Number(viewingAsset.deposit_amount).toLocaleString('he-IL')}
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
                          ₪{Number(viewingAsset.current_balance).toLocaleString('he-IL')}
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
                    {viewingDaysLeft !== null && viewingDaysLeft >= 0 && viewingDaysLeft <= 45 && (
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

            <div className="flex items-center justify-between border-t bg-slate-50 px-5 py-3.5">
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
                          onClick={() => setEditingAsset({ ...editingAsset, pension_type: type.id })}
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
                          onClick={() => setEditingAsset({ ...editingAsset, category: cat.id })}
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
                    onChange={(e) => setEditingAsset({ ...editingAsset, title: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">אחראי / משויך</label>
                  <select
                    value={editingAsset.owner}
                    onChange={(e) => setEditingAsset({ ...editingAsset, owner: e.target.value })}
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">חברה / ספק / מדריך</label>
                  <input
                    type="text"
                    placeholder="למשל: הראל, מגדל, נטפליקס, מועדון שחייה..."
                    value={editingAsset.provider}
                    onChange={(e) => setEditingAsset({ ...editingAsset, provider: e.target.value })}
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
                      onChange={(e) =>
                        setEditingAsset({
                          ...editingAsset,
                          policy_or_account_number: e.target.value,
                        })
                      }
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
                        onChange={(e) =>
                          setEditingAsset({ ...editingAsset, accumulation_fee_pct: e.target.value })
                        }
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
                        onChange={(e) =>
                          setEditingAsset({ ...editingAsset, deposit_fee_pct: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">יתרה / צבירה (₪)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        placeholder="אופציונלי"
                        value={editingAsset.current_balance}
                        onChange={(e) =>
                          setEditingAsset({ ...editingAsset, current_balance: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="flex items-center gap-1 text-xs font-bold text-slate-700">
                        <Wallet className="h-3.5 w-3.5 text-slate-400" /> מסלול השקעה
                      </label>
                      <input
                        type="text"
                        placeholder="למשל: S&P 500, כללי..."
                        value={editingAsset.investment_track}
                        onChange={(e) =>
                          setEditingAsset({ ...editingAsset, investment_track: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700">סכום הפקדה (₪)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="אופציונלי"
                      value={editingAsset.deposit_amount ?? ''}
                      onChange={(e) => setEditingAsset({ ...editingAsset, deposit_amount: e.target.value })}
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
                            onClick={() => setEditingAsset({ ...editingAsset, is_active: opt.value })}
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
                          onClick={() => setEditingAsset({ ...editingAsset, is_liquid: opt.value })}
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
                      onChange={(e) => setEditingAsset({ ...editingAsset, monthly_cost: e.target.value })}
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
                        onChange={(e) => setEditingAsset({ ...editingAsset, end_date: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none"
                      />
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
                  onChange={(e) => setEditingAsset({ ...editingAsset, notes: e.target.value })}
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