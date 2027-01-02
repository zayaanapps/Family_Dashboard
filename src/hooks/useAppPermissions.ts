import {useCallback, useEffect, useRef, useState} from 'react';
import {
  getNativeAdhanAlarmPlugin,
  loadAdhanSettings,
  syncNativeAdhanAlarms,
} from '../services/adhanAlarmService';
import {getNativeDevicePhotosPlugin} from '../services/devicePhotoSyncService';
import {isNativeAndroidApk} from '../utils/platform';

export type PermissionKey =
  | 'alarm'
  | 'notifications'
  | 'battery'
  | 'photos'
  | 'installPackages';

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
  canInstallPackages?: () => Promise<{allowed?: boolean}>;
  openInstallPermissionSettings?: () => Promise<void>;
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

export interface PermissionCheckSnapshot {
  checked: boolean;
  isApk: boolean;
  alarmAllowed: boolean;
  notificationsAllowed: boolean;
  notificationRuntimeGranted: boolean;
  batteryUnrestricted: boolean;
  photosAllowed: boolean;
  installPackagesAllowed: boolean;
  webPermission: NotificationPermission | 'unsupported';
}

export interface AppPermissionItem {
  key: PermissionKey;
  title: string;
  description: string;
  granted: boolean;
  statusLabel: string;
  actionLabel: string;
  grantedActionLabel: string | null;
  disabled: boolean;
  hint?: string;
}

export interface UseAppPermissionsResult {
  snapshot: PermissionCheckSnapshot;
  items: AppPermissionItem[];
  missingCount: number;
  grantedCount: number;
  totalCount: number;
  busyKey: PermissionKey | null;
  refreshPermissions: (isInitialLaunchCheck?: boolean) => Promise<PermissionCheckSnapshot>;
  requestPermission: (key: PermissionKey) => Promise<void>;
  grantNextMissing: () => Promise<void>;
  openSystemAppSettings: () => Promise<void>;
  setActivePolling: (active: boolean) => void;
}

