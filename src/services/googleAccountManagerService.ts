import {getApp, getApps, initializeApp} from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {familyFirebaseConfig} from '../config/firebase';
import type {ManagedGoogleAccount} from '../types';
import {isNativeAndroidApk} from '../utils/platform';

export type {ManagedGoogleAccount};

export const PRESET_ACCOUNT_TAGS = [
  'Primary',
  'Backup',
  'Photos',
  'Drive',
  'Family',
  'Work',
  'Archive',
] as const;

export const INACTIVITY_LIMIT_DAYS = 730; // Google's 2-year inactivity policy
export const WARN_DAYS = 365; // 12 months
export const URGENT_DAYS = 545; // 18 months

const STORAGE_KEY = 'family_google_accounts_manager_v1';
const OWNER_SYNC_META_KEY = 'family_google_accounts_sync_meta_v1';
const QUOTA_APP_NAME = 'drive-quota-check';
const CUSTOM_SCHEME_CALLBACK = 'com.zayaanapps.familydashboard://account-check';
const BYTES_PER_GB = 1024 * 1024 * 1024;

export interface DriveAccountLoginResult {
  email: string;
  displayName: string;
  photoUrl: string;
  usedGb: number;
  limitGb: number;
  driveGb: number | null;
  trashGb: number | null;
}

interface NativeInAppBrowserAuthPlugin {
  launchAccountLogin(options: {url: string}): Promise<{opened?: boolean}>;
  consumePendingResult?(): Promise<{url?: string}>;
}

function getNativeInAppBrowserAuthPlugin(): NativeInAppBrowserAuthPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeInAppBrowserAuth?: NativeInAppBrowserAuthPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeInAppBrowserAuth;
  if (
    win.Capacitor?.isNativePlatform?.() &&
    plugin &&
    typeof plugin.launchAccountLogin === 'function'
  ) {
    return plugin;
  }
  return null;
}

export function hasInAppCustomTabAuth(): boolean {
  return getNativeInAppBrowserAuthPlugin() !== null;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseOptionalNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0) return num;
  }
  return null;
}

