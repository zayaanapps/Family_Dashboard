import {useCallback, useEffect, useRef, useState} from 'react';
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

interface DownloadProgressEvent {
  percent?: number;
  downloadedBytes?: number;
  totalBytes?: number;
}

interface PluginListenerHandle {
  remove: () => Promise<void> | void;
}

interface NativeAppUpdaterPlugin {
  downloadAndInstall(options: {url: string}): Promise<{started?: boolean}>;
  checkLatestRelease?(): Promise<{
    tagName?: string;
    htmlUrl?: string;
    downloadUrl?: string;
  }>;
  addListener?(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): PluginListenerHandle | Promise<PluginListenerHandle>;
}

function getNativeAppUpdater(): NativeAppUpdaterPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeAppUpdater?: NativeAppUpdaterPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeAppUpdater;
  if (
    win.Capacitor?.isNativePlatform?.() &&
    plugin &&
    typeof plugin.downloadAndInstall === 'function'
  ) {
    return plugin;
  }
  return null;
}

export interface AppUpdateState {
  status: UpdateStatus;
  installedVersion: string;
  release: AppReleaseInfo | null;
  error: string | null;
  lastCheckedAt: Date | null;
  showPrompt: boolean;
  isApk: boolean;
  hasNativeInstaller: boolean;
  isDownloading: boolean;
  downloadProgress: number;
  downloadedBytes: number;
  installError: string | null;
  checkForUpdate: (options?: {manual?: boolean}) => Promise<void>;
  startSelfInstall: () => Promise<void>;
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
        parsed.hostname.endsWith('.github.com') ||
        parsed.hostname.endsWith('.githubusercontent.com'))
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
  const hasNativeInstaller = getNativeAppUpdater() !== null;
  const installedVersion = getInstalledApkVersion();

  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [release, setRelease] = useState<AppReleaseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [installError, setInstallError] = useState<string | null>(null);

  const listenerRef = useRef<PluginListenerHandle | null>(null);

  useEffect(() => {
    const updater = getNativeAppUpdater();
    if (!updater || typeof updater.addListener !== 'function') return;

    let active = true;
    try {
      const maybeHandle = updater.addListener('downloadProgress', (ev) => {
        if (!active) return;
        if (typeof ev.percent === 'number') {
          setDownloadProgress(ev.percent);
        }
        if (typeof ev.downloadedBytes === 'number') {
          setDownloadedBytes(ev.downloadedBytes);
        }
      });

      void Promise.resolve(maybeHandle)
        .then((handle) => {
          if (!handle || typeof handle.remove !== 'function') return;
          if (!active) {
            void handle.remove();
          } else {
            listenerRef.current = handle;
          }
        })
        .catch(() => {
          // Progress events are optional.
        });
    } catch {
      // Progress events are optional.
    }

    return () => {
      active = false;
      if (listenerRef.current && typeof listenerRef.current.remove === 'function') {
        try {
          void listenerRef.current.remove();
        } catch {
          // Ignore.
        }
        listenerRef.current = null;
      }
    };
  }, []);

  const checkForUpdate = useCallback(
    async (options?: {manual?: boolean}) => {
      if (!isApk) return;
      const manual = options?.manual ?? false;
      setStatus('checking');
      setError(null);
      setInstallError(null);

      try {
        let info: AppReleaseInfo | null = null;
        let latestVersion = '';

        // 1. Primary: same-origin static manifest deployed by GitHub Actions (zero API rate limit, zero CORS).
        try {
          const manifestUrl = `${import.meta.env.BASE_URL}latest-apk.json?t=${Date.now()}`;
          const manifestRes = await fetch(manifestUrl, {cache: 'no-store'});
          if (manifestRes.ok) {
            const m = (await manifestRes.json()) as {
              tagName?: unknown;
              name?: unknown;
              body?: unknown;
              publishedAt?: unknown;
              htmlUrl?: unknown;
              downloadUrl?: unknown;
              apkSizeBytes?: unknown;
            };
            const rawTag = typeof m.tagName === 'string' ? m.tagName.trim() : '';
            if (rawTag) {
              const versionMatch = rawTag.match(/(\d+(?:\.\d+)*)/);
              latestVersion = versionMatch?.[1] ?? '';
              const htmlUrl = isSafeGithubUrl(m.htmlUrl)
                ? m.htmlUrl
                : APK_LATEST_RELEASE_URL;
              const downloadUrl = isSafeGithubUrl(m.downloadUrl) ? m.downloadUrl : htmlUrl;
              info = {
                tagName: rawTag,
                version: latestVersion || rawTag,
                name:
                  typeof m.name === 'string' && m.name.trim()
                    ? m.name.trim()
                    : `Family Dashboard ${rawTag}`,
                notes: parseReleaseNotes(m.body),
                publishedAt: typeof m.publishedAt === 'string' ? m.publishedAt : null,
                downloadUrl,
                apkSizeBytes: typeof m.apkSizeBytes === 'number' ? m.apkSizeBytes : 0,
                htmlUrl,
              };
            }
          }
        } catch {
          // Fall through to native redirect check.
        }

        // 2. Fallback / fresh-tag check: native HTTP 302 redirect (never hits GitHub API rate limit).
        const manifestIsNewer =
          Boolean(info) &&
          Boolean(latestVersion) &&
          compareVersions(latestVersion, installedVersion) > 0;
        if (!manifestIsNewer) {
          const updater = getNativeAppUpdater();
          if (updater && typeof updater.checkLatestRelease === 'function') {
            try {
              const nativeRelease = await updater.checkLatestRelease();
              const rawTag =
                typeof nativeRelease.tagName === 'string' ? nativeRelease.tagName.trim() : '';
              if (rawTag) {
                const versionMatch = rawTag.match(/(\d+(?:\.\d+)*)/);
                const nativeVersion = versionMatch?.[1] ?? '';
                if (!info || (nativeVersion && compareVersions(nativeVersion, latestVersion) > 0)) {
                  latestVersion = nativeVersion;
                  const htmlUrl = isSafeGithubUrl(nativeRelease.htmlUrl)
                    ? nativeRelease.htmlUrl
                    : APK_LATEST_RELEASE_URL;
                  const downloadUrl = isSafeGithubUrl(nativeRelease.downloadUrl)
                    ? nativeRelease.downloadUrl
                    : htmlUrl;
                  info = {
                    tagName: rawTag,
                    version: nativeVersion || rawTag,
                    name: `Family Dashboard ${rawTag}`,
                    notes: [],
                    publishedAt: null,
                    downloadUrl,
                    apkSizeBytes: 0,
                    htmlUrl,
                  };
                }
              }
            } catch {
              // Keep manifest info if available, otherwise fall through to GitHub REST API.
            }
          }
        }

        // 3. Last resort: GitHub REST API.
        if (!info) {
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

          if (res.status === 403 || res.status === 429) {
            throw new Error(
              'Update service is temporarily busy (rate limit). Please try again shortly.',
            );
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
          latestVersion = versionMatch?.[1] ?? '';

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

          info = {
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
        }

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
    [isApk, installedVersion],
  );

  const startSelfInstall = useCallback(async () => {
    if (!isApk || !release || isDownloading) return;
    const updater = getNativeAppUpdater();
    if (!updater) {
      // Older APK without native installer — trigger direct APK download without opening GitHub page.
      const link = document.createElement('a');
      link.href = release.downloadUrl;
      link.setAttribute('download', 'Family-Dashboard.apk');
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setShowPrompt(false);
      return;
    }

    setIsDownloading(true);
    setDownloadProgress(0);
    setDownloadedBytes(0);
    setInstallError(null);
    try {
      await updater.downloadAndInstall({url: release.downloadUrl});
      // Android package installer sheet is now on top.
      setDownloadProgress(100);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not download or start the installer.';
      setInstallError(msg);
    } finally {
      setIsDownloading(false);
    }
  }, [isApk, release, isDownloading]);

  useEffect(() => {
    if (!isApk) return;
    const timer = window.setTimeout(() => {
      void checkForUpdate({manual: false});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isApk, checkForUpdate]);

  const openPrompt = useCallback(() => {
    if (release) {
      setInstallError(null);
      setShowPrompt(true);
    }
  }, [release]);

  const dismissPrompt = useCallback(() => {
    if (isDownloading) return;
    setShowPrompt(false);
  }, [isDownloading]);

  const skipVersion = useCallback(() => {
    if (isDownloading) return;
    if (release) {
      saveSkippedTag(release.tagName);
    }
    setShowPrompt(false);
  }, [release, isDownloading]);

  return {
    status,
    installedVersion,
    release,
    error,
    lastCheckedAt,
    showPrompt,
    isApk,
    hasNativeInstaller,
    isDownloading,
    downloadProgress,
    downloadedBytes,
    installError,
    checkForUpdate,
    startSelfInstall,
    openPrompt,
    dismissPrompt,
    skipVersion,
  };
}
