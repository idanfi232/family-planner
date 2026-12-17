// עזרים לשדות הטיול: קישורי ניווט ואנשי קשר (שם וטלפונים)

export const mapsSearchUrl = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
export const wazeUrl = (place) => `https://waze.com/ul?q=${encodeURIComponent(place)}&navigate=yes`;

export const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

export const createEmptyContact = () => ({ id: `contact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: '', phones: [''] });

// ניקוי לפני שמירה: בלי אנשי קשר ריקים ובלי טלפונים ריקים (Firestore לא מקבל undefined)
export const cleanContacts = (list) =>
  (Array.isArray(list) ? list : [])
    .map((c) => ({ id: c.id, name: (c.name || '').trim(), phones: (c.phones || []).map((p) => String(p).trim()).filter(Boolean) }))
    .filter((c) => c.name || c.phones.length > 0);
