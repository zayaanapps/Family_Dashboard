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
    <div className="space-y-3">
      {/* Status summary banner — red-marked if any permission is left */}
      {missingCount > 0 ? (
        <div className="rounded-2xl border border-[#eab3ad] bg-[#fef2f1] p-3.5 text-[#9b2219]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#eab3ad] bg-[#fde4e1] text-[#b42318]">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#9b2219]">
                  {missingCount} permission{missingCount === 1 ? '' : 's'} left
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#a63a31]">
                  {grantedCount} of {totalCount} allowed. Set the red-marked items below so all features work properly.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshPermissions(false)}
              aria-label="Refresh permission status"
              title="Refresh status"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#eab3ad] bg-white text-[#9b2219] transition-colors hover:bg-[#fde8e6] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {hasActionableMissing && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void grantNextMissing()}
              className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#c62828] px-3 text-xs font-semibold text-white shadow-[0_4px_12px_-5px_rgba(198,40,40,0.55)] transition-colors hover:bg-[#a91f1f] disabled:opacity-60 cursor-pointer"
            >
              <AlertCircle className="h-3.5 w-3.5" />
              <span>Set Next Missing Permission</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#b9dfc6] bg-[#eef8f1] p-3.5 text-[#1f6a3c]">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#b9dfc6] bg-white text-[#1f6a3c]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold">All {totalCount} permissions allowed</p>
              <p className="text-[11px] leading-snug text-[#276d42]">
                Alarms, alerts, photo sync &amp; updates are ready.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshPermissions(false)}
            aria-label="Refresh permission status"
            title="Refresh status"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#b9dfc6] bg-white text-[#1f6a3c] transition-colors hover:bg-[#e2f4e8] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Individual permissions list with live status + Set / Manage */}
      <div className="space-y-2">
        {items.map((item) => {
          const Icon = PERMISSION_ICONS[item.key];
          const isLeft = !item.granted;
          const isBusy = busyKey === item.key;

          return (
            <div
              key={item.key}
              className={`rounded-2xl border p-3 transition-colors ${
                isLeft
                  ? 'border-[#eab3ad] bg-[#fef4f3]'
                  : 'border-line bg-canvas/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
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
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs font-semibold text-ink">{item.title}</p>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          isLeft
                            ? 'bg-[#fde4e1] text-[#b42318]'
                            : 'bg-[#eef8f1] text-[#1f6a3c]'
                        }`}
                      >
                        {isLeft ? (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[#dc2626]"
                            aria-hidden="true"
                          />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {item.statusLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                      {item.description}
                    </p>
                  </div>
                </div>

                {isLeft ? (
                  <button
                    type="button"
                    disabled={busyKey !== null || item.disabled}
                    onClick={() => void requestPermission(item.key)}
                    className="h-8 shrink-0 rounded-xl bg-[#c62828] px-3 text-[11px] font-semibold text-white hover:bg-[#a91f1f] disabled:opacity-50 cursor-pointer"
                  >
                    {isBusy ? 'Opening…' : item.actionLabel}
                  </button>
                ) : item.grantedActionLabel ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void requestPermission(item.key)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-line bg-surface px-2.5 text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50 cursor-pointer"
                  >
                    <Settings className="h-3 w-3" />
                    <span>{isBusy ? 'Opening…' : item.grantedActionLabel}</span>
                  </button>
                ) : null}
              </div>

              {item.hint && (
                <p className="mt-2 rounded-xl border border-[#eab3ad]/70 bg-white/80 px-2.5 py-1.5 text-[11px] leading-snug text-[#9b2219]">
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
          className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted cursor-pointer"
        >
          <ExternalLink className="h-3.5 w-3.5 text-accent" />
          <span>Open Android App Settings</span>
        </button>
      ) : (
        <p className="rounded-xl border border-line-subtle bg-canvas/70 px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
          You are viewing the web version. Alarm, Battery, Photo Access, and Update Install permissions become available automatically inside the Android APK.
        </p>
      )}
    </div>
  );
}
