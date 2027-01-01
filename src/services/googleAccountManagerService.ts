import {getApp, getApps, initializeApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider, signInWithPopup, signOut} from 'firebase/auth';
import {familyFirebaseConfig} from '../config/firebase';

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

export interface ManagedGoogleAccount {
  id: string;
  email: string;
  label: string;
  tags: string[];
  lastActiveDateIso: string; // YYYY-MM-DD
  storageUsedGb: number | null;
  storageLimitGb: number;
  storageCheckedAt: string | null;
  notes: string;
}

const STORAGE_KEY = 'family_google_accounts_manager_v1';

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadManagedAccounts(): ManagedGoogleAccount[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ManagedGoogleAccount => Boolean(item && typeof item === 'object' && typeof (item as ManagedGoogleAccount).email === 'string'))
      .map((item) => ({
        id: item.id || `ga-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        email: item.email.trim().toLowerCase(),
        label: typeof item.label === 'string' ? item.label.trim() : '',
        tags: Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : [],
        lastActiveDateIso:
          typeof item.lastActiveDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.lastActiveDateIso)
            ? item.lastActiveDateIso
            : getTodayIsoDate(),
        storageUsedGb:
          typeof item.storageUsedGb === 'number' && Number.isFinite(item.storageUsedGb)
            ? Math.max(0, item.storageUsedGb)
            : null,
        storageLimitGb:
          typeof item.storageLimitGb === 'number' && Number.isFinite(item.storageLimitGb) && item.storageLimitGb > 0
            ? item.storageLimitGb
            : 15,
        storageCheckedAt: typeof item.storageCheckedAt === 'string' ? item.storageCheckedAt : null,
        notes: typeof item.notes === 'string' ? item.notes : '',
      }));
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
          ? 'Past 2 yr limit — sign in now'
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

/**
 * Checks real Google Drive storage quota for any Google account using an
 * isolated secondary Firebase Auth instance so checking a backup account
 * never switches or signs out the primary dashboard account.
 */
export async function fetchDriveStorageQuotaViaPopup(): Promise<{
  email: string;
  usedGb: number;
  limitGb: number;
}> {
  const quotaAppName = 'drive-quota-check';
  const existing = getApps().some((a) => a.name === quotaAppName);
  const quotaApp = existing ? getApp(quotaAppName) : initializeApp(familyFirebaseConfig, quotaAppName);
  const quotaAuth = getAuth(quotaApp);

  const quotaProvider = new GoogleAuthProvider();
  quotaProvider.addScope('https://www.googleapis.com/auth/drive.metadata.readonly');
  quotaProvider.setCustomParameters({prompt: 'select_account'});

  try {
    const result = await signInWithPopup(quotaAuth, quotaProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    if (!accessToken) {
      throw new Error('Could not obtain read-only Drive access token.');
    }

    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress)',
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
      user?: {emailAddress?: string};
      storageQuota?: {limit?: string; usage?: string};
    };
    const email = (data.user?.emailAddress || result.user.email || '').trim().toLowerCase();
    const usageBytes = Number(data.storageQuota?.usage || 0);
    const limitBytes = Number(data.storageQuota?.limit || 15 * 1024 * 1024 * 1024);
    const bytesPerGb = 1024 * 1024 * 1024;

    if (!email) {
      throw new Error('Could not determine Google account email.');
    }

    return {
      email,
      usedGb: Math.max(0, usageBytes / bytesPerGb),
      limitGb: limitBytes > 0 ? limitBytes / bytesPerGb : 15,
    };
  } finally {
    await signOut(quotaAuth).catch(() => {});
  }
}
