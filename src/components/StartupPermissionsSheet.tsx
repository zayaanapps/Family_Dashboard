import {
  AlarmClock,
  BatteryCharging,
  Bell,
  CheckCircle2,
  Download,
  Image as ImageIcon,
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
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#eab3ad] bg-[#fef4f3] p-3 text-xs text-[#9b2219]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#b42318]" />
            <p className="leading-relaxed">
              {snapshot.isApk
                ? `${missingCount} permission${missingCount === 1 ? '' : 's'} left. Allow the red-marked items below so Adhan alarms, notifications, photo sync & updates work reliably.`
                : 'Allow browser alerts so prayer notifications can remind you on time.'}
            </p>
          </div>
        )}

        <div className="space-y-2">
          {items.map((item) => {
            const Icon = STARTUP_ICONS[item.key];
            const isLeft = !item.granted;
            const isBusy = busyKey === item.key;

            return (
              <div
                key={item.key}
                className={`flex items-center justify-between gap-2.5 rounded-2xl border p-3 ${
                  isLeft ? 'border-[#eab3ad] bg-[#fef4f3]' : 'border-line bg-canvas/60'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                      isLeft
                        ? 'border-[#eab3ad] bg-[#fde4e1] text-[#b42318]'
                        : 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">{item.title}</p>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      {item.description}
                    </p>
                  </div>
                </div>
                {item.granted ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#eef8f1] px-2 py-1 text-[11px] font-semibold text-[#1f6a3c]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Allowed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey !== null || item.disabled}
                    onClick={() => void requestPermission(item.key)}
                    className="h-8 shrink-0 rounded-xl bg-[#c62828] px-3 text-[11px] font-semibold text-white hover:bg-[#a91f1f] disabled:opacity-50 cursor-pointer"
                  >
                    {item.disabled ? 'Blocked' : isBusy ? 'Opening…' : 'Allow'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleDismiss}
            className="h-10 flex-1 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            Not now
          </button>
          {nextActionable && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void grantNextMissing()}
              className="h-10 flex-[1.5] rounded-xl bg-[#c62828] px-4 text-xs font-semibold text-white shadow-[0_4px_12px_-5px_rgba(198,40,40,0.5)] hover:bg-[#a91f1f] disabled:opacity-60 cursor-pointer"
            >
              Allow {nextActionable.title}
            </button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
