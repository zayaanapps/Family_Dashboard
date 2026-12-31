import {useCallback, useEffect, useState} from 'react';
import {
  APK_LATEST_RELEASE_API_URL,
  APK_LATEST_RELEASE_URL,
  compareVersions,
  getInstalledApkVersion,
  isNativeAndroidApk,
} from '../utils/platform';

const SKIPPED_VERSION_KEY = 'family_apk_skipped_release';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'error';

export interface AppReleaseInfo {
  tagName: string;
  version: string;
  name: string;
  notes: string[];
  publishedAt: string | null;
  downloadUrl: string;
  apkSizeBytes: number;
  htmlUrl: string;
}

export interface AppUpdateState {
  status: UpdateStatus;
  installedVersion: string;
  release: AppReleaseInfo | null;
  error: string | null;
  lastCheckedAt: Date | null;
  showPrompt: boolean;
  isApk: boolean;
  checkForUpdate: (options?: {manual?: boolean}) => Promise<void>;
  openPrompt: () => void;
  dismissPrompt: () => void;
  skipVersion: () => void;
}

function getSkippedTag(): string | null {
  try {
    return window.localStorage.getItem(SKIPPED_VERSION_KEY);
  } catch {
    return null;
  }
}

function saveSkippedTag(tag: string) {
  try {
    window.localStorage.setItem(SKIPPED_VERSION_KEY, tag);
  } catch {
    // Ignore storage errors.
  }
}

function isSafeGithubUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' ||
        parsed.hostname === 'objects.githubusercontent.com' ||
        parsed.hostname.endsWith('.github.com'))
    );
  } catch {
    return false;
  }
}

function parseReleaseNotes(body: unknown): string[] {
  if (typeof body !== 'string') return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*]\s*/, '').replace(/\*\*/g, '').replace(/`/g, '').trim())
    .filter(Boolean)
    .slice(0, 5);
}

export function useAppUpdate(): AppUpdateState {
  const isApk = isNativeAndroidApk();
  const installedVersion = getInstalledApkVersion();

  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [release, setRelease] = useState<AppReleaseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);

  const checkForUpdate = useCallback(
    async (options?: {manual?: boolean}) => {
      const manual = options?.manual ?? false;
      setStatus('checking');
      setError(null);

      // Also ask the browser/WebView to refresh the PWA service worker when manually checking.
      if (manual && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((reg) => reg.update()));
        } catch {
          // Non-fatal.
        }
      }

      try {
        const res = await fetch(APK_LATEST_RELEASE_API_URL, {
          cache: 'no-store',
          headers: {Accept: 'application/vnd.github+json'},
        });

        if (res.status === 404) {
          setRelease(null);
          setStatus('up_to_date');
          setLastCheckedAt(new Date());
          return;
        }

        if (!res.ok) {
          throw new Error(`Could not check updates (${res.status}).`);
        }

        const data = (await res.json()) as {
          tag_name?: unknown;
          name?: unknown;
          body?: unknown;
          published_at?: unknown;
          html_url?: unknown;
          assets?: Array<{
            name?: unknown;
            browser_download_url?: unknown;
            size?: unknown;
          }>;
        };

        const rawTag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
        if (!rawTag) {
          setRelease(null);
          setStatus('up_to_date');
          setLastCheckedAt(new Date());
          return;
        }

        const versionMatch = rawTag.match(/(\d+(?:\.\d+)*)/);
        const latestVersion = versionMatch?.[1] ?? '';

        const assets = Array.isArray(data.assets) ? data.assets : [];
        const apkAsset =
          assets.find(
            (a) =>
              typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'),
          ) ?? assets[0];

        const htmlUrl = isSafeGithubUrl(data.html_url)
          ? data.html_url
          : APK_LATEST_RELEASE_URL;
        const downloadUrl =
          apkAsset && isSafeGithubUrl(apkAsset.browser_download_url)
            ? apkAsset.browser_download_url
            : htmlUrl;

        const info: AppReleaseInfo = {
          tagName: rawTag,
          version: latestVersion || rawTag,
          name:
            typeof data.name === 'string' && data.name.trim()
              ? data.name.trim()
              : `Family Dashboard ${rawTag}`,
          notes: parseReleaseNotes(data.body),
          publishedAt:
            typeof data.published_at === 'string' ? data.published_at : null,
          downloadUrl,
          apkSizeBytes:
            apkAsset && typeof apkAsset.size === 'number' ? apkAsset.size : 0,
          htmlUrl,
        };

        setRelease(info);
        setLastCheckedAt(new Date());

        const isNewer =
          Boolean(latestVersion) &&
          compareVersions(latestVersion, installedVersion) > 0;

        if (isNewer) {
          setStatus('available');
          const skipped = getSkippedTag();
          if (manual || skipped !== info.tagName) {
            setShowPrompt(true);
          }
        } else {
          setStatus('up_to_date');
          if (manual) {
            setShowPrompt(false);
          }
        }
      } catch (err) {
        setStatus('error');
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to check for updates right now.',
        );
      }
    },
    [installedVersion],
  );

  // Automatically check GitHub Releases on app opening when running inside the Android APK.
  useEffect(() => {
    if (!isApk) return;
    const timer = window.setTimeout(() => {
      void checkForUpdate({manual: false});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isApk, checkForUpdate]);

  const openPrompt = useCallback(() => {
    if (release) {
      setShowPrompt(true);
    }
  }, [release]);

  const dismissPrompt = useCallback(() => {
    setShowPrompt(false);
  }, []);

  const skipVersion = useCallback(() => {
    if (release) {
      saveSkippedTag(release.tagName);
    }
    setShowPrompt(false);
  }, [release]);

  return {
    status,
    installedVersion,
    release,
    error,
    lastCheckedAt,
    showPrompt,
    isApk,
    checkForUpdate,
    openPrompt,
    dismissPrompt,
    skipVersion,
  };
}
