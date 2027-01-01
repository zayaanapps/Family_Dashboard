import {ArrowRight, Download, Loader2, Sparkles, X} from 'lucide-react';
import {useEffect} from 'react';
import type {AppUpdateState} from '../hooks/useAppUpdate';
import {useBackHandler} from '../utils/backNavigation';
import {formatApkSize} from '../utils/platform';

interface AppUpdatePromptProps {
  update: AppUpdateState;
}

export function AppUpdatePrompt({update}: AppUpdatePromptProps) {
  const {
    showPrompt,
    release,
    installedVersion,
    hasNativeInstaller,
    isDownloading,
    downloadProgress,
    downloadedBytes,
    installError,
    startSelfInstall,
    dismissPrompt,
    skipVersion,
  } = update;
  useBackHandler(Boolean(showPrompt && release), () => {
    if (!isDownloading) {
      dismissPrompt();
    }
    return true;
  });

  useEffect(() => {
    if (!showPrompt || !release) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDownloading) {
        dismissPrompt();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPrompt, release, isDownloading, dismissPrompt]);

  if (!showPrompt || !release) return null;

  const sizeLabel = formatApkSize(release.apkSizeBytes);
  const downloadedLabel = formatApkSize(downloadedBytes);
  const dateLabel = release.publishedAt
    ? new Date(release.publishedAt).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-3 pb-safe sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-title"
      onClick={dismissPrompt}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#e6f2f0] via-surface to-surface px-5 pt-5 pb-4">
          <div className="flex items-start justify-between gap-3">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-white shadow-sm">
              <Sparkles className="h-6 w-6" strokeWidth={1.9} />
            </span>
            {!isDownloading && (
              <button
                type="button"
                onClick={dismissPrompt}
                aria-label="Close update prompt"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <h2
            id="app-update-title"
            className="mt-3 text-base font-semibold tracking-tight text-ink"
          >
            {isDownloading ? 'Downloading update…' : 'New app update available'}
          </h2>

          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted tabular-nums">
            <span>v{installedVersion}</span>
            <ArrowRight className="h-3.5 w-3.5 text-accent" />
            <span className="font-semibold text-accent">v{release.version}</span>
            {sizeLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{sizeLabel}</span>
              </>
            )}
            {dateLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{dateLabel}</span>
              </>
            )}
          </p>
        </div>

        <div className="space-y-4 px-5 pb-5">
          {release.notes.length > 0 && !isDownloading && (
            <ul className="space-y-1.5 rounded-2xl border border-line-subtle bg-canvas/60 px-3.5 py-2.5 text-xs text-ink-muted">
              {release.notes.map((line, idx) => (
                <li key={idx} className="leading-snug">
                  {line}
                </li>
              ))}
            </ul>
          )}

          {isDownloading && (
            <div className="space-y-2 rounded-2xl border border-line-subtle bg-canvas/60 px-3.5 py-3">
              <div className="flex items-center justify-between text-xs font-medium text-ink tabular-nums">
                <span>
                  {downloadProgress >= 100
                    ? 'Opening installer…'
                    : 'Downloading inside app'}
                </span>
                <span>
                  {downloadProgress >= 0
                    ? `${downloadProgress}%`
                    : downloadedLabel || '…'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-150"
                  style={{
                    width: `${downloadProgress >= 0 ? Math.max(4, downloadProgress) : 45}%`,
                  }}
                />
              </div>
            </div>
          )}

          {installError && (
            <p
              role="alert"
              className="rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-3 py-2 text-xs text-[#9b3d2b]"
            >
              {installError}
            </p>
          )}

          <div className="space-y-2">
            <button
              type="button"
              disabled={isDownloading}
              onClick={() => {
                void startSelfInstall();
              }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover cursor-pointer disabled:opacity-75"
            >
              {isDownloading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {downloadProgress >= 100
                      ? 'Launching installer…'
                      : 'Downloading…'}
                  </span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>
                    {hasNativeInstaller
                      ? 'Download & install'
                      : 'Download APK'}
                  </span>
                </>
              )}
            </button>

            {!isDownloading && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={dismissPrompt}
                  className="min-h-[40px] rounded-xl border border-line bg-canvas px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
                >
                  Later
                </button>
                <button
                  type="button"
                  onClick={skipVersion}
                  className="min-h-[40px] rounded-xl border border-line bg-canvas px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  Skip version
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
