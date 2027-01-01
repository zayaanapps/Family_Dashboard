import {Download, Smartphone, X} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {useBackHandler} from '../utils/backNavigation';
import {
  APK_LATEST_RELEASE_URL,
  formatApkSize,
  isAndroidWebBrowser,
} from '../utils/platform';

const DISMISSED_KEY = 'zayaan_android_apk_prompt_dismissed';

interface LatestApkInfo {
  tagName: string;
  version: string;
  downloadUrl: string;
  apkSizeBytes: number;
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

function readDismissed(): {tag: string; at: number} | null {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {tag?: unknown; at?: unknown};
    if (typeof parsed.tag === 'string' && typeof parsed.at === 'number') {
      return {tag: parsed.tag, at: parsed.at};
    }
    return null;
  } catch {
    return null;
  }
}

function saveDismissed(tag: string) {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify({tag, at: Date.now()}));
  } catch {
    // Ignore storage errors.
  }
}

export function AndroidApkBanner() {
  const isAndroidWeb = isAndroidWebBrowser();
  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState(false);
  const [apkInfo, setApkInfo] = useState<LatestApkInfo>({
    tagName: '',
    version: '',
    downloadUrl: APK_LATEST_RELEASE_URL,
    apkSizeBytes: 0,
  });
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isAndroidWeb) return;

    let active = true;
    const load = async () => {
      let resolved: LatestApkInfo = {
        tagName: '',
        version: '',
        downloadUrl: APK_LATEST_RELEASE_URL,
        apkSizeBytes: 0,
      };

      try {
        const res = await fetch(`${import.meta.env.BASE_URL}latest-apk.json?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const data = (await res.json()) as {
            tagName?: unknown;
            downloadUrl?: unknown;
            htmlUrl?: unknown;
            apkSizeBytes?: unknown;
          };
          const tag = typeof data.tagName === 'string' ? data.tagName.trim() : '';
          const version = tag.match(/(\d+(?:\.\d+)*)/)?.[1] ?? tag;
          const url = isSafeGithubUrl(data.downloadUrl)
            ? data.downloadUrl
            : isSafeGithubUrl(data.htmlUrl)
              ? data.htmlUrl
              : APK_LATEST_RELEASE_URL;
          resolved = {
            tagName: tag,
            version,
            downloadUrl: url,
            apkSizeBytes: typeof data.apkSizeBytes === 'number' ? data.apkSizeBytes : 0,
          };
        }
      } catch {
        // Keep safe fallback link to the latest release page.
      }

      if (!active) return;

      const dismissed = readDismissed();
      const sevenDays = 7 * 24 * 60 * 60 * 1000;
      const alreadyDismissedSameTag =
        dismissed &&
        ((resolved.tagName && dismissed.tag === resolved.tagName) ||
          (!resolved.tagName && Date.now() - dismissed.at < sevenDays));

      if (alreadyDismissedSameTag) return;

      setApkInfo(resolved);
      setVisible(true);
    };

    const timer = window.setTimeout(() => void load(), 500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isAndroidWeb]);

  useEffect(() => {
    if (!visible) return;
    const raf = window.requestAnimationFrame(() => setShown(true));
    return () => window.cancelAnimationFrame(raf);
  }, [visible]);

  const handleDismiss = useCallback(() => {
    saveDismissed(apkInfo.tagName);
    setShown(false);
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = window.setTimeout(() => setVisible(false), 240);
  }, [apkInfo.tagName]);

  useBackHandler(Boolean(isAndroidWeb && visible), () => {
    handleDismiss();
    return true;
  });

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, handleDismiss]);

  if (!isAndroidWeb || !visible) return null;

  const sizeLabel = formatApkSize(apkInfo.apkSizeBytes);
  const metaLabel = [apkInfo.version ? `v${apkInfo.version}` : '', sizeLabel]
    .filter(Boolean)
    .join(' · ');

  return (
    <aside
      aria-label="Download Android app"
      className={`pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-40 flex justify-center px-3 transition-all duration-300 ease-out sm:bottom-5 ${
        shown ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
      }`}
    >
      <div className="pointer-events-auto flex w-full max-w-[24rem] items-center gap-2.5 overflow-hidden rounded-2xl border border-accent/20 bg-surface/95 p-2.5 shadow-[0_12px_30px_-8px_rgba(15,118,110,0.22),0_4px_12px_-4px_rgba(18,24,24,0.08)] backdrop-blur-md">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-[#0b5b55] text-white shadow-sm ring-1 ring-white/25">
          <Smartphone className="h-[19px] w-[19px]" strokeWidth={2} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[13px] font-bold leading-tight tracking-tight text-ink">
            Get the Android App
          </p>
          <p className="mt-0.5 truncate text-[11px] leading-tight text-ink-muted tabular-nums">
            {metaLabel ? `Faster & smoother · ${metaLabel}` : 'Faster photos & smoother feel'}
          </p>
        </div>

        <a
          href={apkInfo.downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleDismiss}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover active:scale-[0.97]"
        >
          <Download className="h-3.5 w-3.5" strokeWidth={2.3} />
          <span>Get</span>
        </a>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss app download suggestion"
          className="-ml-1 inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </aside>
  );
}
