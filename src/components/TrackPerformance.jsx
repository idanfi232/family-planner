import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trophy, TrendingUp } from 'lucide-react';

// מטמון בזיכרון לפי קוד מסלול: מעבר בין כרטיסים ולשוניות לא פונה שוב לשרת
const cache = new Map();
const inflight = new Map();

function fetchPerformance(code, type, force) {
  const key = `${type}:${code}`;
  if (!force && cache.has(key)) return Promise.resolve(cache.get(key));
  if (inflight.has(key)) return inflight.get(key);
  const request = fetch(`/api/track-performance?code=${encodeURIComponent(code)}&type=${type}&v=3`)
    .then(async (res) => {
      if (res.status === 404) throw new Error('not_found');
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      cache.set(key, data);
      return data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
}

const formatPct = (value, withSign = false) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = withSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
};

const returnColor = (value) =>
  value === null || value === undefined ? 'text-slate-900' : value >= 0 ? 'text-emerald-700' : 'text-rose-700';

// טוען (עם מטמון) את ביצועי המסלול: קרן פנסיה מפנסיה-נט, גמל והשתלמות מגמל-נט
function useTrackPerformance(code, pensionType) {
  const type = pensionType === 'pension' ? 'pension' : 'gemel';
  const [state, setState] = useState({ status: 'loading', data: null });

  const run = useCallback(
    (force) =>
      fetchPerformance(code, type, force)
        .then((data) => setState({ status: 'ready', data }))
        .catch((err) => setState({ status: err.message === 'not_found' ? 'not_found' : 'error', data: null })),
    [code, type]
  );

  useEffect(() => {
    run(false);
  }, [run]);

  const refresh = () => {
    setState((prev) => ({ ...prev, status: 'loading' }));
    run(true);
  };

  return { state, refresh };
}

// תשואה משוקללת לקופה שמפוצלת בין כמה מסלולים: סכום (אחוז × תשואת המסלול) לכל תקופה,
// כשהאחוזים מנורמלים לסכום שלהם. תקופה שחסר בה נתון באחד המסלולים לא מחושבת.
function useBlendedReturn(tracks, pensionType) {
  const type = pensionType === 'pension' ? 'pension' : 'gemel';
  const codesKey = tracks.map((t) => t.code).join(',');
  const [state, setState] = useState({ status: 'loading', periods: [] });

  useEffect(() => {
    let cancelled = false;
    Promise.all(tracks.map((t) => fetchPerformance(t.code, type, false)))
      .then((results) => {
        if (cancelled) return;
        const total = tracks.reduce((sum, t) => sum + Number(t.percent), 0);
        const periods = (results[0].periods || []).map((base) => {
          const values = results.map((r) => (r.periods || []).find((p) => p.id === base.id)?.value);
          const value = values.some((v) => v === null || v === undefined || !Number.isFinite(v))
            ? null
            : values.reduce((sum, v, i) => sum + (v * Number(tracks[i].percent)) / total, 0);
          return { id: base.id, label: base.label, value };
        });
        setState({ status: 'ready', periods });
      })
      .catch(() => !cancelled && setState({ status: 'error', periods: [] }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codesKey, type, tracks.map((t) => t.percent).join(',')]);

  return state;
}

// רק קופה עם 2+ מסלולים שלכולם יש מספר ואחוז חיובי
export const canBlend = (tracks) =>
  tracks.length > 1 && tracks.every((t) => t.code && Number(t.percent) > 0);

export function BlendedReturn({ tracks, pensionType, compact = false }) {
  const { status, periods } = useBlendedReturn(tracks, pensionType);
  if (status === 'error') return null;

  if (compact) {
    const ytd = periods.find((p) => p.id === 'ytd') || periods[0];
    return (
      <span className="flex flex-wrap items-center gap-x-2 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] text-slate-500">
        <span className="w-full font-bold text-emerald-800">תשואה משוקללת לקופה</span>
        {status === 'loading' ? (
          <span className="text-slate-400">טוען...</span>
        ) : (
          <>
            <span>{ytd?.label}</span>
            <span className={`font-extrabold ${returnColor(ytd?.value)}`} dir="ltr">
              {formatPct(ytd?.value, true)}
            </span>
          </>
        )}
      </span>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
      <div className="text-[11px] font-bold text-emerald-800">תשואה משוקללת לכל הקופה</div>
      {status === 'loading' ? (
        <div className="text-[11px] text-slate-500">מחשב...</div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          {periods.map((p) => (
            <div key={p.id} className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">{p.label}</div>
              <div className={`text-sm font-extrabold ${returnColor(p.value)}`} dir="ltr">
                {formatPct(p.value, true)}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="text-[10px] text-slate-400">
        חישוב משוקלל לפי האחוזים שהוזנו, בהנחה שהחלוקה בין המסלולים קבועה לאורך התקופה. הערכה, לא תשואה רשמית של הקופה.
      </div>
    </div>
  );
}

// שורה קומפקטית לרשימה: תשואה מתחילת שנה, מקום והפרש ממקום 1 (12 חודשים מוצגים רק בכרטיס)
export function TrackPerformanceLine({ code, percent, pensionType, className = '' }) {
  const { state } = useTrackPerformance(code, pensionType);
  const { status, data } = state;

  let content;
  if (status === 'ready' && data) {
    content = (
      <>
        {percent !== '' && percent != null && (
          <span className="w-full font-bold text-violet-700">
            {percent}% · {data.trackName}
          </span>
        )}
        <span>מתחילת שנה</span>
        <span className={`font-extrabold ${returnColor(data.ytdReturn)}`} dir="ltr">
          {formatPct(data.ytdReturn, true)}
        </span>
        {data.rank && (
          <span className="font-semibold text-slate-700">
            מקום {data.rank} מתוך {data.totalInCategory}
          </span>
        )}
        {data.rank === 1 ? (
          <span className="inline-flex items-center gap-0.5 font-bold text-emerald-700">
            <Trophy className="h-3 w-3" /> מקום 1
          </span>
        ) : (
          data.spreadFromLeader !== null && (
            <span dir="ltr" className={returnColor(data.spreadFromLeader)}>
              {formatPct(data.spreadFromLeader, true)} מהראשון
            </span>
          )
        )}
      </>
    );
  } else if (status === 'loading') {
    content = <span className="text-slate-400">טוען ביצועי מסלול...</span>;
  } else if (status === 'not_found') {
    content = <span className="text-slate-400">מסלול {code} לא נמצא בגמל-נט</span>;
  } else {
    content = <span className="text-slate-400">ביצועי מסלול לא זמינים כרגע</span>;
  }

  return (
    <span className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-violet-50/70 px-2 py-1 text-[11px] text-slate-500 ${className}`}>
      {content}
    </span>
  );
}

// טבלת דירוג כמו בגמל-נט: המסלולים מהראשון עד המסלול שלך (מודגש); מה שמתחתיו לא מוצג.
// לחיצה על כותרת עמודה ממיינת לפי התקופה הזו
const BOARD_COLUMNS = [
  { key: 'ytd', label: 'מתחילת שנה' },
  { key: 'y1', label: 'שנה' },
  { key: 'y3', label: '3 שנים' },
  { key: 'y5', label: '5 שנים' },
];
const GRID = 'grid grid-cols-[minmax(0,1fr)_repeat(4,3.4rem)] items-center gap-x-1';

function RankingTable({ board }) {
  const [sortKey, setSortKey] = useState('ytd');
  const [expanded, setExpanded] = useState(false);
  const own = board.find((r) => r.own);
  if (!own) return null;

  const key = own[sortKey] === null ? 'ytd' : sortKey;
  const above = board
    .filter((r) => !r.own && r[key] !== null && own[key] !== null && r[key] > own[key])
    .sort((a, b) => b[key] - a[key]);
  const rows = [...above, own].map((r, i) => ({ ...r, rank: i + 1 }));
  const collapsible = !expanded && rows.length > 9;
  const visible = collapsible ? [...rows.slice(0, 5), { gap: rows.length - 7 }, ...rows.slice(-2)] : rows;

  const cell = (value, bold) => (
    <span className={`text-center ${bold ? 'font-extrabold' : 'font-semibold'} ${returnColor(value)}`} dir="ltr">
      {value === null || value === undefined ? '—' : `${value.toFixed(2)}%`}
    </span>
  );

  return (
    <div className="overflow-hidden rounded-lg bg-white">
      <div className={`${GRID} border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-[10px] font-bold text-slate-600`}>
        <span>שם</span>
        {BOARD_COLUMNS.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={own[c.key] === null}
            onClick={() => {
              setSortKey(c.key);
              setExpanded(false);
            }}
            className={`rounded px-0.5 py-0.5 text-center disabled:opacity-40 ${
              c.key === key ? 'bg-violet-100 text-violet-800' : ''
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <ol>
        {visible.map((row, i) =>
          row.gap ? (
            <li key={`gap-${i}`}>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="w-full px-2 py-1.5 text-center text-[11px] font-semibold text-violet-700 hover:bg-violet-50"
              >
                ⋯ עוד {row.gap} מסלולים (הצג הכל)
              </button>
            </li>
          ) : (
            <li
              key={row.rank}
              className={`${GRID} px-2 ${
                row.own
                  ? 'my-0.5 border-y-2 border-violet-400 bg-violet-100 py-2.5 text-[13px] text-violet-950'
                  : 'border-b border-slate-100 py-1.5 text-[11px] text-slate-700'
              }`}
            >
              <span className={`min-w-0 break-words ${row.own ? 'font-extrabold' : ''}`}>
                <span className="text-slate-400">{row.rank}. </span>
                {row.name}
                {row.own && <span className="mt-0.5 block text-[10px] font-bold text-violet-700">המסלול שלך</span>}
              </span>
              {BOARD_COLUMNS.map((c) => (
                <React.Fragment key={c.key}>{cell(row[c.key], row.own)}</React.Fragment>
              ))}
            </li>
          )
        )}
      </ol>
    </div>
  );
}

export default function TrackPerformance({ code, percent, pensionType }) {
  const { state, refresh } = useTrackPerformance(code, pensionType);

  const { status, data } = state;

  return (
    <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-800">
          <TrendingUp className="h-3.5 w-3.5" />
          ביצועי המסלול בקטגוריה
          {percent !== '' && percent != null && <span className="text-violet-600">({percent}% מהקופה)</span>}
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={status === 'loading'}
          aria-label="רענן"
          title="רענן"
          className="rounded-lg p-1 text-violet-600 hover:bg-violet-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {status === 'loading' && !data && <div className="text-[11px] text-slate-500">טוען נתונים מרשות שוק ההון...</div>}
      {status === 'not_found' && (
        <div className="text-[11px] font-semibold text-slate-600">
          לא נמצא מסלול עם המספר {code} בגמל-נט. בדוק את המספר בדוח השנתי.
        </div>
      )}
      {status === 'error' && (
        <div className="text-[11px] font-semibold text-rose-700">לא ניתן לטעון כרגע את הנתונים. נסה שוב בעוד רגע.</div>
      )}

      {status === 'ready' && data && (
        <div className="space-y-2">
          <div>
            <div className="text-sm font-bold text-slate-900">{data.trackName}</div>
            <div className="text-[11px] text-slate-500">
              {data.managingBody}
              {data.category ? ` · ${data.category}` : ''}
            </div>
          </div>

          <RankingTable key={data.trackCode} board={data.board || []} />

          {data.productType === 'pension' && (
            <div className="text-[10px] text-slate-400">
              קרנות פנסיה מושוות לפי סוג המסלול, שנקבע משם המסלול (למשל מניות, אג"ח, לבני 50-60). הקביעה אינה רשמית.
            </div>
          )}

          <div className="text-[11px] text-slate-500">
            ממוצע שנתי: 3 שנים <span dir="ltr">{formatPct(data.avgAnnual3y, true)}</span> · 5 שנים{' '}
            <span dir="ltr">{formatPct(data.avgAnnual5y, true)}</span>
          </div>
          <div className="text-[10px] text-slate-400">נכון ל: {data.reportPeriod} · מקור: רשות שוק ההון (גמל-נט)</div>
        </div>
      )}
    </div>
  );
}
