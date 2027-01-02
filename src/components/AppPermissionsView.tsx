import {
  AlarmClock,
  AlertCircle,
  BatteryCharging,
  Bell,
  CheckCircle2,
  Download,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {useEffect} from 'react';
import type {PermissionKey, UseAppPermissionsResult} from '../hooks/useAppPermissions';

interface AppPermissionsViewProps {
  permissions: UseAppPermissionsResult;
}

const PERMISSION_ICONS: Record<PermissionKey, typeof AlarmClock> = {
  alarm: AlarmClock,
  notifications: Bell,
  battery: BatteryCharging,
  photos: ImageIcon,
  installPackages: Download,
};

export function AppPermissionsView({permissions}: AppPermissionsViewProps) {
  const {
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
  } = permissions;

  useEffect(() => {
    setActivePolling(true);
    void refreshPermissions(false);
    return () => {
      setActivePolling(false);
    };
  }, [refreshPermissions, setActivePolling]);

  const hasActionableMissing = items.some((item) => !item.granted && !item.disabled);

  return (
    <div className="space-y-2">
      {/* Compact status summary — red-marked if any permission is left */}
      {missingCount > 0 ? (
        <div className="rounded-xl border border-[#e69f98] bg-[#fef2f1] p-2.5 text-[#9b2219]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#e69f98] bg-[#fde4e1] text-[#b42318]">
                <ShieldAlert className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight text-[#9b2219]">
                  {missingCount} permission{missingCount === 1 ? '' : 's'} left · {grantedCount}/{totalCount} set
                </p>
                <p className="truncate text-[10.5px] leading-tight text-[#a63a31]">
                  Tap red items below to allow
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshPermissions(false)}
              aria-label="Refresh permission status"
              title="Refresh status"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#e69f98] bg-white text-[#9b2219] transition-colors hover:bg-[#fde8e6] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {hasActionableMissing && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void grantNextMissing()}
              className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#c62828] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#a91f1f] disabled:opacity-60 cursor-pointer"
            >
              <AlertCircle className="h-3.5 w-3.5" />
              <span>Set Next Missing Permission</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#b9dfc6] bg-[#eef8f1] p-2.5 text-[#1f6a3c]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#b9dfc6] bg-white text-[#1f6a3c]">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold leading-tight">
                {totalCount === 0
                  ? 'No browser permissions needed'
                  : `All ${totalCount} permissions allowed`}
              </p>
              <p className="truncate text-[10.5px] leading-tight text-[#276d42]">
                {totalCount === 0
                  ? 'Web ready — notifications apply inside the Android APK'
                  : 'Alarms, alerts, photo sync & updates ready'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshPermissions(false)}
            aria-label="Refresh permission status"
            title="Refresh status"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#b9dfc6] bg-white text-[#1f6a3c] transition-colors hover:bg-[#e2f4e8] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Compact, iconed, bordered permission rows */}
      <div className="space-y-1.5">
        {items.map((item) => {
          const Icon = PERMISSION_ICONS[item.key];
          const isLeft = !item.granted;
          const isBusy = busyKey === item.key;

          return (
            <div
              key={item.key}
              className={`rounded-xl border px-2.5 py-2 transition-colors ${
                isLeft
                  ? 'border-[#e69f98] bg-[#fef4f3]'
                  : 'border-line bg-canvas/65'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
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
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-semibold leading-tight text-ink">
                        {item.title}
                      </p>
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold ${
                          isLeft ? 'text-[#b42318]' : 'text-[#1f6a3c]'
                        }`}
                      >
                        {isLeft ? (
                          <AlertCircle className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {item.granted ? 'Allowed' : 'Left'}
                      </span>
                    </div>
                    <p className="truncate text-[10.5px] leading-tight text-ink-muted">
                      {item.description}
                    </p>
                  </div>
                </div>

                {isLeft ? (
                  <button
                    type="button"
                    disabled={busyKey !== null || item.disabled}
                    onClick={() => void requestPermission(item.key)}
                    className="inline-flex h-7 shrink-0 items-center rounded-lg bg-[#c62828] px-2.5 text-[11px] font-semibold text-white hover:bg-[#a91f1f] disabled:opacity-50 cursor-pointer"
                  >
                    {item.disabled ? 'Blocked' : isBusy ? 'Opening…' : 'Set'}
                  </button>
                ) : item.grantedActionLabel ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void requestPermission(item.key)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50 cursor-pointer"
                  >
                    <Settings className="h-3 w-3" />
                    <span>{isBusy ? 'Opening…' : 'Set'}</span>
                  </button>
                ) : null}
              </div>

              {item.hint && (
                <p className="mt-1.5 rounded-lg border border-[#e69f98]/70 bg-white/85 px-2 py-1 text-[10.5px] leading-snug text-[#9b2219]">
                  {item.hint}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {snapshot.isApk ? (
        <button
          type="button"
          onClick={() => void openSystemAppSettings()}
          className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted cursor-pointer"
        >
          <ExternalLink className="h-3.5 w-3.5 text-accent" />
          <span>Open Android App Settings</span>
        </button>
      ) : (
        <p className="rounded-xl border border-line bg-canvas/65 px-2.5 py-2 text-[10.5px] leading-snug text-ink-muted">
          Alarm, Battery, Photo Access, and Update Install permissions appear inside the Android APK.
        </p>
      )}
    </div>
  );
}
