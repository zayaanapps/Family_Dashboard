import {useCallback, useEffect, useState} from 'react';
import {isNativeAndroidApk} from '../utils/platform';

export type TextScale = 'compact' | 'normal' | 'large';

interface AppPreferences {
  hapticsEnabled: boolean;
  textScale: TextScale;
}

const PREFS_KEY = 'family_dashboard_prefs_v1';

const DEFAULT_PREFS: AppPreferences = {
  hapticsEnabled: true,
  textScale: 'normal',
};

function loadPrefs(): AppPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : DEFAULT_PREFS.hapticsEnabled,
      textScale:
        parsed.textScale === 'compact' ||
        parsed.textScale === 'normal' ||
        parsed.textScale === 'large'
          ? parsed.textScale
          : DEFAULT_PREFS.textScale,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function useAppPreferences() {
  const [prefs, setPrefs] = useState<AppPreferences>(loadPrefs);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wakeLockSentinel, setWakeLockSentinel] = useState<{
    release: () => Promise<void>;
    addEventListener: (type: string, listener: () => void) => void;
  } | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors.
    }
    document.documentElement.dataset.textScale = prefs.textScale;
  }, [prefs]);

  useEffect(() => {
    setWakeLockSupported(
      typeof navigator !== 'undefined' && 'wakeLock' in navigator,
    );
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (wakeLockSentinel) {
        void wakeLockSentinel.release().catch(() => {});
      }
    };
  }, [wakeLockSentinel]);

  const setHapticsEnabled = useCallback((enabled: boolean) => {
    setPrefs((prev) => ({...prev, hapticsEnabled: enabled}));
  }, []);

  const setTextScale = useCallback((textScale: TextScale) => {
    setPrefs((prev) => ({...prev, textScale}));
  }, []);

  const triggerHaptic = useCallback(
    (durationMs = 10) => {
      if (!prefs.hapticsEnabled || !isNativeAndroidApk()) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(durationMs);
        } catch {
          // Ignore vibrate restrictions.
        }
      }
    },
    [prefs.hapticsEnabled],
  );

  const toggleWakeLock = useCallback(async () => {
    const nav = navigator as unknown as {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener: (type: string, listener: () => void) => void;
        }>;
      };
    };
    if (!nav.wakeLock) return false;

    try {
      if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        setWakeLockSentinel(null);
        setWakeLockActive(false);
        return true;
      }
      const sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        setWakeLockActive(false);
        setWakeLockSentinel(null);
      });
      setWakeLockSentinel(sentinel);
      setWakeLockActive(true);
      return true;
    } catch {
      setWakeLockActive(false);
      return false;
    }
  }, [wakeLockSentinel]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by WebView configuration.
    }
  }, []);

  return {
    prefs,
    setHapticsEnabled,
    setTextScale,
    triggerHaptic,
    wakeLockActive,
    wakeLockSupported,
    toggleWakeLock,
    isFullscreen,
    toggleFullscreen,
  };
}
