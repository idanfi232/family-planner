// מערכת שעות: עזרים לחישוב השבוע המוצג (מערכת קבועה + שינויים לתאריך מסוים)
import { formatLocalDateStr, parseLocalDateStr, timeToMinutes } from './dates';

// ימי לימוד אפשריים: ראשון (0) עד שישי (5)
export const SCHOOL_DAYS = [0, 1, 2, 3, 4, 5];
export const DAY_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳'];
export const DEFAULT_ACTIVE_DAYS = [0, 1, 2, 3, 4];

export const lessonKey = (dayIndex, slotId) => `${dayIndex}_${slotId}`;
export const overrideDocId = (memberId, dateStr) => `${memberId}_${dateStr}`;
export const newSlotId = () => `slot_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const addDays = (dateStr, days) => {
  const d = parseLocalDateStr(dateStr);
  d.setDate(d.getDate() + days);
  return formatLocalDateStr(d);
};

// 13/12
export const formatShortDate = (dateStr) => {
  const [, m, d] = dateStr.split('-');
  return `${Number(d)}/${Number(m)}`;
};

export const slotLabel = (slot) => (slot.label || '').trim() || slot.startTime || '';

export const formatSlotRange = (slot) =>
  slot.startTime && slot.endTime ? `${slot.startTime}-${slot.endTime}` : slot.startTime || '';

// שורה חדשה ברשימת השעות: מתחילה כשהקודמת נגמרת (ואם אין, ב-08:00), באורך 45 דקות
export const createNextSlot = (slots) => {
  const last = slots[slots.length - 1];
  const startMin = timeToMinutes(last?.endTime) ?? timeToMinutes(last?.startTime) ?? 8 * 60;
  const fmt = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  return { id: newSlotId(), startTime: fmt(startMin), endTime: fmt(startMin + 45), label: '' };
};

export const createEmptyTimetable = (memberId) => ({
  memberId,
  activeDays: [...DEFAULT_ACTIVE_DAYS],
  timeSlots: [{ id: newSlotId(), startTime: '08:00', endTime: '08:45', label: '' }],
  lessons: {},
});

// איחוד המערכת הקבועה עם השינוי לתאריך (אם יש) ליום אחד.
// כל תא: subject/teacher/notes אחרי האיחוד, ו-status: normal | modified | cancelled
export function resolveDay(timetable, override, dayIndex, dateStr) {
  if (override?.isDayOff === true) {
    return { dayIndex, dateStr, isDayOff: true, dayOffReason: override.dayOffReason || '', cells: [], notes: [] };
  }
  const cells = (timetable?.timeSlots || []).map((slot) => {
    const base = timetable.lessons?.[lessonKey(dayIndex, slot.id)] || {};
    const ov = override?.slotOverrides?.[slot.id] || null;
    const pick = (field) => (ov && ov[field] !== undefined ? ov[field] : base[field] || '');
    return {
      slot,
      status: ov?.status === 'cancelled' ? 'cancelled' : ov ? 'modified' : 'normal',
      subject: ov?.status === 'cancelled' ? base.subject || '' : pick('subject'),
      teacher: ov?.status === 'cancelled' ? base.teacher || '' : pick('teacher'),
      notes: ov?.status === 'cancelled' ? base.notes || '' : pick('notes'),
      base,
    };
  });
  const notes = cells
    .filter((c) => c.status !== 'cancelled' && (c.notes || '').trim())
    .map((c) => (c.subject ? `${c.subject}: ${c.notes.trim()}` : c.notes.trim()));
  return { dayIndex, dateStr, isDayOff: false, dayOffReason: '', cells, notes };
}
