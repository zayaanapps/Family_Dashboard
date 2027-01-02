import {getApp, getApps, initializeApp} from 'firebase/app';
import {getAuth} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {familyFirebaseConfig} from '../config/firebase';
import {
  getActiveUserEmail,
  readUserScopedItem,
  writeUserScopedItem,
} from '../utils/userStorage';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export interface UserProfileDetails {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  dateOfBirth: string;
  bloodGroup: string;
  emergencyContact: string;
  occupation: string;
  notes: string;
  updatedAtIso: string | null;
}

export const EMPTY_PROFILE_DETAILS: UserProfileDetails = {
  fullName: '',
  email: '',
  phone: '',
  address: '',
  dateOfBirth: '',
  bloodGroup: '',
  emergencyContact: '',
  occupation: '',
  notes: '',
  updatedAtIso: null,
};

export const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

const LOCAL_PROFILE_STORAGE_KEY = 'family_user_profile_details_v1';
const COLLECTION_NAME = 'userProfiles';

const app = getApps().length > 0 ? getApp() : initializeApp(familyFirebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export function getFirebaseDb() {
  return db;
}

export function getFirebaseAuth() {
  return auth;
}

let connectionChecked = false;
export async function validateFirestoreConnection(): Promise<void> {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firebase Firestore client appears offline — check Firebase configuration.');
    }
  }
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function extractFriendlyFirestoreError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    const msg = parsed.error || raw;
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      return 'Saved on device. Sign in with Google or allow Firestore "userProfiles" access in Firebase rules to sync online.';
    }
    if (msg.toLowerCase().includes('offline')) {
      return 'Saved on device. Offline right now — tap Save again when online to sync to Firebase.';
    }
    return `Saved on device. Firebase sync note: ${msg}`;
  } catch {
    if (raw.toLowerCase().includes('permission')) {
      return 'Saved on device. Sign in with Google or allow Firestore "userProfiles" access in Firebase rules to sync online.';
    }
    return raw || 'Unable to sync profile to Firebase.';
  }
}

export function normalizeEmailDocId(email: string): string {
  return `email_${email.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_')}`;
}

export function resolveProfileDocId(signedInEmail?: string | null, formEmail?: string): string {
  if (auth.currentUser?.uid) {
    return auth.currentUser.uid;
  }
  const email = (signedInEmail || formEmail || getActiveUserEmail() || '').trim();
  if (email) {
    return normalizeEmailDocId(email);
  }
  return 'family_primary_profile';
}

export function sanitizeProfile(input: Partial<UserProfileDetails>): UserProfileDetails {
  const clip = (val: unknown, max: number): string =>
    typeof val === 'string' ? val.trim().slice(0, max) : '';

  return {
    fullName: clip(input.fullName, 120),
    email: clip(input.email, 160),
    phone: clip(input.phone, 40),
    address: clip(input.address, 260),
    dateOfBirth: clip(input.dateOfBirth, 20),
    bloodGroup: clip(input.bloodGroup, 10),
    emergencyContact: clip(input.emergencyContact, 120),
    occupation: clip(input.occupation, 120),
    notes: clip(input.notes, 500),
    updatedAtIso: typeof input.updatedAtIso === 'string' ? input.updatedAtIso : null,
  };
}

export function loadLocalUserProfile(signedInEmail?: string | null): UserProfileDetails {
  try {
    const scopeEmail = signedInEmail !== undefined ? signedInEmail : getActiveUserEmail();
    const raw = readUserScopedItem(
      LOCAL_PROFILE_STORAGE_KEY,
      LOCAL_PROFILE_STORAGE_KEY,
      scopeEmail,
    );
    if (!raw) return EMPTY_PROFILE_DETAILS;
    const parsed = JSON.parse(raw) as Partial<UserProfileDetails>;
    return sanitizeProfile(parsed);
  } catch {
    return EMPTY_PROFILE_DETAILS;
  }
}

export function saveLocalUserProfile(
  profile: UserProfileDetails,
  signedInEmail?: string | null,
): void {
  try {
    const scopeEmail =
      signedInEmail !== undefined ? signedInEmail : profile.email || getActiveUserEmail();
    writeUserScopedItem(LOCAL_PROFILE_STORAGE_KEY, JSON.stringify(profile), scopeEmail);
  } catch {
    // Ignore storage quota errors.
  }
}

export async function fetchUserProfileFromFirebase(
  signedInEmail?: string | null,
): Promise<UserProfileDetails | null> {
  void validateFirestoreConnection();
  const docId = resolveProfileDocId(signedInEmail);
  const path = `${COLLECTION_NAME}/${docId}`;
  try {
    const snap = await getDoc(doc(db, COLLECTION_NAME, docId));
    if (snap.exists()) {
      const data = snap.data() as Partial<UserProfileDetails>;
      const normalized = sanitizeProfile(data);
      saveLocalUserProfile(normalized, signedInEmail);
      return normalized;
    }

    const email = (signedInEmail || getActiveUserEmail() || '').trim();
    const emailDocId = email ? normalizeEmailDocId(email) : '';
    if (emailDocId && emailDocId !== docId) {
      const fallbackSnap = await getDoc(doc(db, COLLECTION_NAME, emailDocId));
      if (fallbackSnap.exists()) {
        const data = fallbackSnap.data() as Partial<UserProfileDetails>;
        const normalized = sanitizeProfile(data);
        saveLocalUserProfile(normalized, signedInEmail);
        return normalized;
      }
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfileToFirebase(
  draft: UserProfileDetails,
  signedInEmail?: string | null,
): Promise<UserProfileDetails> {
  const nowIso = new Date().toISOString();
  const clean = sanitizeProfile({
    ...draft,
    updatedAtIso: nowIso,
  });
  saveLocalUserProfile(clean, signedInEmail);

  const docId = resolveProfileDocId(signedInEmail, clean.email);
  const path = `${COLLECTION_NAME}/${docId}`;
  const accountEmail = (signedInEmail || clean.email || '').trim().toLowerCase() || null;
  try {
    await setDoc(
      doc(db, COLLECTION_NAME, docId),
      {
        ...clean,
        ownerUid: auth.currentUser?.uid || null,
        accountEmail,
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );

    if (accountEmail) {
      const emailDocId = normalizeEmailDocId(accountEmail);
      if (emailDocId !== docId) {
        await setDoc(
          doc(db, COLLECTION_NAME, emailDocId),
          {
            ...clean,
            ownerUid: auth.currentUser?.uid || null,
            accountEmail,
            updatedAt: serverTimestamp(),
          },
          {merge: true},
        ).catch(() => {});
      }
    }
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
