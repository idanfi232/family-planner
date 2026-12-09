import { collection, doc, getDoc, getDocs, setDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

// ללא תווים מבלבלים (0/O, 1/I/L)
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

export function generateInviteCode() {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function normalizeInviteCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// כל נתוני המשפחה נמצאים תחת families/{familyId}/{name}
export const familyCollection = (familyId, name) => collection(db, 'families', familyId, name);
export const familyDoc = (familyId, name, id) => doc(db, 'families', familyId, name, id);

export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? snap.data() : null;
}

function profileFor(user, familyId) {
  return {
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || '',
    familyId,
    updatedAt: serverTimestamp(),
  };
}

// פותח משפחה חדשה: מסמך משפחה, חברות כבעלים, קוד הזמנה ופרופיל - באותה כתיבה אטומית
export async function createFamily(user, familyName) {
  const familyId = `fam_${Date.now()}`;
  const inviteCode = generateInviteCode();
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    id: familyId,
    name: familyName.trim(),
    ownerUid: user.uid,
    inviteCode,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'families', familyId, 'memberships', user.uid), {
    uid: user.uid,
    role: 'owner',
    email: user.email || '',
    displayName: user.displayName || '',
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'invites', inviteCode), { familyId, createdBy: user.uid });
  batch.set(doc(db, 'users', user.uid), profileFor(user, familyId));
  await batch.commit();
  return { familyId, inviteCode };
}

// מצטרף למשפחה קיימת עם קוד הזמנה
export async function joinFamily(user, rawCode) {
  const code = normalizeInviteCode(rawCode);
  const invite = await getDoc(doc(db, 'invites', code));
  if (!invite.exists()) throw new Error('INVALID_CODE');
  const { familyId } = invite.data();
  await setDoc(doc(db, 'families', familyId, 'memberships', user.uid), {
    uid: user.uid,
    role: 'member',
    inviteCode: code,
    email: user.email || '',
    displayName: user.displayName || '',
    joinedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'users', user.uid), profileFor(user, familyId));
  return { familyId };
}

// עזיבת משפחה: מוחק את החברות ואת הפרופיל, כך שאפשר לפתוח משפחה חדשה או להצטרף לאחרת.
// בעל משפחה לא יכול לעזוב כל עוד יש בה חברים נוספים.
export async function leaveFamily(user, familyId) {
  const familySnap = await getDoc(doc(db, 'families', familyId));
  if (familySnap.exists() && familySnap.data().ownerUid === user.uid) {
    const members = await getDocs(collection(db, 'families', familyId, 'memberships'));
    if (members.size > 1) throw new Error('OWNER_HAS_MEMBERS');
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'families', familyId, 'memberships', user.uid));
  batch.delete(doc(db, 'users', user.uid));
  await batch.commit();
}
