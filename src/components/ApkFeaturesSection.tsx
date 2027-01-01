import {
  Bell,
  BellOff,
  Check,
  Download,
  ExternalLink,
  RefreshCw,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {AppUpdateState} from '../hooks/useAppUpdate';
import {
  DEFAULT_APK_INFO,
  fetchLatestApkInfo,
  type LatestApkInfo,
} from '../utils/latestApk';
import {APK_LATEST_RELEASE_URL, formatApkSize} from '../utils/platform';

interface AppUpdateCardProps {
  appUpdate: AppUpdateState;
}

export function AppUpdateCard({appUpdate}: AppUpdateCardProps) {
  if (!appUpdate.isApk) return null;

  const checkedLabel = appUpdate.lastCheckedAt
    ? appUpdate.lastCheckedAt.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;
  const apkSize = formatApkSize(appUpdate.release?.apkSizeBytes);

  return (
    <div className="rounded-2xl border border-line bg-canvas/55 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            {appUpdate.status === 'available' ? (
              <Sparkles className="h-4 w-4" />
            ) : (
              <Smartphone className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-ink">App Updates</h3>
            <p className="text-[11px] text-ink-soft tabular-nums">
              Installed v{appUpdate.installedVersion}
              {checkedLabel ? ` · Checked ${checkedLabel}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void appUpdate.checkForUpdate({manual: true})}
          disabled={appUpdate.status === 'checking' || appUpdate.isDownloading}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-accent ${
              appUpdate.status === 'checking' ? 'animate-spin' : ''
            }`}
          />
          <span>{appUpdate.status === 'checking' ? 'Checking…' : 'Check'}</span>
        </button>
      </div>

      {appUpdate.status === 'available' && appUpdate.release && (
        <div className="rounded-xl border border-accent/25 bg-surface p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-accent">
              Update v{appUpdate.release.version} ready
            </span>
            {apkSize && (
              <span className="text-[11px] text-ink-soft tabular-nums">{apkSize}</span>
            )}
          </div>
          {appUpdate.release.notes.length > 0 && (
            <p className="line-clamp-2 text-[11px] leading-snug text-ink-muted">
              {appUpdate.release.notes[0]}
            </p>
          )}
          <button
            type="button"
            onClick={() => appUpdate.openPrompt()}
            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {appUpdate.hasNativeInstaller
                ? 'Download & install inside app'
                : 'Download APK'}
            </span>
          </button>
        </div>
      )}

      {appUpdate.status === 'up_to_date' && (
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-accent">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>You’re on the latest version (v{appUpdate.installedVersion}).</span>
        </p>
      )}

      {appUpdate.status === 'error' && appUpdate.error && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-[#9b3d2b]" role="alert">
            {appUpdate.error}
          </p>
          <a
            href={APK_LATEST_RELEASE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
          >
            <span>Open GitHub Releases</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {appUpdate.status === 'idle' && (
        <p className="text-[11px] text-ink-muted">
          Tap Check to look for a newer Android APK release in-app.
        </p>
      )}

      {appUpdate.hasNotificationSupport && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-line-subtle bg-surface px-2.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                appUpdate.notificationsEnabled
                  ? 'bg-accent-soft text-accent'
                  : 'bg-surface-muted text-ink-soft'
              }`}
            >
              {appUpdate.notificationsEnabled ? (
                <Bell className="h-3.5 w-3.5" />
              ) : (
                <BellOff className="h-3.5 w-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-ink">Update notifications</p>
              <p className="truncate text-[10.5px] text-ink-soft">
                {appUpdate.notificationsEnabled
                  ? 'On · checks in background'
                  : 'Off · enable to get APK alerts'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void (appUpdate.notificationsEnabled
                ? appUpdate.openNotificationSettings()
                : appUpdate.enableNotifications())
            }
            className={`inline-flex min-h-[32px] shrink-0 items-center rounded-lg px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              appUpdate.notificationsEnabled
                ? 'border border-line bg-canvas text-ink-muted hover:bg-surface-muted hover:text-ink'
                : 'bg-accent text-white hover:bg-accent-hover'
            }`}
          >
            {appUpdate.notificationsEnabled ? 'Settings' : 'Turn on'}
          </button>
        </div>
      )}
    </div>
  );
}

export function AppDownloadCard() {
  const [apkInfo, setApkInfo] = useState<LatestApkInfo>(DEFAULT_APK_INFO);

  useEffect(() => {
    let active = true;
    void fetchLatestApkInfo().then((info) => {
      if (active) setApkInfo(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const apkSize = formatApkSize(apkInfo.apkSizeBytes);
  const metaParts = [apkInfo.version ? `v${apkInfo.version}` : '', apkSize].filter(Boolean);

  return (
    <div className="rounded-2xl border border-line bg-canvas/55 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Smartphone className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-ink">Download Android APK</h3>
            <p className="text-[11px] text-ink-soft tabular-nums">
              {metaParts.length > 0
                ? metaParts.join(' · ')
                : 'Install for faster photos & native Google Drive'}
            </p>
          </div>
        </div>

        <a
          href={apkInfo.downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover active:scale-[0.98]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download</span>
        </a>
      </div>

      <p className="text-[11px] text-ink-muted">
        Faster viewing, offline-friendly home screen icon, and direct file actions on Android.
      </p>
    </div>
  );
}
