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
let cachedAccessToken: string | null = null;

function toProfileFromUser(user: User): GoogleAccountProfile {
  return {
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

export function initGoogleAuth(
  onAuthSuccess?: (user: GoogleAccountProfile, token: string) => void,
  onAuthFailure?: () => void,
) {
  const nativePlugin = getNativeGoogleAuthPlugin();
  if (nativePlugin) {
    let active = true;
    const restore = async () => {
      try {
        if (!nativePlugin.getLastAccount) {
          if (active) onAuthFailure?.();
          return;
        }
        const res = await nativePlugin.getLastAccount();
        if (!active) return;
        if (res?.accessToken) {
          cachedAccessToken = res.accessToken;
          onAuthSuccess?.(
            {
              email: res.email || null,
              displayName: res.displayName || null,
              photoURL: res.photoUrl || null,
            },
            res.accessToken,
          );
        } else {
          onAuthFailure?.();
        }
      } catch {
        if (active) onAuthFailure?.();
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }

  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(toProfileFromUser(user), cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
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
      cachedAccessToken = res.accessToken;
      return {
        user: {
          email: res.email || null,
          displayName: res.displayName || null,
          photoURL: res.photoUrl || null,
        },
        accessToken: cachedAccessToken,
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
    cachedAccessToken = credential.accessToken;
    return {
      user: toProfileFromUser(result.user),
      accessToken: cachedAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  const nativePlugin = getNativeGoogleAuthPlugin();
  if (nativePlugin) {
    await nativePlugin.signOut();
    return;
  }
  await auth.signOut();
}
