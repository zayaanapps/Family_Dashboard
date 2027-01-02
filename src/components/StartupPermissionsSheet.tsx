import {
  AlarmClock,
  AlertCircle,
  BatteryCharging,
  Bell,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {
  loadAdhanSettings,
  syncNativeAdhanAlarms,
} from '../services/adhanAlarmService';
import type {PermissionKey, UseAppPermissionsResult} from '../hooks/useAppPermissions';
import {BottomSheet} from './BottomSheet';

interface StartupPermissionsSheetProps {
  permissions: UseAppPermissionsResult;
  onPermissionsGranted?: () => void;
}

const STARTUP_ICONS: Record<PermissionKey, typeof AlarmClock> = {
  alarm: AlarmClock,
  notifications: Bell,
  battery: BatteryCharging,
  photos: ImageIcon,
  installPackages: Download,
};

export function StartupPermissionsSheet({
  permissions,
  onPermissionsGranted,
}: StartupPermissionsSheetProps) {
  const {
    snapshot,
    items,
    missingCount,
    busyKey,
    requestPermission,
    grantNextMissing,
    setActivePolling,
  } = permissions;

  const [open, setOpen] = useState(false);
  const [allDoneNotice, setAllDoneNotice] = useState(false);

  const dismissedThisLaunchRef = useRef(false);
  const syncedOnCompleteRef = useRef(false);
  const openRef = useRef(open);
  const onPermissionsGrantedRef = useRef(onPermissionsGranted);

  useEffect(() => {
    openRef.current = open;
    setActivePolling(open);
    return () => {
      if (open) setActivePolling(false);
    };
  }, [open, setActivePolling]);

  useEffect(() => {
    onPermissionsGrantedRef.current = onPermissionsGranted;
  }, [onPermissionsGranted]);

  useEffect(() => {
    if (!snapshot.checked) return;

    if (missingCount > 0) {
      syncedOnCompleteRef.current = false;
      setAllDoneNotice(false);
      if (!dismissedThisLaunchRef.current) {
        setOpen(true);
      }
      return;
    }

    if (openRef.current && !syncedOnCompleteRef.current) {
      syncedOnCompleteRef.current = true;
      setAllDoneNotice(true);
      if (snapshot.isApk) {
        void syncNativeAdhanAlarms(loadAdhanSettings()).catch(() => {});
      }
      onPermissionsGrantedRef.current?.();
      const timer = window.setTimeout(() => {
        setOpen(false);
        setAllDoneNotice(false);
      }, 900);
      return () => window.clearTimeout(timer);
    }
  }, [snapshot.checked, snapshot.isApk, missingCount]);

  const handleDismiss = () => {
    dismissedThisLaunchRef.current = true;
    setOpen(false);
  };

  if (!snapshot.checked) return null;

  const nextActionable = items.find((item) => !item.granted && !item.disabled);

  return (
    <BottomSheet
      open={open}
      title="App Permissions"
      subtitle={
        missingCount > 0
          ? `${missingCount} permission${missingCount === 1 ? '' : 's'} left to allow`
          : 'All permissions allowed'
      }
      icon={
        missingCount > 0 ? (
          <ShieldAlert className="h-4 w-4" />
        ) : (
          <ShieldCheck className="h-4 w-4" />
        )
      }
      iconTone={missingCount > 0 ? 'danger' : 'default'}
      onClose={handleDismiss}
    >
      <div className="space-y-2">
        {allDoneNotice ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#b9dfc6] bg-[#eef8f1] p-2.5 text-xs font-semibold text-[#1f6a3c]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>All required permissions are granted!</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-[#e69f98] bg-[#fef4f3] p-2.5 text-[11px] leading-snug text-[#9b2219]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#b42318]" />
            <span>
              {snapshot.isApk
                ? `${missingCount} permission${missingCount === 1 ? '' : 's'} left. Allow the red items below so alarms, alerts & sync work reliably.`
                : 'Allow browser alerts so prayer notifications can remind you on time.'}
            </span>
          </div>
        )}

        <div className="space-y-1.5">
          {items.map((item) => {
            const Icon = STARTUP_ICONS[item.key];
            const isLeft = !item.granted;
            const isBusy = busyKey === item.key;

            return (
              <div
                key={item.key}
                className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${
                  isLeft ? 'border-[#e69f98] bg-[#fef4f3]' : 'border-line bg-canvas/65'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                      isLeft
                        ? 'border-[#e69f98] bg-[#fde4e1] text-[#b42318]'
                        : 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold leading-tight text-ink">
                      {item.title}
                    </p>
                    <p className="truncate text-[10.5px] leading-tight text-ink-muted">
                      {item.description}
                    </p>
                  </div>
                </div>
                {item.granted ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#b9dfc6] bg-[#eef8f1] px-2 py-1 text-[10.5px] font-semibold text-[#1f6a3c]">
                    <CheckCircle2 className="h-3 w-3" />
                    Allowed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey !== null || item.disabled}
                    onClick={() => void requestPermission(item.key)}
                    className="h-7 shrink-0 rounded-lg bg-[#c62828] px-2.5 text-[11px] font-semibold text-white hover:bg-[#a91f1f] disabled:opacity-50 cursor-pointer"
                  >
                    {item.disabled ? 'Blocked' : isBusy ? 'Opening…' : 'Set'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={handleDismiss}
            className="h-9 flex-1 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            Not now
          </button>
          {nextActionable && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void grantNextMissing()}
              className="h-9 flex-[1.5] rounded-xl bg-[#c62828] px-3 text-xs font-semibold text-white hover:bg-[#a91f1f] disabled:opacity-60 cursor-pointer"
            >
              Allow {nextActionable.title}
            </button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
