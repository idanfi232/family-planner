import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trophy, TrendingUp } from 'lucide-react';

// מטמון בזיכרון לפי קוד מסלול: מעבר בין כרטיסים ולשוניות לא פונה שוב לשרת
const cache = new Map();
const inflight = new Map();

function fetchPerformance(code, type, force) {
  const key = `${type}:${code}`;
  if (!force && cache.has(key)) return Promise.resolve(cache.get(key));
  if (inflight.has(key)) return inflight.get(key);
  const request = fetch(`/api/track-performance?code=${encodeURIComponent(code)}&type=${type}`)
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

// שורה קומפקטית לרשימה: תשואה מתחילת שנה, מקום והפרש ממקום 1 (12 חודשים מוצגים רק בכרטיס)
export function TrackPerformanceLine({ code, percent, pensionType, className = '' }) {
  const { state } = useTrackPerformance(code, pensionType);
  const { status, data } = state;

  let content;
  if (status === 'ready' && data) {
    content = (
      <>
        {percent !== '' && percent != null && (
          <span className="font-bold text-violet-700">
            {percent}% · {data.trackName}
          </span>
        )}
        <span className={`font-extrabold ${returnColor(data.ytdReturn)}`} dir="ltr">
          {formatPct(data.ytdReturn, true)}
        </span>
        <span>מתחילת שנה</span>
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

          {(data.periods || []).map((p) => (
            <div key={p.id} className="space-y-1">
              <div className="text-[11px] font-bold text-slate-600">{p.label}</div>
              <div className="grid grid-cols-3 gap-1.5">
                <div className="rounded-lg bg-white p-2">
                  <div className="text-[10px] font-semibold text-slate-500">תשואה</div>
                  <div className={`text-sm font-extrabold ${returnColor(p.value)}`} dir="ltr">
                    {formatPct(p.value, true)}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <div className="text-[10px] font-semibold text-slate-500">מיקום</div>
                  <div className="text-sm font-extrabold text-slate-900">
                    {p.rank ? `${p.rank} מתוך ${p.total}` : '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <div className="text-[10px] font-semibold text-slate-500">הפרש ממקום 1</div>
                  {p.rank === 1 ? (
                    <div className="inline-flex items-center gap-1 text-sm font-extrabold text-emerald-700">
                      <Trophy className="h-3.5 w-3.5" /> מקום 1
                    </div>
                  ) : (
                    <div className={`text-sm font-extrabold ${returnColor(p.spread)}`} dir="ltr">
                      {formatPct(p.spread, true)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}

          {data.productType === 'pension' && (
            <div className="text-[10px] text-slate-400">
              קרנות פנסיה מושוות לפי סוג המסלול, שנקבע משם המסלול (למשל מניות, אג"ח, לבני 50-60). הקביעה אינה רשמית.
            </div>
          )}

          <div className="text-[11px] text-slate-500">
            ממוצע שנתי: 3 שנים <span dir="ltr">{formatPct(data.avgAnnual3y, true)}</span> · 5 שנים{' '}
            <span dir="ltr">{formatPct(data.avgAnnual5y, true)}</span>
          </div>
          {data.rank12m !== 1 && data.leaderName12m && (
            <div className="text-[11px] text-slate-500">
              מקום 1 ב-12 חודשים: {data.leaderName12m} ({formatPct(data.leaderReturn12m, true)})
            </div>
          )}
          <div className="text-[10px] text-slate-400">נכון ל: {data.reportPeriod} · מקור: רשות שוק ההון (גמל-נט)</div>
        </div>
      )}
    </div>
  );
}
