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
import type {
  AccountActivityEntry,
  AccountCustomField,
  InactivationMailWarning,
  ManagedGoogleAccount,
  NamedStorageItem,
} from '../types';
import {isNativeAndroidApk} from '../utils/platform';
import {
  getActiveUserEmail,
  readUserScopedItem,
  writeUserScopedItem,
} from '../utils/userStorage';

export type {
  AccountActivityEntry,
  AccountCustomField,
  InactivationMailWarning,
  ManagedGoogleAccount,
  NamedStorageItem,
};

export const PRESET_ACCOUNT_TAGS = [
  'Primary',
  'Backup',
  'Photos',
  'Drive',
  'Family',
  'Work',
  'Archive',
] as const;

export const PRESET_ACCOUNT_PURPOSES = [
  'Primary',
  'Photos',
  'Backup',
  'Drive',
  'Gmail',
  'Family',
  'Work',
  'Archive',
] as const;

export const PRESET_BACKUP_METHODS = [
  'Google Photos Auto',
  'Drive Auto Sync',
  'Apps Script 24/7',
  'Recovery Email + Phone',
  'Google Takeout',
  'Manual Upload',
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
  gmailGb: number | null;
  photosGb: number | null;
  sheetsGb: number | null;
  docsGb: number | null;
  slidesGb: number | null;
  mediaGb: number | null;
  otherGb: number | null;
  otherItems: NamedStorageItem[];
  inactivityWarnings?: InactivationMailWarning[];
  inactivityMailCheckedIso?: string | null;
  gmailError?: string;
  recentActivity?: AccountActivityEntry[];
  recentActivityCheckedIso?: string | null;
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
      if (diffSec < 12) return {text: 'Live · Just now', isLive: true};
      if (diffSec < 60) return {text: `Live · ${diffSec}s ago`, isLive: true};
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

function normalizeOtherItems(raw: unknown): NamedStorageItem[] {
  if (!Array.isArray(raw)) return [];
  const out: NamedStorageItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<NamedStorageItem>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const gb = parseOptionalNumber(rec.gb);
    if (!name || gb === null || gb <= 0) continue;
    const count =
      typeof rec.count === 'number' && Number.isFinite(rec.count) && rec.count > 0
        ? Math.trunc(rec.count)
        : undefined;
    out.push(count !== undefined ? {name, gb, count} : {name, gb});
  }
  return out.slice(0, 8);
}

function normalizeCustomFields(raw: unknown): AccountCustomField[] {
  if (!Array.isArray(raw)) return [];
  const out: AccountCustomField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<AccountCustomField>;
    const key = typeof rec.key === 'string' ? rec.key.trim() : '';
    const value = typeof rec.value === 'string' ? rec.value.trim() : '';
    if (!key && !value) continue;
    out.push({key: key || 'Detail', value});
  }
  return out.slice(0, 10);
}

