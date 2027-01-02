/**
 * Per-user storage & session metadata helpers.
 * Keeps all device-local data (profile, Google Account vault, Adhan settings,
 * device photo sync, task lists, Drive prefs, dashboard state) isolated per signed-in user
 * so switching accounts never mixes or leaks another user's records.
 *
 * NOTE: Never store raw OAuth access tokens on disk — only non-sensitive profile/session metadata.
 */

const ACTIVE_USER_EMAIL_KEY = 'zayaan_active_user_email_v1';
const SAVED_SESSIONS_KEY = 'zayaan_user_sessions_v1';

export interface SavedUserSessionRecord {
  email: string;
  displayName: string;
  photoURL: string;
  platform: 'web' | 'apk';
  lastLoginAtIso: string;
  lastSeenAtIso: string;
}

let inMemoryActiveEmail: string | null = null;

export function normalizeUserKey(email?: string | null): string {
  const clean = (email ?? '').trim().toLowerCase();
  return clean && clean.includes('@') ? clean : 'guest';
}

export function getActiveUserEmail(): string | null {
  if (inMemoryActiveEmail !== null) {
    return inMemoryActiveEmail || null;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_USER_EMAIL_KEY) || '';
    const clean = raw.trim().toLowerCase();
    inMemoryActiveEmail = clean && clean.includes('@') ? clean : '';
    return inMemoryActiveEmail || null;
  } catch {
    return null;
  }
}

export function setActiveUserEmail(email?: string | null): void {
  const clean = (email ?? '').trim().toLowerCase();
  const valid = clean && clean.includes('@') ? clean : '';
  inMemoryActiveEmail = valid;
  if (typeof window === 'undefined') return;
  try {
    if (valid) {
      window.localStorage.setItem(ACTIVE_USER_EMAIL_KEY, valid);
    } else {
      window.localStorage.removeItem(ACTIVE_USER_EMAIL_KEY);
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export function getScopedStorageKey(baseKey: string, emailOverride?: string | null): string {
  const target = emailOverride !== undefined ? emailOverride : getActiveUserEmail();
  const scope = normalizeUserKey(target);
  return `${baseKey}::${scope}`;
}

export function readUserScopedItem(
  baseKey: string,
  legacyKey?: string,
  emailOverride?: string | null,
): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const targetEmail = emailOverride !== undefined ? emailOverride : getActiveUserEmail();
    const scope = normalizeUserKey(targetEmail);
    const scopedKey = `${baseKey}::${scope}`;
    const existing = window.localStorage.getItem(scopedKey);
    if (existing !== null) {
      return existing;
    }

    if (legacyKey) {
      const legacyVal = window.localStorage.getItem(legacyKey);
      if (legacyVal !== null) {
        const claimKey = `${legacyKey}__claimed_by`;
        const claimedBy = window.localStorage.getItem(claimKey);
        if (!claimedBy || claimedBy === scope) {
          window.localStorage.setItem(scopedKey, legacyVal);
          if (scope !== 'guest') {
            window.localStorage.setItem(claimKey, scope);
          }
          return legacyVal;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function writeUserScopedItem(
  baseKey: string,
  value: string,
  emailOverride?: string | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    const scopedKey = getScopedStorageKey(baseKey, emailOverride);
    window.localStorage.setItem(scopedKey, value);
  } catch {
    // Ignore storage quota errors.
  }
}

export function removeUserScopedItem(baseKey: string, emailOverride?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const scopedKey = getScopedStorageKey(baseKey, emailOverride);
    window.localStorage.removeItem(scopedKey);
  } catch {
    // Ignore errors.
  }
}

function loadAllSavedSessions(): Record<string, SavedUserSessionRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SAVED_SESSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SavedUserSessionRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordUserSessionRecord(params: {
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
  platform: 'web' | 'apk';
  isFreshLogin?: boolean;
}): SavedUserSessionRecord | null {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return null;

  const nowIso = new Date().toISOString();
  const all = loadAllSavedSessions();
  const existing = all[cleanEmail];
  const record: SavedUserSessionRecord = {
    email: cleanEmail,
    displayName: (params.displayName ?? existing?.displayName ?? '').trim(),
    photoURL: (params.photoURL ?? existing?.photoURL ?? '').trim(),
    platform: params.platform,
    lastLoginAtIso: params.isFreshLogin
      ? nowIso
      : existing?.lastLoginAtIso || nowIso,
    lastSeenAtIso: nowIso,
  };
  all[cleanEmail] = record;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SAVED_SESSIONS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota errors.
    }
  }
  return record;
}

export function getSavedUserSessionRecord(email?: string | null): SavedUserSessionRecord | null {
  const target = (email ?? getActiveUserEmail() ?? '').trim().toLowerCase();
  if (!target) return null;
  const all = loadAllSavedSessions();
  return all[target] || null;
}

export function getAllSavedUserSessions(): SavedUserSessionRecord[] {
  return Object.values(loadAllSavedSessions()).sort((a, b) =>
    (b.lastSeenAtIso || '').localeCompare(a.lastSeenAtIso || ''),
  );
}