export function normalizeManagedAccount(item: Partial<ManagedGoogleAccount>): ManagedGoogleAccount | null {
  if (!item || typeof item.email !== 'string') return null;
  const email = item.email.trim().toLowerCase();
  if (!email || !email.includes('@')) return null;
  const limit = parseOptionalNumber(item.storageLimitGb);

  return {
    id: item.id || `ga-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    email,
    displayName: typeof item.displayName === 'string' ? item.displayName.trim() : '',
    photoUrl: typeof item.photoUrl === 'string' ? item.photoUrl.trim() : '',
    label: typeof item.label === 'string' ? item.label.trim() : '',
    tags: Array.isArray(item.tags)
      ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [],
    lastActiveDateIso:
      typeof item.lastActiveDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.lastActiveDateIso)
        ? item.lastActiveDateIso
        : getTodayIsoDate(),
    storageUsedGb: parseOptionalNumber(item.storageUsedGb),
    storageLimitGb: limit && limit > 0 ? limit : 15,
    storageDriveGb: parseOptionalNumber(item.storageDriveGb),
    storageTrashGb: parseOptionalNumber(item.storageTrashGb),
    storageCheckedAt: typeof item.storageCheckedAt === 'string' && item.storageCheckedAt ? item.storageCheckedAt : null,
    notes: typeof item.notes === 'string' ? item.notes : '',
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
  };
}

export function loadManagedAccounts(): ManagedGoogleAccount[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeManagedAccount(item as Partial<ManagedGoogleAccount>))
      .filter((item): item is ManagedGoogleAccount => item !== null);
  } catch {
    return [];
  }
}

export function saveManagedAccounts(accounts: ManagedGoogleAccount[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadAccountsLastSyncedAt(): string | null {
  try {
    return window.localStorage.getItem(OWNER_SYNC_META_KEY);
  } catch {
    return null;
  }
}

export function saveAccountsLastSyncedAt(iso: string): void {
  try {
    window.localStorage.setItem(OWNER_SYNC_META_KEY, iso);
  } catch {
    // Ignore storage errors.
  }
}

export function mergeManagedAccounts(
  local: ManagedGoogleAccount[],
  remote: ManagedGoogleAccount[],
): ManagedGoogleAccount[] {
  const byEmail = new Map<string, ManagedGoogleAccount>();
  for (const raw of remote) {
    const norm = normalizeManagedAccount(raw);
    if (norm) byEmail.set(norm.email, norm);
  }
  for (const raw of local) {
    const norm = normalizeManagedAccount(raw);
    if (!norm) continue;
    const existing = byEmail.get(norm.email);
    if (!existing) {
      byEmail.set(norm.email, norm);
      continue;
    }
    const localTime = Date.parse(norm.updatedAt || norm.storageCheckedAt || norm.lastActiveDateIso) || 0;
    const remoteTime = Date.parse(existing.updatedAt || existing.storageCheckedAt || existing.lastActiveDateIso) || 0;
    const winner = localTime > remoteTime ? norm : existing;
    const loser = localTime > remoteTime ? existing : norm;
    byEmail.set(norm.email, {
      ...loser,
      ...winner,
      displayName: winner.displayName || loser.displayName || '',
      photoUrl: winner.photoUrl || loser.photoUrl || '',
      label: winner.label || loser.label || '',
      tags: winner.tags.length > 0 ? winner.tags : loser.tags,
      notes: winner.notes || loser.notes || '',
      storageUsedGb: winner.storageUsedGb !== null ? winner.storageUsedGb : loser.storageUsedGb,
      storageDriveGb: winner.storageDriveGb !== null && winner.storageDriveGb !== undefined ? winner.storageDriveGb : loser.storageDriveGb ?? null,
      storageTrashGb: winner.storageTrashGb !== null && winner.storageTrashGb !== undefined ? winner.storageTrashGb : loser.storageTrashGb ?? null,
      storageCheckedAt: winner.storageCheckedAt || loser.storageCheckedAt,
    });
  }
  return Array.from(byEmail.values());
}

export interface InactivityStatus {
  daysSinceActive: number;
  daysUntilLimit: number;
  level: 'active' | 'soon' | 'urgent';
  summary: string;
}

export function getInactivityStatus(lastActiveDateIso: string): InactivityStatus {
  const [y, m, d] = lastActiveDateIso.split('-').map((n) => Number.parseInt(n, 10));
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const activeMs = y && m && d ? new Date(y, m - 1, d).getTime() : todayMs;
  const daysSinceActive = Math.max(0, Math.floor((todayMs - activeMs) / 86_400_000));
  const daysUntilLimit = INACTIVITY_LIMIT_DAYS - daysSinceActive;

  if (daysSinceActive >= URGENT_DAYS) {
    return {
      daysSinceActive,
      daysUntilLimit,
      level: 'urgent',
      summary:
        daysUntilLimit <= 0
          ? 'Past 2 yr limit — login now'
          : `${daysUntilLimit}d left before 2 yr limit`,
    };
  }
  if (daysSinceActive >= WARN_DAYS) {
    return {
      daysSinceActive,
      daysUntilLimit,
      level: 'soon',
      summary: `${Math.floor(daysSinceActive / 30)}mo idle · check in soon`,
    };
  }
  return {
    daysSinceActive,
    daysUntilLimit,
    level: 'active',
    summary:
      daysSinceActive === 0
        ? 'Active today'
        : daysSinceActive < 30
          ? `Active ${daysSinceActive}d ago`
          : `Active ${Math.floor(daysSinceActive / 30)}mo ago`,
  };
}

export function formatStorageGb(gb: number): string {
  if (gb < 0.1 && gb > 0) {
    return `${Math.round(gb * 1024)} MB`;
  }
  return `${gb >= 10 ? gb.toFixed(1) : gb.toFixed(2)} GB`;
}

function getIsolatedQuotaAuth() {
  const existing = getApps().some((a) => a.name === QUOTA_APP_NAME);
  const quotaApp = existing ? getApp(QUOTA_APP_NAME) : initializeApp(familyFirebaseConfig, QUOTA_APP_NAME);
  return getAuth(quotaApp);
}

function buildIsolatedQuotaProvider(loginHint?: string) {
  const quotaProvider = new GoogleAuthProvider();
  quotaProvider.addScope('https://www.googleapis.com/auth/drive.metadata.readonly');
  const params: Record<string, string> = {
    prompt: 'select_account',
  };
  if (loginHint && loginHint.trim()) {
    params.login_hint = loginHint.trim().toLowerCase();
  }
  quotaProvider.setCustomParameters(params);
  return quotaProvider;
}

export async function fetchDriveQuotaWithAccessToken(
  accessToken: string,
  fallback?: {email?: string | null; displayName?: string | null; photoUrl?: string | null},
): Promise<DriveAccountLoginResult> {
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress,displayName,photoLink)',
    {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );
  if (!res.ok) {
    throw new Error(`Google Drive quota check failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    user?: {emailAddress?: string; displayName?: string; photoLink?: string};
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
  };
  const email = (data.user?.emailAddress || fallback?.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Could not determine Google account email.');
  }
  const usageBytes = Number(data.storageQuota?.usage || 0);
  const limitBytes = Number(data.storageQuota?.limit || 15 * BYTES_PER_GB);
  const driveBytes = Number(data.storageQuota?.usageInDrive);
  const trashBytes = Number(data.storageQuota?.usageInDriveTrash);

  return {
    email,
    displayName: (data.user?.displayName || fallback?.displayName || '').trim(),
    photoUrl: (data.user?.photoLink || fallback?.photoUrl || '').trim(),
    usedGb: Math.max(0, usageBytes / BYTES_PER_GB),
    limitGb: limitBytes > 0 ? limitBytes / BYTES_PER_GB : 15,
    driveGb: Number.isFinite(driveBytes) && driveBytes >= 0 ? driveBytes / BYTES_PER_GB : null,
    trashGb: Number.isFinite(trashBytes) && trashBytes >= 0 ? trashBytes / BYTES_PER_GB : null,
  };
}

