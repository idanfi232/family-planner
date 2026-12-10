// פונקציית שרת (Vercel): תשואה ודירוג של מסלול גמל / השתלמות ("גמל-נט") או קרן פנסיה ("פנסיה-נט") של רשות שוק ההון (data.gov.il).
// הדפדפן לא יכול לפנות ישירות (אין CORS), לכן הפנייה עוברת דרך כאן. המידע ציבורי ואינו כולל פרטים אישיים.
const CKAN = 'https://data.gov.il/api/3/action';
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (family-planner)' };
const RESOURCE_TTL_MS = 6 * 60 * 60 * 1000;

const resourceCache = new Map(); // packageId -> { ids, at }

// שני המאגרים הציבוריים. בפנסיה אין שדה התמחות, לכן קבוצת ההשוואה נגזרת משם המסלול (ראו pensionTrackType)
const BASE_FIELDS = 'FUND_ID,FUND_NAME,FUND_CLASSIFICATION,REPORT_PERIOD,YEAR_TO_DATE_YIELD,MONTHLY_YIELD,YIELD_TRAILING_3_YRS,YIELD_TRAILING_5_YRS,MANAGING_CORPORATION';

// groupKey: מפתח קבוצת ההשוואה של שורה; serverFilters: צמצום שאילתה בשרת (רק שדות עם ערך); label: שם הקבוצה להצגה
const DATASETS = {
  // גמל / השתלמות: אותו סיווג, התמחות (למשל "מדרגות"), תת-התמחות (טווח גילאים) ואוכלוסיית יעד.
  // בלי זה מושווים יחד מסלולים לגילאים שונים וקופות של עובדי גוף מסוים שאינן פתוחות לציבור.
  gemel: {
    packageId: 'gemelnet',
    namePattern: /נתוני הגמל נט/,
    fields: `${BASE_FIELDS},SPECIALIZATION,SUB_SPECIALIZATION,TARGET_POPULATION`,
    groupParts: (row) => [row.FUND_CLASSIFICATION, row.SPECIALIZATION, row.SUB_SPECIALIZATION, row.TARGET_POPULATION],
  },
  // פנסיה: אין שדה התמחות, לכן הסוג נגזר משם המסלול (ראו pensionTrackType)
  pension: {
    packageId: 'pensia-net',
    namePattern: /נתוני הפנסיה נט/,
    fields: BASE_FIELDS,
    groupParts: (row) => [row.FUND_CLASSIFICATION, pensionTrackType(row.FUND_NAME)],
  },
};

const groupKey = (dataset, row) => dataset.groupParts(row).map((v) => (v === null || v === undefined ? '' : String(v).trim())).join('|');
const groupLabel = (dataset, row) => dataset.groupParts(row).filter((v) => v !== null && v !== undefined && String(v).trim()).map((v) => String(v).trim()).join(' / ');

// סוג המסלול בקרן פנסיה לפי שם המסלול (הכללים לפי הסדר: הראשון שמתאים קובע)
export function pensionTrackType(name) {
  const n = String(name || '');
  if (/קצבה/.test(n)) return 'מקבלי קצבה';
  if (/הלכה|שריעה/.test(n)) return 'הלכה';
  if (/משולב\s*סחיר/.test(n)) return 'משולב סחיר';
  if (/קיימות/.test(n)) return 'קיימות';
  if (/50\D{1,8}60/.test(n)) return 'לבני 50-60';
  if (/60\s*ומעלה|מעל\s*60/.test(n)) return 'לבני 60 ומעלה';
  if (/50\s*ומטה|עד\s*50/.test(n)) return 'לבני 50 ומטה';
  if (/עוקב|פאסיבי/.test(n)) {
    if (/S.{0,3}P|500/i.test(n)) return 'עוקב S&P 500';
    if (/אג.{0,2}ח/.test(n)) return 'עוקב מדדי אג"ח';
    if (/גמיש/.test(n)) return 'עוקב מדדים גמיש';
    return 'עוקב מדדי מניות';
  }
  if (/כספי/.test(n)) return 'כספי';
  if (/אג.{0,2}ח\s*סחיר/.test(n)) return 'אג"ח סחיר';
  if (/ממשלות/.test(n)) return 'אג"ח ממשלות';
  if (/אשראי|אג.{0,2}ח/.test(n)) return 'אשראי ואג"ח';
  if (/מניות\s*סחיר/.test(n)) return 'מניות סחיר';
  if (/מניות/.test(n)) return 'מניות';
  return 'כללי';
}

