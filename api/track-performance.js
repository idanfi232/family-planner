// פונקציית שרת (Vercel): תשואה ודירוג של מסלול גמל / השתלמות מתוך "גמל-נט" של רשות שוק ההון (data.gov.il).
// הדפדפן לא יכול לפנות ישירות (אין CORS), לכן הפנייה עוברת דרך כאן. המידע ציבורי ואינו כולל פרטים אישיים.
const CKAN = 'https://data.gov.il/api/3/action';
const PACKAGE_ID = 'gemelnet';
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (family-planner)' };
const RESOURCE_TTL_MS = 6 * 60 * 60 * 1000;

let resourceCache = { id: null, at: 0 };

async function ckan(action, params) {
  const url = `${CKAN}/${action}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`data.gov.il responded ${res.status}`);
  const json = await res.json();
  if (!json.success) throw new Error('data.gov.il returned success=false');
  return json.result;
}

// מוצא את המשאב העדכני ביותר (קובץ השנים האחרונות), כדי שלא נישבר כשנוסף משאב חדש בתחילת שנה
async function resolveResourceId() {
  if (resourceCache.id && Date.now() - resourceCache.at < RESOURCE_TTL_MS) return resourceCache.id;
  const pkg = await ckan('package_show', { id: PACKAGE_ID });
  const candidates = (pkg.resources || [])
    .filter((r) => r.datastore_active && /נתוני הגמל נט/.test(r.name || ''))
    .map((r) => {
      const years = (r.name.match(/\d{4}/g) || []).map(Number);
      const rank = /היום/.test(r.name) ? 9999 : Math.max(0, ...years);
      return { id: r.id, rank };
    })
    .sort((a, b) => b.rank - a.rank);
  if (!candidates.length) throw new Error('No gemelnet data resource found');
  resourceCache = { id: candidates[0].id, at: Date.now() };
  return resourceCache.id;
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

export async function getTrackPerformance(code) {
  const resourceId = await resolveResourceId();

  const own = await search(resourceId, {
    filters: JSON.stringify({ FUND_ID: Number(code) }),
    sort: 'REPORT_PERIOD desc',
    limit: '1',
  });
  if (!own.length) return null;
  const fund = own[0];

  const peerRows = await search(resourceId, {
    filters: JSON.stringify({
      REPORT_PERIOD: fund.REPORT_PERIOD,
      FUND_CLASSIFICATION: fund.FUND_CLASSIFICATION,
      SPECIALIZATION: fund.SPECIALIZATION,
    }),
    limit: '1000',
  });

  const peers = peerRows
    .map((r) => ({ id: String(r.FUND_ID), name: (r.FUND_NAME || '').trim(), ytd: parsePercent(r.YEAR_TO_DATE_YIELD) }))
    .filter((p) => p.ytd !== null);

  const ownYtd = parsePercent(fund.YEAR_TO_DATE_YIELD);
  const leader = peers.reduce((best, p) => (!best || p.ytd > best.ytd ? p : best), null);
  const rank = ownYtd !== null ? 1 + peers.filter((p) => p.ytd > ownYtd).length : null;
  const category = [fund.FUND_CLASSIFICATION, fund.SPECIALIZATION].filter(Boolean).join(' / ');

  return {
    trackCode: String(code),
    trackName: (fund.FUND_NAME || '').trim(),
    managingBody: fund.MANAGING_CORPORATION || '',
    classification: fund.FUND_CLASSIFICATION || '',
    category,
    ytdReturn: ownYtd,
    avgAnnual3y: parsePercent(fund.AVG_ANNUAL_YIELD_TRAILING_3YRS),
    managementFee: parsePercent(fund.AVG_ANNUAL_MANAGEMENT_FEE),
    rank,
    totalInCategory: peers.length,
    leaderName: leader ? leader.name : '',
    leaderReturn: leader ? leader.ytd : null,
    spreadFromLeader: ownYtd !== null && leader ? round2(ownYtd - leader.ytd) : null,
    reportPeriod: formatPeriod(fund.REPORT_PERIOD),
    source: 'data.gov.il',
  };
}

export default async function handler(req, res) {
  const code = String(req.query?.code ?? '').trim();
  if (!/^\d{1,7}$/.test(code)) {
    res.status(400).json({ error: 'invalid_code' });
    return;
  }
  try {
    const data = await getTrackPerformance(code);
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
