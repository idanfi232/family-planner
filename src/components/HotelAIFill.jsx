import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { fetchHotelDetails } from '../utils/tripBuilder';
import { siteSearchUrl } from '../utils/tripPlanner';
import { BOARD_TYPES, ROOM_TYPES, HOTEL_FACILITIES, ROOM_FACILITIES } from '../utils/trips';

const LABELS = { address: 'כתובת', roomType: 'סוג חדר', boardType: 'סוג לינה', siteLink: 'קישור לאתר המלון' };
const TIMES = { checkInTime: 'צ׳ק-אין', checkOutTime: 'צ׳ק-אאוט' };
const LISTS = { facilities: 'מתקנים במלון', roomFacilities: 'מתקנים בחדר' };

// שעות הצ׳ק-אין והאאוט מתעדכנות; שאר השדות מתמלאים רק אם הם ריקים, ומתקנים רק מתווספים
const merge = (hotel, info) => {
  const patch = {};
  const filled = [];
  Object.entries(TIMES).forEach(([key, label]) => {
    if (info[key] && info[key] !== hotel[key]) {
      patch[key] = info[key];
      filled.push(`${label} ${info[key]}${hotel[key] ? ` (במקום ${hotel[key]})` : ''}`);
    }
  });
  Object.entries(LABELS).forEach(([key, label]) => {
    if (info[key] && !hotel[key]) {
      patch[key] = info[key];
      filled.push(label);
    }
  });
  Object.entries(LISTS).forEach(([key, label]) => {
    const have = hotel[key] || [];
    const extra = (info[key] || []).filter((x) => !have.includes(x));
    if (extra.length) {
      patch[key] = [...have, ...extra];
      filled.push(label);
    }
  });
  return { patch, filled };
};

export default function HotelAIFill({ familyId, hotel, onFill }) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [searchLink, setSearchLink] = useState('');
  const abortRef = useRef(null);
  const hotelRef = useRef(hotel);
  useEffect(() => { hotelRef.current = hotel; }, [hotel]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const asked = `${hotel.name}|${hotel.destination}|${hotel.roomName || ''}`;
    setLoading(true);
    setMessage('');
    setSearchLink('');
    try {
      const info = await fetchHotelDetails({
        familyId,
        name: hotel.name.trim(),
        city: hotel.destination,
        roomName: hotel.roomName || '',
        options: { boardTypes: BOARD_TYPES, roomTypes: ROOM_TYPES, facilities: HOTEL_FACILITIES, roomFacilities: ROOM_FACILITIES },
        signal: ctrl.signal,
      });
      const now = hotelRef.current;
      // השם או החדר השתנו בינתיים: התשובה כבר לא רלוונטית
      if (`${now.name}|${now.destination}|${now.roomName || ''}` !== asked) return;
      if (!info?.known) {
        setMessage('ה-AI לא מכיר את המלון הזה. אפשר לדייק את השם והעיר, או למלא ידנית.');
        return;
      }
      const { patch, filled } = merge(now, { ...info, siteLink: info.website });
      if (!info.website && !now.siteLink) setSearchLink(siteSearchUrl(now.name, now.destination));
      if (filled.length) onFill((prev) => ({ ...prev, ...patch }));
      const source = info.timesFromSite ? 'השעות נקראו מאתר המלון.' : info.checkInTime || info.checkOutTime ? 'השעות הן הערכה של AI, לא מאתר המלון.' : 'לא נמצאו שעות צ׳ק-אין ואאוט.';
      setMessage(`${filled.length ? `עודכנו: ${filled.join(', ')}.` : 'לא נמצאו פרטים חדשים למילוי.'} ${source} כדאי לבדוק מול ההזמנה.`);
    } catch (err) {
      if (err?.name !== 'AbortError') setMessage(err.message || 'לא הצלחנו למלא את הפרטים.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1">
      <button type="button" disabled={loading || !hotel.name.trim()} onClick={run} className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-50">
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} מלא פרטים עם AI
      </button>
      {message && <p role="status" className="text-xs font-semibold text-slate-600">{message}</p>}
      {searchLink && (
        <a href={searchLink} target="_blank" rel="noopener noreferrer" className="block text-xs font-bold text-sky-700 hover:underline">
          לא נמצא אתר רשמי מאומת. חיפוש בגוגל
        </a>
      )}
    </div>
  );
}
