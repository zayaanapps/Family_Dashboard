import {Download, Share, X} from 'lucide-react';
import {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {isNativeAndroidApk} from '../utils/platform';

interface PWAInstallButtonProps {
  variant?: 'icon' | 'row';
}

export function PWAInstallButton({variant = 'icon'}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isNativeAndroidApk()) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install app"
          title="Install app"
          className="inline-flex h-10 min-w-[40px] items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-2.5 text-xs font-medium text-accent transition-colors hover:bg-accent/15 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-4 w-4" strokeWidth={2} />
          <span className="hidden sm:inline">Install</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="flex w-full min-h-[48px] items-center justify-between gap-3 rounded-xl bg-accent px-3.5 py-2.5 text-left text-sm font-medium text-white transition-colors hover:bg-accent-hover active:scale-[0.99] cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Download className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span>{isIOS ? 'Add to Home Screen' : 'Install Family & Life'}</span>
          </span>
          <span className="text-xs text-white/80 whitespace-nowrap">
            {isIOS ? 'Guide' : 'WebAPK'}
          </span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="ios-install-title" className="text-base font-semibold text-ink">
                Install on iPhone or iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-ink-muted">
              <li className="flex items-center gap-2">
                <span className="font-semibold text-ink tabular-nums">1.</span>
                <span>
                  Tap <strong className="font-medium text-ink">Share</strong>{' '}
                  <Share className="inline h-3.5 w-3.5 align-text-bottom text-accent" /> in Safari.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="font-semibold text-ink tabular-nums">2.</span>
                <span>
                  Select <strong className="font-medium text-ink">Add to Home Screen</strong>.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full min-h-[44px] rounded-xl bg-surface-muted px-4 py-2 text-sm font-medium text-ink hover:bg-line cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
