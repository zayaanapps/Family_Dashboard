import {
  Check,
  Download,
  HardDrive,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Share2,
  Smartphone,
  Sparkles,
  Sun,
  Type,
  Vibrate,
} from 'lucide-react';
import {useState} from 'react';
import type {TextScale} from '../hooks/useAppPreferences';
import type {AppUpdateState} from '../hooks/useAppUpdate';
import {formatApkSize, LIVE_WEB_APP_URL} from '../utils/platform';

export interface ApkControlsProps {
  hapticsEnabled: boolean;
  onToggleHaptics: (enabled: boolean) => void;
  textScale: TextScale;
  onChangeTextScale: (scale: TextScale) => void;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  onToggleWakeLock: () => Promise<boolean>;
  isFullscreen: boolean;
  onToggleFullscreen: () => Promise<void>;
  onTriggerHaptic: () => void;
  appUpdate: AppUpdateState;
  onOpenDrive?: () => void;
  onCloseMenu?: () => void;
}

const TEXT_OPTIONS: Array<{id: TextScale; label: string}> = [
  {id: 'compact', label: 'Compact'},
  {id: 'normal', label: 'Normal'},
  {id: 'large', label: 'Large'},
];

interface AppUpdateCardProps {
  appUpdate: AppUpdateState;
  onTriggerHaptic?: () => void;
  onCloseMenu?: () => void;
}

export function AppUpdateCard({
  appUpdate,
  onTriggerHaptic,
  onCloseMenu,
}: AppUpdateCardProps) {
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
              {appUpdate.isApk
                ? `Installed v${appUpdate.installedVersion}`
                : `Latest build v${appUpdate.release?.version ?? appUpdate.installedVersion}`}
              {checkedLabel ? ` · Checked ${checkedLabel}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onTriggerHaptic?.();
            void appUpdate.checkForUpdate({manual: true});
          }}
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
            onClick={() => {
              onTriggerHaptic?.();
              onCloseMenu?.();
              appUpdate.openPrompt();
            }}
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
        <p className="text-[11px] text-[#9b3d2b]" role="alert">
          {appUpdate.error}
        </p>
      )}

      {appUpdate.status === 'idle' && (
        <p className="text-[11px] text-ink-muted">
          Tap Check to look for a newer Android APK release in-app.
        </p>
      )}
    </div>
  );
}

export function ApkControlsContent({
  hapticsEnabled,
  onToggleHaptics,
  textScale,
  onChangeTextScale,
  wakeLockActive,
  wakeLockSupported,
  onToggleWakeLock,
  isFullscreen,
  onToggleFullscreen,
  onTriggerHaptic,
  appUpdate,
  onOpenDrive,
  onCloseMenu,
}: ApkControlsProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2600);
  };

  const handleShare = async () => {
    onTriggerHaptic();
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Family Dashboard',
          text: 'Open our Family Dashboard app:',
          url: LIVE_WEB_APP_URL,
        });
        return;
      } catch {
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(LIVE_WEB_APP_URL);
      showNotice('App link copied.');
    } catch {
      showNotice('Unable to copy link.');
    }
  };

  const handleRefreshCache = async () => {
    onTriggerHaptic();
    setRefreshing(true);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
      }
    } catch {
      // Reload even if cache clearing fails.
    }
    window.location.reload();
  };

  return (
    <div className="space-y-3">
      <AppUpdateCard
        appUpdate={appUpdate}
        onTriggerHaptic={onTriggerHaptic}
        onCloseMenu={onCloseMenu}
      />

      {/* Quick Shortcuts */}
      <div className={onOpenDrive ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2'}>
        {onOpenDrive && (
          <button
            type="button"
            onClick={() => {
              onTriggerHaptic();
              onCloseMenu?.();
              onOpenDrive();
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
          >
            <HardDrive className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="truncate">Drive</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleShare()}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
        >
          <Share2 className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="truncate">Share</span>
        </button>
        <button
          type="button"
          onClick={() => void handleRefreshCache()}
          disabled={refreshing}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer disabled:opacity-60"
        >
          {refreshing ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 shrink-0 text-accent" />
          )}
          <span className="truncate">Reload</span>
        </button>
      </div>

      {/* Device Controls */}
      <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle bg-canvas/40">
        <li>
          <button
            type="button"
            role="switch"
            aria-checked={hapticsEnabled}
            onClick={() => {
              const next = !hapticsEnabled;
              onToggleHaptics(next);
              if (next && typeof navigator.vibrate === 'function') {
                try {
                  navigator.vibrate(12);
                } catch {
                  // Ignore.
                }
              }
            }}
            className="flex w-full min-h-[46px] items-center justify-between gap-3 px-3 py-2 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-xs font-medium text-ink">
              <Vibrate className="h-4 w-4 text-ink-muted" />
              <span>Haptic tap feedback</span>
            </span>
            <span
              className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                hapticsEnabled ? 'bg-accent justify-end' : 'bg-line justify-start'
              }`}
              aria-hidden="true"
            >
              <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
            </span>
          </button>
        </li>

        {wakeLockSupported && (
          <li>
            <button
              type="button"
              role="switch"
              aria-checked={wakeLockActive}
              onClick={async () => {
                onTriggerHaptic();
                const ok = await onToggleWakeLock();
                if (!ok) {
                  showNotice('Keep screen on is unavailable here.');
                }
              }}
              className="flex w-full min-h-[46px] items-center justify-between gap-3 px-3 py-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-medium text-ink">
                <Sun className="h-4 w-4 text-ink-muted" />
                <span>Keep screen awake</span>
              </span>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  wakeLockActive ? 'bg-accent justify-end' : 'bg-line justify-start'
                }`}
                aria-hidden="true"
              >
                <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </li>
        )}

        <li>
          <button
            type="button"
            onClick={() => {
              onTriggerHaptic();
              void onToggleFullscreen();
            }}
            className="flex w-full min-h-[46px] items-center justify-between gap-3 px-3 py-2 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-xs font-medium text-ink">
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4 text-ink-muted" />
              ) : (
                <Maximize2 className="h-4 w-4 text-ink-muted" />
              )}
              <span>{isFullscreen ? 'Exit full screen' : 'Full screen mode'}</span>
            </span>
            <span className="text-[11px] text-ink-soft">
              {isFullscreen ? 'On' : 'Off'}
            </span>
          </button>
        </li>

        <li>
          <div className="flex min-h-[48px] items-center justify-between gap-2 px-3 py-2">
            <span className="flex items-center gap-2.5 text-xs font-medium text-ink">
              <Type className="h-4 w-4 text-ink-muted" />
              <span>Text size</span>
            </span>
            <div className="flex items-center gap-0.5 rounded-lg bg-surface-muted p-0.5">
              {TEXT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onTriggerHaptic();
                    onChangeTextScale(opt.id);
                  }}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    textScale === opt.id
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </li>
      </ul>

      {notice && (
        <p className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-accent">
          <Check className="h-3.5 w-3.5" />
          <span>{notice}</span>
        </p>
      )}
    </div>
  );
}

export function ApkFeaturesSection(props: ApkControlsProps) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-ink">App Menu &amp; Controls</h2>
        <span className="text-[11px] text-ink-soft tabular-nums">
          v{props.appUpdate.installedVersion}
        </span>
      </div>
      <ApkControlsContent {...props} />
    </section>
  );
}
