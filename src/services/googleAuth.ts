import {getApp, getApps, initializeApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {familyFirebaseConfig} from '../config/firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly'] as const;

export interface GoogleAccountProfile {
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface GoogleAuthSnapshot {
  isChecking: boolean;
  user: GoogleAccountProfile | null;
  token: string | null;
}

interface NativeGoogleAuthResult {
  email?: string;
  displayName?: string;
  photoUrl?: string;
  accessToken?: string;
}

interface NativeGoogleAuthPlugin {
  signIn(): Promise<NativeGoogleAuthResult>;
  signOut(): Promise<void>;
  getLastAccount?(): Promise<NativeGoogleAuthResult>;
}

function getNativeGoogleAuthPlugin(): NativeGoogleAuthPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeGoogleAuth?: NativeGoogleAuthPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeGoogleAuth;
  if (win.Capacitor?.isNativePlatform?.() && plugin && typeof plugin.signIn === 'function') {
    return plugin;
  }
  return null;
}

export function hasNativeAccountPicker(): boolean {
  return getNativeGoogleAuthPlugin() !== null;
}

const app = getApps().length > 0 ? getApp() : initializeApp(familyFirebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of DRIVE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
});

let isSigningIn = false;
// Keep OAuth access token strictly in memory — never persist in localStorage/sessionStorage.
let authSnapshot: GoogleAuthSnapshot = {
  isChecking: true,
  user: null,
  token: null,
};

type SnapshotListener = (snapshot: GoogleAuthSnapshot) => void;
const listeners = new Set<SnapshotListener>();
let runtimeInitialized = false;

function notifyListeners() {
  for (const listener of listeners) {
    listener(authSnapshot);
  }
}

function setAuthSnapshot(next: GoogleAuthSnapshot) {
  authSnapshot = next;
  notifyListeners();
}

function toProfileFromUser(user: User): GoogleAccountProfile {
  return {
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

function ensureRuntimeInitialized() {
  if (runtimeInitialized) return;
  runtimeInitialized = true;

  const nativePlugin = getNativeGoogleAuthPlugin();
  if (nativePlugin) {
    const restore = async () => {
      try {
        if (!nativePlugin.getLastAccount) {
          setAuthSnapshot({isChecking: false, user: null, token: null});
          return;
        }
        const res = await nativePlugin.getLastAccount();
        if (res?.accessToken) {
          setAuthSnapshot({
            isChecking: false,
            user: {
              email: res.email || null,
              displayName: res.displayName || null,
              photoURL: res.photoUrl || null,
            },
            token: res.accessToken,
          });
        } else {
          setAuthSnapshot({isChecking: false, user: null, token: null});
        }
      } catch {
        setAuthSnapshot({isChecking: false, user: null, token: null});
      }
    };
    void restore();
    return;
  }

  onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (authSnapshot.token) {
        setAuthSnapshot({
          isChecking: false,
          user: toProfileFromUser(user),
          token: authSnapshot.token,
        });
      } else if (!isSigningIn) {
        setAuthSnapshot({isChecking: false, user: null, token: null});
      }
    } else if (!isSigningIn) {
      setAuthSnapshot({isChecking: false, user: null, token: null});
    }
  });
}

export function getGoogleAuthSnapshot(): GoogleAuthSnapshot {
  ensureRuntimeInitialized();
  return authSnapshot;
}

export function subscribeGoogleAuth(listener: SnapshotListener): () => void {
  ensureRuntimeInitialized();
  listeners.add(listener);
  listener(authSnapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function initGoogleAuth(
  onAuthSuccess?: (user: GoogleAccountProfile, token: string) => void,
  onAuthFailure?: () => void,
) {
  return subscribeGoogleAuth((snap) => {
    if (snap.isChecking) return;
    if (snap.user && snap.token) {
      onAuthSuccess?.(snap.user, snap.token);
    } else {
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{
  user: GoogleAccountProfile;
  accessToken: string;
}> {
  const nativePlugin = getNativeGoogleAuthPlugin();
  if (nativePlugin) {
    try {
      isSigningIn = true;
      const res = await nativePlugin.signIn();
      if (!res?.accessToken) {
        throw new Error('Could not obtain a Google Drive access token.');
      }
      const user: GoogleAccountProfile = {
        email: res.email || null,
        displayName: res.displayName || null,
        photoURL: res.photoUrl || null,
      };
      setAuthSnapshot({
        isChecking: false,
        user,
        token: res.accessToken,
      });
      return {
        user,
        accessToken: res.accessToken,
      };
    } finally {
      isSigningIn = false;
    }
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a Google Drive access token.');
    }
    const user = toProfileFromUser(result.user);
    setAuthSnapshot({
      isChecking: false,
      user,
      token: credential.accessToken,
    });
    return {
      user,
      accessToken: credential.accessToken,
    };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return authSnapshot.token;
}

export function clearAccessToken(): void {
  setAuthSnapshot({
    isChecking: false,
    user: null,
    token: null,
  });
}

export async function googleSignOut(): Promise<void> {
  const nativePlugin = getNativeGoogleAuthPlugin();
  try {
    if (nativePlugin) {
      await nativePlugin.signOut();
    } else {
      await auth.signOut();
    }
  } finally {
    setAuthSnapshot({
      isChecking: false,
      user: null,
      token: null,
    });
  }
}

export function formatGoogleSignInError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as {code: unknown}).code)
      : '';
  const message = err instanceof Error ? err.message : '';

  if (code === 'DEVELOPER_ERROR') {
    return 'Add the Android app (com.zayaanapps.familydashboard) and your APK SHA-1 fingerprint in Firebase Console → family-dashboard-a11bb → Project settings.';
  }
  if (code === 'SIGN_IN_CANCELLED') {
    return 'Sign-in was cancelled.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Add "${window.location.hostname}" under Firebase Console → family-dashboard-a11bb → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Enable Google under Firebase Console → family-dashboard-a11bb → Authentication → Sign-in method.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up was blocked. Allow pop-ups for this site and try again.';
  }
  return message || 'Sign-in was cancelled or blocked. Please try again.';
}
