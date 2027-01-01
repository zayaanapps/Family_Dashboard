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

interface NativeLatestReleaseResult {
  tagName?: string;
  version?: string;
  name?: string;
  downloadUrl?: string;
  htmlUrl?: string;
  apkSizeBytes?: number;
}

interface NativeNotificationStatus {
  enabled?: boolean;
  permissionGranted?: boolean;
  channelEnabled?: boolean;
  sdkInt?: number;
}

interface NativeAppUpdaterPlugin {
  downloadAndInstall(options: {url: string}): Promise<{started?: boolean}>;
  checkLatestRelease?(): Promise<NativeLatestReleaseResult>;
  getNotificationStatus?(): Promise<NativeNotificationStatus>;
  requestNotificationPermission?(): Promise<NativeNotificationStatus>;
  openNotificationSettings?(): Promise<void>;
  notifyUpdateAvailable?(options: {
    tagName: string;
    version: string;
    note?: string;
    force?: boolean;
  }): Promise<{shown?: boolean}>;
  markVersionSkipped?(options: {tagName: string}): Promise<void>;
  consumePendingUpdateOpen?(): Promise<{shouldOpen?: boolean}>;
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
  hasNotificationSupport: boolean;
  notificationsEnabled: boolean;
  isDownloading: boolean;
  downloadProgress: number;
  downloadedBytes: number;
  installError: string | null;
  checkForUpdate: (options?: {manual?: boolean}) => Promise<void>;
  startSelfInstall: () => Promise<void>;
  enableNotifications: () => Promise<void>;
  openNotificationSettings: () => Promise<void>;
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
  const updaterPlugin = getNativeAppUpdater();
  const hasNativeInstaller = updaterPlugin !== null;
  const hasNotificationSupport = Boolean(
    updaterPlugin && typeof updaterPlugin.requestNotificationPermission === 'function',
  );
  const installedVersion = getInstalledApkVersion();

  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [release, setRelease] = useState<AppReleaseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);

  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [permissionCheckedOnce, setPermissionCheckedOnce] = useState(false);

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [installError, setInstallError] = useState<string | null>(null);

  const listenerRef = useRef<PluginListenerHandle | null>(null);

  const refreshNotificationStatus = useCallback(async () => {
    const updater = getNativeAppUpdater();
    if (!updater || typeof updater.getNotificationStatus !== 'function') return;
    try {
      const res = await updater.getNotificationStatus();
      setNotificationsEnabled(Boolean(res?.enabled));
    } catch {
      // Ignore on older APKs.
    }
  }, []);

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

  const fetchStaticApkMetadata = useCallback(async (): Promise<AppReleaseInfo | null> => {
    const candidates = ['latest-apk.json', 'apk-version.json'];
    for (const filename of candidates) {
      try {
        const url = `${import.meta.env.BASE_URL}${filename}?t=${Date.now()}`;
        const res = await fetch(url, {cache: 'no-store'});
        if (!res.ok) continue;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('json')) {
          const text = await res.text();
          if (text.trim().startsWith('<')) continue;
          const data = JSON.parse(text) as Record<string, unknown>;
          const parsed = parseStaticManifest(data);
          if (parsed) return parsed;
          continue;
        }
        const data = (await res.json()) as Record<string, unknown>;
        const parsed = parseStaticManifest(data);
        if (parsed) return parsed;
      } catch {
        // Try next candidate manifest.
      }
    }
    return null;
  }, []);

  function parseStaticManifest(data: Record<string, unknown>): AppReleaseInfo | null {
    const rawTag = typeof data.tagName === 'string' ? data.tagName.trim() : '';
    const version =
      typeof data.version === 'string' && data.version.trim()
        ? data.version.trim().replace(/^v/i, '')
        : rawTag.match(/(\d+(?:\.\d+)*)/)?.[1] ?? rawTag.replace(/^v/i, '');
    if (!version) return null;
    const notes = Array.isArray(data.notes)
      ? data.notes.filter((n): n is string => typeof n === 'string' && Boolean(n.trim()))
      : parseReleaseNotes(data.body);
    const htmlUrl = isSafeGithubUrl(data.htmlUrl)
      ? data.htmlUrl
      : APK_LATEST_RELEASE_URL;
    const downloadUrl = isSafeGithubUrl(data.downloadUrl)
      ? data.downloadUrl
      : `${APK_LATEST_RELEASE_URL}/download/Family-Dashboard.apk`;

    return {
      tagName: rawTag || `v${version}`,
      version,
      name:
        typeof data.name === 'string' && data.name.trim()
          ? data.name.trim()
          : `Family Dashboard v${version}`,
      notes,
      publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : null,
      downloadUrl,
      apkSizeBytes:
        typeof data.apkSizeBytes === 'number' && Number.isFinite(data.apkSizeBytes)
          ? data.apkSizeBytes
          : 0,
      htmlUrl,
    };
  }

  const fetchNativeRelease = useCallback(async (): Promise<AppReleaseInfo | null> => {
    const updater = getNativeAppUpdater();
    if (!updater || typeof updater.checkLatestRelease !== 'function') {
      return null;
    }
    try {
      const data = await updater.checkLatestRelease();
      const rawTag = typeof data.tagName === 'string' ? data.tagName.trim() : '';
      const version =
        typeof data.version === 'string' && data.version.trim()
          ? data.version.trim().replace(/^v/i, '')
          : rawTag.replace(/^v/i, '');
      if (!version) return null;
      const htmlUrl = isSafeGithubUrl(data.htmlUrl)
        ? data.htmlUrl
        : APK_LATEST_RELEASE_URL;
      const downloadUrl = isSafeGithubUrl(data.downloadUrl)
        ? data.downloadUrl
        : `${APK_LATEST_RELEASE_URL}/download/Family-Dashboard.apk`;

      return {
        tagName: rawTag || `v${version}`,
        version,
        name:
          typeof data.name === 'string' && data.name.trim()
            ? data.name.trim()
            : `Family Dashboard v${version}`,
        notes: [],
        publishedAt: null,
        downloadUrl,
        apkSizeBytes:
          typeof data.apkSizeBytes === 'number' && Number.isFinite(data.apkSizeBytes)
            ? data.apkSizeBytes
            : 0,
        htmlUrl,
      };
    } catch {
      return null;
    }
  }, []);

  const checkForUpdate = useCallback(
    async (options?: {manual?: boolean}) => {
      if (!isApk) return;
      const manual = options?.manual ?? false;
      setStatus('checking');
      setError(null);
      setInstallError(null);

      try {
        const [staticInfo, nativeInfo] = await Promise.all([
          fetchStaticApkMetadata(),
          fetchNativeRelease(),
        ]);

        let info: AppReleaseInfo | null = null;
        if (staticInfo && nativeInfo) {
          info =
            compareVersions(nativeInfo.version, staticInfo.version) > 0
              ? {
                  ...nativeInfo,
                  notes: staticInfo.notes,
                  publishedAt: staticInfo.publishedAt,
                }
              : staticInfo;
        } else {
          info = nativeInfo ?? staticInfo;
        }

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
              'GitHub API rate limit reached on this network. Please try again in a little while.',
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
          Boolean(info.version) &&
          compareVersions(info.version, installedVersion) > 0;

        if (isNewer) {
          setStatus('available');
          const skipped = getSkippedTag();
          if (manual || skipped !== info.tagName) {
            setShowPrompt(true);
            const updater = getNativeAppUpdater();
            if (updater && typeof updater.notifyUpdateAvailable === 'function') {
              void updater
                .notifyUpdateAvailable({
                  tagName: info.tagName,
                  version: info.version,
                  note: info.notes[0] ?? '',
                  force: false,
                })
                .catch(() => {
                  // Native notification is optional.
                });
            }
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
    [isApk, installedVersion, fetchStaticApkMetadata, fetchNativeRelease],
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

  const enableNotifications = useCallback(async () => {
    const updater = getNativeAppUpdater();
    if (!updater) return;
    try {
      if (typeof updater.requestNotificationPermission === 'function') {
        const res = await updater.requestNotificationPermission();
        const enabled = Boolean(res?.enabled);
        setNotificationsEnabled(enabled);
        setPermissionCheckedOnce(true);
        if (!enabled && res?.permissionGranted === false && typeof updater.openNotificationSettings === 'function') {
          await updater.openNotificationSettings();
        } else if (!enabled && res?.channelEnabled === false && typeof updater.openNotificationSettings === 'function') {
          await updater.openNotificationSettings();
        }
        return;
      }
      if (typeof updater.openNotificationSettings === 'function') {
        await updater.openNotificationSettings();
      }
    } catch {
      // Ignore settings launch failures.
    }
  }, []);

  const openNotificationSettings = useCallback(async () => {
    const updater = getNativeAppUpdater();
    if (!updater || typeof updater.openNotificationSettings !== 'function') return;
    try {
      await updater.openNotificationSettings();
    } catch {
      // Ignore.
    }
  }, []);

  useEffect(() => {
    if (!isApk) return;
    void refreshNotificationStatus();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshNotificationStatus();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const win = window as unknown as {
      __onApkUpdateNotificationTap?: () => void;
    };
    const handleTap = () => {
      const updater = getNativeAppUpdater();
      if (updater && typeof updater.consumePendingUpdateOpen === 'function') {
        void updater.consumePendingUpdateOpen().catch(() => {});
      }
      void checkForUpdate({manual: true});
    };
    win.__onApkUpdateNotificationTap = handleTap;

    const updater = getNativeAppUpdater();
    if (updater && typeof updater.consumePendingUpdateOpen === 'function') {
      void updater
        .consumePendingUpdateOpen()
        .then((res) => {
          if (res?.shouldOpen) {
            void checkForUpdate({manual: true});
          }
        })
        .catch(() => {});
    }

    const timer = window.setTimeout(() => {
      void checkForUpdate({manual: false});
    }, 900);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      if (win.__onApkUpdateNotificationTap === handleTap) {
        delete win.__onApkUpdateNotificationTap;
      }
    };
  }, [isApk, checkForUpdate, refreshNotificationStatus]);

  // Ask once after initial launch only if we have not requested before and notifications are off.
  useEffect(() => {
    if (!isApk || !hasNotificationSupport || permissionCheckedOnce || notificationsEnabled) {
      return;
    }
    const timer = window.setTimeout(() => {
      setPermissionCheckedOnce(true);
      try {
        const key = 'family_apk_notif_prompted_v1';
        if (window.localStorage.getItem(key)) return;
        window.localStorage.setItem(key, '1');
      } catch {
        return;
      }
      const updater = getNativeAppUpdater();
      if (updater && typeof updater.requestNotificationPermission === 'function') {
        void updater
          .requestNotificationPermission()
          .then((res) => {
            setNotificationsEnabled(Boolean(res?.enabled));
          })
          .catch(() => {});
      }
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [isApk, hasNotificationSupport, permissionCheckedOnce, notificationsEnabled]);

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
      const updater = getNativeAppUpdater();
      if (updater && typeof updater.markVersionSkipped === 'function') {
        void updater.markVersionSkipped({tagName: release.tagName}).catch(() => {});
      }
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
    hasNotificationSupport,
    notificationsEnabled,
    isDownloading,
    downloadProgress,
    downloadedBytes,
    installError,
    checkForUpdate,
    startSelfInstall,
    enableNotifications,
    openNotificationSettings,
    openPrompt,
    dismissPrompt,
    skipVersion,
  };
}
