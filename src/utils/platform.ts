export const GITHUB_REPO_OWNER = 'zayaanapps';
export const GITHUB_REPO_NAME = 'Family_Dashboard';

export const APK_LATEST_RELEASE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const APK_LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;

export const LIVE_WEB_APP_URL =
  'https://zayaanapps.github.io/Family_Dashboard/';

export const APK_VERSION_LABEL = '1.0.24';

/**
 * Returns true when running inside the Capacitor Android WebView APK.
 * Normal browsers, desktop, and installed Chrome PWAs return false.
 */
export function isNativeAndroidApk(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  };
  if (typeof win.Capacitor?.isNativePlatform === 'function') {
    return win.Capacitor.isNativePlatform();
  }
  return win.Capacitor?.getPlatform?.() === 'android';
}

/**
 * Returns true only for visitors browsing the web app on an Android device
 * outside of the native Capacitor APK.
 */
export function isAndroidWebBrowser(): boolean {
  if (typeof navigator === 'undefined' || isNativeAndroidApk()) return false;
  return /Android/i.test(navigator.userAgent);
}

/**
 * Reads the installed APK version injected via Capacitor's appendUserAgent
 * ("FamilyDashboardAPK/1.0.14"), falling back to APK_VERSION_LABEL.
 */
export function getInstalledApkVersion(): string {
  if (typeof navigator === 'undefined') return APK_VERSION_LABEL;
  const match = navigator.userAgent.match(/FamilyDashboardAPK\/(\d+(?:\.\d+)*)/i);
  return match?.[1] ?? APK_VERSION_LABEL;
}

/**
 * Strips any leading "v" and compares numeric dot-separated versions.
 * Returns 1 if a > b, -1 if a < b, or 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);

  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function formatApkSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
}