/**
 * Checks real Google Drive storage quota for any Google account using an
 * isolated secondary Firebase Auth instance so checking a backup account
 * never switches or signs out the primary dashboard account.
 */
export async function fetchDriveStorageQuotaViaPopup(
  loginHint?: string,
): Promise<DriveAccountLoginResult> {
  const quotaAuth = getIsolatedQuotaAuth();
  const quotaProvider = buildIsolatedQuotaProvider(loginHint);

  try {
    const result = await signInWithPopup(quotaAuth, quotaProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    if (!accessToken) {
      throw new Error('Could not obtain read-only Drive access token.');
    }

    return await fetchDriveQuotaWithAccessToken(accessToken, {
      email: result.user.email,
      displayName: result.user.displayName,
      photoUrl: result.user.photoURL,
    });
  } finally {
    await signOut(quotaAuth).catch(() => {});
  }
}

export async function startDriveQuotaRedirect(loginHint?: string): Promise<void> {
  const quotaAuth = getIsolatedQuotaAuth();
  const quotaProvider = buildIsolatedQuotaProvider(loginHint);
  await signInWithRedirect(quotaAuth, quotaProvider);
}

export async function completeDriveQuotaRedirectIfPending(): Promise<DriveAccountLoginResult | null> {
  const quotaAuth = getIsolatedQuotaAuth();
  try {
    const result = await getRedirectResult(quotaAuth);
    if (!result) return null;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    if (!accessToken) {
      throw new Error('Could not obtain read-only Drive access token after redirect.');
    }
    return await fetchDriveQuotaWithAccessToken(accessToken, {
      email: result.user.email,
      displayName: result.user.displayName,
      photoUrl: result.user.photoURL,
    });
  } finally {
    await signOut(quotaAuth).catch(() => {});
  }
}

export function buildInAppAccountCallbackUrl(
  nonce: string,
  payload:
    | ({status: 'ok'} & DriveAccountLoginResult)
    | {status: 'error' | 'cancelled'; message?: string},
): string {
  const url = new URL(CUSTOM_SCHEME_CALLBACK);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('status', payload.status);
  if (payload.status === 'ok') {
    url.searchParams.set('email', payload.email);
    url.searchParams.set('displayName', payload.displayName || '');
    url.searchParams.set('photoUrl', payload.photoUrl || '');
    url.searchParams.set('usedGb', String(payload.usedGb));
    url.searchParams.set('limitGb', String(payload.limitGb));
    if (payload.driveGb !== null) url.searchParams.set('driveGb', String(payload.driveGb));
    if (payload.trashGb !== null) url.searchParams.set('trashGb', String(payload.trashGb));
  } else if (payload.message) {
    url.searchParams.set('message', payload.message);
  }
  return url.toString();
}

function parseCallbackDeepLink(
  rawUrl: string,
  expectedNonce: string,
): DriveAccountLoginResult {
  const parsed = new URL(rawUrl);
  const nonce = parsed.searchParams.get('nonce') || '';
  if (nonce !== expectedNonce) {
    throw new Error('Login verification expired. Please try again.');
  }
  const status = parsed.searchParams.get('status');
  if (status === 'cancelled') {
    throw new Error('Google login was cancelled.');
  }
  if (status !== 'ok') {
    throw new Error(parsed.searchParams.get('message') || 'Google login did not complete.');
  }
  const email = (parsed.searchParams.get('email') || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Could not read Google email from login response.');
  }
  const usedGb = Number(parsed.searchParams.get('usedGb') || 0);
  const limitGb = Number(parsed.searchParams.get('limitGb') || 15);
  const driveRaw = parsed.searchParams.get('driveGb');
  const trashRaw = parsed.searchParams.get('trashGb');
  const driveGb = driveRaw !== null && driveRaw !== '' ? Number(driveRaw) : null;
  const trashGb = trashRaw !== null && trashRaw !== '' ? Number(trashRaw) : null;

  return {
    email,
    displayName: (parsed.searchParams.get('displayName') || '').trim(),
    photoUrl: (parsed.searchParams.get('photoUrl') || '').trim(),
    usedGb: Number.isFinite(usedGb) && usedGb >= 0 ? usedGb : 0,
    limitGb: Number.isFinite(limitGb) && limitGb > 0 ? limitGb : 15,
    driveGb: driveGb !== null && Number.isFinite(driveGb) ? driveGb : null,
    trashGb: trashGb !== null && Number.isFinite(trashGb) ? trashGb : null,
  };
}

export async function fetchDriveStorageQuotaViaCustomTab(
  loginHint?: string,
): Promise<DriveAccountLoginResult> {
  const plugin = getNativeInAppBrowserAuthPlugin();
  if (!plugin) {
    throw new Error(
      'Install the latest Android APK update to use in-app browser login, or tap Manual to add this account.',
    );
  }

  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const loginUrl = new URL(window.location.origin + window.location.pathname);
  loginUrl.searchParams.set('oauthAccountLogin', '1');
  loginUrl.searchParams.set('nonce', nonce);
  if (loginHint && loginHint.trim()) {
    loginUrl.searchParams.set('loginHint', loginHint.trim().toLowerCase());
  }

  return new Promise<DriveAccountLoginResult>((resolve, reject) => {
    let settled = false;
    let visibilityTimer: number | null = null;
    let hardTimeout: number | null = null;

    const win = window as unknown as {
      __onInAppAccountAuthUrl?: (url: string) => void;
    };

    const cleanup = () => {
      if (visibilityTimer !== null) window.clearTimeout(visibilityTimer);
      if (hardTimeout !== null) window.clearTimeout(hardTimeout);
      document.removeEventListener('visibilitychange', onVisibility);
      if (win.__onInAppAccountAuthUrl === handleCallbackUrl) {
        delete win.__onInAppAccountAuthUrl;
      }
    };

    const finishOk = (data: DriveAccountLoginResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data);
    };

    const finishErr = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error('Google login failed.'));
    };

    const handleCallbackUrl = (callbackUrl: string) => {
      if (!callbackUrl || !callbackUrl.startsWith(CUSTOM_SCHEME_CALLBACK)) return;
      try {
        const result = parseCallbackDeepLink(callbackUrl, nonce);
        finishOk(result);
      } catch (err) {
        finishErr(err);
      }
    };

    const checkPendingFromPlugin = async () => {
      if (settled || typeof plugin.consumePendingResult !== 'function') return;
      try {
        const res = await plugin.consumePendingResult();
        if (res?.url) {
          handleCallbackUrl(res.url);
        }
      } catch {
        // Ignore poll errors.
      }
    };

    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || settled) return;
      void checkPendingFromPlugin();
      if (visibilityTimer !== null) window.clearTimeout(visibilityTimer);
      visibilityTimer = window.setTimeout(async () => {
        await checkPendingFromPlugin();
        if (!settled) {
          finishErr(new Error('Browser login closed before finishing.'));
        }
      }, 1100);
    };

    win.__onInAppAccountAuthUrl = handleCallbackUrl;
    document.addEventListener('visibilitychange', onVisibility);
    hardTimeout = window.setTimeout(() => {
      finishErr(new Error('In-app Google login timed out. Please try again.'));
    }, 180_000);

    void plugin.launchAccountLogin({url: loginUrl.toString()}).catch((err) => {
      finishErr(err);
    });
  });
}

export async function loginAndCheckGoogleAccount(
  loginHint?: string,
): Promise<DriveAccountLoginResult> {
  if (isNativeAndroidApk()) {
    return fetchDriveStorageQuotaViaCustomTab(loginHint);
  }
  return fetchDriveStorageQuotaViaPopup(loginHint);
}