export function normalizeRecentActivity(raw: unknown): AccountActivityEntry[] {
  if (!Array.isArray(raw)) return [];
  const validSources = new Set<AccountActivityEntry['source']>([
    'drive',
    'gmail_sent',
    'gmail_received',
    'security_mail',
  ]);
  const out: AccountActivityEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<AccountActivityEntry>;
    const source = validSources.has(rec.source as AccountActivityEntry['source'])
      ? (rec.source as AccountActivityEntry['source'])
      : 'drive';
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    const timestampIso = typeof rec.timestampIso === 'string' ? rec.timestampIso.trim() : '';
    if (!title || !timestampIso) continue;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `${source}-${timestampIso}-${title.slice(0, 18)}`;
    const dedupeKey = `${source}:${id}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const detail = typeof rec.detail === 'string' ? rec.detail.trim() : '';
    out.push(detail ? {id, source, title, detail, timestampIso} : {id, source, title, timestampIso});
  }
  out.sort((a, b) => (Date.parse(b.timestampIso) || 0) - (Date.parse(a.timestampIso) || 0));
  return out.slice(0, 8);
}

export function getMostRecentRealActivityDateIso(
  entries?: AccountActivityEntry[] | null,
): string | null {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  let newestMs = 0;
  for (const entry of entries) {
    if (entry.source !== 'drive' && entry.source !== 'gmail_sent') continue;
    const ts = Date.parse(entry.timestampIso);
    if (Number.isFinite(ts) && ts > newestMs) {
      newestMs = ts;
    }
  }
  if (!newestMs) return null;
  const d = new Date(newestMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatActivityTimestamp(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 10);
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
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
    purpose: typeof item.purpose === 'string' ? item.purpose.trim() : '',
    backupMethod: typeof item.backupMethod === 'string' ? item.backupMethod.trim() : '',
    customFields: normalizeCustomFields(item.customFields),
    tags: Array.isArray(item.tags)
      ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [],
    lastActiveDateIso:
      typeof item.lastActiveDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.lastActiveDateIso)
        ? item.lastActiveDateIso
        : getTodayIsoDate(),
    inactivationEmailTracked: item.inactivationEmailTracked !== false,
    inactivationAlertDetected: Boolean(item.inactivationAlertDetected),
    inactivationAlertSubject:
      typeof item.inactivationAlertSubject === 'string' ? item.inactivationAlertSubject.trim() : '',
    inactivationAlertDateIso:
      typeof item.inactivationAlertDateIso === 'string' ? item.inactivationAlertDateIso.trim() : '',
    inactivationAlertSnippet:
      typeof item.inactivationAlertSnippet === 'string' ? item.inactivationAlertSnippet.trim() : '',
    inactivationAlertCheckedIso:
      typeof item.inactivationAlertCheckedIso === 'string' && item.inactivationAlertCheckedIso
        ? item.inactivationAlertCheckedIso
        : null,
    inactivationAlertDismissedAt:
      typeof item.inactivationAlertDismissedAt === 'string' && item.inactivationAlertDismissedAt
        ? item.inactivationAlertDismissedAt
        : null,
    recentActivity: normalizeRecentActivity(item.recentActivity),
    recentActivityCheckedIso:
      typeof item.recentActivityCheckedIso === 'string' && item.recentActivityCheckedIso
        ? item.recentActivityCheckedIso
        : null,
    storageUsedGb: parseOptionalNumber(item.storageUsedGb),
    storageLimitGb: limit && limit > 0 ? limit : 15,
    storageDriveGb: parseOptionalNumber(item.storageDriveGb),
    storageTrashGb: parseOptionalNumber(item.storageTrashGb),
    storagePhotosMailGb: parseOptionalNumber(item.storagePhotosMailGb),
    storageGmailGb: parseOptionalNumber(item.storageGmailGb),
    storagePhotosGb: parseOptionalNumber(item.storagePhotosGb),
    storageSheetsGb: parseOptionalNumber(item.storageSheetsGb),
    storageDocsGb: parseOptionalNumber(item.storageDocsGb),
    storageSlidesGb: parseOptionalNumber(item.storageSlidesGb),
    storageMediaGb: parseOptionalNumber(item.storageMediaGb),
    storageOtherGb: parseOptionalNumber(item.storageOtherGb),
    storageOtherItems: normalizeOtherItems(item.storageOtherItems),
    storageCheckedAt:
      typeof item.storageCheckedAt === 'string' && item.storageCheckedAt ? item.storageCheckedAt : null,
    storageCheckedIso:
      typeof item.storageCheckedIso === 'string' && item.storageCheckedIso ? item.storageCheckedIso : null,
    liveFeedUrl: typeof item.liveFeedUrl === 'string' ? item.liveFeedUrl.trim() : '',
    notes: typeof item.notes === 'string' ? item.notes : '',
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
  };
}

export function loadManagedAccounts(userEmail?: string | null): ManagedGoogleAccount[] {
  try {
    const scope = userEmail !== undefined ? userEmail : getActiveUserEmail();
    const raw = readUserScopedItem(STORAGE_KEY, STORAGE_KEY, scope);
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

export function saveManagedAccounts(
  accounts: ManagedGoogleAccount[],
  userEmail?: string | null,
): void {
  try {
    const scope = userEmail !== undefined ? userEmail : getActiveUserEmail();
    writeUserScopedItem(STORAGE_KEY, JSON.stringify(accounts), scope);
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadAccountsLastSyncedAt(userEmail?: string | null): string | null {
  try {
    const scope = userEmail !== undefined ? userEmail : getActiveUserEmail();
    return readUserScopedItem(OWNER_SYNC_META_KEY, OWNER_SYNC_META_KEY, scope);
  } catch {
    return null;
  }
}

export function saveAccountsLastSyncedAt(iso: string, userEmail?: string | null): void {
  try {
    const scope = userEmail !== undefined ? userEmail : getActiveUserEmail();
    writeUserScopedItem(OWNER_SYNC_META_KEY, iso, scope);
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
      purpose: winner.purpose || loser.purpose || '',
      backupMethod: winner.backupMethod || loser.backupMethod || '',
      customFields:
        winner.customFields && winner.customFields.length > 0
          ? winner.customFields
          : loser.customFields || [],
      tags: winner.tags.length > 0 ? winner.tags : loser.tags,
      notes: winner.notes || loser.notes || '',
      inactivationEmailTracked:
        winner.inactivationEmailTracked !== undefined
          ? winner.inactivationEmailTracked
          : loser.inactivationEmailTracked !== false,
      inactivationAlertDetected:
        winner.inactivationAlertDetected ?? loser.inactivationAlertDetected ?? false,
      inactivationAlertSubject:
        winner.inactivationAlertSubject || loser.inactivationAlertSubject || '',
      inactivationAlertDateIso:
        winner.inactivationAlertDateIso || loser.inactivationAlertDateIso || '',
      inactivationAlertSnippet:
        winner.inactivationAlertSnippet || loser.inactivationAlertSnippet || '',
      inactivationAlertCheckedIso:
        winner.inactivationAlertCheckedIso || loser.inactivationAlertCheckedIso || null,
      inactivationAlertDismissedAt:
        winner.inactivationAlertDismissedAt || loser.inactivationAlertDismissedAt || null,
      recentActivity:
        winner.recentActivity && winner.recentActivity.length > 0
          ? winner.recentActivity
          : loser.recentActivity || [],
      recentActivityCheckedIso:
        winner.recentActivityCheckedIso || loser.recentActivityCheckedIso || null,
      storageUsedGb: winner.storageUsedGb !== null ? winner.storageUsedGb : loser.storageUsedGb,
      storageDriveGb: winner.storageDriveGb ?? loser.storageDriveGb ?? null,
      storageTrashGb: winner.storageTrashGb ?? loser.storageTrashGb ?? null,
      storagePhotosMailGb: winner.storagePhotosMailGb ?? loser.storagePhotosMailGb ?? null,
      storageGmailGb: winner.storageGmailGb ?? loser.storageGmailGb ?? null,
      storagePhotosGb: winner.storagePhotosGb ?? loser.storagePhotosGb ?? null,
      storageSheetsGb: winner.storageSheetsGb ?? loser.storageSheetsGb ?? null,
      storageDocsGb: winner.storageDocsGb ?? loser.storageDocsGb ?? null,
      storageSlidesGb: winner.storageSlidesGb ?? loser.storageSlidesGb ?? null,
      storageMediaGb: winner.storageMediaGb ?? loser.storageMediaGb ?? null,
      storageOtherGb: winner.storageOtherGb ?? loser.storageOtherGb ?? null,
      storageOtherItems:
        winner.storageOtherItems && winner.storageOtherItems.length > 0
          ? winner.storageOtherItems
          : loser.storageOtherItems || [],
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
  if (!Number.isFinite(gb) || gb <= 0) {
    return '0 MB';
  }
  if (gb < 0.01) {
    return `${(gb * 1024).toFixed(1)} MB`;
  }
  if (gb < 0.1) {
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

async function computeDriveFileBreakdown(
  accessToken: string,
  trashBytes = 0,
): Promise<{
  sheetsGb: number;
  docsGb: number;
  slidesGb: number;
  mediaGb: number;
  otherGb: number;
  otherItems: NamedStorageItem[];
  recentActivity: AccountActivityEntry[];
} | null> {
  try {
    let sheetsBytes = 0;
    let docsBytes = 0;
    let slidesBytes = 0;
    let mediaBytes = 0;
    let otherTotalBytes = 0;
    const otherBuckets = new Map<string, {bytes: number; count: number}>();
    const recentDriveCandidates: Array<{id: string; name: string; mime: string; modifiedTime: string; ms: number}> = [];
    const addBucket = (label: string, bytes: number) => {
      if (!Number.isFinite(bytes) || bytes <= 0) return;
      const cur = otherBuckets.get(label) || {bytes: 0, count: 0};
      cur.bytes += bytes;
      cur.count += 1;
      otherBuckets.set(label, cur);
    };

    let pageToken = '';

    for (let page = 0; page < 5; page += 1) {
      const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
      listUrl.searchParams.set('q', 'trashed = false');
      listUrl.searchParams.set(
        'fields',
        'nextPageToken,files(id,name,mimeType,quotaBytesUsed,size,modifiedTime)',
      );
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
        files?: Array<{
          id?: string;
          name?: string;
          mimeType?: string;
          quotaBytesUsed?: string;
          size?: string;
          modifiedTime?: string;
        }>;
      };
      const files = Array.isArray(payload.files) ? payload.files : [];
      for (const f of files) {
        const modIso = typeof f.modifiedTime === 'string' ? f.modifiedTime : '';
        const modMs = modIso ? Date.parse(modIso) : 0;
        const rawMime = String(f.mimeType || '').toLowerCase();
        if (
          f.name &&
          modMs > 0 &&
          rawMime !== 'application/vnd.google-apps.folder'
        ) {
          recentDriveCandidates.push({
            id: String(f.id || f.name),
            name: String(f.name).trim(),
            mime: rawMime,
            modifiedTime: modIso,
            ms: modMs,
          });
        }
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
        const fileName = String(f.name || '').trim();
        const lowerName = fileName.toLowerCase();

        if (
          mime.includes('spreadsheet') ||
          mime === 'application/vnd.ms-excel' ||
          mime === 'text/csv' ||
          /\.(xlsx|xls|csv)$/i.test(lowerName)
        ) {
          sheetsBytes += b;
        } else if (
          mime === 'application/vnd.google-apps.document' ||
          mime.includes('wordprocessingml') ||
          mime === 'application/msword' ||
          /\.(docx|doc)$/i.test(lowerName)
        ) {
          docsBytes += b;
        } else if (
          mime === 'application/vnd.google-apps.presentation' ||
          mime.includes('presentationml') ||
          mime === 'application/vnd.ms-powerpoint' ||
          /\.(pptx|ppt)$/i.test(lowerName)
        ) {
          slidesBytes += b;
        } else if (mime.startsWith('image/') || mime.startsWith('video/')) {
          mediaBytes += b;
          otherTotalBytes += b;
          addBucket(mime.startsWith('video/') ? 'Drive Videos' : 'Drive Photos', b);
        } else {
          otherTotalBytes += b;
          if (mime === 'application/pdf' || /\.pdf$/i.test(lowerName)) {
            addBucket('PDFs', b);
          } else if (
            mime === 'application/vnd.google-apps.form' ||
            mime === 'application/vnd.google-apps.drawing' ||
            mime === 'application/vnd.google-apps.site' ||
            mime === 'application/vnd.google-apps.script' ||
            mime === 'application/vnd.google-apps.jam'
          ) {
            addBucket('Forms & Drawings', b);
          } else if (
            mime.includes('zip') ||
            mime.includes('compressed') ||
            mime.includes('archive') ||
            mime.includes('tar') ||
            /\.(zip|rar|7z|tar|gz)$/i.test(lowerName)
          ) {
            addBucket('Archives (ZIP)', b);
          } else if (mime.startsWith('audio/')) {
            addBucket('Audio', b);
          } else if (/\.apk$/i.test(lowerName)) {
            addBucket('Android APKs', b);
          } else if (b >= 5 * 1024 * 1024 && fileName) {
            addBucket(fileName.length > 26 ? `${fileName.slice(0, 25)}…` : fileName, b);
          } else {
            addBucket('Other Files', b);
          }
        }
      }
      pageToken = payload.nextPageToken ? String(payload.nextPageToken) : '';
      if (!pageToken) break;
    }

    if (trashBytes > 0) {
      addBucket('Drive Trash', trashBytes);
    }

    const otherItems: NamedStorageItem[] = Array.from(otherBuckets.entries())
      .map(([name, info]) => ({
        name,
        gb: info.bytes / BYTES_PER_GB,
        count: info.count,
      }))
      .filter((x) => x.gb > 0)
      .sort((a, b) => b.gb - a.gb)
      .slice(0, 8);

    recentDriveCandidates.sort((a, b) => b.ms - a.ms);
    const recentActivity: AccountActivityEntry[] = recentDriveCandidates
      .slice(0, 4)
      .map((item) => ({
        id: item.id,
        source: 'drive',
        title: item.name,
        detail: item.mime.includes('spreadsheet')
          ? 'Google Sheets · Updated'
          : item.mime === 'application/vnd.google-apps.document'
            ? 'Google Docs · Updated'
            : item.mime === 'application/vnd.google-apps.presentation'
              ? 'Google Slides · Updated'
              : 'Drive · Edited/Added',
        timestampIso: item.modifiedTime,
      }));

    return {
      sheetsGb: sheetsBytes / BYTES_PER_GB,
      docsGb: docsBytes / BYTES_PER_GB,
      slidesGb: slidesBytes / BYTES_PER_GB,
      mediaGb: mediaBytes / BYTES_PER_GB,
      otherGb: otherTotalBytes / BYTES_PER_GB,
      otherItems,
      recentActivity,
    };
  } catch {
    return null;
  }
}

export async function fetchDriveQuotaWithAccessToken(
  accessToken: string,
  fallback?: {email?: string | null; displayName?: string | null; photoUrl?: string | null},
): Promise<DriveAccountLoginResult> {
  const aboutRes = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress,displayName,photoLink)',
    {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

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
  const safeTrashBytes = Number.isFinite(trashBytes) && trashBytes >= 0 ? trashBytes : 0;
  const breakdown = await computeDriveFileBreakdown(accessToken, safeTrashBytes);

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
    gmailGb: null,
    photosGb: null,
    sheetsGb: breakdown ? breakdown.sheetsGb : null,
    docsGb: breakdown ? breakdown.docsGb : null,
    slidesGb: breakdown ? breakdown.slidesGb : null,
    mediaGb: breakdown ? breakdown.mediaGb : null,
    otherGb: breakdown ? breakdown.otherGb : null,
    otherItems: breakdown ? breakdown.otherItems : [],
    recentActivity: breakdown ? breakdown.recentActivity : [],
    recentActivityCheckedIso: breakdown ? new Date().toISOString() : null,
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
    if (payload.gmailGb !== null) url.searchParams.set('gmailGb', String(payload.gmailGb));
    if (payload.photosGb !== null) url.searchParams.set('photosGb', String(payload.photosGb));
    if (payload.sheetsGb !== null) url.searchParams.set('sheetsGb', String(payload.sheetsGb));
    if (payload.docsGb !== null) url.searchParams.set('docsGb', String(payload.docsGb));
    if (payload.slidesGb !== null) url.searchParams.set('slidesGb', String(payload.slidesGb));
    if (payload.mediaGb !== null) url.searchParams.set('mediaGb', String(payload.mediaGb));
    if (payload.otherGb !== null) url.searchParams.set('otherGb', String(payload.otherGb));
    if (payload.otherItems && payload.otherItems.length > 0) {
      url.searchParams.set('otherItems', JSON.stringify(payload.otherItems.slice(0, 8)));
    }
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
  let otherItems: NamedStorageItem[] = [];
  const rawOtherItems = parsed.searchParams.get('otherItems');
  if (rawOtherItems) {
    try {
      otherItems = normalizeOtherItems(JSON.parse(rawOtherItems));
    } catch {
      otherItems = [];
    }
  }

  return {
    email,
    displayName: (parsed.searchParams.get('displayName') || '').trim(),
    photoUrl: (parsed.searchParams.get('photoUrl') || '').trim(),
    usedGb: Number.isFinite(usedGb) && usedGb >= 0 ? usedGb : 0,
    limitGb: Number.isFinite(limitGb) && limitGb > 0 ? limitGb : 15,
    driveGb: parseOptionalParamNumber(parsed, 'driveGb'),
    trashGb: parseOptionalParamNumber(parsed, 'trashGb'),
    photosMailGb: parseOptionalParamNumber(parsed, 'photosMailGb'),
    gmailGb: parseOptionalParamNumber(parsed, 'gmailGb'),
    photosGb: parseOptionalParamNumber(parsed, 'photosGb'),
    sheetsGb: parseOptionalParamNumber(parsed, 'sheetsGb'),
    docsGb: parseOptionalParamNumber(parsed, 'docsGb'),
    slidesGb: parseOptionalParamNumber(parsed, 'slidesGb'),
    mediaGb: parseOptionalParamNumber(parsed, 'mediaGb'),
    otherGb: parseOptionalParamNumber(parsed, 'otherGb'),
    otherItems,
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
  options?: {forceMail?: boolean},
): Promise<DriveAccountLoginResult> {
  if (!isValidLiveFeedUrl(feedUrl)) {
    throw new Error('Live Feed URL must start with https://script.google.com/macros/');
  }
  const url = new URL(feedUrl.trim());
  url.searchParams.set('t', String(Date.now()));
  if (options?.forceMail) {
    url.searchParams.set('forceMail', '1');
  }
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
    gmailGb: parseOptionalNumber(data.gmailGb),
    photosGb: parseOptionalNumber(data.photosGb),
    sheetsGb: parseOptionalNumber(data.sheetsGb),
    docsGb: parseOptionalNumber(data.docsGb),
    slidesGb: parseOptionalNumber(data.slidesGb),
    mediaGb: parseOptionalNumber(data.mediaGb),
    otherGb: parseOptionalNumber(data.otherGb),
    otherItems: normalizeOtherItems(data.otherItems),
    inactivityWarnings: Array.isArray(data.inactivityWarnings) ? data.inactivityWarnings : undefined,
    inactivityMailCheckedIso:
      typeof data.inactivityMailCheckedIso === 'string' ? data.inactivityMailCheckedIso : null,
    gmailError: typeof data.gmailError === 'string' && data.gmailError ? data.gmailError : undefined,
    recentActivity: normalizeRecentActivity(data.recentActivity),
    recentActivityCheckedIso:
      typeof data.recentActivityCheckedIso === 'string' ? data.recentActivityCheckedIso : null,
    checkedIso: String(data.checkedIso || new Date().toISOString()),
  };
}

export function normalizeInactivityWarnings(raw: unknown): InactivationMailWarning[] {
  if (!Array.isArray(raw)) return [];
  const out: InactivationMailWarning[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const w = item as Partial<InactivationMailWarning>;
    const subject = typeof w.subject === 'string' ? w.subject.trim() : '';
    if (!subject) continue;
    out.push({
      id: String(w.id || `${w.dateIso || 'na'}-${subject.slice(0, 24)}`),
      accountEmail: String(w.accountEmail || '').trim().toLowerCase(),
      subject,
      from: String(w.from || '').trim(),
      dateIso: String(w.dateIso || '').trim(),
      snippet: String(w.snippet || '').trim(),
      sourceInbox: String(w.sourceInbox || '').trim().toLowerCase(),
    });
  }
  return out;
}

export function applyInactivityWarningsToAccounts(
  accounts: ManagedGoogleAccount[],
  warnings: InactivationMailWarning[],
  checkedInboxes: string[],
  checkedIso: string,
): ManagedGoogleAccount[] {
  const checkedSet = new Set(checkedInboxes.map((e) => e.trim().toLowerCase()).filter(Boolean));
  return accounts.map((acc) => {
    if (acc.inactivationEmailTracked === false) {
      return acc;
    }
    const email = acc.email.trim().toLowerCase();
    const matched = warnings.filter((w) => {
      if (w.accountEmail && w.accountEmail === email) return true;
      if (!w.accountEmail && w.sourceInbox && w.sourceInbox === email) return true;
      const haystack = `${w.subject} ${w.snippet}`.toLowerCase();
      return haystack.includes(email);
    });

    const latest = [...matched].sort((a, b) =>
      (b.dateIso || '').localeCompare(a.dateIso || ''),
    )[0];

    const isCheckedAccount = checkedSet.has(email) || matched.length > 0;
    if (!isCheckedAccount && !latest) {
      return acc;
    }

    if (latest) {
      const dismissedDate = (acc.inactivationAlertDismissedAt || '').slice(0, 10);
      const isDismissedSameOrOlder =
        Boolean(dismissedDate) &&
        Boolean(latest.dateIso) &&
        latest.dateIso <= dismissedDate;

      return {
        ...acc,
        inactivationAlertDetected: !isDismissedSameOrOlder,
        inactivationAlertSubject: latest.subject,
        inactivationAlertDateIso: latest.dateIso,
        inactivationAlertSnippet: latest.snippet,
        inactivationAlertCheckedIso: checkedIso,
      };
    }

    // Inbox was scanned and returned zero warnings for this account
    return {
      ...acc,
      inactivationAlertDetected: false,
      inactivationAlertCheckedIso: checkedIso,
    };
  });
}

export const PER_ACCOUNT_QUOTA_SCRIPT_SNIPPET = `function doGet(e) {
  if (false) { DriveApp.getRootFolder(); GmailApp.getInboxThreads(0, 1); }
  var forceMail = Boolean(e && e.parameter && String(e.parameter.forceMail || '') === '1');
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
  var acctEmail = String(u.emailAddress || '').trim().toLowerCase();
  var used = Number(q.usage || 0), limit = Number(q.limit || 15 * gb);
  var drive = Number(q.usageInDrive || 0), trash = Number(q.usageInDriveTrash || 0);
  var photosMail = Math.max(0, used - drive);
  var gmailBytes = null, inactivityWarnings = [], gmailActivity = [], mailCheckedIso = null, gmailError = '';
  function readLatestMsg_(queryStr, srcType, fallbackTitle, maxRes) {
    try {
      var sr = UrlFetchApp.fetch('https://www.googleapis.com/gmail/v1/users/me/messages?maxResults=' + (maxRes || 1) + '&q=' + encodeURIComponent(queryStr), { headers: headers, muteHttpExceptions: true });
      if (sr.getResponseCode() < 200 || sr.getResponseCode() >= 300) return [];
      var sd = JSON.parse(sr.getContentText() || '{}');
      var list = sd.messages || [];
      if (!list.length) return [];
      var reqs = [];
      for (var x = 0; x < list.length; x++) {
        reqs.push({ url: 'https://www.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(list[x].id) + '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date', method: 'get', headers: headers, muteHttpExceptions: true });
      }
      var rps = UrlFetchApp.fetchAll(reqs), out = [];
      for (var y = 0; y < rps.length; y++) {
        if (rps[y].getResponseCode() < 200 || rps[y].getResponseCode() >= 300) continue;
        var md = JSON.parse(rps[y].getContentText() || '{}');
        var hs = (md.payload && md.payload.headers) || [];
        var sb = '', fr = '', to = '';
        for (var k = 0; k < hs.length; k++) {
          var nm = String(hs[k].name || '').toLowerCase();
          if (nm === 'subject') sb = String(hs[k].value || '');
          else if (nm === 'from') fr = String(hs[k].value || '');
          else if (nm === 'to') to = String(hs[k].value || '');
        }
        var tsIso = '';
        try { if (md.internalDate) tsIso = new Date(Number(md.internalDate)).toISOString(); } catch (e0) {}
        if (!tsIso) continue;
        var det = srcType === 'gmail_sent' ? ('Sent' + (to ? ' to ' + to.replace(/<[^>]+>/g, '').trim().slice(0, 28) : '')) : srcType === 'security_mail' ? 'Google Security Email' : ('Inbox' + (fr ? ' · ' + fr.replace(/<[^>]+>/g, '').trim().slice(0, 28) : ''));
        out.push({ id: String(md.id || ''), source: srcType, title: sb || fallbackTitle, detail: det, timestampIso: tsIso });
      }
      return out;
    } catch (eRead) { return []; }
  }
  function listGIds_(qStr, maxP) {
    var out = [], pt = '', okAll = true;
    for (var gp = 0; gp < (maxP || 7); gp++) {
      var u = 'https://www.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=500' + (qStr ? '&q=' + encodeURIComponent(qStr) : '') + (pt ? '&pageToken=' + encodeURIComponent(pt) : '');
      var lr = UrlFetchApp.fetch(u, { headers: headers, muteHttpExceptions: true });
      if (lr.getResponseCode() < 200 || lr.getResponseCode() >= 300) { okAll = false; break; }
      var ld = JSON.parse(lr.getContentText() || '{}'), ms = ld.messages || [];
      for (var gi = 0; gi < ms.length; gi++) if (ms[gi] && ms[gi].id) out.push(ms[gi].id);
      pt = ld.nextPageToken || '';
      if (!pt) break;
    }
    return { ids: out, ok: okAll && !pt };
  }
  function batchSumIds_(ids) {
    if (!ids.length) return { ok: true, bytes: 0, count: 0 };
    var sum = 0, cnt = 0, ch = 40;
    for (var st = 0; st < ids.length; st += ch) {
      var sl = ids.slice(st, st + ch), bnd = 'zb_' + st + '_' + Date.now(), pts = [];
      for (var sj = 0; sj < sl.length; sj++) {
        pts.push('--' + bnd + '\\r\\nContent-Type: application/http\\r\\nContent-Transfer-Encoding: binary\\r\\n\\r\\nGET /gmail/v1/users/me/messages/' + encodeURIComponent(sl[sj]) + '?format=minimal&fields=sizeEstimate\\r\\n');
      }
      var pl = pts.join('\\r\\n') + '\\r\\n--' + bnd + '--\\r\\n', br = null;
      for (var at = 0; at < 2; at++) {
        br = UrlFetchApp.fetch('https://www.googleapis.com/batch/gmail/v1', { method: 'post', contentType: 'multipart/mixed; boundary=' + bnd, headers: headers, payload: pl, muteHttpExceptions: true });
        var bc = br.getResponseCode(), bt = br.getContentText() || '';
        if (bc === 429 || (bc >= 200 && bc < 300 && /HTTP\\/1\\.[01]\\s+429/i.test(bt))) { Utilities.sleep(1000); continue; }
        break;
      }
      if (!br || br.getResponseCode() < 200 || br.getResponseCode() >= 300) return { ok: false, bytes: 0, count: 0 };
      var txt = br.getContentText() || '', rx = /"sizeEstimate"\\s*:\\s*(\\d+)/g, mt;
      while ((mt = rx.exec(txt)) !== null) { sum += Number(mt[1] || 0); cnt += 1; }
      if (st + ch < ids.length) Utilities.sleep(220);
    }
    return { ok: cnt > 0 || ids.length === 0, bytes: sum, count: cnt };
  }
  try {
    var pRes = UrlFetchApp.fetch('https://www.googleapis.com/gmail/v1/users/me/profile', { headers: headers, muteHttpExceptions: true });
    if (pRes.getResponseCode() < 200 || pRes.getResponseCode() >= 300) {
      var pErr = '';
      try { var pj = JSON.parse(pRes.getContentText() || '{}'); pErr = (pj.error && pj.error.message) || ''; } catch (ePj) {}
      gmailError = 'Gmail profile HTTP ' + pRes.getResponseCode() + (pErr ? ': ' + pErr : '');
    } else {
      var prof = JSON.parse(pRes.getContentText() || '{}');
      var mTotal = Number(prof.messagesTotal || 0), hId = String(prof.historyId || '');
      var sc = CacheService.getScriptCache(), sp = PropertiesService.getScriptProperties(), nowT = Date.now();
      var cRaw = sc.get('gmail_exact_v2') || sp.getProperty('GMAIL_EXACT_V2');
      var cObj = cRaw ? JSON.parse(cRaw) : null;
      if (mTotal === 0) gmailBytes = 0;
      else if (cObj && typeof cObj.b === 'number' && ((cObj.h === hId && cObj.t === mTotal) || (mTotal > 3000 && cObj.ts && nowT - Number(cObj.ts) < 900000))) gmailBytes = cObj.b;
      else if (mTotal <= 3000) {
        var ex = listGIds_('', 7);
        if (ex.ok && ex.ids.length) {
          var bs = batchSumIds_(ex.ids);
          if (bs.ok) gmailBytes = bs.bytes;
        }
      } else {
        var lg = listGIds_('larger:100K', 5), ls = batchSumIds_(lg.ids), avgSm = 22000;
        try {
          var smr = UrlFetchApp.fetch('https://www.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=40&q=' + encodeURIComponent('smaller:100K'), { headers: headers, muteHttpExceptions: true });
          if (smr.getResponseCode() >= 200 && smr.getResponseCode() < 300) {
            var smd = JSON.parse(smr.getContentText() || '{}'), smIds = (smd.messages || []).map(function (x) { return x.id; }).filter(Boolean);
            if (smIds.length) { var smb = batchSumIds_(smIds); if (smb.ok && smb.count) avgSm = smb.bytes / smb.count; }
          }
        } catch (eSm) {}
        if (ls.ok) gmailBytes = Math.round(ls.bytes + Math.max(0, mTotal - lg.ids.length) * avgSm);
      }
      if (gmailBytes !== null) {
        var sv = JSON.stringify({ h: hId, t: mTotal, b: gmailBytes, ts: nowT });
        try { sc.put('gmail_exact_v2', sv, 21600); sp.setProperty('GMAIL_EXACT_V2', sv); } catch (ePut) {}
      }
      var iRaw = !forceMail ? (sc.get('inact_mail_v2') || sp.getProperty('INACT_MAIL_V2')) : null;
      var iObj = iRaw ? JSON.parse(iRaw) : null;
      var weekMs = 7 * 24 * 60 * 60 * 1000;
      if (iObj && Array.isArray(iObj.w) && iObj.checkedIso && iObj.ts && (nowT - Number(iObj.ts)) < weekMs) {
        inactivityWarnings = iObj.w;
        mailCheckedIso = String(iObj.checkedIso);
      } else {
        var qStr = '(from:accounts.google.com OR "Inactive Google Account" OR "account will be deleted") ("inactive" OR "inactivity" OR "deleted")';
        var sRes = UrlFetchApp.fetch('https://www.googleapis.com/gmail/v1/users/me/messages?maxResults=8&q=' + encodeURIComponent(qStr), { headers: headers, muteHttpExceptions: true });
        if (sRes.getResponseCode() >= 200 && sRes.getResponseCode() < 300) {
          var sData = JSON.parse(sRes.getContentText() || '{}');
          var sList = sData.messages || [];
          if (sList.length > 0) {
            var mReqs = [];
            for (var mi = 0; mi < sList.length; mi++) {
              mReqs.push({ url: 'https://www.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(sList[mi].id) + '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date', method: 'get', headers: headers, muteHttpExceptions: true });
            }
            var mRps = UrlFetchApp.fetchAll(mReqs);
            for (var mk = 0; mk < mRps.length; mk++) {
              if (mRps[mk].getResponseCode() >= 200 && mRps[mk].getResponseCode() < 300) {
                var md = JSON.parse(mRps[mk].getContentText() || '{}');
                var hdrs = (md.payload && md.payload.headers) || [];
                var subj = '', frm = '', dtStr = '';
                for (var hi = 0; hi < hdrs.length; hi++) {
                  var hn = String(hdrs[hi].name || '').toLowerCase();
                  if (hn === 'subject') subj = String(hdrs[hi].value || '');
                  else if (hn === 'from') frm = String(hdrs[hi].value || '');
                  else if (hn === 'date') dtStr = String(hdrs[hi].value || '');
                }
                var snip = String(md.snippet || '');
                var emlMatch = (subj + ' ' + snip).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i);
                var mentioned = emlMatch ? emlMatch[0].toLowerCase() : acctEmail;
                var dIso = '';
                try { if (md.internalDate) dIso = new Date(Number(md.internalDate)).toISOString().slice(0, 10); } catch (e3) {}
                if (!dIso && dtStr) try { dIso = new Date(dtStr).toISOString().slice(0, 10); } catch (e4) {}
                inactivityWarnings.push({ id: String(md.id || ''), accountEmail: mentioned, subject: subj, from: frm, dateIso: dIso, snippet: snip, sourceInbox: acctEmail });
              }
            }
          }
          mailCheckedIso = new Date(nowT).toISOString();
          var iStr = JSON.stringify({ w: inactivityWarnings, checkedIso: mailCheckedIso, ts: nowT });
          try { sc.put('inact_mail_v2', iStr, 21600); sp.setProperty('INACT_MAIL_V2', iStr); } catch (eInPut) {}
        } else {
          var sErr = '';
          try { var sj = JSON.parse(sRes.getContentText() || '{}'); sErr = (sj.error && sj.error.message) || ''; } catch (eSj) {}
          gmailError = 'Gmail search HTTP ' + sRes.getResponseCode() + (sErr ? ': ' + sErr : '');
        }
      }
      var gaRaw = sc.get('recent_act_v1');
      var gaObj = gaRaw ? JSON.parse(gaRaw) : null;
      if (gaObj && gaObj.h === hId && gaObj.t === mTotal && Array.isArray(gaObj.a)) {
        gmailActivity = gaObj.a;
      } else {
        gmailActivity = gmailActivity
          .concat(readLatestMsg_('in:sent', 'gmail_sent', 'Sent email', 1))
          .concat(readLatestMsg_('in:inbox', 'gmail_received', 'Received email', 1))
          .concat(readLatestMsg_('from:no-reply@accounts.google.com ("security alert" OR "new sign-in" OR "signed in")', 'security_mail', 'Google security alert', 2));
        sc.put('recent_act_v1', JSON.stringify({ h: hId, t: mTotal, a: gmailActivity }), 21600);
      }
    }
  } catch (e) { gmailError = String(e && e.message ? e.message : e); }
  var sheets = 0, docs = 0, slides = 0, media = 0, other = 0, buckets = {}, pageToken = '', driveCands = [];
  function addB(n, bytes) {
    if (!bytes || bytes <= 0) return;
    if (!buckets[n]) buckets[n] = { bytes: 0, count: 0 };
    buckets[n].bytes += bytes; buckets[n].count += 1;
  }
  for (var p = 0; p < 5; p++) {
    var url = 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent('trashed = false') +
      '&fields=' + encodeURIComponent('nextPageToken,files(id,name,mimeType,quotaBytesUsed,size,modifiedTime)') +
      '&pageSize=1000' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    var res = JSON.parse(UrlFetchApp.fetch(url, { headers: headers }).getContentText());
    var files = res.files || [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], b = Number(f.quotaBytesUsed || f.size || 0), m = String(f.mimeType || '').toLowerCase(), fn = String(f.name || ''), ln = fn.toLowerCase();
      if (fn && f.modifiedTime && m !== 'application/vnd.google-apps.folder') {
        var modMs = Date.parse(f.modifiedTime);
        if (isFinite(modMs)) driveCands.push({ id: String(f.id || fn), title: fn, m: m, ts: String(f.modifiedTime), ms: modMs });
      }
      if (b <= 0) continue;
      if (m.indexOf('spreadsheet') !== -1 || m.indexOf('excel') !== -1 || m === 'text/csv') sheets += b;
      else if (m === 'application/vnd.google-apps.document' || m.indexOf('wordprocessingml') !== -1 || m === 'application/msword') docs += b;
      else if (m === 'application/vnd.google-apps.presentation' || m.indexOf('presentationml') !== -1 || m === 'application/vnd.ms-powerpoint') slides += b;
      else if (m.indexOf('image/') === 0 || m.indexOf('video/') === 0) { media += b; other += b; addB(m.indexOf('video/') === 0 ? 'Drive Videos' : 'Drive Photos', b); }
      else {
        other += b;
        if (m === 'application/pdf') addB('PDFs', b);
        else if (m.indexOf('form') !== -1 || m.indexOf('drawing') !== -1) addB('Forms & Drawings', b);
        else if (m.indexOf('zip') !== -1 || m.indexOf('archive') !== -1 || /\\.(zip|rar|7z)$/.test(ln)) addB('Archives (ZIP)', b);
        else if (m.indexOf('audio/') === 0) addB('Audio', b);
        else if (b >= 5 * 1024 * 1024 && fn) addB(fn.slice(0, 25), b);
        else addB('Other Files', b);
      }
    }
    pageToken = res.nextPageToken || '';
    if (!pageToken) break;
  }
  if (trash > 0) addB('Drive Trash', trash);
  var otherItems = Object.keys(buckets).map(function (k) {
    return { name: k, gb: buckets[k].bytes / gb, count: buckets[k].count };
  }).sort(function (a, b) { return b.gb - a.gb; }).slice(0, 8);
  driveCands.sort(function (a, b) { return b.ms - a.ms; });
  var recentActivity = driveCands.slice(0, 4).map(function (d) {
    return {
      id: d.id,
      source: 'drive',
      title: d.title,
      detail: d.m.indexOf('spreadsheet') !== -1 ? 'Google Sheets · Updated' : d.m === 'application/vnd.google-apps.document' ? 'Google Docs · Updated' : 'Drive · Edited/Added',
      timestampIso: d.ts
    };
  }).concat(gmailActivity);
  recentActivity.sort(function (a, b) { return (Date.parse(b.timestampIso) || 0) - (Date.parse(a.timestampIso) || 0); });
  recentActivity = recentActivity.slice(0, 8);
  var nowIso = new Date().toISOString();
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    email: acctEmail,
    displayName: String(u.displayName || ''),
    photoUrl: String(u.photoLink || ''),
    usedGb: used / gb,
    limitGb: limit > 0 ? limit / gb : 15,
    driveGb: drive / gb,
    trashGb: trash / gb,
    photosMailGb: photosMail / gb,
    gmailGb: gmailBytes !== null ? gmailBytes / gb : null,
    photosGb: gmailBytes !== null ? Math.max(0, photosMail - gmailBytes) / gb : null,
    sheetsGb: sheets / gb,
    docsGb: docs / gb,
    slidesGb: slides / gb,
    mediaGb: media / gb,
    otherGb: other / gb,
    otherItems: otherItems,
    inactivityWarnings: inactivityWarnings,
    inactivityMailCheckedIso: mailCheckedIso,
    gmailError: gmailError,
    recentActivity: recentActivity,
    recentActivityCheckedIso: nowIso,
    checkedIso: nowIso
  })).setMimeType(ContentService.MimeType.JSON);
}`;
