import {
  AlarmClock,
  BatteryCharging,
  Bell,
  CheckCircle2,
  Image as ImageIcon,
  ShieldCheck,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {
  getNativeAdhanAlarmPlugin,
  loadAdhanSettings,
  syncNativeAdhanAlarms,
} from '../services/adhanAlarmService';
import {getNativeDevicePhotosPlugin} from '../services/devicePhotoSyncService';
import {isNativeAndroidApk} from '../utils/platform';
import {BottomSheet} from './BottomSheet';

interface NativeUpdaterPermissionsBridge {
  getNotificationStatus?: () => Promise<{
    enabled?: boolean;
    permissionGranted?: boolean;
    channelEnabled?: boolean;
  }>;
  requestNotificationPermission?: () => Promise<{
    enabled?: boolean;
    permissionGranted?: boolean;
    channelEnabled?: boolean;
  }>;
  openNotificationSettings?: () => Promise<void>;
}

function getNativeUpdaterBridge(): NativeUpdaterPermissionsBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeAppUpdater?: NativeUpdaterPermissionsBridge;
      };
    };
  };
  if (!win.Capacitor?.isNativePlatform?.()) return null;
  return win.Capacitor.Plugins?.NativeAppUpdater ?? null;
}

interface PermissionCheckState {
  checked: boolean;
  alarmAllowed: boolean;
  notificationsAllowed: boolean;
  notificationRuntimeGranted: boolean;
  batteryUnrestricted: boolean;
  photosAllowed: boolean;
  webPermission: NotificationPermission | 'unsupported';
}

interface StartupPermissionsSheetProps {
  onPermissionsGranted?: () => void;
}