async function ckan(action, params) {
  const url = `${CKAN}/${action}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`data.gov.il responded ${res.status}`);
  const json = await res.json();
  if (!json.success) throw new Error('data.gov.il returned success=false');
  return json.result;
}

// מוצא את המשאב העדכני ביותר (קובץ השנים האחרונות), כדי שלא נישבר כשנוסף משאב חדש בתחילת שנה
async function resolveResourceIds(dataset) {
  const cached = resourceCache.get(dataset.packageId);
  if (cached && Date.now() - cached.at < RESOURCE_TTL_MS) return cached.ids;
  const pkg = await ckan('package_show', { id: dataset.packageId });
  const candidates = (pkg.resources || [])
    .filter((r) => r.datastore_active && dataset.namePattern.test(r.name || ''))
    .map((r) => {
      const years = (r.name.match(/\d{4}/g) || []).map(Number);
      const rank = /היום/.test(r.name) ? 9999 : Math.max(0, ...years);
      return { id: r.id, rank };
    })
    .sort((a, b) => b.rank - a.rank);
  if (!candidates.length) throw new Error(`No data resource found for ${dataset.packageId}`);
  // שני המשאבים האחרונים: חלון של 12 חודשים יכול לחצות את גבול השנה
  const ids = candidates.slice(0, 2).map((c) => c.id);
  resourceCache.set(dataset.packageId, { ids, at: Date.now() });
  return ids;
}

// ערך אחוז: מספר, "11.4", "11.4%" או "1,234.5". לא תקין -> null
export function parsePercent(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const n = Number(String(value).replace('%', '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

const round2 = (n) => Number(n.toFixed(2));

function formatPeriod(period) {
  const s = String(period || '');
  return /^\d{6}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}

async function search(resourceId, params) {
  const result = await ckan('datastore_search', { resource_id: resourceId, ...params });
  return result.records || [];
}

// 12 החודשים שמסתיימים בתקופה הנתונה (YYYYMM), מהישן לחדש
export function trailingPeriods(period, months = 12) {
  let year = Math.floor(period / 100);
  let month = period % 100;
  const list = [];
  for (let i = 0; i < months; i++) {
    list.unshift(year * 100 + month);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return list;
}

// תשואה מצטברת ל-12 חודשים מתוך התשואות החודשיות (ריבית דריבית). חסר חודש -> null
export function compound12m(monthlyByPeriod, periods) {
  let factor = 1;
  for (const p of periods) {
    const m = monthlyByPeriod.get(p);
    if (m === null || m === undefined) return null;
    factor *= 1 + m / 100;
  }
  return round2((factor - 1) * 100);
}

// שם קצר של החברה המנהלת לטבלת הדירוג: המילה הראשונה (מנורה, הראל...), או שתיים בשמות מוכרים
const TWO_WORD_COMPANIES = ['אלטשולר שחם', 'ילין לפידות', 'הלמן אלדובי', 'אי.בי.אי', 'פסגות גמל'];
function shortCompany(corporation, fundName) {
  const text = (corporation || fundName || '').replace(/["'״]/g, '').trim();
  const known = TWO_WORD_COMPANIES.find((c) => text.startsWith(c.replace(/["'״]/g, '')));
  return known || text.split(/\s+/)[0] || '';
}

// דירוג (1 = התשואה הגבוהה ביותר) ושם/תשואת המוביל מתוך רשימת {id, name, value}
function rankIn(list, ownId, ownValue) {
  const valid = list.filter((p) => p.value !== null);
  if (ownValue === null || ownValue === undefined) return { rank: null, total: valid.length, leader: null };
  const leader = valid.reduce((best, p) => (!best || p.value > best.value ? p : best), null);
  return { rank: 1 + valid.filter((p) => p.value > ownValue).length, total: valid.length, leader };
}

// סינון בשרת לפי שדות הקבוצה שיש להם ערך (הסינון המדויק נעשה אחר כך לפי groupKey)
function serverFilters(dataset, fund) {
  const names = datasetFilterFields(dataset);
  return Object.fromEntries(names.filter((n) => fund[n] !== null && fund[n] !== undefined && fund[n] !== '').map((n) => [n, fund[n]]));
}

function datasetFilterFields(dataset) {
  return dataset === DATASETS.gemel
    ? ['FUND_CLASSIFICATION', 'SPECIALIZATION', 'SUB_SPECIALIZATION', 'TARGET_POPULATION']
    : ['FUND_CLASSIFICATION'];
}

export async function getTrackPerformance(code, datasetKey = 'gemel') {
  const dataset = DATASETS[datasetKey];
  const resourceIds = await resolveResourceIds(dataset);

  // השורה האחרונה של המסלול (מהמשאב העדכני ביותר שיש בו אותו)
  let fund = null;
  for (const id of resourceIds) {
    const own = await search(id, {
      filters: JSON.stringify({ FUND_ID: Number(code) }),
      sort: 'REPORT_PERIOD desc',
      limit: '1',
    });
    if (own.length && (!fund || own[0].REPORT_PERIOD > fund.REPORT_PERIOD)) fund = own[0];
  }
  if (!fund) return null;

  const periods = trailingPeriods(fund.REPORT_PERIOD);

  // כל המסלולים באותה קטגוריה ב-12 החודשים האחרונים (שאילתה אחת לכל משאב)
  const batches = await Promise.all(
    resourceIds.map((id) =>
      search(id, {
        filters: JSON.stringify({
          REPORT_PERIOD: periods,
          ...serverFilters(dataset, fund),
        }),
        fields: dataset.fields,
        limit: '20000',
      })
    )
  );

  const ownGroup = groupKey(dataset, fund);
  const funds = new Map(); // FUND_ID -> { name, group, monthly: Map(period -> %), ytd, y3, y5 }
  for (const row of batches.flat()) {
    const id = String(row.FUND_ID);
    if (!funds.has(id)) funds.set(id, { id, name: '', company: '', group: null, monthly: new Map(), ytd: null, y3: null, y5: null });
    const entry = funds.get(id);
    entry.monthly.set(row.REPORT_PERIOD, parsePercent(row.MONTHLY_YIELD));
    if (row.REPORT_PERIOD === fund.REPORT_PERIOD) {
      entry.ytd = parsePercent(row.YEAR_TO_DATE_YIELD);
      entry.y3 = parsePercent(row.YIELD_TRAILING_3_YRS);
      entry.y5 = parsePercent(row.YIELD_TRAILING_5_YRS);
      entry.name = (row.FUND_NAME || '').trim();
      entry.company = shortCompany(row.MANAGING_CORPORATION, row.FUND_NAME);
      entry.group = groupKey(dataset, row);
    }
  }

  // רק מסלולים שדיווחו בתקופה האחרונה
  const peers = [...funds.values()]
    .filter((p) => p.monthly.has(fund.REPORT_PERIOD) && p.group === ownGroup)
    .map((p) => ({ id: p.id, name: p.name, company: p.company, ytd: p.ytd, value12m: compound12m(p.monthly, periods), y3: p.y3, y5: p.y5 }));

  const ownId = String(code);
  const ownYtd = parsePercent(fund.YEAR_TO_DATE_YIELD);
  const own12m = peers.find((p) => p.id === ownId)?.value12m ?? null;

  const ytdRank = rankIn(peers.map((p) => ({ id: p.id, name: p.name, value: p.ytd })), ownId, ownYtd);
  const rank12 = rankIn(peers.map((p) => ({ id: p.id, name: p.name, value: p.value12m })), ownId, own12m);
  const category = groupLabel(dataset, fund);

  // ארבע תקופות: לכל אחת תשואה, מקום בקטגוריה והפרש ממקום 1
  const buildPeriod = (id, label, key, ownValue) => {
    const r = rankIn(peers.map((p) => ({ id: p.id, name: p.name, value: p[key] })), ownId, ownValue);
    return {
      id,
      label,
      value: ownValue ?? null,
      rank: r.rank,
      total: r.total,
      leaderName: r.leader ? r.leader.name : '',
      leaderValue: r.leader ? r.leader.value : null,
      spread: ownValue !== null && ownValue !== undefined && r.leader ? round2(ownValue - r.leader.value) : null,
    };
  };
  const ownRow = peers.find((p) => p.id === ownId);
  const periodsSummary = [
    buildPeriod('ytd', 'מתחילת שנה', 'ytd', ownYtd),
    buildPeriod('y1', '12 חודשים', 'value12m', own12m),
    buildPeriod('y3', '3 שנים', 'y3', ownRow ? ownRow.y3 : null),
    buildPeriod('y5', '5 שנים', 'y5', ownRow ? ownRow.y5 : null),
  ];

  // כל המסלולים בקטגוריה עם ארבע התשואות, לטבלת הדירוג בכרטיס (הסינון והמיון נעשים בדפדפן)
  const board = peers.map((p) => ({
    name: p.company || p.name,
    ytd: p.ytd ?? null,
    y1: p.value12m ?? null,
    y3: p.y3 ?? null,
    y5: p.y5 ?? null,
    own: p.id === ownId,
  }));

  return {
    board,
    periods: periodsSummary,
    trackCode: ownId,
    trackName: (fund.FUND_NAME || '').trim(),
    managingBody: fund.MANAGING_CORPORATION || '',
    company: shortCompany(fund.MANAGING_CORPORATION, fund.FUND_NAME),
    classification: fund.FUND_CLASSIFICATION || '',
    category,
    // 12 חודשים אחרונים (כמו באתרי השוואת גמל)
    return12m: own12m,
    rank12m: rank12.rank,
    totalInCategory12m: rank12.total,
    leaderName12m: rank12.leader ? rank12.leader.name : '',
    leaderReturn12m: rank12.leader ? rank12.leader.value : null,
    spreadFromLeader12m: own12m !== null && rank12.leader ? round2(own12m - rank12.leader.value) : null,
    // מתחילת השנה
    ytdReturn: ownYtd,
    rank: ytdRank.rank,
    totalInCategory: ytdRank.total,
    leaderName: ytdRank.leader ? ytdRank.leader.name : '',
    leaderReturn: ytdRank.leader ? ytdRank.leader.value : null,
    spreadFromLeader: ownYtd !== null && ytdRank.leader ? round2(ownYtd - ytdRank.leader.value) : null,
    avgAnnual3y: parsePercent(fund.AVG_ANNUAL_YIELD_TRAILING_3YRS),
    avgAnnual5y: parsePercent(fund.AVG_ANNUAL_YIELD_TRAILING_5YRS),
    managementFee: parsePercent(fund.AVG_ANNUAL_MANAGEMENT_FEE),
    reportPeriod: formatPeriod(fund.REPORT_PERIOD),
    productType: datasetKey,
    source: 'data.gov.il',
  };
}

export default async function handler(req, res) {
  const code = String(req.query?.code ?? '').trim();
  const type = String(req.query?.type ?? '').trim();
  if (!/^\d{1,7}$/.test(code) || (type && !['gemel', 'pension'].includes(type))) {
    res.status(400).json({ error: 'invalid_code' });
    return;
  }
  try {
    // בלי type: קודם גמל/השתלמות ואז פנסיה
    const order = type ? [type] : ['gemel', 'pension'];
    let data = null;
    for (const key of order) {
      data = await getTrackPerformance(code, key);
      if (data) break;
    }
    if (!data) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    // הנתונים מתעדכנים חודשית: מטמון בשרת ה-CDN
    res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=86400');
    res.status(200).json(data);
  } catch (err) {
    console.error('track-performance failed:', err);
    res.status(502).json({ error: 'upstream_failed' });
  }
}
