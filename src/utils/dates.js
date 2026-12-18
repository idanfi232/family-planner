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

// גיל בשנים שלמות בתאריך נתון (YYYY-MM-DD); null אם אין תאריך לידה תקין
export const ageOnDate = (birthDateStr, onDateStr) => {
  if (!birthDateStr) return null;
  const b = parseLocalDateStr(birthDateStr);
  const d = onDateStr ? parseLocalDateStr(onDateStr) : new Date();
  if (!b || !d || Number.isNaN(b.getTime()) || Number.isNaN(d.getTime())) return null;
  let age = d.getFullYear() - b.getFullYear();
  if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
};
