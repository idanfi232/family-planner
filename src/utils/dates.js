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

// יום ראשון של השבוע שבו נמצא התאריך (מחרוזת או אובייקט Date)
export const getSundayOfWeek = (date) => {
  const d = typeof date === 'string' ? parseLocalDateStr(date) : new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return formatLocalDateStr(d);
};