export function StartupPermissionsSheet({
  onPermissionsGranted,
}: StartupPermissionsSheetProps) {
  const isApk = isNativeAndroidApk();
  const [open, setOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<'alarm' | 'notif' | 'battery' | 'photos' | null>(null);
  const [allDoneNotice, setAllDoneNotice] = useState(false);
  const [state, setState] = useState<PermissionCheckState>({
    checked: false,
    alarmAllowed: true,
    notificationsAllowed: true,
    notificationRuntimeGranted: true,
    batteryUnrestricted: true,
    photosAllowed: true,
    webPermission:
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported',
  });

  const dismissedThisLaunchRef = useRef(false);
  const autoPromptedNotifRef = useRef(false);
  const syncedOnCompleteRef = useRef(false);
  const openRef = useRef(open);
  const onPermissionsGrantedRef = useRef(onPermissionsGranted);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    onPermissionsGrantedRef.current = onPermissionsGranted;
  }, [onPermissionsGranted]);

  const checkAllPermissions = useCallback(
    async (isInitialLaunchCheck = false) => {
      if (isApk) {
        const alarmPlugin = getNativeAdhanAlarmPlugin();
        const updaterBridge = getNativeUpdaterBridge();
        const photosPlugin = getNativeDevicePhotosPlugin();

        let alarmAllowed = true;
        let batteryUnrestricted = true;
        let notificationsAllowed = true;
        let notificationRuntimeGranted = true;
        let photosAllowed = true;

        try {
          if (alarmPlugin && typeof alarmPlugin.canScheduleExactAlarms === 'function') {
            const res = await alarmPlugin.canScheduleExactAlarms();
            alarmAllowed = res?.allowed !== false;
          }
        } catch {
          // Keep default if unavailable on older OS.
        }

        try {
          if (alarmPlugin && typeof alarmPlugin.isIgnoringBatteryOptimizations === 'function') {
            const res = await alarmPlugin.isIgnoringBatteryOptimizations();
            batteryUnrestricted = res?.allowed !== false;
          }
        } catch {
          // Keep default if unavailable.
        }

        try {
          if (photosPlugin && typeof photosPlugin.getPhotoPermissionStatus === 'function') {
            const res = await photosPlugin.getPhotoPermissionStatus();
            photosAllowed = Boolean(res?.granted);
          }
        } catch {
          // Keep default if unavailable on older APK.
        }

        try {
          if (updaterBridge && typeof updaterBridge.getNotificationStatus === 'function') {
            const res = await updaterBridge.getNotificationStatus();
            notificationsAllowed = Boolean(res?.enabled);
            notificationRuntimeGranted = res?.permissionGranted !== false;
          }
        } catch {
          // Keep default if unavailable.
        }

        // Automatically trigger Android 13+ runtime notification prompt right on startup when missing.
        if (
          isInitialLaunchCheck &&
          !autoPromptedNotifRef.current &&
          !notificationRuntimeGranted &&
          updaterBridge &&
          typeof updaterBridge.requestNotificationPermission === 'function'
        ) {
          autoPromptedNotifRef.current = true;
          try {
            const reqRes = await updaterBridge.requestNotificationPermission();
            notificationsAllowed = Boolean(reqRes?.enabled);
            notificationRuntimeGranted = reqRes?.permissionGranted !== false;
          } catch {
            // Fall through to sheet UI.
          }
        }

        const missingAny =
          !alarmAllowed || !notificationsAllowed || !batteryUnrestricted || !photosAllowed;

        setState({
          checked: true,
          alarmAllowed,
          notificationsAllowed,
          notificationRuntimeGranted,
          batteryUnrestricted,
          photosAllowed,
          webPermission: 'unsupported',
        });

        if (missingAny) {
          syncedOnCompleteRef.current = false;
          setAllDoneNotice(false);
          if (!dismissedThisLaunchRef.current) {
            setOpen(true);
          }
        } else {
          if (openRef.current && !syncedOnCompleteRef.current) {
            syncedOnCompleteRef.current = true;
            setAllDoneNotice(true);
            void syncNativeAdhanAlarms(loadAdhanSettings()).catch(() => {});
            onPermissionsGrantedRef.current?.();
            window.setTimeout(() => {
              setOpen(false);
              setAllDoneNotice(false);
            }, 900);
          }
        }
        return;
      }

      // Web browser fallback: check Notification permission when supported.
      if (typeof window === 'undefined' || !('Notification' in window)) {
        setState((prev) => ({
          ...prev,
          checked: true,
          webPermission: 'unsupported',
        }));
        return;
      }

      const perm = Notification.permission;
      setState({
        checked: true,
        alarmAllowed: true,
        notificationsAllowed: perm === 'granted',
        notificationRuntimeGranted: perm === 'granted',
        batteryUnrestricted: true,
        photosAllowed: true,
        webPermission: perm,
      });

      if (perm !== 'granted') {
        if (!dismissedThisLaunchRef.current) {
          setOpen(true);
        }
      } else if (openRef.current) {
        setAllDoneNotice(true);
        onPermissionsGrantedRef.current?.();
        window.setTimeout(() => {
          setOpen(false);
          setAllDoneNotice(false);
        }, 700);
      }
    },
    [isApk],
  );

  useEffect(() => {
    const startTimer = window.setTimeout(() => {
      void checkAllPermissions(true);
    }, 550);

    const onReturn = () => {
      if (document.visibilityState === 'visible') {
        void checkAllPermissions(false);
      }
    };
    const onFocus = () => {
      void checkAllPermissions(false);
    };

    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);

    const pollTimer = window.setInterval(() => {
      if (openRef.current && document.visibilityState === 'visible') {
        void checkAllPermissions(false);
      }
    }, 950);

    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
    };
  }, [checkAllPermissions]);

  const handleRequestAlarm = async () => {
    const plugin = getNativeAdhanAlarmPlugin();
    if (!plugin || typeof plugin.openExactAlarmSettings !== 'function') return;
    setBusyKey('alarm');
    try {
      await plugin.openExactAlarmSettings();
    } finally {
      window.setTimeout(() => {
        setBusyKey(null);
        void checkAllPermissions(false);
      }, 400);
    }
  };

  const handleRequestNotifications = async () => {
    setBusyKey('notif');
    try {
      if (isApk) {
        const bridge = getNativeUpdaterBridge();
        if (bridge && typeof bridge.requestNotificationPermission === 'function') {
          const res = await bridge.requestNotificationPermission();
          if (
            !res?.enabled &&
            typeof bridge.openNotificationSettings === 'function'
          ) {
            await bridge.openNotificationSettings();
          }
        } else if (bridge && typeof bridge.openNotificationSettings === 'function') {
          await bridge.openNotificationSettings();
        }
      } else if (typeof window !== 'undefined' && 'Notification' in window) {
        await Notification.requestPermission();
      }
    } catch {
      // Re-checked below.
    } finally {
      setBusyKey(null);
      await checkAllPermissions(false);
    }
  };

  const handleRequestBattery = async () => {
    const plugin = getNativeAdhanAlarmPlugin();
    if (!plugin || typeof plugin.requestIgnoreBatteryOptimizations !== 'function') return;
    setBusyKey('battery');
    try {
      await plugin.requestIgnoreBatteryOptimizations();
    } finally {
      window.setTimeout(() => {
        setBusyKey(null);
        void checkAllPermissions(false);
      }, 400);
    }
  };

  const handleRequestPhotos = async () => {
    const plugin = getNativeDevicePhotosPlugin();
    if (!plugin || typeof plugin.requestPhotoPermission !== 'function') return;
    setBusyKey('photos');
    try {
      const res = await plugin.requestPhotoPermission();
      if (!res?.granted && typeof plugin.openAppSettings === 'function') {
        await plugin.openAppSettings();
      }
    } catch {
      // Re-checked below.
    } finally {
      setBusyKey(null);
      await checkAllPermissions(false);
    }
  };

  const handleGrantNext = async () => {
    if (!isApk) {
      await handleRequestNotifications();
      return;
    }
    if (!state.alarmAllowed) {
      await handleRequestAlarm();
      return;
    }
    if (!state.notificationsAllowed) {
      await handleRequestNotifications();
      return;
    }
    if (!state.batteryUnrestricted) {
      await handleRequestBattery();
      return;
    }
    if (!state.photosAllowed) {
      await handleRequestPhotos();
    }
  };

  const handleDismiss = () => {
    dismissedThisLaunchRef.current = true;
    setOpen(false);
  };

  if (!state.checked) return null;

  const pendingCount = isApk
    ? Number(!state.alarmAllowed) +
      Number(!state.notificationsAllowed) +
      Number(!state.batteryUnrestricted) +
      Number(!state.photosAllowed)
    : Number(state.webPermission !== 'granted' && state.webPermission !== 'unsupported');

  return (
    <BottomSheet
      open={open}
      title="App Permissions"
      subtitle="Allow alarms & alerts so prayer reminders ring on time"
      onClose={handleDismiss}
    >
      <div className="space-y-3">
        {allDoneNotice ? (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#b9dfc6] bg-[#eef8f1] p-3.5 text-xs font-semibold text-[#1f6a3c]">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>All required permissions are granted. Prayer alarms are active!</span>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#b7dccb] bg-accent-soft/60 p-3 text-xs text-ink">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <p className="leading-relaxed">
              {isApk
                ? 'Please allow the permissions below so Adhan & Namaz alarms and notifications work reliably even when the phone is locked.'
                : 'Allow browser alerts so prayer notifications can remind you on time.'}
            </p>
          </div>
        )}

        <div className="space-y-2">
          {isApk ? (
            <>
              {/* Exact Alarm Permission */}
              <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-canvas/60 p-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                      state.alarmAllowed
                        ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                        : 'border-[#e8d1a8] bg-[#fdf6e7] text-[#8a5724]'
                    }`}
                  >
                    <AlarmClock className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">Alarms &amp; Reminders</p>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      Exact timing for Adhan &amp; Namaz alarms
                    </p>
                  </div>
                </div>
                {state.alarmAllowed ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#eef8f1] px-2 py-1 text-[11px] font-semibold text-[#1f6a3c]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Allowed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleRequestAlarm()}
                    className="h-8 shrink-0 rounded-xl bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                  >
                    {busyKey === 'alarm' ? 'Opening…' : 'Allow'}
                  </button>
                )}
              </div>

              {/* Notifications Permission */}
              <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-canvas/60 p-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                      state.notificationsAllowed
                        ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                        : 'border-[#e8d1a8] bg-[#fdf6e7] text-[#8a5724]'
                    }`}
                  >
                    <Bell className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">Notifications</p>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      Adhan alerts, Namaz reminders &amp; app updates
                    </p>
                  </div>
                </div>
                {state.notificationsAllowed ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#eef8f1] px-2 py-1 text-[11px] font-semibold text-[#1f6a3c]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Allowed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleRequestNotifications()}
                    className="h-8 shrink-0 rounded-xl bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                  >
                    {busyKey === 'notif' ? 'Opening…' : 'Allow'}
                  </button>
                )}
              </div>

              {/* Battery Optimization Permission */}
              <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-canvas/60 p-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                      state.batteryUnrestricted
                        ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                        : 'border-[#e8d1a8] bg-[#fdf6e7] text-[#8a5724]'
                    }`}
                  >
                    <BatteryCharging className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">Background &amp; Battery</p>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      Prevents Android from pausing prayer alarms
                    </p>
                  </div>
                </div>
                {state.batteryUnrestricted ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#eef8f1] px-2 py-1 text-[11px] font-semibold text-[#1f6a3c]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Allowed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleRequestBattery()}
                    className="h-8 shrink-0 rounded-xl bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                  >
                    {busyKey === 'battery' ? 'Opening…' : 'Allow'}
                  </button>
                )}
              </div>

              {/* Device Photos Permission */}
              <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-canvas/60 p-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                      state.photosAllowed
                        ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                        : 'border-[#e8d1a8] bg-[#fdf6e7] text-[#8a5724]'
                    }`}
                  >
                    <ImageIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">Device Photos</p>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      Checks new camera photos to detect Zayaan
                    </p>
                  </div>
                </div>
                {state.photosAllowed ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#eef8f1] px-2 py-1 text-[11px] font-semibold text-[#1f6a3c]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Allowed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleRequestPhotos()}
                    className="h-8 shrink-0 rounded-xl bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                  >
                    {busyKey === 'photos' ? 'Opening…' : 'Allow'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-canvas/60 p-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                    state.webPermission === 'granted'
                      ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                      : 'border-[#e8d1a8] bg-[#fdf6e7] text-[#8a5724]'
                  }`}
                >
                  <Bell className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink">Alarm &amp; Notification Alerts</p>
                  <p className="text-[11px] leading-snug text-ink-muted">
                    {state.webPermission === 'denied'
                      ? 'Blocked in browser site settings — allow notifications for this site.'
                      : 'Allows prayer & reminder notifications in your browser.'}
                  </p>
                </div>
              </div>
              {state.webPermission === 'granted' ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#eef8f1] px-2 py-1 text-[11px] font-semibold text-[#1f6a3c]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Allowed
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busyKey !== null || state.webPermission === 'denied'}
                  onClick={() => void handleRequestNotifications()}
                  className="h-8 shrink-0 rounded-xl bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50 cursor-pointer"
                >
                  {state.webPermission === 'denied'
                    ? 'Blocked'
                    : busyKey === 'notif'
                      ? 'Asking…'
                      : 'Allow'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleDismiss}
            className="h-10 flex-1 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            Not now
          </button>
          {pendingCount > 0 && (isApk || state.webPermission === 'default') && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleGrantNext()}
              className="h-10 flex-[1.5] rounded-xl bg-accent px-4 text-xs font-semibold text-white shadow-[0_4px_12px_-5px_rgba(0,122,85,0.45)] hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
            >
              {isApk
                ? !state.alarmAllowed
                  ? 'Allow Alarm Permission'
                  : !state.notificationsAllowed
                    ? 'Allow Notifications'
                    : !state.batteryUnrestricted
                      ? 'Allow Background Battery'
                      : 'Allow Photo Access'
                : 'Allow Notifications'}
            </button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