export function useAppPermissions(options?: {
  onAllNativeGranted?: () => void;
}): UseAppPermissionsResult {
  const isApk = isNativeAndroidApk();
  const [busyKey, setBusyKey] = useState<PermissionKey | null>(null);
  const [activePolling, setActivePolling] = useState(false);
  const autoPromptedNotifRef = useRef(false);
  const onAllNativeGrantedRef = useRef(options?.onAllNativeGranted);

  useEffect(() => {
    onAllNativeGrantedRef.current = options?.onAllNativeGranted;
  }, [options?.onAllNativeGranted]);

  const [snapshot, setSnapshot] = useState<PermissionCheckSnapshot>({
    checked: false,
    isApk,
    alarmAllowed: true,
    notificationsAllowed: true,
    notificationRuntimeGranted: true,
    batteryUnrestricted: true,
    photosAllowed: true,
    installPackagesAllowed: true,
    webPermission:
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported',
  });

  const refreshPermissions = useCallback(
    async (isInitialLaunchCheck = false): Promise<PermissionCheckSnapshot> => {
      if (isApk) {
        const alarmPlugin = getNativeAdhanAlarmPlugin();
        const updaterBridge = getNativeUpdaterBridge();
        const photosPlugin = getNativeDevicePhotosPlugin();

        let alarmAllowed = true;
        let batteryUnrestricted = true;
        let notificationsAllowed = true;
        let notificationRuntimeGranted = true;
        let photosAllowed = true;
        let installPackagesAllowed = true;

        try {
          if (alarmPlugin && typeof alarmPlugin.canScheduleExactAlarms === 'function') {
            const res = await alarmPlugin.canScheduleExactAlarms();
            alarmAllowed = res?.allowed !== false;
          }
        } catch {
          // Keep default if unavailable on older OS.
        }

        try {
          if (
            alarmPlugin &&
            typeof alarmPlugin.isIgnoringBatteryOptimizations === 'function'
          ) {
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

        try {
          if (updaterBridge && typeof updaterBridge.canInstallPackages === 'function') {
            const res = await updaterBridge.canInstallPackages();
            installPackagesAllowed = res?.allowed !== false;
          }
        } catch {
          // Keep default if unavailable on older APK.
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
            // Fall through to UI.
          }
        }

        const next: PermissionCheckSnapshot = {
          checked: true,
          isApk: true,
          alarmAllowed,
          notificationsAllowed,
          notificationRuntimeGranted,
          batteryUnrestricted,
          photosAllowed,
          installPackagesAllowed,
          webPermission: 'unsupported',
        };
        setSnapshot(next);
        return next;
      }

      // Web browser check
      const webPermission: NotificationPermission | 'unsupported' =
        typeof window !== 'undefined' && 'Notification' in window
          ? Notification.permission
          : 'unsupported';

      const next: PermissionCheckSnapshot = {
        checked: true,
        isApk: false,
        alarmAllowed: true,
        notificationsAllowed: webPermission === 'granted' || webPermission === 'unsupported',
        notificationRuntimeGranted:
          webPermission === 'granted' || webPermission === 'unsupported',
        batteryUnrestricted: true,
        photosAllowed: true,
        installPackagesAllowed: true,
        webPermission,
      };
      setSnapshot(next);
      return next;
    },
    [isApk],
  );

  useEffect(() => {
    const startTimer = window.setTimeout(() => {
      void refreshPermissions(true);
    }, 500);

    const onReturn = () => {
      if (document.visibilityState === 'visible') {
        void refreshPermissions(false);
      }
    };
    const onFocus = () => {
      void refreshPermissions(false);
    };

    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);

    return () => {
      window.clearTimeout(startTimer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
    };
  }, [refreshPermissions]);

  useEffect(() => {
    if (!activePolling) return;
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshPermissions(false);
      }
    }, 950);
    return () => window.clearInterval(pollTimer);
  }, [activePolling, refreshPermissions]);

  const openSystemAppSettings = useCallback(async () => {
    if (!isApk) return;
    const photosPlugin = getNativeDevicePhotosPlugin();
    if (photosPlugin && typeof photosPlugin.openAppSettings === 'function') {
      try {
        await photosPlugin.openAppSettings();
        return;
      } catch {
        // Fallback below.
      }
    }
    const updaterBridge = getNativeUpdaterBridge();
    if (updaterBridge && typeof updaterBridge.openNotificationSettings === 'function') {
      try {
        await updaterBridge.openNotificationSettings();
      } catch {
        // Ignore.
      }
    }
  }, [isApk]);

  const requestPermission = useCallback(
    async (key: PermissionKey) => {
      setBusyKey(key);
      try {
        if (key === 'alarm') {
          const plugin = getNativeAdhanAlarmPlugin();
          if (plugin && typeof plugin.openExactAlarmSettings === 'function') {
            await plugin.openExactAlarmSettings();
          }
          window.setTimeout(() => {
            setBusyKey(null);
            void refreshPermissions(false).then((next) => {
              if (next.alarmAllowed) {
                void syncNativeAdhanAlarms(loadAdhanSettings()).catch(() => {});
              }
            });
          }, 400);
          return;
        }

        if (key === 'battery') {
          const plugin = getNativeAdhanAlarmPlugin();
          if (
            !snapshot.batteryUnrestricted &&
            plugin &&
            typeof plugin.requestIgnoreBatteryOptimizations === 'function'
          ) {
            await plugin.requestIgnoreBatteryOptimizations();
          } else {
            await openSystemAppSettings();
          }
          window.setTimeout(() => {
            setBusyKey(null);
            void refreshPermissions(false);
          }, 400);
          return;
        }

        if (key === 'installPackages') {
          const bridge = getNativeUpdaterBridge();
          if (bridge && typeof bridge.openInstallPermissionSettings === 'function') {
            await bridge.openInstallPermissionSettings();
          } else {
            await openSystemAppSettings();
          }
          window.setTimeout(() => {
            setBusyKey(null);
            void refreshPermissions(false);
          }, 400);
          return;
        }

        if (key === 'photos') {
          const plugin = getNativeDevicePhotosPlugin();
          if (plugin) {
            if (!snapshot.photosAllowed && typeof plugin.requestPhotoPermission === 'function') {
              const res = await plugin.requestPhotoPermission();
              if (!res?.granted && typeof plugin.openAppSettings === 'function') {
                await plugin.openAppSettings();
              }
            } else if (typeof plugin.openAppSettings === 'function') {
              await plugin.openAppSettings();
            }
          }
          setBusyKey(null);
          await refreshPermissions(false);
          return;
        }

        // Notifications (APK or Web)
        if (isApk) {
          const bridge = getNativeUpdaterBridge();
          if (
            !snapshot.notificationRuntimeGranted &&
            bridge &&
            typeof bridge.requestNotificationPermission === 'function'
          ) {
            const res = await bridge.requestNotificationPermission();
            if (!res?.enabled && typeof bridge.openNotificationSettings === 'function') {
              await bridge.openNotificationSettings();
            }
          } else if (bridge && typeof bridge.openNotificationSettings === 'function') {
            await bridge.openNotificationSettings();
          }
        } else if (typeof window !== 'undefined' && 'Notification' in window) {
          if (Notification.permission !== 'denied') {
            await Notification.requestPermission();
          }
        }
      } catch {
        // Re-check below.
      }

      setBusyKey(null);
      const next = await refreshPermissions(false);
      if (
        isApk &&
        next.alarmAllowed &&
        next.notificationsAllowed &&
        next.batteryUnrestricted &&
        next.photosAllowed &&
        next.installPackagesAllowed
      ) {
        onAllNativeGrantedRef.current?.();
      }
    },
    [
      isApk,
      openSystemAppSettings,
      refreshPermissions,
      snapshot.batteryUnrestricted,
      snapshot.notificationRuntimeGranted,
      snapshot.photosAllowed,
    ],
  );

  const items: AppPermissionItem[] = isApk
    ? [
        {
          key: 'alarm',
          title: 'Alarms & Reminders',
          description: 'Exact timing for Adhan & Namaz alarms',
          granted: snapshot.alarmAllowed,
          statusLabel: snapshot.alarmAllowed ? 'Allowed' : 'Left · Not allowed',
          actionLabel: 'Set / Allow',
          grantedActionLabel: 'Manage',
          disabled: false,
        },
        {
          key: 'notifications',
          title: 'Notifications',
          description: 'Adhan alerts, Namaz reminders & photo sync updates',
          granted: snapshot.notificationsAllowed,
          statusLabel: snapshot.notificationsAllowed ? 'Allowed' : 'Left · Off',
          actionLabel: 'Set / Allow',
          grantedActionLabel: 'Manage',
          disabled: false,
        },
        {
          key: 'battery',
          title: 'Background & Battery',
          description: 'Prevents Android from pausing alarms & auto photo sync',
          granted: snapshot.batteryUnrestricted,
          statusLabel: snapshot.batteryUnrestricted ? 'Unrestricted' : 'Left · Restricted',
          actionLabel: 'Set Unrestricted',
          grantedActionLabel: 'Manage',
          disabled: false,
        },
        {
          key: 'photos',
          title: 'Device Photos',
          description: 'Checks new camera photos to detect & upload Zayaan',
          granted: snapshot.photosAllowed,
          statusLabel: snapshot.photosAllowed ? 'Allowed' : 'Left · Not allowed',
          actionLabel: 'Set / Allow',
          grantedActionLabel: 'Manage',
          disabled: false,
        },
        {
          key: 'installPackages',
          title: 'Install App Updates',
          description: 'Allows Zayaan APK to install new self-updates directly',
          granted: snapshot.installPackagesAllowed,
          statusLabel: snapshot.installPackagesAllowed ? 'Allowed' : 'Left · Not allowed',
          actionLabel: 'Set / Allow',
          grantedActionLabel: 'Manage',
          disabled: false,
        },
      ]
    : [
        {
          key: 'notifications',
          title: 'Browser Notifications',
          description:
            snapshot.webPermission === 'denied'
              ? 'Blocked in browser site settings — tap lock icon in address bar to allow.'
              : snapshot.webPermission === 'unsupported'
                ? 'Browser notifications are not supported on this browser.'
                : 'Allows prayer & reminder notifications in your browser.',
          granted:
            snapshot.webPermission === 'granted' ||
            snapshot.webPermission === 'unsupported',
          statusLabel:
            snapshot.webPermission === 'granted'
              ? 'Allowed'
              : snapshot.webPermission === 'denied'
                ? 'Blocked'
                : snapshot.webPermission === 'unsupported'
                  ? 'Unavailable'
                  : 'Left · Not set',
          actionLabel:
            snapshot.webPermission === 'denied' ? 'Blocked in Browser' : 'Allow',
          grantedActionLabel: null,
          disabled:
            snapshot.webPermission === 'denied' ||
            snapshot.webPermission === 'unsupported',
          hint:
            snapshot.webPermission === 'denied'
              ? 'Open your browser Site Settings for this page, set Notifications to Allow, then tap Refresh.'
              : undefined,
        },
      ];

  const missingItems = items.filter((item) => !item.granted);
  const missingCount = snapshot.checked ? missingItems.length : 0;
  const totalCount = items.length;
  const grantedCount = totalCount - missingItems.length;

  const grantNextMissing = useCallback(async () => {
    const nextItem = items.find((item) => !item.granted && !item.disabled);
    if (!nextItem) return;
    await requestPermission(nextItem.key);
  }, [items, requestPermission]);

  return {
    snapshot,
    items,
    missingCount,
    grantedCount,
    totalCount,
    busyKey,
    refreshPermissions,
    requestPermission,
    grantNextMissing,
    openSystemAppSettings,
    setActivePolling,
  };
}
