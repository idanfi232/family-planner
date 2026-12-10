import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trophy, TrendingUp } from 'lucide-react';

// מטמון בזיכרון לפי קוד מסלול: מעבר בין כרטיסים ולשוניות לא פונה שוב לשרת
const cache = new Map();
const inflight = new Map();

function fetchPerformance(code, type, force) {
  const key = `${type}:${code}`;
  if (!force && cache.has(key)) return Promise.resolve(cache.get(key));
  if (inflight.has(key)) return inflight.get(key);
  const request = fetch(`/api/track-performance?code=${encodeURIComponent(code)}&type=${type}&v=5`)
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
export function useTrackPerformance(code, pensionType) {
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
      <span className="col-span-3 flex items-center justify-center gap-1 text-xs" title="תשואה משוקללת מתחילת שנה">
        <span className="font-bold text-emerald-800">משוקלל</span>
        {status === 'loading' ? (
          <span className="text-slate-400">...</span>
        ) : (
          <span className={`font-extrabold ${returnColor(ytd?.value)}`} dir="ltr">
            {formatPct(ytd?.value, true)}
          </span>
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

// השם שמוצג למסלול: השם האוטומטי (לפי מספר המסלול), או השם של המשתמש עם שם החברה לפניו
export function trackDisplayName(track, data) {
  if (track.use_custom_name && track.name) return data?.company ? `${data.company} - ${track.name}` : track.name;
  return data?.trackName || track.name || '';
}

// עמודות קבועות לכל השורות (שם, אחראי, תשואה, מקום, הפרש) כדי שכולן יתחילו באותו מקום
const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_2.9rem_3.3rem_2.9rem_3.2rem] items-center gap-x-1';

const ownerCell = (owner) => (
  <span className="truncate text-xs font-extrabold text-slate-900" title="אחראי">
    {owner}
  </span>
);

const balanceCell = (balance) =>
  balance ? <span className="hidden shrink-0 text-xs font-extrabold text-slate-900 sm:inline">{balance}</span> : null;

// שורה אחת למסלול: שם, אחראי (רק במסלול בודד), תשואה מתחילת שנה, מקום והפרש ממקום 1
export function TrackLine({ track, pensionType, owner, fallbackName, balance, showWeight = false }) {
  const { state } = useTrackPerformance(track.code, pensionType);
  const { status, data } = state;
  const ready = status === 'ready' && data;
  const name = ready ? trackDisplayName(track, data) : track.name || fallbackName || '';

  let results;
  if (ready) {
    results = (
      <>
        <span className={`text-center text-xs font-extrabold ${returnColor(data.ytdReturn)}`} dir="ltr">
          {formatPct(data.ytdReturn, true)}
        </span>
        <span className="text-center text-xs font-semibold text-slate-700">{data.rank ? `מקום ${data.rank}` : ''}</span>
        {data.rank === 1 ? (
          <Trophy className="mx-auto h-3.5 w-3.5 text-emerald-700" />
        ) : (
          <span dir="ltr" className={`text-center text-xs font-bold ${returnColor(data.spreadFromLeader)}`}>
            {data.spreadFromLeader !== null ? formatPct(data.spreadFromLeader, true) : ''}
          </span>
        )}
      </>
    );
  } else {
    const message =
      status === 'loading' ? 'טוען...' : status === 'not_found' ? `מסלול ${track.code} לא נמצא` : 'אין נתונים';
    results = <span className="col-span-3 truncate text-center text-[11px] text-slate-400">{message}</span>;
  }

  return (
    <div className={ROW_GRID}>
      <span className="flex min-w-0 items-baseline gap-1">
        <span className="truncate text-sm font-bold text-slate-900" title={name}>
          {name}
        </span>
        {showWeight && track.percent !== '' && track.percent != null && (
          <span className="shrink-0 text-xs font-bold text-violet-700">{track.percent}%</span>
        )}
        {balanceCell(balance)}
      </span>
      {owner !== undefined ? ownerCell(owner) : <span />}
      {results}
    </div>
  );
}

// תוכן השורה של קופה ברשימה: מסלול אחד = שורה אחת; כמה מסלולים = טבלה בתוך טבלה עם כותרת הקופה.
// המסגרת של הטבלה הפנימית יוצאת החוצה (שוליים שליליים) כדי שלא תצמצם את המקום לתוכן
export function FundRow({ title, owner, balance, tracks, pensionType }) {
  const coded = tracks.filter((t) => t.code);

  if (coded.length === 0) {
    return (
      <div className={ROW_GRID}>
        <span className="flex min-w-0 items-baseline gap-1">
          <span className="truncate text-sm font-bold text-slate-900">{title}</span>
          {balanceCell(balance)}
        </span>
        {ownerCell(owner)}
      </div>
    );
  }

  if (coded.length === 1) {
    return (
      <TrackLine track={coded[0]} pensionType={pensionType} owner={owner} fallbackName={title} balance={balance} />
    );
  }

  return (
    <div className="-mx-1.5 -my-0.5 space-y-1 rounded-lg border border-slate-300 bg-slate-50/50 px-1.5 py-1">
      <div className={`${ROW_GRID} border-b border-slate-200 pb-1`}>
        <span className="flex min-w-0 items-baseline gap-1">
          <span className="truncate text-sm font-extrabold text-slate-900">{title}</span>
          {balanceCell(balance)}
        </span>
        {ownerCell(owner)}
        {canBlend(coded) ? (
          <BlendedReturn
            key={coded.map((t) => `${t.code}:${t.percent}`).join('|')}
            tracks={coded}
            pensionType={pensionType}
            compact
          />
        ) : (
          <span className="col-span-3" />
        )}
      </div>
      {coded.map((t) => (
        <TrackLine key={t.code} track={t} pensionType={pensionType} showWeight />
      ))}
    </div>
  );
}

// שם המסלול לפי מספר המסלול (לקריאה בלבד), בטופס העריכה
export function AutoTrackName({ code, pensionType }) {
  const type = pensionType === 'pension' ? 'pension' : 'gemel';
  const [state, setState] = useState({ code: '', status: 'idle', name: '' });

  useEffect(() => {
    if (!code || code.length < 2) return undefined;
    const timer = setTimeout(() => {
      fetchPerformance(code, type, false)
        .then((d) => setState({ code, status: 'ready', name: d.trackName }))
        .catch((err) => setState({ code, status: err.message === 'not_found' ? 'not_found' : 'error', name: '' }));
    }, 500);
    return () => clearTimeout(timer);
  }, [code, type]);

  const current = state.code === code ? state : { status: code && code.length >= 2 ? 'loading' : 'idle', name: '' };
  const text =
    current.status === 'ready'
      ? current.name
      : current.status === 'not_found'
        ? 'המסלול לא נמצא בגמל-נט'
        : current.status === 'error'
          ? 'לא ניתן לטעון כרגע'
          : current.status === 'loading'
            ? 'טוען...'
            : 'יופיע אוטומטית לפי מספר המסלול';
  return (
    <input
      type="text"
      readOnly
      tabIndex={-1}
      aria-label="שם המסלול (אוטומטי)"
      value={text}
      className="w-full cursor-default rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-600 focus:outline-none"
    />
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
const GRID = 'grid grid-cols-[minmax(0,1fr)_repeat(4,2.9rem)] items-center gap-x-0.5';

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
      <div className={`${GRID} border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-[9px] font-bold text-slate-600`}>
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
            className={`truncate rounded py-0.5 text-center disabled:opacity-40 ${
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
                  ? 'my-0.5 border-y-2 border-violet-400 bg-violet-100 py-2 text-[12px] text-violet-950'
                  : 'border-b border-slate-100 py-1.5 text-[10px] text-slate-700'
              }`}
            >
              <span className={`min-w-0 truncate ${row.own ? 'font-extrabold' : ''}`} title={row.name}>
                <span className={row.own ? 'text-violet-600' : 'text-slate-400'}>{row.rank}. </span>
                {row.name}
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

export default function TrackPerformance({ code, percent, pensionType, track, onDisplayChange }) {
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
            {track && onDisplayChange && (
              <div className="mt-1.5 space-y-1">
                <div className="text-[10px] font-semibold text-slate-500">השם שמוצג ברשימה</div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => onDisplayChange(false)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      !track.use_custom_name ? 'bg-violet-600 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    שם אוטומטי
                  </button>
                  <button
                    type="button"
                    disabled={!track.name}
                    onClick={() => onDisplayChange(true)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-40 ${
                      track.use_custom_name ? 'bg-violet-600 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    {track.name ? `${data.company ? data.company + ' - ' : ''}${track.name}` : 'השם שלי (לא הוזן)'}
                  </button>
                </div>
              </div>
            )}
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
