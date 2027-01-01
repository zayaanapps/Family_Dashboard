const SAVED_APPS_SCRIPT_URL_KEY = 'family_apps_script_drive_url_v1';

let activeGoogleEmail = '';

export function setActiveAppsScriptEmail(email: string | null | undefined): void {
  activeGoogleEmail = String(email || '').trim().toLowerCase();
}

export function getActiveAppsScriptEmail(): string {
  return activeGoogleEmail;
}

export const DEFAULT_APPS_SCRIPT_DRIVE_URL =
  'https://script.google.com/macros/s/AKfycbwV1Jt4xiO3vu96rsQ4JYVYzpVFfYlGODx78s4FTuVpS4WkPIrJ_rzk1IHSnG0fOyPt3w/exec';

const ENV_APPS_SCRIPT_URL =
  typeof import.meta.env.VITE_APPS_SCRIPT_DRIVE_URL === 'string'
    ? import.meta.env.VITE_APPS_SCRIPT_DRIVE_URL.trim()
    : '';

export function isValidAppsScriptUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/') &&
      parsed.pathname.endsWith('/exec')
    );
  } catch {
    return false;
  }
}

export function getEnvAppsScriptDriveUrl(): string | null {
  return isValidAppsScriptUrl(ENV_APPS_SCRIPT_URL) ? ENV_APPS_SCRIPT_URL : null;
}

export function getDefaultAppsScriptDriveUrl(): string {
  return getEnvAppsScriptDriveUrl() || DEFAULT_APPS_SCRIPT_DRIVE_URL;
}

export function getSavedAppsScriptDriveUrl(): string | null {
  try {
    const raw = window.localStorage.getItem(SAVED_APPS_SCRIPT_URL_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return isValidAppsScriptUrl(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

export function getAppsScriptDriveUrl(): string {
  return getSavedAppsScriptDriveUrl() || getDefaultAppsScriptDriveUrl();
}

export function saveAppsScriptDriveUrl(url: string): string {
  const trimmed = url.trim();
  if (!isValidAppsScriptUrl(trimmed)) {
    throw new Error(
      'Please enter a valid Google Apps Script Web App URL ending in /exec (https://script.google.com/macros/s/.../exec).',
    );
  }
  window.localStorage.setItem(SAVED_APPS_SCRIPT_URL_KEY, trimmed);
  return trimmed;
}

export function clearSavedAppsScriptDriveUrl(): void {
  try {
    window.localStorage.removeItem(SAVED_APPS_SCRIPT_URL_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export async function testAppsScriptDriveUrl(
  url: string,
): Promise<{rootFolderName: string}> {
  const trimmed = url.trim();
  if (!isValidAppsScriptUrl(trimmed)) {
    throw new Error(
      'URL must start with https://script.google.com/macros/s/ and end with /exec.',
    );
  }

  const pingUrl = `${trimmed}?action=ping`;
  const res = await fetch(pingUrl, {method: 'GET', cache: 'no-store'});
  if (!res.ok) {
    throw new Error(`Apps Script returned HTTP ${res.status}. Check Web App access is set to "Anyone".`);
  }
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    rootFolderName?: string;
  };
  if (!data?.ok) {
    throw new Error(data?.error || 'Apps Script responded with an error.');
  }
  return {rootFolderName: data.rootFolderName || 'Documents'};
}
