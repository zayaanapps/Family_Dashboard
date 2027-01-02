import {
  CheckCircle2,
  Cloud,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {CloudSyncStatus} from '../hooks/useFamilyState';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import type {AllowedUser} from '../types';

interface CloudSyncCardProps {
  syncStatus: CloudSyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  sheetUrl: string | null;
  userEmail?: string | null;
  hasSavedItems?: boolean;
  onSyncNow: () => Promise<void>;
  onClearAllData?: () => void;
}

export function CloudSyncCard({
  syncStatus,
  syncError,
  lastSyncedAt,
  sheetUrl,
  userEmail,
  hasSavedItems = false,
  onSyncNow,
  onClearAllData,
}: CloudSyncCardProps) {
  const isOnline = useOnlineStatus();
  const [confirmClear, setConfirmClear] = useState(false);

  const syncedTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  const statusText =
    syncStatus === 'syncing'
      ? 'Syncing with Family_Dashboard…'
      : syncStatus === 'synced'
        ? syncedTimeLabel
          ? `Synced at ${syncedTimeLabel}`
          : 'Connected to Family_Dashboard'
        : syncStatus === 'signed_out'
          ? 'Sign in with Google to sync online'
          : syncStatus === 'not_allowed'
            ? 'Account not approved yet'
            : syncStatus === 'needs_auth'
              ? 'One-time Apps Script permission needed'
              : syncStatus === 'error'
                ? 'Sync paused — using saved device data'
                : 'Ready to sync';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-canvas/55 px-3 py-2.5">
        <div>
          <p className="text-xs font-semibold text-ink">Connection Status</p>
          <p className="text-[11px] text-ink-soft">
            {isOnline ? 'Connected to the internet' : 'Offline — using saved device data'}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-accent-soft/60 px-2 py-0.5 text-[11px] font-semibold text-accent">
          {isOnline ? (
            <Wifi className="h-3 w-3 text-accent" />
          ) : (
            <WifiOff className="h-3 w-3 text-ink-muted" />
          )}
          {isOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      <div className="rounded-2xl border border-line bg-canvas/55 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              {syncStatus === 'syncing' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : syncStatus === 'synced' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Cloud className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <h3 className="text-xs font-semibold text-ink">Google Sheet: Family_Dashboard</h3>
              <p className="truncate text-[11px] text-ink-soft">{statusText}</p>
            </div>
          </div>

          {userEmail && (
            <button
              type="button"
              onClick={() => void onSyncNow()}
              disabled={syncStatus === 'syncing'}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-line bg-surface px-2.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-accent ${
                  syncStatus === 'syncing' ? 'animate-spin' : ''
                }`}
              />
              <span>Sync</span>
            </button>
          )}
        </div>

        {syncError && (
          <p className="rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-2.5 py-2 text-[11px] text-[#9b3d2b]">
            {syncError}
          </p>
        )}

        {sheetUrl && (
          <a
            href={sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-accent hover:underline"
          >
            <span>Open Family_Dashboard Sheet</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      {hasSavedItems && onClearAllData && (
        <div className="rounded-2xl border border-line bg-canvas/55 p-3 space-y-2">
          <div>
            <p className="text-xs font-semibold text-ink">Local Device Data</p>
            <p className="text-[11px] text-ink-soft">
              Clear saved tasks, notes, shopping items, and local dashboard records on this device.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                onClearAllData();
                setConfirmClear(false);
              }}
              className={`flex flex-1 min-h-[38px] items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                confirmClear
                  ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                  : 'border-line bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClear ? 'Tap again to clear all' : 'Clear saved data'}</span>
            </button>
            {confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[38px] rounded-xl border border-line bg-surface px-3 text-xs font-medium text-ink cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface ApprovalsCardProps {
  isOwner: boolean;
  allowedUsers: AllowedUser[];
  userEmail?: string | null;
  onAddAccess: (email: string, name?: string) => Promise<void>;
  onRemoveAccess: (email: string) => Promise<void>;
}

export function ApprovalsCard({
  isOwner,
  allowedUsers,
  userEmail,
  onAddAccess,
  onRemoveAccess,
}: ApprovalsCardProps) {
  const [emailDraft, setEmailDraft] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessMsg, setAccessMsg] = useState<{type: 'ok' | 'err'; text: string} | null>(null);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailDraft.trim()) return;
    setAccessBusy(true);
    setAccessMsg(null);
    try {
      await onAddAccess(emailDraft.trim(), nameDraft.trim());
      setEmailDraft('');
      setNameDraft('');
      setAccessMsg({type: 'ok', text: 'Added to family access list.'});
    } catch (err) {
      setAccessMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not add email.',
      });
    } finally {
      setAccessBusy(false);
    }
  };

  const handleRemove = async (target: string) => {
    setAccessBusy(true);
    setAccessMsg(null);
    try {
      await onRemoveAccess(target);
      setAccessMsg({type: 'ok', text: 'Removed from family access list.'});
    } catch (err) {
      setAccessMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove email.',
      });
    } finally {
      setAccessBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-line bg-canvas/55 p-3 space-y-2.5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
        <div>
          <h3 className="text-xs font-semibold text-ink">Approved Family Access</h3>
          <p className="text-[11px] text-ink-soft">
            Only emails listed here (saved in the Sheet) can view synced data or upload.
          </p>
        </div>
      </div>

      {!userEmail ? (
        <p className="rounded-xl border border-line bg-surface px-3 py-2.5 text-xs text-ink-muted">
          Sign in with Google using the family owner account to manage approved emails.
        </p>
      ) : !isOwner ? (
        <p className="rounded-xl border border-line bg-surface px-3 py-2.5 text-xs text-ink-muted">
          Only the family owner can approve or remove family email addresses.
        </p>
      ) : (
        <form onSubmit={handleAdd} className="space-y-2">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <input
              type="email"
              value={emailDraft}
              onChange={(e) => setEmailDraft(e.target.value)}
              placeholder="Family Gmail address"
              className="h-9 rounded-xl border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="Name (optional)"
              className="h-9 rounded-xl border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <button
            type="submit"
            disabled={accessBusy || !emailDraft.trim()}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer disabled:opacity-60"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Add approved email</span>
          </button>
        </form>
      )}

      {accessMsg && (
        <p
          className={`text-[11px] ${
            accessMsg.type === 'ok' ? 'text-accent' : 'text-[#9b3d2b]'
          }`}
        >
          {accessMsg.text}
        </p>
      )}

      {allowedUsers.length > 0 ? (
        <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line bg-surface">
          {allowedUsers.map((u) => {
            const isAdmin = u.role === 'admin';
            return (
              <li key={u.email} className="flex items-center justify-between gap-2 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-ink">
                    {u.name || u.email}
                  </p>
                  <p className="truncate text-[10.5px] text-ink-soft">
                    {u.email} {isAdmin ? '· Owner' : ''}
                  </p>
                </div>
                {isOwner && !isAdmin && (
                  <button
                    type="button"
                    disabled={accessBusy}
                    onClick={() => void handleRemove(u.email)}
                    aria-label={`Remove ${u.email}`}
                    className="shrink-0 rounded-lg p-1.5 text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        isOwner && (
          <p className="text-[11px] text-ink-soft">No family emails added yet.</p>
        )
      )}
    </div>
  );
}
