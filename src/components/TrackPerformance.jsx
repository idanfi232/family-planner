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

export default function TrackPerformance({ code, pensionType }) {
  const supported = pensionType !== 'pension'; // קרנות פנסיה מגיעות בשלב הבא (מאגר אחר)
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
              <div className="text-[10px] font-semibold text-slate-500">תשואה מתחילת שנה</div>
              <div className={`text-base font-extrabold ${returnColor(data.ytdReturn)}`} dir="ltr">
                {formatPct(data.ytdReturn, true)}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">מיקום בקטגוריה</div>
              <div className="text-base font-extrabold text-slate-900">
                {data.rank ? `${data.rank} מתוך ${data.totalInCategory}` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[10px] font-semibold text-slate-500">הפרש ממקום 1</div>
              {data.rank === 1 ? (
                <div className="inline-flex items-center gap-1 text-sm font-extrabold text-emerald-700">
                  <Trophy className="h-3.5 w-3.5" /> מקום 1
                </div>
              ) : (
                <div className={`text-base font-extrabold ${returnColor(data.spreadFromLeader)}`} dir="ltr">
                  {formatPct(data.spreadFromLeader, true)}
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

          {data.rank !== 1 && data.leaderName && (
            <div className="text-[11px] text-slate-500">
              מקום 1: {data.leaderName} ({formatPct(data.leaderReturn, true)})
            </div>
          )}
          <div className="text-[10px] text-slate-400">נכון ל: {data.reportPeriod} · מקור: רשות שוק ההון (גמל-נט)</div>
        </div>
      )}
    </div>
  );
}
