import './polyfills';
import {Component, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {OAuthAccountLoginPage} from './components/OAuthAccountLoginPage.tsx';
import './index.css';

// Clean up any legacy service workers and CacheStorage entries so the APK always loads fresh updates.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    })
    .catch(() => {
      // Ignore.
    });
}

if (typeof window !== 'undefined' && 'caches' in window) {
  caches
    .keys()
    .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    .catch(() => {
      // Ignore.
    });
}

// Temporary real-time check: detect newly deployed builds immediately even on existing APKs.
if (typeof window !== 'undefined' && import.meta.env.PROD) {
  const FRESH_RELOAD_KEY = '__family_dashboard_fresh_entry__';
  const CHECK_COOLDOWN_MS = 10_000;
  let lastCheckAt = 0;

  const extractModuleScript = (html: string): string | null => {
    const match = html.match(/<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/i);
    return match ? match[1].split('?')[0].split('/').pop() || null : null;
  };

  const getActiveModuleScript = (): string | null => {
    const script = document.querySelector('script[type="module"][src]');
    const src = script?.getAttribute('src');
    return src ? src.split('?')[0].split('/').pop() || null : null;
  };

  const checkForFreshBuild = async () => {
    const now = Date.now();
    if (now - lastCheckAt < CHECK_COOLDOWN_MS) return;
    lastCheckAt = now;

    const currentEntry = getActiveModuleScript();
    if (!currentEntry) return;

    try {
      const checkUrl = new URL(window.location.href);
      checkUrl.searchParams.set('__nc', String(now));
      const res = await fetch(checkUrl.toString(), {cache: 'no-store'});
      if (!res.ok) return;
      const html = await res.text();
      const remoteEntry = extractModuleScript(html);
      if (!remoteEntry || remoteEntry === currentEntry) return;

      if (window.sessionStorage.getItem(FRESH_RELOAD_KEY) === remoteEntry) {
        return;
      }
      window.sessionStorage.setItem(FRESH_RELOAD_KEY, remoteEntry);

      const reloadUrl = new URL(window.location.href);
      reloadUrl.searchParams.set('_r', String(now));
      window.location.replace(reloadUrl.toString());
    } catch {
      // Stay on current page if offline.
    }
  };

  void checkForFreshBuild();
  window.addEventListener('focus', () => {
    void checkForFreshBuild();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForFreshBuild();
    }
  });
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{children: ReactNode}, ErrorBoundaryState> {
  state: ErrorBoundaryState = {hasError: false, message: ''};

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected app error.',
    };
  }

  private handleResetAndReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // Ignore cleanup errors.
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-canvas px-5 text-center text-ink">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-sm">
            <h1 className="text-base font-semibold text-ink">Unable to open dashboard</h1>
            <p className="mt-1.5 text-xs text-ink-muted">
              {this.state.message || 'A cached file may be out of date.'}
            </p>
            <button
              type="button"
              onClick={() => void this.handleResetAndReload()}
              className="mt-4 min-h-[42px] w-full rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const isOAuthAccountLoginMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('oauthAccountLogin') === '1';

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    {isOAuthAccountLoginMode ? <OAuthAccountLoginPage /> : <App />}
  </AppErrorBoundary>,
);
