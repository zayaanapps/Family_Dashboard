export const APK_LATEST_RELEASE_URL =
  'https://github.com/zayaanapps/Family_Dashboard/releases/latest';

export const LIVE_WEB_APP_URL =
  'https://zayaanapps.github.io/Family_Dashboard/';

export const APK_VERSION_LABEL = '1.0.0';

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
