import { initializeApp } from 'firebase/app';
import { initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import {
  initializeAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';
import { _getInstance } from '@firebase/auth/internal';

// באתר החי ההתחברות עוברת דרך הכתובת של האפליקציה עצמה (vercel.json מעביר את /__/auth ל-Firebase),
// אחרת דפדפנים שחוסמים אחסון צד-שלישי שוברים את ההתחברות בהפניית דף מלא.
const APP_HOST = 'family-planner-xi-sage.vercel.app';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: window.location.hostname === APP_HOST ? APP_HOST : import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);

// שומרים עותק מקומי של הנתונים במכשיר: בפתיחה הבאה האפליקציה מציגה אותם מיד ומתעדכנת ברקע מהשרת
let firestore;
try {
  firestore = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
} catch (err) {
  console.warn('Local Firestore cache unavailable, using memory cache:', err);
  firestore = getFirestore(app);
}
export const db = firestore;
// בלי popupRedirectResolver באתחול: במובייל Firebase טוען אחרת iframe של גוגל בכל פתיחה (בערך שנייה).
// ה-resolver מועבר רק בלחיצה על "התחבר" (signInWithPopup). ההתחברות השמורה נשארת כמו קודם.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});
export const popupResolver = browserPopupRedirectResolver;
// טוענים את ה-iframe כבר כשמסך ההתחברות מוצג: אם הוא נטען רק אחרי הלחיצה, הדפדפן עלול לחסום את החלון הקופץ.
// משתמש ב-API פנימי של Firebase (אין API ציבורי לזה), ולכן כישלון כאן לא מפיל כלום.
export function preloadSignInPopup() {
  try {
    _getInstance(popupResolver)._initialize(auth).catch(() => {});
  } catch (err) {
    console.warn('Sign-in preload failed:', err);
  }
}
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });