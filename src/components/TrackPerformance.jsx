import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trophy, TrendingUp } from 'lucide-react';

// מטמון בזיכרון לפי קוד מסלול: מעבר בין כרטיסים ולשוניות לא פונה שוב לשרת
const cache = new Map();
const inflight = new Map();

function fetchPerformance(code, force) {
  if (!force && cache.has(code)) return Promise.resolve(cache.get(code));
  if (inflight.has(code)) return inflight.get(code);
  const request = fetch(`/api/track-performance?code=${encodeURIComponent(code)}`)
    .then(async (res) => {
      if (res.status === 404) throw new Error('not_found');
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      cache.set(code, data);
      return data;
    })
    .finally(() => inflight.delete(code));
  inflight.set(code, request);
  return request;
}

const formatPct = (value, withSign = false) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = withSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
};

const returnColor = (value) =>
  value === null || value === undefined ? 'text-slate-900' : value >= 0 ? 'text-emerald-700' : 'text-rose-700';

// טוען (עם מטמון) את ביצועי המסלול; קרנות פנסיה עדיין לא נתמכות
function useTrackPerformance(code, pensionType) {
  const supported = pensionType !== 'pension';
  const [state, setState] = useState({ status: 'loading', data: null });

  const run = useCallback(
    (force) =>
      fetchPerformance(code, force)
        .then((data) => setState({ status: 'ready', data }))
        .catch((err) => setState({ status: err.message === 'not_found' ? 'not_found' : 'error', data: null })),
    [code]
  );

  useEffect(() => {
    if (supported) run(false);
  }, [supported, run]);

  const refresh = () => {
    setState((prev) => ({ ...prev, status: 'loading' }));
    run(true);
  };

  return { supported, state, refresh };
}

// שורה קומפקטית לרשימה: תשואה, מקום והפרש ממקום 1
export function TrackPerformanceLine({ code, pensionType, className = '' }) {
  const { supported, state } = useTrackPerformance(code, pensionType);
  if (!supported) return null;
  const { status, data } = state;

  let content;
  if (status === 'ready' && data) {
    // 12 חודשים אחרונים הם הנתון הראשי (כמו באתרי השוואת גמל); אם אין 12 חודשי נתונים מציגים מתחילת שנה
    const has12m = data.return12m !== null && data.return12m !== undefined;
    const main = has12m
      ? { label: '12 חודשים', value: data.return12m, rank: data.rank12m, total: data.totalInCategory12m, spread: data.spreadFromLeader12m }
      : { label: 'מתחילת שנה', value: data.ytdReturn, rank: data.rank, total: data.totalInCategory, spread: data.spreadFromLeader };
    content = (
      <>
        <span className={`font-extrabold ${returnColor(main.value)}`} dir="ltr">
          {formatPct(main.value, true)}
        </span>
        <span>{main.label}</span>
        {main.rank && (
          <span className="font-semibold text-slate-700">
            מקום {main.rank} מתוך {main.total}
          </span>
        )}
        {main.rank === 1 ? (
          <span className="inline-flex items-center gap-0.5 font-bold text-emerald-700">
            <Trophy className="h-3 w-3" /> מקום 1
          </span>
        ) : (
          main.spread !== null && (
            <span dir="ltr" className={returnColor(main.spread)}>
              {formatPct(main.spread, true)} מהראשון
            </span>
          )
        )}
        {has12m && (
          <span className="text-slate-500">
            מתחילת שנה <span dir="ltr" className={returnColor(data.ytdReturn)}>{formatPct(data.ytdReturn, true)}</span>
          </span>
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

export default function TrackPerformance({ code, pensionType }) {
  const { supported, state, refresh } = useTrackPerformance(code, pensionType);

  if (!supported) {
    return (
      <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 text-[11px] text-slate-500">
        השוואת מסלולים זמינה כרגע לקופות גמל וקרנות השתלמות. קרנות פנסיה יתווספו בהמשך.
      </div>
    );
  }

  const { status, data } = state;

  return (
    <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-800">
          <TrendingUp className="h-3.5 w-3.5" />
          ביצועי המסלול בקטגוריה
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

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">תשואה ל-12 חודשים</div>
              <div className={`text-base font-extrabold ${returnColor(data.return12m)}`} dir="ltr">
                {formatPct(data.return12m, true)}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">מיקום (12 חודשים)</div>
              <div className="text-base font-extrabold text-slate-900">
                {data.rank12m ? `${data.rank12m} מתוך ${data.totalInCategory12m}` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">תשואה מתחילת שנה</div>
              <div className={`text-base font-extrabold ${returnColor(data.ytdReturn)}`} dir="ltr">
                {formatPct(data.ytdReturn, true)}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">מיקום (מתחילת שנה)</div>
              <div className="text-base font-extrabold text-slate-900">
                {data.rank ? `${data.rank} מתוך ${data.totalInCategory}` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">הפרש ממקום 1 (12 חודשים)</div>
              {data.rank12m === 1 ? (
                <div className="inline-flex items-center gap-1 text-sm font-extrabold text-emerald-700">
                  <Trophy className="h-3.5 w-3.5" /> מקום 1
                </div>
              ) : (
                <div className={`text-base font-extrabold ${returnColor(data.spreadFromLeader12m)}`} dir="ltr">
                  {formatPct(data.spreadFromLeader12m, true)}
                </div>
              )}
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">ממוצע שנתי ל-3 שנים</div>
              <div className={`text-base font-extrabold ${returnColor(data.avgAnnual3y)}`} dir="ltr">
                {formatPct(data.avgAnnual3y, true)}
              </div>
            </div>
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
