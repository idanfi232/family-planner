// עזרי תאריכים לפי שעון מקומי (ולא UTC) עבור מחרוזות בפורמט YYYY-MM-DD

export const formatLocalDateStr = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const parseLocalDateStr = (dateStr) => {
  if (!dateStr) return new Date();
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const getTodayStr = () => formatLocalDateStr(new Date());

// שעה בפורמט HH:MM לדקות מתחילת היום; null אם אין שעה או שהיא לא תקינה
export const timeToMinutes = (timeStr) => {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

// יום ראשון של השבוע שבו נמצא התאריך (מחרוזת או אובייקט Date)
export const getSundayOfWeek = (date) => {
  const d = typeof date === 'string' ? parseLocalDateStr(date) : new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return formatLocalDateStr(d);
};
