import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { generateInviteCode, normalizeInviteCode } from './families';

const PENDING_KEY = 'family-planner-pending-trip-code';

// קישור שיתוף נראה כך: https://האתר/?trip=CODE. הקוד נשמר במכשיר עד שהמשתמש מתחבר ומצטרף
export const buildShareUrl = (code) => `${window.location.origin}/?trip=${code}`;

export function readPendingTripCode() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = normalizeInviteCode(params.get('trip'));
    if (fromUrl) {
      localStorage.setItem(PENDING_KEY, fromUrl);
      params.delete('trip');
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
      return fromUrl;
    }
    return localStorage.getItem(PENDING_KEY) || '';
  } catch {
    return '';
  }
}

export function clearPendingTripCode() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    // אין גישה ל-localStorage: אין מה לנקות
  }
}

// כל הטיולים ששותפו עם המשתמש: מצביעים ב-users/{uid}/sharedTrips
export async function countSharedTrips(uid) {
  const snap = await getDocs(collection(db, 'users', uid, 'sharedTrips'));
  return snap.size;
}

// הצטרפות לטיול עם קוד מקישור שיתוף. אם הטיול שייך למשפחה של המשתמש עצמו אין מה להצטרף אליו
export async function joinTripByCode(user, rawCode, ownFamilyId) {
  const code = normalizeInviteCode(rawCode);
  const invite = await getDoc(doc(db, 'tripInvites', code));
  if (!invite.exists()) throw new Error('INVALID_CODE');
  const { familyId, tripId } = invite.data();
  if (ownFamilyId && ownFamilyId === familyId) return { own: true, familyId, tripId };

  const guestRef = doc(db, 'families', familyId, 'trips', tripId, 'guests', user.uid);
  const existing = await getDoc(guestRef);
  if (!existing.exists()) {
    await setDoc(guestRef, {
      uid: user.uid,
      code,
      familyId: '',
      email: user.email || '',
      displayName: user.displayName || '',
      joinedAt: serverTimestamp(),
    });
  }
  const trip = await getDoc(doc(db, 'families', familyId, 'trips', tripId));
  await setDoc(doc(db, 'users', user.uid, 'sharedTrips', tripId), {
    familyId,
    tripId,
    code,
    title: trip.exists() ? trip.data().title || '' : '',
    joinedAt: serverTimestamp(),
  });
  return { familyId, tripId, title: trip.exists() ? trip.data().title || '' : '' };
}

// עזיבת טיול משותף (או הסרת עצמך מרשימת האורחים)
export async function leaveSharedTrip(uid, familyId, tripId) {
  await deleteDoc(doc(db, 'families', familyId, 'trips', tripId, 'guests', uid));
  await deleteDoc(doc(db, 'users', uid, 'sharedTrips', tripId));
}

// בעלים: יוצר קישור שיתוף לטיול (קוד חדש + מסמך הזמנה)
export async function createShareLink(user, familyRef, tripId) {
  const code = generateInviteCode();
  const batch = writeBatch(db);
  batch.set(doc(db, 'tripInvites', code), { familyId: familyRef.id, tripId, createdBy: user.uid });
  batch.update(doc(familyRef, 'trips', tripId), { shareCode: code });
  await batch.commit();
  return code;
}

// בעלים: מבטל את הקישור. מי שכבר הצטרף נשאר עד שמסירים אותו
export async function revokeShareLink(familyRef, tripId, code) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'tripInvites', code));
  batch.update(doc(familyRef, 'trips', tripId), { shareCode: deleteField() });
  await batch.commit();
}

// בעלים: מוחק גם את הקישור כשהטיול נמחק
export async function deleteShareInvite(code) {
  if (code) await deleteDoc(doc(db, 'tripInvites', code));
}

