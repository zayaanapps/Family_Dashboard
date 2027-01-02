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
const RAM_TOKEN_TTL_MS = 50 * 60 * 1000; // ~50 min safe RAM session window

export interface DriveAccountLoginResult {
  email: string;
  displayName: string;
  photoUrl: string;
  usedGb: number;
  limitGb: number;
  driveGb: number | null;
  trashGb: number | null;
  photosMailGb: number | null;
  sheetsGb: number | null;
  docsGb: number | null;
  mediaGb: number | null;
  otherGb: number | null;
  checkedIso: string;
}

// Keep short-lived OAuth tokens strictly in memory for real-time refresh; never persist to disk.
const ramTokenCache = new Map<string, {token: string; expiresAt: number}>();

export function hasActiveSessionToken(email: string): boolean {
  const entry = ramTokenCache.get(email.trim().toLowerCase());
  return Boolean(entry && entry.expiresAt > Date.now());
}

export function getActiveSessionTokenCount(): number {
  const now = Date.now();
  let count = 0;
  for (const [, v] of ramTokenCache) {
    if (v.expiresAt > now) count += 1;
  }
  return count;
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

export function formatFreshnessLabel(
  checkedIso?: string | null,
  fallbackDate?: string | null,
  nowMs = Date.now(),
): {text: string; isLive: boolean} {
  if (checkedIso) {
    const ts = Date.parse(checkedIso);
    if (Number.isFinite(ts)) {
      const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
      if (diffSec < 60) return {text: 'Live · Just now', isLive: true};
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return {text: `Live · ${diffMin}m ago`, isLive: diffMin <= 10};
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return {text: `${diffHr}h ago`, isLive: false};
      const diffDays = Math.floor(diffHr / 24);
      return {text: `${diffDays}d ago`, isLive: false};
    }
  }
  if (fallbackDate) {
    return {text: fallbackDate, isLive: false};
  }
  return {text: 'Not checked', isLive: false};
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
    storagePhotosMailGb: parseOptionalNumber(item.storagePhotosMailGb),
    storageSheetsGb: parseOptionalNumber(item.storageSheetsGb),
    storageDocsGb: parseOptionalNumber(item.storageDocsGb),
    storageMediaGb: parseOptionalNumber(item.storageMediaGb),
    storageOtherGb: parseOptionalNumber(item.storageOtherGb),
    storageCheckedAt:
      typeof item.storageCheckedAt === 'string' && item.storageCheckedAt ? item.storageCheckedAt : null,
    storageCheckedIso:
      typeof item.storageCheckedIso === 'string' && item.storageCheckedIso ? item.storageCheckedIso : null,
    liveFeedUrl: typeof item.liveFeedUrl === 'string' ? item.liveFeedUrl.trim() : '',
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
    const localTime =
      Date.parse(norm.updatedAt || norm.storageCheckedIso || norm.storageCheckedAt || norm.lastActiveDateIso) || 0;
    const remoteTime =
      Date.parse(
        existing.updatedAt || existing.storageCheckedIso || existing.storageCheckedAt || existing.lastActiveDateIso,
      ) || 0;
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
      storageDriveGb: winner.storageDriveGb ?? loser.storageDriveGb ?? null,
      storageTrashGb: winner.storageTrashGb ?? loser.storageTrashGb ?? null,
      storagePhotosMailGb: winner.storagePhotosMailGb ?? loser.storagePhotosMailGb ?? null,
      storageSheetsGb: winner.storageSheetsGb ?? loser.storageSheetsGb ?? null,
      storageDocsGb: winner.storageDocsGb ?? loser.storageDocsGb ?? null,
      storageMediaGb: winner.storageMediaGb ?? loser.storageMediaGb ?? null,
      storageOtherGb: winner.storageOtherGb ?? loser.storageOtherGb ?? null,
      storageCheckedAt: winner.storageCheckedAt || loser.storageCheckedAt,
      storageCheckedIso: winner.storageCheckedIso || loser.storageCheckedIso || null,
      liveFeedUrl: winner.liveFeedUrl || loser.liveFeedUrl || '',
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
  if (gb > 0 && gb < 0.01) {
    return `${(gb * 1024).toFixed(1)} MB`;
  }
  if (gb >= 0.01 && gb < 0.1) {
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

async function computeDriveFileBreakdown(accessToken: string): Promise<{
  sheetsGb: number;
  docsGb: number;
  mediaGb: number;
  otherGb: number;
} | null> {
  try {
    let sheetsBytes = 0;
    let docsBytes = 0;
    let mediaBytes = 0;
    let otherBytes = 0;
    let pageToken = '';

    for (let page = 0; page < 3; page += 1) {
      const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
      listUrl.searchParams.set('q', 'trashed = false');
      listUrl.searchParams.set('fields', 'nextPageToken,files(mimeType,quotaBytesUsed,size)');
      listUrl.searchParams.set('pageSize', '1000');
      if (pageToken) {
        listUrl.searchParams.set('pageToken', pageToken);
      }

      const res = await fetch(listUrl.toString(), {
        method: 'GET',
        cache: 'no-store',
        headers: {Authorization: `Bearer ${accessToken}`},
      });
      if (!res.ok) break;
      const payload = (await res.json()) as {
        nextPageToken?: string;
        files?: Array<{mimeType?: string; quotaBytesUsed?: string; size?: string}>;
      };
      const files = Array.isArray(payload.files) ? payload.files : [];
      for (const f of files) {
        const qBytes = Number(f.quotaBytesUsed);
        const sBytes = Number(f.size);
        const b =
          Number.isFinite(qBytes) && qBytes > 0
            ? qBytes
            : Number.isFinite(sBytes) && sBytes > 0
              ? sBytes
              : 0;
        if (b <= 0) continue;
        const mime = String(f.mimeType || '').toLowerCase();
        if (mime.includes('spreadsheet') || mime === 'application/vnd.ms-excel') {
          sheetsBytes += b;
        } else if (
          mime === 'application/vnd.google-apps.document' ||
          mime === 'application/vnd.google-apps.presentation' ||
          mime === 'application/vnd.google-apps.form' ||
          mime === 'application/vnd.google-apps.drawing' ||
          mime.includes('wordprocessingml')
        ) {
          docsBytes += b;
        } else if (mime.startsWith('image/') || mime.startsWith('video/')) {
          mediaBytes += b;
        } else {
          otherBytes += b;
        }
      }
      pageToken = payload.nextPageToken ? String(payload.nextPageToken) : '';
      if (!pageToken) break;
    }

    return {
      sheetsGb: sheetsBytes / BYTES_PER_GB,
      docsGb: docsBytes / BYTES_PER_GB,
      mediaGb: mediaBytes / BYTES_PER_GB,
      otherGb: otherBytes / BYTES_PER_GB,
    };
  } catch {
    return null;
  }
}

export async function fetchDriveQuotaWithAccessToken(
  accessToken: string,
  fallback?: {email?: string | null; displayName?: string | null; photoUrl?: string | null},
): Promise<DriveAccountLoginResult> {
  const [aboutRes, breakdown] = await Promise.all([
    fetch(
      'https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress,displayName,photoLink)',
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    ),
    computeDriveFileBreakdown(accessToken),
  ]);

  if (!aboutRes.ok) {
    throw new Error(`Google Drive quota check failed (HTTP ${aboutRes.status}).`);
  }
  const data = (await aboutRes.json()) as {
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

  ramTokenCache.set(email, {
    token: accessToken,
    expiresAt: Date.now() + RAM_TOKEN_TTL_MS,
  });

  const usageBytes = Number(data.storageQuota?.usage || 0);
  const limitBytes = Number(data.storageQuota?.limit || 15 * BYTES_PER_GB);
  const driveBytes = Number(data.storageQuota?.usageInDrive);
  const trashBytes = Number(data.storageQuota?.usageInDriveTrash);
  const safeDriveBytes = Number.isFinite(driveBytes) && driveBytes >= 0 ? driveBytes : null;
  const photosMailBytes =
    safeDriveBytes !== null ? Math.max(0, usageBytes - safeDriveBytes) : null;

  return {
    email,
    displayName: (data.user?.displayName || fallback?.displayName || '').trim(),
    photoUrl: (data.user?.photoLink || fallback?.photoUrl || '').trim(),
    usedGb: Math.max(0, usageBytes / BYTES_PER_GB),
    limitGb: limitBytes > 0 ? limitBytes / BYTES_PER_GB : 15,
    driveGb: safeDriveBytes !== null ? safeDriveBytes / BYTES_PER_GB : null,
    trashGb: Number.isFinite(trashBytes) && trashBytes >= 0 ? trashBytes / BYTES_PER_GB : null,
    photosMailGb: photosMailBytes !== null ? photosMailBytes / BYTES_PER_GB : null,
    sheetsGb: breakdown ? breakdown.sheetsGb : null,
    docsGb: breakdown ? breakdown.docsGb : null,
    mediaGb: breakdown ? breakdown.mediaGb : null,
    otherGb: breakdown ? breakdown.otherGb : null,
    checkedIso: new Date().toISOString(),
  };
}

export async function refreshAccountViaSessionToken(
  email: string,
): Promise<DriveAccountLoginResult | null> {
  const key = email.trim().toLowerCase();
  const cached = ramTokenCache.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    ramTokenCache.delete(key);
    return null;
  }
  try {
    return await fetchDriveQuotaWithAccessToken(cached.token, {email: key});
  } catch {
    ramTokenCache.delete(key);
    return null;
  }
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
    if (payload.photosMailGb !== null) url.searchParams.set('photosMailGb', String(payload.photosMailGb));
    if (payload.sheetsGb !== null) url.searchParams.set('sheetsGb', String(payload.sheetsGb));
    if (payload.docsGb !== null) url.searchParams.set('docsGb', String(payload.docsGb));
    if (payload.mediaGb !== null) url.searchParams.set('mediaGb', String(payload.mediaGb));
    if (payload.otherGb !== null) url.searchParams.set('otherGb', String(payload.otherGb));
    url.searchParams.set('checkedIso', payload.checkedIso);
  } else if (payload.message) {
    url.searchParams.set('message', payload.message);
  }
  return url.toString();
}

function parseOptionalParamNumber(parsed: URL, name: string): number | null {
  const raw = parsed.searchParams.get(name);
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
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

  return {
    email,
    displayName: (parsed.searchParams.get('displayName') || '').trim(),
    photoUrl: (parsed.searchParams.get('photoUrl') || '').trim(),
    usedGb: Number.isFinite(usedGb) && usedGb >= 0 ? usedGb : 0,
    limitGb: Number.isFinite(limitGb) && limitGb > 0 ? limitGb : 15,
    driveGb: parseOptionalParamNumber(parsed, 'driveGb'),
    trashGb: parseOptionalParamNumber(parsed, 'trashGb'),
    photosMailGb: parseOptionalParamNumber(parsed, 'photosMailGb'),
    sheetsGb: parseOptionalParamNumber(parsed, 'sheetsGb'),
    docsGb: parseOptionalParamNumber(parsed, 'docsGb'),
    mediaGb: parseOptionalParamNumber(parsed, 'mediaGb'),
    otherGb: parseOptionalParamNumber(parsed, 'otherGb'),
    checkedIso: parsed.searchParams.get('checkedIso') || new Date().toISOString(),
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

export function isValidLiveFeedUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.includes('/macros/')
    );
  } catch {
    return false;
  }
}

export async function fetchQuotaFromLiveFeedUrl(
  feedUrl: string,
): Promise<DriveAccountLoginResult> {
  if (!isValidLiveFeedUrl(feedUrl)) {
    throw new Error('Live Feed URL must start with https://script.google.com/macros/');
  }
  const url = new URL(feedUrl.trim());
  url.searchParams.set('t', String(Date.now()));
  const res = await fetch(url.toString(), {method: 'GET', cache: 'no-store'});
  if (!res.ok) {
    throw new Error(`Live feed failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as Partial<DriveAccountLoginResult> & {
    ok?: boolean;
    error?: string;
  };
  if (!data?.ok || !data.email) {
    throw new Error(data?.error || 'Live feed returned invalid quota JSON.');
  }
  const usedGb = Number(data.usedGb ?? 0);
  const limitGb = Number(data.limitGb ?? 15);
  return {
    email: String(data.email).trim().toLowerCase(),
    displayName: String(data.displayName || '').trim(),
    photoUrl: String(data.photoUrl || '').trim(),
    usedGb: Number.isFinite(usedGb) && usedGb >= 0 ? usedGb : 0,
    limitGb: Number.isFinite(limitGb) && limitGb > 0 ? limitGb : 15,
    driveGb: parseOptionalNumber(data.driveGb),
    trashGb: parseOptionalNumber(data.trashGb),
    photosMailGb: parseOptionalNumber(data.photosMailGb),
    sheetsGb: parseOptionalNumber(data.sheetsGb),
    docsGb: parseOptionalNumber(data.docsGb),
    mediaGb: parseOptionalNumber(data.mediaGb),
    otherGb: parseOptionalNumber(data.otherGb),
    checkedIso: String(data.checkedIso || new Date().toISOString()),
  };
}

export const PER_ACCOUNT_QUOTA_SCRIPT_SNIPPET = `function doGet() {
  if (false) DriveApp.getRootFolder();
  var token = ScriptApp.getOAuthToken();
  var headers = { Authorization: 'Bearer ' + token };
  var gb = 1024 * 1024 * 1024;
  var about = JSON.parse(UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/about?fields=' +
    encodeURIComponent('storageQuota,user(emailAddress,displayName,photoLink)'),
    { headers: headers }
  ).getContentText());
  var q = about.storageQuota || {};
  var u = about.user || {};
  var used = Number(q.usage || 0), limit = Number(q.limit || 15 * gb);
  var drive = Number(q.usageInDrive || 0), trash = Number(q.usageInDriveTrash || 0);
  var sheets = 0, docs = 0, media = 0, other = 0, pageToken = '';
  for (var p = 0; p < 3; p++) {
    var url = 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent('trashed = false') +
      '&fields=' + encodeURIComponent('nextPageToken,files(mimeType,quotaBytesUsed,size)') +
      '&pageSize=1000' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    var res = JSON.parse(UrlFetchApp.fetch(url, { headers: headers }).getContentText());
    var files = res.files || [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], b = Number(f.quotaBytesUsed || f.size || 0), m = String(f.mimeType || '').toLowerCase();
      if (b <= 0) continue;
      if (m.indexOf('spreadsheet') !== -1 || m.indexOf('excel') !== -1) sheets += b;
      else if (m.indexOf('document') !== -1 || m.indexOf('presentation') !== -1 || m.indexOf('form') !== -1) docs += b;
      else if (m.indexOf('image/') === 0 || m.indexOf('video/') === 0) media += b;
      else other += b;
    }
    pageToken = res.nextPageToken || '';
    if (!pageToken) break;
  }
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    email: String(u.emailAddress || '').toLowerCase(),
    displayName: String(u.displayName || ''),
    photoUrl: String(u.photoLink || ''),
    usedGb: used / gb,
    limitGb: limit > 0 ? limit / gb : 15,
    driveGb: drive / gb,
    trashGb: trash / gb,
    photosMailGb: Math.max(0, used - drive) / gb,
    sheetsGb: sheets / gb,
    docsGb: docs / gb,
    mediaGb: media / gb,
    otherGb: other / gb,
    checkedIso: new Date().toISOString()
  })).setMimeType(ContentService.MimeType.JSON);
}`;
