import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Bell,
  Bookmark,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Images,
  Lock,
  Mail,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  applyInactivityWarningsToAccounts,
  fetchQuotaFromLiveFeedUrl,
  formatActivityTimestamp,
  formatFreshnessLabel,
  formatStorageGb,
  getActiveSessionTokenCount,
  getInactivityStatus,
  getMostRecentRealActivityDateIso,
  getTodayIsoDate,
  hasActiveSessionToken,
  isValidLiveFeedUrl,
  loadAccountsLastSyncedAt,
  loadManagedAccounts,
  mergeManagedAccounts,
  normalizeInactivityWarnings,
  normalizeRecentActivity,
  PER_ACCOUNT_QUOTA_SCRIPT_SNIPPET,
  PRESET_ACCOUNT_PURPOSES,
  PRESET_ACCOUNT_TAGS,
  PRESET_BACKUP_METHODS,
  refreshAccountViaSessionToken,
  saveAccountsLastSyncedAt,
  saveManagedAccounts,
  type AccountActivityEntry,
  type AccountCustomField,
  type DriveAccountLoginResult,
  type InactivationMailWarning,
  type ManagedGoogleAccount,
  type NamedStorageItem,
} from '../services/googleAccountManagerService';
import {
  fetchOwnerGoogleAccounts,
  fetchOwnerInactivityMailAlerts,
  fetchOwnerLiveDriveQuota,
  OWNER_EMAIL,
  saveOwnerGoogleAccounts,
  type OwnerLiveDriveQuota,
} from '../services/sheetSyncService';
import {BottomSheet} from './BottomSheet';

interface GoogleAccountsViewProps {
  userEmail?: string | null;
  isOwner?: boolean;
  workspaceVersion?: number;
  onBack?: () => void;
  onAccountsChanged?: (
    accounts: ManagedGoogleAccount[],
    meta?: {immediate?: boolean},
  ) => void;
}

const LIVE_POLL_INTERVAL_MS = 10_000;
const NOW_TICK_INTERVAL_MS = 5_000;
const CLOUD_HEARTBEAT_INTERVAL_MS = 120_000;

function roundStorageMetric(v: number | null | undefined): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return Math.round(v * 10000);
}

function hasAccountsQuotaChanged(
  prev: ManagedGoogleAccount[],
  next: ManagedGoogleAccount[],
): boolean {
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (prev[i].email !== next[i].email) return true;
  }
  const prevMap = new Map(prev.map((a) => [a.email, a]));
  for (const n of next) {
    const p = prevMap.get(n.email);
    if (!p) return true;
    if (
      p.displayName !== n.displayName ||
      p.photoUrl !== n.photoUrl ||
      p.label !== n.label ||
      (p.purpose || '') !== (n.purpose || '') ||
      (p.backupMethod || '') !== (n.backupMethod || '') ||
      JSON.stringify(p.customFields || []) !== JSON.stringify(n.customFields || []) ||
      (p.inactivationEmailTracked !== false) !== (n.inactivationEmailTracked !== false) ||
      Boolean(p.inactivationAlertDetected) !== Boolean(n.inactivationAlertDetected) ||
      (p.inactivationAlertSubject || '') !== (n.inactivationAlertSubject || '') ||
      (p.inactivationAlertDateIso || '') !== (n.inactivationAlertDateIso || '') ||
      (p.inactivationAlertDismissedAt || '') !== (n.inactivationAlertDismissedAt || '') ||
      (p.inactivationAlertCheckedIso || '') !== (n.inactivationAlertCheckedIso || '') ||
      p.lastActiveDateIso !== n.lastActiveDateIso ||
      (p.liveFeedUrl || '') !== (n.liveFeedUrl || '') ||
      p.notes !== n.notes ||
      roundStorageMetric(p.storageUsedGb) !== roundStorageMetric(n.storageUsedGb) ||
      roundStorageMetric(p.storageLimitGb) !== roundStorageMetric(n.storageLimitGb) ||
      roundStorageMetric(p.storageDriveGb) !== roundStorageMetric(n.storageDriveGb) ||
      roundStorageMetric(p.storageTrashGb) !== roundStorageMetric(n.storageTrashGb) ||
      roundStorageMetric(p.storagePhotosMailGb) !== roundStorageMetric(n.storagePhotosMailGb) ||
      roundStorageMetric(p.storageGmailGb) !== roundStorageMetric(n.storageGmailGb) ||
      roundStorageMetric(p.storagePhotosGb) !== roundStorageMetric(n.storagePhotosGb) ||
      roundStorageMetric(p.storageSheetsGb) !== roundStorageMetric(n.storageSheetsGb) ||
      roundStorageMetric(p.storageDocsGb) !== roundStorageMetric(n.storageDocsGb) ||
      roundStorageMetric(p.storageSlidesGb) !== roundStorageMetric(n.storageSlidesGb) ||
      roundStorageMetric(p.storageOtherGb) !== roundStorageMetric(n.storageOtherGb) ||
      JSON.stringify((p.recentActivity || []).slice(0, 8)) !==
        JSON.stringify((n.recentActivity || []).slice(0, 8))
    ) {
      return true;
    }
  }
  return false;
}

export function GoogleAccountsView({
  userEmail,
  isOwner = false,
  workspaceVersion = 0,
  onBack,
  onAccountsChanged,
}: GoogleAccountsViewProps) {
  const isOwnerEffective =
    isOwner || (userEmail || '').trim().toLowerCase() === OWNER_EMAIL;
  const [accounts, setAccounts] = useState<ManagedGoogleAccount[]>(() =>
    loadManagedAccounts(userEmail),
  );
  const [filterTag, setFilterTag] = useState<'all' | 'needs_check' | 'near_full' | string>('all');
  const [activeLoginEmail, setActiveLoginEmail] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [expandedActivityIds, setExpandedActivityIds] = useState<Record<string, boolean>>({});
  const [expandedOtherIds, setExpandedOtherIds] = useState<Record<string, boolean>>({});
  const [reorderMode, setReorderMode] = useState(false);
  const [notice, setNotice] = useState<{type: 'ok' | 'error'; text: string} | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [sheetSyncing, setSheetSyncing] = useState(false);
  const [sheetSyncError, setSheetSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() =>
    loadAccountsLastSyncedAt(userEmail),
  );
  const hasPulledOwnerSheetRef = useRef(false);
  const inFlightRefreshRef = useRef(false);
  const lastCloudPersistAtRef = useRef(0);
  const localMutationVersionRef = useRef(0);
  const accountsRef = useRef<ManagedGoogleAccount[]>(accounts);
  const onAccountsChangedRef = useRef(onAccountsChanged);
  accountsRef.current = accounts;
  onAccountsChangedRef.current = onAccountsChanged;
  const [formError, setFormError] = useState<string | null>(null);

  // Add / Edit form state (strictly user-editable metadata; email, last active & quota/storage are read-only)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [purposeDraft, setPurposeDraft] = useState('');
  const [backupMethodDraft, setBackupMethodDraft] = useState('');
  const [customFieldsDraft, setCustomFieldsDraft] = useState<AccountCustomField[]>([]);
  const [inactivationTrackedDraft, setInactivationTrackedDraft] = useState(true);
  const [checkingMailNow, setCheckingMailNow] = useState(false);
  const [tagsDraft, setTagsDraft] = useState<string[]>([]);
  const [customTagDraft, setCustomTagDraft] = useState('');
  const [liveFeedUrlDraft, setLiveFeedUrlDraft] = useState('');
  const [copiedScript, setCopiedScript] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [testingFeedUrl, setTestingFeedUrl] = useState(false);
  const [feedTestResult, setFeedTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const editingAccount = useMemo(
    () => (editingId ? accounts.find((a) => a.id === editingId) || null : null),
    [editingId, accounts],
  );

  // Reload per-user accounts whenever userEmail or workspace hydration changes.
  useEffect(() => {
    const scoped = loadManagedAccounts(userEmail);
    accountsRef.current = scoped;
    setAccounts(scoped);
    setLastSyncedAt(loadAccountsLastSyncedAt(userEmail));
    hasPulledOwnerSheetRef.current = false;
    lastCloudPersistAtRef.current = 0;
  }, [userEmail, workspaceVersion]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), NOW_TICK_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, []);

  const pushToOwnerSheet = useCallback(
    async (nextAccounts: ManagedGoogleAccount[]) => {
      if (!isOwnerEffective || !userEmail) return;
      setSheetSyncing(true);
      setSheetSyncError(null);
      try {
        const res = await saveOwnerGoogleAccounts(userEmail, nextAccounts);
        lastCloudPersistAtRef.current = Date.now();
        saveAccountsLastSyncedAt(res.savedAt, userEmail);
        setLastSyncedAt(res.savedAt);
      } catch (err) {
        setSheetSyncError(
          err instanceof Error ? err.message : 'Could not sync accounts to Google Sheet.',
        );
      } finally {
        setSheetSyncing(false);
      }
    },
    [isOwnerEffective, userEmail],
  );

  const persist = useCallback(
    (next: ManagedGoogleAccount[], options?: {isUserMutation?: boolean}) => {
      if (options?.isUserMutation) {
        localMutationVersionRef.current += 1;
      }
      accountsRef.current = next;
      setAccounts(next);
      saveManagedAccounts(next, userEmail);
      onAccountsChangedRef.current?.(next, {
        immediate: Boolean(options?.isUserMutation),
      });
      lastCloudPersistAtRef.current = Date.now();
      if (isOwnerEffective && userEmail) {
        void pushToOwnerSheet(next);
      }
    },
    [isOwnerEffective, userEmail, pushToOwnerSheet],
  );

  const mergeQuotaIntoAccount = (
    acc: ManagedGoogleAccount,
    q: DriveAccountLoginResult,
    options?: {preserveManualLastActive?: boolean},
  ): ManagedGoogleAccount => {
    const today = getTodayIsoDate();
    const nowIso = q.checkedIso || new Date().toISOString();
    const nextActivity =
      Array.isArray(q.recentActivity) && q.recentActivity.length > 0
        ? normalizeRecentActivity(q.recentActivity)
        : acc.recentActivity || [];
    const realActDate = getMostRecentRealActivityDateIso(nextActivity);
    let nextLastActive = today;
    if (options?.preserveManualLastActive) {
      const existingDate = acc.lastActiveDateIso || '';
      if (realActDate && (!existingDate || realActDate > existingDate)) {
        nextLastActive = realActDate;
      } else {
        nextLastActive = existingDate || today;
      }
    }
    return {
      ...acc,
      displayName: q.displayName || acc.displayName || '',
      photoUrl: q.photoUrl || acc.photoUrl || '',
      lastActiveDateIso: nextLastActive,
      recentActivity: nextActivity,
      recentActivityCheckedIso:
        q.recentActivityCheckedIso || acc.recentActivityCheckedIso || nowIso,
      storageUsedGb: q.usedGb,
      storageLimitGb: q.limitGb,
      storageDriveGb: q.driveGb,
      storageTrashGb: q.trashGb,
      storagePhotosMailGb: q.photosMailGb,
      storageGmailGb: q.gmailGb !== null && q.gmailGb !== undefined ? q.gmailGb : acc.storageGmailGb ?? null,
      storagePhotosGb: q.photosGb !== null && q.photosGb !== undefined ? q.photosGb : acc.storagePhotosGb ?? null,
      storageSheetsGb: q.sheetsGb,
      storageDocsGb: q.docsGb,
      storageSlidesGb: q.slidesGb,
      storageMediaGb: q.mediaGb,
      storageOtherGb: q.otherGb,
      storageOtherItems: q.otherItems,
      storageCheckedAt: today,
      storageCheckedIso: nowIso,
      updatedAt: nowIso,
    };
  };

  const applyOwnerQuotaToList = (
    current: ManagedGoogleAccount[],
    q: OwnerLiveDriveQuota,
  ): ManagedGoogleAccount[] => {
    const targetEmail = q.email.trim().toLowerCase();
    const today = q.checkedAt || getTodayIsoDate();
    const nowIso = q.checkedIso || new Date().toISOString();
    const otherItems: NamedStorageItem[] = Array.isArray(q.otherItems) ? q.otherItems : [];
    const ownerActivity: AccountActivityEntry[] = Array.isArray(q.recentActivity)
      ? normalizeRecentActivity(q.recentActivity)
      : [];
    const existing = current.find((a) => a.email === targetEmail);
    if (existing) {
      return current.map((a) =>
        a.email === targetEmail
          ? {
              ...a,
              displayName: q.displayName || a.displayName || '',
              photoUrl: q.photoUrl || a.photoUrl || '',
              lastActiveDateIso: today,
              recentActivity:
                ownerActivity.length > 0 ? ownerActivity : a.recentActivity || [],
              recentActivityCheckedIso:
                q.recentActivityCheckedIso || a.recentActivityCheckedIso || nowIso,
              storageUsedGb: q.usedGb,
              storageLimitGb: q.limitGb,
              storageDriveGb: q.driveGb,
              storageTrashGb: q.trashGb,
              storagePhotosMailGb: q.photosMailGb,
              storageGmailGb:
                q.gmailGb !== null && q.gmailGb !== undefined ? q.gmailGb : a.storageGmailGb ?? null,
              storagePhotosGb:
                q.photosGb !== null && q.photosGb !== undefined ? q.photosGb : a.storagePhotosGb ?? null,
              storageSheetsGb: q.sheetsGb,
              storageDocsGb: q.docsGb,
              storageSlidesGb: q.slidesGb ?? null,
              storageMediaGb: q.mediaGb,
              storageOtherGb: q.otherGb,
              storageOtherItems: otherItems.length > 0 ? otherItems : a.storageOtherItems,
              storageCheckedAt: today,
              storageCheckedIso: nowIso,
              updatedAt: nowIso,
            }
          : a,
      );
    }
    const created: ManagedGoogleAccount = {
      id: `ga-owner-${Date.now()}`,
      email: targetEmail,
      displayName: q.displayName || 'Owner Account',
      photoUrl: q.photoUrl || '',
      label: 'Primary Owner',
      tags: ['Primary', 'Drive', 'Photos'],
      lastActiveDateIso: today,
      recentActivity: ownerActivity,
      recentActivityCheckedIso: q.recentActivityCheckedIso || nowIso,
      storageUsedGb: q.usedGb,
      storageLimitGb: q.limitGb,
      storageDriveGb: q.driveGb,
      storageTrashGb: q.trashGb,
      storagePhotosMailGb: q.photosMailGb,
      storageGmailGb: q.gmailGb ?? null,
      storagePhotosGb: q.photosGb ?? null,
      storageSheetsGb: q.sheetsGb,
      storageDocsGb: q.docsGb,
      storageSlidesGb: q.slidesGb ?? null,
      storageMediaGb: q.mediaGb,
      storageOtherGb: q.otherGb,
      storageOtherItems: otherItems,
      storageCheckedAt: today,
      storageCheckedIso: nowIso,
      notes: 'Auto-synced real-time via Apps Script',
      updatedAt: nowIso,
    };
    return [created, ...current];
  };

  const refreshLiveStorageAll = useCallback(
    async (options?: {pullSheetFirst?: boolean; manual?: boolean}) => {
      if (inFlightRefreshRef.current) return;
      inFlightRefreshRef.current = true;
      setSheetSyncing(true);
      setSheetSyncError(null);
      try {
        const startMutationVersion = localMutationVersionRef.current;
        const baseline = accountsRef.current;
        const startEmails = new Set(baseline.map((a) => a.email));
        let targetList = loadManagedAccounts(userEmail);
        let remoteAccounts: ManagedGoogleAccount[] = [];
        let remoteCount = 0;

        let ownerQuota: OwnerLiveDriveQuota | null = null;
        let ownerQuotaUpdated = false;
        const collectedWarnings: InactivationMailWarning[] = [];
        const checkedMailInboxes: string[] = [];
        let mailCheckedIso: string | null = null;

        if (isOwnerEffective && userEmail) {
          if (options?.pullSheetFirst) {
            const remote = await fetchOwnerGoogleAccounts(userEmail);
            remoteAccounts = remote.accounts;
            remoteCount = remote.accounts.length;
            targetList = mergeManagedAccounts(targetList, remote.accounts);
          }

          try {
            ownerQuota = await fetchOwnerLiveDriveQuota(userEmail);
            targetList = applyOwnerQuotaToList(targetList, ownerQuota);
            ownerQuotaUpdated = true;
            if (ownerQuota.inactivityMailCheckedIso) {
              mailCheckedIso = ownerQuota.inactivityMailCheckedIso;
              checkedMailInboxes.push(ownerQuota.email || OWNER_EMAIL);
            } else if (
              ownerQuota.inactivityMailAuthorized === false &&
              ownerQuota.inactivityMailError &&
              (options?.pullSheetFirst || options?.manual)
            ) {
              setSheetSyncError(`Gmail scan error: ${ownerQuota.inactivityMailError}`);
            }
            if (Array.isArray(ownerQuota.inactivityWarnings)) {
              collectedWarnings.push(
                ...normalizeInactivityWarnings(ownerQuota.inactivityWarnings),
              );
            }
          } catch (quotaErr) {
            if (options?.pullSheetFirst || options?.manual) {
              setSheetSyncError(
                quotaErr instanceof Error
                  ? quotaErr.message
                  : 'Push latest Apps Script to enable automatic owner live quota.',
              );
            }
          }
        }

        const refreshedPairs = await Promise.all(
          targetList.map(async (acc) => {
            if (acc.email === OWNER_EMAIL && ownerQuotaUpdated) {
              return null;
            }
            if (isValidLiveFeedUrl(acc.liveFeedUrl || '')) {
              try {
                const res = await fetchQuotaFromLiveFeedUrl(acc.liveFeedUrl!);
                if (res.email && res.email !== acc.email) {
                  return null;
                }
                return {email: acc.email, res, fromLiveFeed: true};
              } catch {
                // Fall back to RAM token if live feed temporarily failed
              }
            }
            if (!hasActiveSessionToken(acc.email)) return null;
            const res = await refreshAccountViaSessionToken(acc.email);
            return res ? {email: acc.email, res, fromLiveFeed: false} : null;
          }),
        );

        // Rebase all fetched results onto the latest local state so accounts added or
        // deleted while this async refresh was in flight are never wiped out or resurrected.
        const mutatedDuringRefresh = localMutationVersionRef.current !== startMutationVersion;
        let working = accountsRef.current;

        if (options?.pullSheetFirst && remoteAccounts.length > 0) {
          const remoteToMerge = mutatedDuringRefresh
            ? remoteAccounts.filter((ra) => !startEmails.has(ra.email.trim().toLowerCase()))
            : remoteAccounts;
          if (remoteToMerge.length > 0) {
            working = mergeManagedAccounts(working, remoteToMerge);
          }
        }

        if (ownerQuota) {
          const ownerEmailNorm = ownerQuota.email.trim().toLowerCase();
          const ownerDeletedDuringRefresh =
            mutatedDuringRefresh &&
            startEmails.has(ownerEmailNorm) &&
            !working.some((a) => a.email === ownerEmailNorm);
          if (!ownerDeletedDuringRefresh) {
            working = applyOwnerQuotaToList(working, ownerQuota);
          }
        }

        let liveRefreshedCount = 0;
        for (const item of refreshedPairs) {
          if (!item) continue;
          const existsNow = working.some((a) => a.email === item.email);
          if (!existsNow) continue;
          liveRefreshedCount += 1;
          working = working.map((a) =>
            a.email === item.email
              ? mergeQuotaIntoAccount(a, item.res, {preserveManualLastActive: true})
              : a,
          );
          if (item.res.inactivityMailCheckedIso) {
            mailCheckedIso = item.res.inactivityMailCheckedIso;
            checkedMailInboxes.push(item.email);
          }
          if (Array.isArray(item.res.inactivityWarnings)) {
            collectedWarnings.push(
              ...normalizeInactivityWarnings(item.res.inactivityWarnings),
            );
          }
        }

        if (checkedMailInboxes.length > 0 && mailCheckedIso) {
          working = applyInactivityWarningsToAccounts(
            working,
            collectedWarnings,
            checkedMailInboxes,
            mailCheckedIso,
          );
        }

        const dataChanged = hasAccountsQuotaChanged(accountsRef.current, working);
        const now = Date.now();
        const heartbeatDue = now - lastCloudPersistAtRef.current >= CLOUD_HEARTBEAT_INTERVAL_MS;
        const shouldPersistCloud =
          !mutatedDuringRefresh &&
          (dataChanged ||
            Boolean(options?.pullSheetFirst) ||
            Boolean(options?.manual) ||
            (working.length > remoteCount && remoteCount > 0) ||
            ((ownerQuotaUpdated || liveRefreshedCount > 0) && heartbeatDue));

        accountsRef.current = working;
        setAccounts(working);
        saveManagedAccounts(working, userEmail);
        setNowMs(now);

        if (shouldPersistCloud) {
          lastCloudPersistAtRef.current = now;
          onAccountsChangedRef.current?.(working);
          if (
            isOwnerEffective &&
            userEmail &&
            (working.length > remoteCount ||
              ownerQuotaUpdated ||
              liveRefreshedCount > 0 ||
              options?.pullSheetFirst)
          ) {
            const saved = await saveOwnerGoogleAccounts(userEmail, working);
            saveAccountsLastSyncedAt(saved.savedAt, userEmail);
            setLastSyncedAt(saved.savedAt);
          }
        }
      } catch (err) {
        setSheetSyncError(
          err instanceof Error ? err.message : 'Unable to sync real-time Google storage.',
        );
      } finally {
        inFlightRefreshRef.current = false;
        setSheetSyncing(false);
      }
    },
    [isOwnerEffective, userEmail],
  );

  const hasLiveFeedAccounts = useMemo(
    () => accounts.some((a) => isValidLiveFeedUrl(a.liveFeedUrl || '')),
    [accounts],
  );

  useEffect(() => {
    if (isOwnerEffective && userEmail) {
      if (hasPulledOwnerSheetRef.current) return;
      hasPulledOwnerSheetRef.current = true;
      void refreshLiveStorageAll({pullSheetFirst: true});
      return;
    }
    hasPulledOwnerSheetRef.current = false;
    if (hasLiveFeedAccounts) {
      void refreshLiveStorageAll({pullSheetFirst: false});
    }
  }, [isOwnerEffective, userEmail, hasLiveFeedAccounts, refreshLiveStorageAll]);

  useEffect(() => {
    const hasAutoSources =
      (isOwnerEffective && Boolean(userEmail)) ||
      getActiveSessionTokenCount() > 0 ||
      hasLiveFeedAccounts;
    if (!hasAutoSources) return;

    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshLiveStorageAll({pullSheetFirst: false});
      }
    }, LIVE_POLL_INTERVAL_MS);

    const triggerImmediateRefresh = () => {
      if (document.visibilityState === 'visible') {
        void refreshLiveStorageAll({pullSheetFirst: false});
      }
    };
    window.addEventListener('focus', triggerImmediateRefresh);
    document.addEventListener('visibilitychange', triggerImmediateRefresh);

    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', triggerImmediateRefresh);
      document.removeEventListener('visibilitychange', triggerImmediateRefresh);
    };
  }, [isOwnerEffective, userEmail, hasLiveFeedAccounts, refreshLiveStorageAll]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      for (const tag of acc.tags) {
        set.add(tag);
      }
    }
    return Array.from(set);
  }, [accounts]);

  const stats = useMemo(() => {
    let alertsCount = 0;
    let totalUsed = 0;
    let totalLimit = 0;
    let totalFree = 0;
    let nearFullCount = 0;
    let needsCheckCount = 0;
    let mailWarningsCount = 0;

    for (const acc of accounts) {
      const needsCheck = getInactivityStatus(acc.lastActiveDateIso).level !== 'active';
      const hasMailWarning = Boolean(acc.inactivationAlertDetected);
      const pct =
        acc.storageUsedGb !== null && acc.storageLimitGb > 0
          ? (acc.storageUsedGb / acc.storageLimitGb) * 100
          : 0;
      const isNearFull = acc.storageUsedGb !== null && pct >= 80;
      if (needsCheck) needsCheckCount += 1;
      if (isNearFull) nearFullCount += 1;
      if (hasMailWarning) mailWarningsCount += 1;
      if (needsCheck || isNearFull || hasMailWarning) alertsCount += 1;
      totalUsed += acc.storageUsedGb ?? 0;
      totalLimit += acc.storageLimitGb;
      if (acc.storageUsedGb !== null) {
        totalFree += Math.max(0, acc.storageLimitGb - acc.storageUsedGb);
      } else {
        totalFree += acc.storageLimitGb;
      }
    }
    return {
      alertsCount,
      needsCheckCount,
      nearFullCount,
      mailWarningsCount,
      totalUsed,
      totalLimit,
      totalFree,
    };
  }, [accounts]);

  const mailWarningAccounts = useMemo(
    () => accounts.filter((a) => Boolean(a.inactivationAlertDetected)),
    [accounts],
  );

  const visibleAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      if (filterTag === 'all') return true;
      if (filterTag === 'mail_alert') {
        return Boolean(acc.inactivationAlertDetected);
      }
      if (filterTag === 'needs_check') {
        return getInactivityStatus(acc.lastActiveDateIso).level !== 'active';
      }
      if (filterTag === 'near_full') {
        return (
          acc.storageUsedGb !== null &&
          acc.storageLimitGb > 0 &&
          (acc.storageUsedGb / acc.storageLimitGb) * 100 >= 80
        );
      }
      return acc.tags.includes(filterTag);
    });
  }, [accounts, filterTag]);

  const handleMoveAccount = (id: string, direction: -1 | 1) => {
    const idx = accountsRef.current.findIndex((a) => a.id === id);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= accountsRef.current.length) return;
    const next = [...accountsRef.current];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    persist(next, {isUserMutation: true});
  };

  const openAdd = () => {
    setEditingId(null);
    setConfirmDeleteId(null);
    setFormError(null);
    setEmailDraft('');
    setLabelDraft('');
    setPurposeDraft('');
    setBackupMethodDraft('');
    setCustomFieldsDraft([]);
    setInactivationTrackedDraft(true);
    setTagsDraft(['Backup']);
    setCustomTagDraft('');
    setLiveFeedUrlDraft('');
    setCopiedScript(false);
    setShowScriptCode(false);
    setTestingFeedUrl(false);
    setFeedTestResult(null);
    setNotesDraft('');
    setEditorOpen(true);
  };

  const openEdit = (acc: ManagedGoogleAccount) => {
    setEditingId(acc.id);
    setConfirmDeleteId(null);
    setFormError(null);
    setEmailDraft(acc.email);
    setLabelDraft(acc.label);
    setPurposeDraft(acc.purpose || '');
    setBackupMethodDraft(acc.backupMethod || '');
    setCustomFieldsDraft(Array.isArray(acc.customFields) ? acc.customFields.map((f) => ({...f})) : []);
    setInactivationTrackedDraft(acc.inactivationEmailTracked !== false);
    setTagsDraft(acc.tags);
    setCustomTagDraft('');
    setLiveFeedUrlDraft(acc.liveFeedUrl || '');
    setCopiedScript(false);
    setShowScriptCode(false);
    setTestingFeedUrl(false);
    setFeedTestResult(null);
    setNotesDraft(acc.notes);
    setEditorOpen(true);
  };

  const toggleDraftTag = (tag: string) => {
    setTagsDraft((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const insertPresetIntoText = (
    current: string,
    token: string,
    setter: (next: string) => void,
  ) => {
    const clean = current.trim();
    if (!clean) {
      setter(token);
      return;
    }
    const parts = clean.split(/[,/·]/).map((s) => s.trim().toLowerCase());
    if (parts.includes(token.toLowerCase())) return;
    setter(`${clean} · ${token}`);
  };

  const handleAddCustomFieldRow = () => {
    setCustomFieldsDraft((prev) => [...prev, {key: '', value: ''}]);
  };

  const handleUpdateCustomFieldRow = (idx: number, field: 'key' | 'value', val: string) => {
    setCustomFieldsDraft((prev) =>
      prev.map((item, i) => (i === idx ? {...item, [field]: val} : item)),
    );
  };

  const handleRemoveCustomFieldRow = (idx: number) => {
    setCustomFieldsDraft((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddCustomTag = () => {
    const clean = customTagDraft.trim();
    if (!clean) return;
    if (!tagsDraft.includes(clean)) {
      setTagsDraft((prev) => [...prev, clean]);
    }
    setCustomTagDraft('');
  };

  const handleSaveAccount = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const current = accountsRef.current;
    const existing = editingId
      ? current.find((a) => a.id === editingId)
      : current.find((a) => a.email === emailDraft.trim().toLowerCase());
    // Mail address, last active date, and quota/storage cannot be edited on existing accounts
    const email = existing ? existing.email : emailDraft.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setFormError('Enter a valid Google email address.');
      return;
    }
    const trimmedFeedUrl = liveFeedUrlDraft.trim();
    if (trimmedFeedUrl && !isValidLiveFeedUrl(trimmedFeedUrl)) {
      setFormError('Live Feed URL must start with https://script.google.com/macros/');
      return;
    }

    const cleanedCustomFields = customFieldsDraft
      .map((f) => ({key: f.key.trim(), value: f.value.trim()}))
      .filter((f) => f.key || f.value);

    const entry: ManagedGoogleAccount = {
      id: existing?.id || editingId || `ga-${Date.now()}`,
      email,
      displayName: existing?.displayName || '',
      photoUrl: existing?.photoUrl || '',
      label: labelDraft.trim(),
      purpose: purposeDraft.trim(),
      backupMethod: backupMethodDraft.trim(),
      customFields: cleanedCustomFields,
      tags: tagsDraft,
      lastActiveDateIso: existing?.lastActiveDateIso || getTodayIsoDate(),
      inactivationEmailTracked: inactivationTrackedDraft,
      inactivationAlertDetected: inactivationTrackedDraft
        ? Boolean(existing?.inactivationAlertDetected)
        : false,
      inactivationAlertSubject: existing?.inactivationAlertSubject || '',
      inactivationAlertDateIso: existing?.inactivationAlertDateIso || '',
      inactivationAlertSnippet: existing?.inactivationAlertSnippet || '',
      inactivationAlertCheckedIso: existing?.inactivationAlertCheckedIso ?? null,
      inactivationAlertDismissedAt: existing?.inactivationAlertDismissedAt ?? null,
      recentActivity: existing?.recentActivity ?? [],
      recentActivityCheckedIso: existing?.recentActivityCheckedIso ?? null,
      storageUsedGb: existing?.storageUsedGb ?? null,
      storageLimitGb: existing?.storageLimitGb ?? 15,
      storageDriveGb: existing?.storageDriveGb ?? null,
      storageTrashGb: existing?.storageTrashGb ?? null,
      storagePhotosMailGb: existing?.storagePhotosMailGb ?? null,
      storageGmailGb: existing?.storageGmailGb ?? null,
      storagePhotosGb: existing?.storagePhotosGb ?? null,
      storageSheetsGb: existing?.storageSheetsGb ?? null,
      storageDocsGb: existing?.storageDocsGb ?? null,
      storageSlidesGb: existing?.storageSlidesGb ?? null,
      storageMediaGb: existing?.storageMediaGb ?? null,
      storageOtherGb: existing?.storageOtherGb ?? null,
      storageOtherItems: existing?.storageOtherItems ?? [],
      storageCheckedAt: existing?.storageCheckedAt ?? null,
      storageCheckedIso: existing?.storageCheckedIso ?? null,
      liveFeedUrl: trimmedFeedUrl,
      notes: notesDraft.trim(),
      updatedAt: new Date().toISOString(),
    };

    const next = existing
      ? current.map((a) => (a.id === existing.id ? entry : a))
      : [entry, ...current];
    persist(next, {isUserMutation: true});
    if (!existing) {
      setFilterTag('all');
      setReorderMode(false);
    }
    setFormError(null);
    setEditorOpen(false);
    setNotice({
      type: 'ok',
      text: existing ? `Updated ${email}.` : `Added ${email}.`,
    });
    if (trimmedFeedUrl) {
      void handleRefreshAccountOrLogin(email);
    }
  };

  const handleDismissInactivationAlert = (id: string) => {
    const today = getTodayIsoDate();
    const current = accountsRef.current;
    const target = current.find((a) => a.id === id);
    persist(
      current.map((a) =>
        a.id === id
          ? {
              ...a,
              inactivationAlertDetected: false,
              inactivationAlertDismissedAt: a.inactivationAlertDateIso || today,
              updatedAt: new Date().toISOString(),
            }
          : a,
      ),
      {isUserMutation: true},
    );
    if (target) {
      setNotice({
        type: 'ok',
        text: `Dismissed inactivation alert for ${target.email}.`,
      });
    }
  };

  const handleCheckInactivityMailNow = async () => {
    if (checkingMailNow) return;
    setCheckingMailNow(true);
    setNotice(null);
    try {
      const warnings: InactivationMailWarning[] = [];
      const checkedInboxes: string[] = [];
      let latestCheckedIso: string | null = null;

      if (isOwnerEffective && userEmail) {
        const res = await fetchOwnerInactivityMailAlerts(userEmail, {force: true});
        if (!res.mailAuthorized) {
          throw new Error(
            res.error
              ? `Gmail scan error: ${res.error}`
              : 'Redeploy & authorize updated Apps Script once so Gmail inactivation scan can run.',
          );
        }
        if (res.checkedIso) {
          latestCheckedIso = res.checkedIso;
          checkedInboxes.push(OWNER_EMAIL);
        }
        warnings.push(...normalizeInactivityWarnings(res.warnings));
      }

      const feedResults = await Promise.all(
        accountsRef.current
          .filter((a) => a.email !== OWNER_EMAIL && isValidLiveFeedUrl(a.liveFeedUrl || ''))
          .map(async (acc) => {
            try {
              const res = await fetchQuotaFromLiveFeedUrl(acc.liveFeedUrl!, {forceMail: true});
              return {email: acc.email, res};
            } catch {
              return null;
            }
          }),
      );

      for (const item of feedResults) {
        if (!item) continue;
        if (item.res.inactivityMailCheckedIso) {
          latestCheckedIso = item.res.inactivityMailCheckedIso;
          checkedInboxes.push(item.email);
        }
        if (Array.isArray(item.res.inactivityWarnings)) {
          warnings.push(...normalizeInactivityWarnings(item.res.inactivityWarnings));
        }
      }

      if (checkedInboxes.length === 0) {
        setNotice({
          type: 'error',
          text: 'Connect Apps Script (or Setup 24/7 on an account) to scan Gmail for inactivation warnings.',
        });
        return;
      }

      const next = applyInactivityWarningsToAccounts(
        accountsRef.current,
        warnings,
        checkedInboxes,
        latestCheckedIso || new Date().toISOString(),
      );
      persist(next);
      const flagged = next.filter((a) => Boolean(a.inactivationAlertDetected));
      setNotice(
        flagged.length > 0
          ? {
              type: 'error',
              text: `Inactivation warning email found for ${flagged.map((a) => a.email).join(', ')}!`,
            }
          : {
              type: 'ok',
              text: `Mail checked (${checkedInboxes.length} inbox${checkedInboxes.length === 1 ? '' : 'es'}) — no Google inactivation warning emails found.`,
            },
      );
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to check inactivation emails.',
      });
    } finally {
      setCheckingMailNow(false);
    }
  };

  const handleDelete = (id: string) => {
    persist(accountsRef.current.filter((a) => a.id !== id), {isUserMutation: true});
    setEditorOpen(false);
    setConfirmDeleteId(null);
    setNotice({type: 'ok', text: 'Account removed from your saved list.'});
  };

  const handleRefreshAccountOrLogin = async (loginHint?: string) => {
    if (activeLoginEmail !== null) return;
    setActiveLoginEmail(loginHint || '__new__');
    setNotice(null);
    try {
      const normalizedHint = loginHint?.trim().toLowerCase();

      // 1. Instant real-time refresh for owner account via Apps Script
      if (normalizedHint && normalizedHint === OWNER_EMAIL && isOwnerEffective && userEmail) {
        try {
          const ownerQuota = await fetchOwnerLiveDriveQuota(userEmail);
          const next = applyOwnerQuotaToList(accountsRef.current, ownerQuota);
          persist(next);
          setNowMs(Date.now());
          const freeGb = Math.max(0, ownerQuota.limitGb - ownerQuota.usedGb);
          setNotice({
            type: 'ok',
            text: `Live quota refreshed for ${ownerQuota.email}: ${formatStorageGb(freeGb)} free.`,
          });
          return;
        } catch {
          // Fall back if Apps Script deployment doesn't support owner_drive_quota yet
        }
      }

      // 2. Instant 24/7 real-time refresh via per-account Apps Script Live Feed URL
      const targetAccount = normalizedHint
        ? accountsRef.current.find((a) => a.email === normalizedHint)
        : undefined;
      if (targetAccount && isValidLiveFeedUrl(targetAccount.liveFeedUrl || '')) {
        const liveQuota = await fetchQuotaFromLiveFeedUrl(targetAccount.liveFeedUrl!);
        if (liveQuota.email && liveQuota.email !== targetAccount.email) {
          throw new Error(
            `That Live Feed URL belongs to ${liveQuota.email}, not ${targetAccount.email}.`,
          );
        }
        const freeGb = Math.max(0, liveQuota.limitGb - liveQuota.usedGb);
        const next = accountsRef.current.map((a) =>
          a.id === targetAccount.id
            ? mergeQuotaIntoAccount(a, liveQuota, {preserveManualLastActive: true})
            : a,
        );
        persist(next);
        setNowMs(Date.now());
        setNotice({
          type: 'ok',
          text: `Live quota refreshed for ${targetAccount.email}: ${formatStorageGb(freeGb)} free.`,
        });
        return;
      }

      // 3. Instant real-time refresh if account has active RAM token
      if (normalizedHint && hasActiveSessionToken(normalizedHint)) {
        const silentQuota = await refreshAccountViaSessionToken(normalizedHint);
        if (silentQuota) {
          const freeGb = Math.max(0, silentQuota.limitGb - silentQuota.usedGb);
          const next = accountsRef.current.map((a) =>
            a.email === silentQuota.email ? mergeQuotaIntoAccount(a, silentQuota) : a,
          );
          persist(next);
          setNowMs(Date.now());
          setNotice({
            type: 'ok',
            text: `Live refreshed ${silentQuota.email}: ${formatStorageGb(freeGb)} free.`,
          });
          return;
        }
      }

      // 4. Apps Script-only flow: prompt user to connect the account's Apps Script URL
      if (targetAccount) {
        openEdit(targetAccount);
        setNotice({
          type: 'ok',
          text: `Connect ${targetAccount.email}'s Apps Script URL below to enable live storage & mail sync.`,
        });
      } else {
        openAdd();
      }
      setNowMs(Date.now());
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to refresh account via Apps Script.',
      });
    } finally {
      setActiveLoginEmail(null);
    }
  };

  const handleCopyEmail = async (email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      window.setTimeout(() => {
        setCopiedEmail((curr) => (curr === email ? null : curr));
      }, 1800);
    } catch {
      setNotice({type: 'error', text: `Copy manually: ${email}`});
    }
  };

  const handleCopyQuotaScript = async () => {
    try {
      await navigator.clipboard.writeText(PER_ACCOUNT_QUOTA_SCRIPT_SNIPPET);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      setShowScriptCode(true);
      setNotice({
        type: 'error',
        text: 'Tap inside the code box below and tap Select All → Copy.',
      });
    }
  };

  const handleTestLiveFeedUrl = async () => {
    const trimmed = liveFeedUrlDraft.trim();
    if (!isValidLiveFeedUrl(trimmed)) {
      setFeedTestResult({
        ok: false,
        text: 'Paste a valid URL starting with https://script.google.com/macros/',
      });
      return;
    }
    setTestingFeedUrl(true);
    setFeedTestResult(null);
    try {
      const res = await fetchQuotaFromLiveFeedUrl(trimmed);
      const expectedEmail = (editingAccount?.email || emailDraft).trim().toLowerCase();
      if (expectedEmail && res.email && res.email !== expectedEmail) {
        setFeedTestResult({
          ok: false,
          text: `Wrong Gmail! That script belongs to ${res.email}, not ${expectedEmail}. Switch accounts in script.google.com and redeploy.`,
        });
        return;
      }
      const freeGb = Math.max(0, res.limitGb - res.usedGb);
      const hasGmailReady =
        res.gmailGb !== null &&
        res.gmailGb !== undefined &&
        Boolean(res.inactivityMailCheckedIso);
      setFeedTestResult({
        ok: true,
        text: hasGmailReady
          ? `Verified ${res.email} · ${formatStorageGb(freeGb)} free · Gmail/Photos split & 7d mail sync ON. Tap Save!`
          : res.gmailError
            ? `Connected ${res.email} (${formatStorageGb(freeGb)} free), but Gmail returned: ${res.gmailError}`
            : `Connected ${res.email} (${formatStorageGb(freeGb)} free), but Gmail isn't enabled yet—in Apps Script tap Services (+) → Gmail API → Add, deploy a New version, then tap Test again.`,
      });
    } catch (err) {
      setFeedTestResult({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Could not reach script. Check Web App access is set to "Anyone".',
      });
    } finally {
      setTestingFeedUrl(false);
    }
  };

  const syncedTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="mx-auto max-w-[540px] space-y-2">
      {/* Compact Dedicated Google Menu Header */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line border-t-[3px] border-t-accent bg-surface px-2.5 py-2 shadow-[0_4px_14px_-8px_rgba(0,122,85,0.2)]">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-ink cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
            <HardDrive className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-[13.5px] font-bold leading-tight text-ink">
              Google
            </h1>
            <p className="truncate text-[10px] text-ink-muted">
              {sheetSyncError
                ? sheetSyncError
                : userEmail
                  ? sheetSyncing
                    ? 'Refreshing live data…'
                    : isOwnerEffective || hasLiveFeedAccounts || getActiveSessionTokenCount() > 0
                      ? syncedTimeLabel
                        ? `Live every 10s · ${userEmail} · ${syncedTimeLabel}`
                        : `Live every 10s · ${userEmail}`
                      : syncedTimeLabel
                        ? `Saved for ${userEmail} · ${syncedTimeLabel}`
                        : `Saved for ${userEmail}`
                  : hasLiveFeedAccounts
                    ? 'Live every 10s (Apps Script) · Sign in to sync'
                    : 'Quota & 2-yr activity · Sign in to sync'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {(isOwnerEffective || getActiveSessionTokenCount() > 0 || hasLiveFeedAccounts) && (
            <button
              type="button"
              disabled={sheetSyncing}
              onClick={() =>
                void refreshLiveStorageAll({pullSheetFirst: isOwnerEffective, manual: true})
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-accent-soft px-2 text-[10.5px] font-semibold text-accent hover:border-accent/45 cursor-pointer disabled:opacity-55"
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
              </span>
              <RefreshCw className={`h-3 w-3 ${sheetSyncing ? 'animate-spin' : ''}`} />
              <span>Live</span>
            </button>
          )}
          {!userEmail && (
            <span className="inline-flex h-7 items-center rounded-lg border border-[#e4d2b4] bg-[#fdf4e6] px-1.5 text-[10px] font-medium text-[#8a5724]">
              Local
            </span>
          )}
          {userEmail && (
            <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-[#f4fbf7] px-1.5 text-[10px] font-medium text-accent">
              <Cloud className="h-3 w-3" />
              <span className="hidden sm:inline">Synced</span>
            </span>
          )}
        </div>
      </div>

      {/* Compact 1-line Inactivation Email Alert Summary (per-account details shown once on each card) */}
      {mailWarningAccounts.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-[1.5px] border-[#d97066] bg-[#fef2f1] px-2.5 py-2 text-[#9b2219]"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-xs font-bold">
            <Bell className="h-3.5 w-3.5 shrink-0 text-[#b42318]" />
            <span className="truncate">
              Inactivation warning in {mailWarningAccounts.length}{' '}
              {mailWarningAccounts.length === 1 ? 'account' : 'accounts'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {filterTag !== 'mail_alert' && (
              <button
                type="button"
                onClick={() => setFilterTag('mail_alert')}
                className="rounded-lg border border-[#d97066] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#b42318] hover:bg-[#fde4e1] cursor-pointer"
              >
                Show
              </button>
            )}
            <a
              href="https://mail.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-[#b42318] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#991b1b]"
            >
              <span>Open Mail</span>
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </div>
        </div>
      )}

      {/* Multi-account Totals Bar (only shown when comparing 2+ accounts so single-account stats aren't repeated) */}
      {accounts.length > 1 && (
        <div className="grid grid-cols-3 gap-1.5">
          <div className="rounded-xl border-[1.5px] border-line bg-surface px-2 py-1.5 text-center shadow-2xs">
            <div className="inline-flex items-center gap-1 text-ink-muted">
              <Database className="h-2.5 w-2.5 text-accent" />
              <span className="text-[9.5px] font-medium">Free Total</span>
            </div>
            <div className="truncate text-[12.5px] font-bold leading-tight text-accent tabular-nums">
              {formatStorageGb(stats.totalFree)}
            </div>
          </div>

          <div className="rounded-xl border-[1.5px] border-line bg-surface px-2 py-1.5 text-center shadow-2xs">
            <div className="inline-flex items-center gap-1 text-ink-muted">
              <HardDrive className="h-2.5 w-2.5 text-accent" />
              <span className="text-[9.5px] font-medium">Used / Cap</span>
            </div>
            <div className="truncate text-[11.5px] font-bold leading-tight text-ink tabular-nums">
              {`${formatStorageGb(stats.totalUsed)} / ${Math.round(stats.totalLimit)}G`}
            </div>
          </div>

          <div
            className={`rounded-xl border-[1.5px] px-2 py-1.5 text-center shadow-2xs ${
              stats.alertsCount > 0
                ? 'border-[#d97066] bg-[#fef4f3]'
                : 'border-line bg-surface'
            }`}
          >
            <div
              className={`inline-flex items-center gap-1 ${
                stats.alertsCount > 0 ? 'text-[#b42318]' : 'text-ink-muted'
              }`}
            >
              {stats.alertsCount > 0 ? (
                <AlertTriangle className="h-2.5 w-2.5" />
              ) : (
                <CheckCircle2 className="h-2.5 w-2.5 text-accent" />
              )}
              <span className="text-[9.5px] font-medium">Alerts</span>
            </div>
            <div
              className={`text-[12.5px] font-bold leading-tight tabular-nums ${
                stats.alertsCount > 0 ? 'text-[#b42318]' : 'text-accent'
              }`}
            >
              {stats.alertsCount}
            </div>
          </div>
        </div>
      )}

      {/* Compact Action Row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-[11.5px] font-semibold text-white hover:bg-accent-hover active:scale-[0.99] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Account (Apps Script)</span>
        </button>
        {(isOwnerEffective || hasLiveFeedAccounts) && (
          <button
            type="button"
            disabled={checkingMailNow}
            onClick={() => void handleCheckInactivityMailNow()}
            title="Check Gmail for Google inactivation warning emails"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-line bg-surface px-2.5 text-[11.5px] font-semibold text-ink hover:border-accent/45 hover:bg-accent-soft/50 disabled:opacity-55 cursor-pointer"
          >
            {checkingMailNow ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-accent" />
            ) : (
              <Mail className="h-3.5 w-3.5 text-accent" />
            )}
            <span>Check Mail</span>
          </button>
        )}
      </div>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] ${
            notice.type === 'error'
              ? 'border-[#e69f98] bg-[#fef4f3] text-[#b42318]'
              : 'border-accent/30 bg-accent-soft text-accent'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Compact Filter Strip & Rearrange Toggle */}
      {accounts.length > 0 && (
        <div className="flex items-center gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              {id: 'all', label: `All (${accounts.length})`},
              ...(stats.mailWarningsCount > 0
                ? [{id: 'mail_alert', label: `Mail Alert (${stats.mailWarningsCount})`}]
                : []),
              {
                id: 'needs_check',
                label:
                  stats.needsCheckCount > 0
                    ? `Needs check (${stats.needsCheckCount})`
                    : 'Needs check',
              },
              {
                id: 'near_full',
                label:
                  stats.nearFullCount > 0 ? `Near full (${stats.nearFullCount})` : 'Near full',
              },
              ...allTags.map((t) => ({id: t, label: t})),
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setFilterTag(opt.id);
                  if (opt.id !== 'all') setReorderMode(false);
                }}
                className={`shrink-0 whitespace-nowrap rounded-lg border px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                  filterTag === opt.id
                    ? 'border-accent bg-accent-soft text-accent font-semibold'
                    : 'border-line bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {accounts.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setReorderMode((prev) => {
                  const next = !prev;
                  if (next) setFilterTag('all');
                  return next;
                });
              }}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                reorderMode
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-ink-muted hover:border-accent/45 hover:text-accent'
              }`}
            >
              <ArrowUpDown className="h-3 w-3" />
              <span>{reorderMode ? 'Done' : 'Order'}</span>
            </button>
          )}
        </div>
      )}

      {reorderMode && accounts.length > 1 && (
        <div className="rounded-lg border border-accent/45 bg-accent-soft px-2.5 py-1 text-center text-[10px] font-medium text-accent">
          Tap ↑ / ↓ on any account to rearrange — saved automatically.
        </div>
      )}

      {/* Account List */}
      {visibleAccounts.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface px-4 py-6 text-center">
          <span className="mx-auto inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent">
            <HardDrive className="h-4.5 w-4.5" strokeWidth={1.8} />
          </span>
          <p className="mt-2 text-xs font-semibold text-ink">
            {accounts.length === 0 ? 'No Google accounts added yet' : 'No matching accounts'}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
            {accounts.length === 0
              ? 'Tap “Add Account (Apps Script)” to view separated Gmail, Drive, Photos & Other storage.'
              : 'Try switching to All or a different filter tag.'}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {visibleAccounts.map((acc) => {
            const status = getInactivityStatus(acc.lastActiveDateIso);
            const pct =
              acc.storageUsedGb !== null && acc.storageLimitGb > 0
                ? Math.min(100, Math.round((acc.storageUsedGb / acc.storageLimitGb) * 100))
                : null;
            const freeGb =
              acc.storageUsedGb !== null
                ? Math.max(0, acc.storageLimitGb - acc.storageUsedGb)
                : null;
            const isRefreshingThis = activeLoginEmail === acc.email;
            const primaryTitle = acc.label || acc.displayName || acc.email;
            const freshness = formatFreshnessLabel(acc.storageCheckedIso, acc.storageCheckedAt, nowMs);
            const hasLiveFeed = isValidLiveFeedUrl(acc.liveFeedUrl || '');
            const isOwnerAutoAccount =
              acc.email === OWNER_EMAIL && isOwnerEffective && Boolean(userEmail);
            const canSilentRefresh =
              isOwnerAutoAccount || hasLiveFeed || hasActiveSessionToken(acc.email);

            const limitSafe = acc.storageLimitGb > 0 ? acc.storageLimitGb : 15;
            const trashGb = Math.max(0, acc.storageTrashGb ?? 0);
            const driveActiveGb =
              acc.storageDriveGb !== null && acc.storageDriveGb !== undefined
                ? Math.max(0, acc.storageDriveGb - trashGb)
                : 0;
            const photosMailGb =
              acc.storagePhotosMailGb !== null && acc.storagePhotosMailGb !== undefined
                ? Math.max(0, acc.storagePhotosMailGb)
                : acc.storageUsedGb !== null && acc.storageDriveGb !== null && acc.storageDriveGb !== undefined
                  ? Math.max(0, acc.storageUsedGb - acc.storageDriveGb)
                  : 0;
            const hasSegmentedData =
              acc.storageDriveGb !== null && acc.storageDriveGb !== undefined;

            // Compute separated Gmail & Google Photos values (exact live Apps Script or manual split; otherwise honest shared pool)
            const explicitGmail =
              acc.storageGmailGb !== null && acc.storageGmailGb !== undefined
                ? acc.storageGmailGb
                : null;
            const explicitPhotos =
              acc.storagePhotosGb !== null && acc.storagePhotosGb !== undefined
                ? acc.storagePhotosGb
                : null;
            const autoSplitSource = isOwnerAutoAccount || hasLiveFeed;

            const gmailDisplay =
              explicitGmail !== null
                ? {value: formatStorageGb(explicitGmail), note: autoSplitSource ? 'Live' : 'Saved'}
                : explicitPhotos !== null && hasSegmentedData
                  ? {
                      value: formatStorageGb(Math.max(0, photosMailGb - explicitPhotos)),
                      note: 'Derived',
                    }
                  : hasSegmentedData
                    ? {value: formatStorageGb(photosMailGb), note: 'w/ Photos'}
                    : {value: '—', note: ''};

            const photosDisplay =
              explicitPhotos !== null
                ? {value: formatStorageGb(explicitPhotos), note: autoSplitSource ? 'Live' : 'Saved'}
                : explicitGmail !== null && hasSegmentedData
                  ? {
                      value: formatStorageGb(Math.max(0, photosMailGb - explicitGmail)),
                      note: 'Derived',
                    }
                  : hasSegmentedData
                    ? {value: formatStorageGb(photosMailGb), note: 'w/ Gmail'}
                    : {value: '—', note: ''};

            const hasExactMailPhotosSplit =
              explicitGmail !== null || explicitPhotos !== null;
            const gmailBarGb =
              explicitGmail !== null
                ? Math.max(0, explicitGmail)
                : explicitPhotos !== null && hasSegmentedData
                  ? Math.max(0, photosMailGb - explicitPhotos)
                  : 0;
            const photosBarGb =
              explicitPhotos !== null
                ? Math.max(0, explicitPhotos)
                : explicitGmail !== null && hasSegmentedData
                  ? Math.max(0, photosMailGb - explicitGmail)
                  : 0;

            const nonDrivePoolGb = hasExactMailPhotosSplit
              ? gmailBarGb + photosBarGb
              : photosMailGb;
            const residualOtherGb =
              hasSegmentedData && acc.storageUsedGb !== null
                ? Math.max(0, acc.storageUsedGb - driveActiveGb - nonDrivePoolGb - trashGb)
                : 0;
            const otherBreakdownGb = trashGb + residualOtherGb;

            const gmailPct = hasExactMailPhotosSplit
              ? Math.min(100, (gmailBarGb / limitSafe) * 100)
              : 0;
            const drivePct = Math.min(100 - gmailPct, (driveActiveGb / limitSafe) * 100);
            const photosPct = hasExactMailPhotosSplit
              ? Math.min(100 - gmailPct - drivePct, (photosBarGb / limitSafe) * 100)
              : 0;
            const photosMailPct = hasExactMailPhotosSplit
              ? photosPct
              : Math.min(100 - drivePct, (photosMailGb / limitSafe) * 100);
            const otherPct = Math.min(
              100 - gmailPct - drivePct - photosMailPct,
              (otherBreakdownGb / limitSafe) * 100,
            );
            const redundantTerms = new Set(
              [acc.purpose, acc.label, acc.displayName]
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .map((s) => s.trim().toLowerCase()),
            );
            const visibleCardTags = Array.from(
              new Set(
                acc.tags.filter((t) => !redundantTerms.has(t.trim().toLowerCase())),
              ),
            );

            return (
              <div
                key={acc.id}
                className={`rounded-xl border-[1.5px] bg-surface px-1.5 py-1.5 space-y-1 shadow-2xs ${
                  status.level === 'urgent' || (pct !== null && pct >= 90)
                    ? 'border-[#d97066]'
                    : 'border-line'
                }`}
              >
                {/* Compact Header Row */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {acc.photoUrl ? (
                      <img
                        src={acc.photoUrl}
                        alt=""
                        className="h-6 w-6 shrink-0 rounded-md border border-line object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-accent-soft text-accent">
                        <Mail className="h-3 w-3" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="flex items-baseline gap-1 min-w-0">
                        <span className="truncate text-[11px] font-bold text-ink">
                          {primaryTitle}
                        </span>
                        {primaryTitle !== acc.email && (
                          <span className="hidden sm:inline truncate text-[9.5px] text-ink-muted">
                            · {acc.email}
                          </span>
                        )}
                      </div>
                      {primaryTitle !== acc.email && (
                        <div className="sm:hidden truncate text-[9px] text-ink-muted leading-tight">
                          {acc.email}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0 text-[8.5px] leading-tight">
                        <span
                          className={`inline-flex items-center gap-0.5 font-semibold ${
                            status.level === 'urgent'
                              ? 'text-[#b42318]'
                              : status.level === 'soon'
                                ? 'text-[#8a5724]'
                                : 'text-accent'
                          }`}
                        >
                          {status.level === 'urgent' ? (
                            <ShieldAlert className="h-2.5 w-2.5 shrink-0" />
                          ) : status.level === 'soon' ? (
                            <CalendarClock className="h-2.5 w-2.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                          )}
                          <span>
                            {status.summary}
                            {acc.lastActiveDateIso ? ` (${acc.lastActiveDateIso})` : ''}
                          </span>
                        </span>
                        {acc.storageCheckedAt && (
                          <span
                            className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                              freshness.isLive ? 'text-accent' : 'text-ink-soft'
                            }`}
                          >
                            {freshness.isLive && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse"
                                aria-hidden="true"
                              />
                            )}
                            <span>{freshness.text}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Compact Action Buttons (or ↑ / ↓ Rearrange Controls) */}
                  <div className="flex shrink-0 items-center gap-1">
                    {reorderMode ? (() => {
                      const posIdx = accounts.findIndex((a) => a.id === acc.id);
                      const isFirst = posIdx <= 0;
                      const isLast = posIdx === -1 || posIdx >= accounts.length - 1;
                      return (
                        <>
                          <span className="rounded border border-line bg-canvas px-1 py-0.5 text-[9px] font-bold text-ink-muted tabular-nums">
                            #{posIdx + 1}
                          </span>
                          <button
                            type="button"
                            disabled={isFirst}
                            onClick={() => handleMoveAccount(acc.id, -1)}
                            aria-label={`Move ${acc.email} up`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-line bg-accent-soft text-accent hover:border-accent/50 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => handleMoveAccount(acc.id, 1)}
                            aria-label={`Move ${acc.email} down`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-line bg-accent-soft text-accent hover:border-accent/50 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </>
                      );
                    })() : (
                      <>
                        {canSilentRefresh ? (
                          <button
                            type="button"
                            disabled={activeLoginEmail !== null}
                            onClick={() => void handleRefreshAccountOrLogin(acc.email)}
                            title={
                              hasLiveFeed || isOwnerAutoAccount
                                ? '24/7 live storage refresh'
                                : 'Live refresh storage'
                            }
                            className="inline-flex h-5.5 items-center gap-0.5 rounded-md border border-line bg-accent-soft px-1.5 text-[9px] font-semibold text-accent hover:border-accent/45 disabled:opacity-50 cursor-pointer"
                          >
                            {isRefreshingThis ? (
                              <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              <Radio className="h-2.5 w-2.5" />
                            )}
                            <span>{isRefreshingThis ? '…' : 'Live'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEdit(acc)}
                            title="Connect Apps Script URL"
                            className="inline-flex h-5.5 items-center gap-0.5 rounded-md border border-line bg-canvas px-1.5 text-[9px] font-semibold text-ink-muted hover:border-accent/45 hover:text-accent cursor-pointer"
                          >
                            <Radio className="h-2.5 w-2.5" />
                            <span>Setup</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(acc)}
                          aria-label={`Edit ${acc.email}`}
                          className="inline-flex h-5.5 w-5.5 items-center justify-center rounded-md border border-line bg-canvas text-ink-muted hover:text-ink cursor-pointer"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Purpose, Backup, Custom Fields, Inactivation Mail & Tags (all details preserved, compact) */}
                {(acc.purpose ||
                  acc.backupMethod ||
                  (acc.customFields && acc.customFields.length > 0) ||
                  acc.inactivationAlertDetected ||
                  acc.inactivationEmailTracked !== false ||
                  visibleCardTags.length > 0) && (
                  <div className="space-y-1">
                    {(acc.purpose || acc.backupMethod || (acc.customFields && acc.customFields.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg border border-line bg-canvas/55 px-1.5 py-0.5 text-[9px] leading-tight">
                        {acc.purpose && (
                          <div className="inline-flex min-w-0 items-center gap-1">
                            <Bookmark className="h-2.5 w-2.5 shrink-0 text-accent" />
                            <span className="truncate">
                              <span className="font-semibold text-ink-muted">Purpose: </span>
                              <span className="font-semibold text-ink">{acc.purpose}</span>
                            </span>
                          </div>
                        )}
                        {acc.backupMethod && (
                          <div className="inline-flex min-w-0 items-center gap-1">
                            <ShieldCheck className="h-2.5 w-2.5 shrink-0 text-accent" />
                            <span className="truncate">
                              <span className="font-semibold text-ink-muted">Backup: </span>
                              <span className="text-ink">{acc.backupMethod}</span>
                            </span>
                          </div>
                        )}
                        {Array.isArray(acc.customFields) &&
                          acc.customFields.map((cf, cfIdx) => (
                            <div key={`${cf.key}-${cfIdx}`} className="inline-flex min-w-0 items-center gap-1">
                              <span className="font-semibold text-ink-muted">{cf.key}:</span>
                              <span className="truncate text-ink">{cf.value}</span>
                            </div>
                          ))}
                      </div>
                    )}

                    {/* Per-Account Inactivation Email Tracking Status */}
                    {acc.inactivationAlertDetected ? (
                      <div className="flex items-start justify-between gap-1.5 rounded-lg border border-[#d97066] bg-[#fef2f1] px-1.5 py-1 text-[9px] leading-tight text-[#9b2219]">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 font-bold">
                            <ShieldAlert className="h-2.5 w-2.5 shrink-0 text-[#b42318]" />
                            <span>
                              Inactivation warning email
                              {acc.inactivationAlertDateIso ? ` (${acc.inactivationAlertDateIso})` : ''}
                            </span>
                          </div>
                          {acc.inactivationAlertSubject && (
                            <p className="mt-0.5 truncate font-medium text-[#7a271a]">
                              {acc.inactivationAlertSubject}
                            </p>
                          )}
                          {acc.inactivationAlertSnippet && (
                            <p className="mt-0.5 line-clamp-1 text-[8.5px] leading-tight text-[#9b2219]/90">
                              {acc.inactivationAlertSnippet}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDismissInactivationAlert(acc.id)}
                          className="shrink-0 rounded-md bg-[#b42318] px-1.5 py-0.5 text-[8.5px] font-semibold text-white hover:bg-[#991b1b] cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    ) : (
                      acc.inactivationEmailTracked !== false && (() => {
                        const checkedMs = acc.inactivationAlertCheckedIso
                          ? Date.parse(acc.inactivationAlertCheckedIso)
                          : NaN;
                        const nextDueDays = Number.isFinite(checkedMs)
                          ? Math.ceil((checkedMs + 7 * 86_400_000 - nowMs) / 86_400_000)
                          : null;
                        const rightLabel = !Number.isFinite(checkedMs)
                          ? 'Auto 7d'
                          : nextDueDays !== null && nextDueDays > 0
                            ? `Next in ${nextDueDays}d`
                            : 'Due · Syncing';
                        return (
                          <div className="flex items-center justify-between gap-1.5 rounded-md border border-line bg-canvas/45 px-1.5 py-0.5 text-[9px] leading-tight text-ink-muted">
                            <span className="inline-flex min-w-0 items-center gap-1">
                              <Mail className="h-2.5 w-2.5 shrink-0 text-accent" />
                              <span className="truncate">
                                Inactivation Mail:{' '}
                                <strong className="font-semibold text-accent">
                                  {acc.inactivationAlertCheckedIso ? 'Clear (No warning)' : 'Not synced yet'}
                                </strong>
                              </span>
                            </span>
                            <span className="shrink-0 tabular-nums text-ink-soft">
                              {rightLabel}
                            </span>
                          </div>
                        );
                      })()
                    )}

                    {visibleCardTags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {visibleCardTags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-0.5 rounded border border-line bg-[#f4fbf7] px-1 py-0 text-[8.5px] font-medium leading-tight text-ink-muted"
                          >
                            <Tag className="h-2 w-2 text-accent" />
                            <span>{tag}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Compact Separated Storage Quota Breakdown */}
                {pct !== null && acc.storageUsedGb !== null && freeGb !== null ? (
                  <div className="space-y-1 rounded-lg border border-line bg-canvas/65 p-1">
                    <div className="flex items-center justify-between gap-2 px-0.5 text-[9.5px] leading-none tabular-nums">
                      <span
                        className={`font-bold ${
                          pct >= 90
                            ? 'text-[#b42318]'
                            : pct >= 75
                              ? 'text-[#8a5724]'
                              : 'text-accent'
                        }`}
                      >
                        {formatStorageGb(freeGb)} free
                      </span>
                      <span className="font-medium text-ink-muted">
                        {formatStorageGb(acc.storageUsedGb)} / {formatStorageGb(acc.storageLimitGb)} ({pct}%)
                      </span>
                    </div>

                    {/* Segmented Storage Bar (Gmail · Drive · Photos · Other) */}
                    {hasSegmentedData ? (
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full border border-line bg-surface-muted">
                        {hasExactMailPhotosSplit ? (
                          <>
                            {gmailPct > 0 && (
                              <div
                                className="h-full bg-[#d93025]"
                                style={{width: `${gmailPct}%`}}
                                title={`Gmail: ${formatStorageGb(gmailBarGb)}`}
                              />
                            )}
                            {drivePct > 0 && (
                              <div
                                className="h-full bg-[#007a55]"
                                style={{width: `${drivePct}%`}}
                                title={`Google Drive: ${formatStorageGb(driveActiveGb)}`}
                              />
                            )}
                            {photosPct > 0 && (
                              <div
                                className="h-full bg-[#2563eb]"
                                style={{width: `${photosPct}%`}}
                                title={`Google Photos: ${formatStorageGb(photosBarGb)}`}
                              />
                            )}
                          </>
                        ) : (
                          <>
                            {photosMailPct > 0 && (
                              <div
                                className="h-full bg-[#2563eb]"
                                style={{width: `${photosMailPct}%`}}
                                title={`Gmail & Photos: ${formatStorageGb(photosMailGb)}`}
                              />
                            )}
                            {drivePct > 0 && (
                              <div
                                className="h-full bg-[#007a55]"
                                style={{width: `${drivePct}%`}}
                                title={`Google Drive: ${formatStorageGb(driveActiveGb)}`}
                              />
                            )}
                          </>
                        )}
                        {otherPct > 0 && (
                          <div
                            className="h-full bg-[#d97706]"
                            style={{width: `${otherPct}%`}}
                            title={`Other: ${formatStorageGb(otherBreakdownGb)}`}
                          />
                        )}
                      </div>
                    ) : (
                      <div className="h-1.5 w-full overflow-hidden rounded-full border border-line bg-surface-muted">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct >= 90
                              ? 'bg-[#c62828]'
                              : pct >= 75
                                ? 'bg-[#c9872b]'
                                : 'bg-accent'
                          }`}
                          style={{width: `${pct}%`}}
                        />
                      </div>
                    )}

                    {/* Equal-sized Storage Breakdown: 4 tiles when split (Gmail, Drive, Photos, Other) or 3 equal tiles when pooled (Gmail & Photos, Drive, Other) */}
                    <div
                      className={`grid gap-0.5 ${
                        hasExactMailPhotosSplit ? 'grid-cols-4' : 'grid-cols-3'
                      }`}
                    >
                      {hasExactMailPhotosSplit ? (
                        <>
                          {/* 1. Gmail */}
                          <div className="min-w-0 rounded-md border border-line bg-surface px-1 py-0.5 leading-tight">
                            <div className="flex items-center gap-0.5 text-[#b42318]">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d93025]" />
                              <Mail className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate text-[8.5px] font-medium text-ink-soft">Gmail</span>
                            </div>
                            <div className="truncate text-[9.5px] font-bold text-ink tabular-nums">
                              {gmailDisplay.value}
                            </div>
                          </div>

                          {/* 2. Google Drive */}
                          <div className="min-w-0 rounded-md border border-line bg-surface px-1 py-0.5 leading-tight">
                            <div className="flex items-center gap-0.5 text-[#007a55]">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#007a55]" />
                              <HardDrive className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate text-[8.5px] font-medium text-ink-soft">Drive</span>
                            </div>
                            <div className="truncate text-[9.5px] font-bold text-ink tabular-nums">
                              {acc.storageDriveGb !== null && acc.storageDriveGb !== undefined
                                ? formatStorageGb(driveActiveGb)
                                : '—'}
                            </div>
                          </div>

                          {/* 3. Google Photos */}
                          <div className="min-w-0 rounded-md border border-line bg-surface px-1 py-0.5 leading-tight">
                            <div className="flex items-center gap-0.5 text-[#2563eb]">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563eb]" />
                              <Images className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate text-[8.5px] font-medium text-ink-soft">Photos</span>
                            </div>
                            <div className="truncate text-[9.5px] font-bold text-ink tabular-nums">
                              {photosDisplay.value}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          {/* 1. Gmail & Photos (equal width with Drive & Other) */}
                          <div className="min-w-0 rounded-md border border-line bg-surface px-1 py-0.5 leading-tight">
                            <div className="flex items-center gap-0.5 text-[#2563eb]">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563eb]" />
                              <Images className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate text-[8.5px] font-medium text-ink-soft">
                                Gmail &amp; Photos
                              </span>
                            </div>
                            <div className="truncate text-[9.5px] font-bold text-ink tabular-nums">
                              {hasSegmentedData ? formatStorageGb(photosMailGb) : '—'}
                            </div>
                          </div>

                          {/* 2. Google Drive */}
                          <div className="min-w-0 rounded-md border border-line bg-surface px-1 py-0.5 leading-tight">
                            <div className="flex items-center gap-0.5 text-[#007a55]">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#007a55]" />
                              <HardDrive className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate text-[8.5px] font-medium text-ink-soft">Drive</span>
                            </div>
                            <div className="truncate text-[9.5px] font-bold text-ink tabular-nums">
                              {acc.storageDriveGb !== null && acc.storageDriveGb !== undefined
                                ? formatStorageGb(driveActiveGb)
                                : '—'}
                            </div>
                          </div>
                        </>
                      )}

                      {/* Other (clickable to show details: Drive Trash, residual quota & Drive file breakdown) */}
                      {(() => {
                        const isOtherExpanded = Boolean(expandedOtherIds[acc.id]);
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOtherIds((prev) => ({
                                ...prev,
                                [acc.id]: !prev[acc.id],
                              }))
                            }
                            aria-expanded={isOtherExpanded}
                            className={`min-w-0 rounded-md border px-1 py-0.5 text-left leading-tight cursor-pointer transition-colors ${
                              isOtherExpanded
                                ? 'border-[#d97706] bg-[#fffbeb]'
                                : 'border-line bg-surface hover:border-[#d97706]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-0.5 text-[#d97706]">
                              <span className="inline-flex min-w-0 items-center gap-0.5">
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d97706]" />
                                <FolderOpen className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate text-[8.5px] font-medium text-ink-soft">Other</span>
                              </span>
                              {isOtherExpanded ? (
                                <ChevronUp className="h-2.5 w-2.5 shrink-0 text-ink-soft" />
                              ) : (
                                <ChevronDown className="h-2.5 w-2.5 shrink-0 text-ink-soft" />
                              )}
                            </div>
                            <div className="truncate text-[9.5px] font-bold text-ink tabular-nums">
                              {hasSegmentedData ? formatStorageGb(otherBreakdownGb) : '—'}
                            </div>
                          </button>
                        );
                      })()}
                    </div>

                    {/* Expandable Other & Drive File Details */}
                    {Boolean(expandedOtherIds[acc.id]) && (() => {
                      const otherQuotaParts: NamedStorageItem[] = [
                        ...(trashGb > 0 ? [{name: 'Drive Trash', gb: trashGb}] : []),
                        ...(residualOtherGb >= 0.0001
                          ? [{name: 'Other quota', gb: residualOtherGb}]
                          : []),
                      ].sort((a, b) => b.gb - a.gb);
                      const driveDetailParts: NamedStorageItem[] = [
                        ...(acc.storageSheetsGb && acc.storageSheetsGb > 0
                          ? [{name: 'Sheets', gb: acc.storageSheetsGb}]
                          : []),
                        ...(acc.storageDocsGb && acc.storageDocsGb > 0
                          ? [{name: 'Docs', gb: acc.storageDocsGb}]
                          : []),
                        ...(acc.storageSlidesGb && acc.storageSlidesGb > 0
                          ? [{name: 'Slides', gb: acc.storageSlidesGb}]
                          : []),
                        ...(Array.isArray(acc.storageOtherItems)
                          ? acc.storageOtherItems.filter(
                              (item) => item.name.trim().toLowerCase() !== 'drive trash',
                            )
                          : []),
                      ];
                      if (
                        driveDetailParts.length === 0 &&
                        acc.storageMediaGb &&
                        acc.storageMediaGb > 0
                      ) {
                        driveDetailParts.push({name: 'Drive Media', gb: acc.storageMediaGb});
                      }
                      driveDetailParts.sort((a, b) => b.gb - a.gb);

                      const hasAnyDetail =
                        otherQuotaParts.length > 0 || driveDetailParts.length > 0;
                      const totalUsedGb = acc.storageUsedGb || 0;
                      const otherQuotaTotal = otherQuotaParts.reduce((s, x) => s + x.gb, 0);
                      const driveDetailTotal = driveDetailParts.reduce((s, x) => s + x.gb, 0);

                      const getDetailAccent = (name: string, section: 'other' | 'drive') => {
                        const lower = name.toLowerCase();
                        if (lower.includes('trash')) return '#dc2626';
                        if (section === 'other') return '#d97706';
                        if (lower.includes('sheet')) return '#0f9d58';
                        if (lower.includes('doc')) return '#2563eb';
                        if (lower.includes('slide')) return '#f59e0b';
                        if (lower.includes('pdf')) return '#e11d48';
                        if (lower.includes('video')) return '#7c3aed';
                        if (lower.includes('image') || lower.includes('photo') || lower.includes('media')) {
                          return '#0284c7';
                        }
                        if (lower.includes('audio')) return '#9333ea';
                        if (lower.includes('archive') || lower.includes('zip')) return '#475569';
                        return '#007a55';
                      };

                      const renderAlignedRows = (
                        items: NamedStorageItem[],
                        section: 'other' | 'drive',
                        sectionTotal: number,
                      ) => {
                        const maxGb = Math.max(...items.map((i) => i.gb), 0.0001);
                        const singleItem = items.length === 1;
                        const pctDenom = singleItem && totalUsedGb > 0 ? totalUsedGb : sectionTotal;
                        return (
                          <div className="divide-y divide-line-subtle/60">
                            {items.map((item) => {
                              const accentHex = getDetailAccent(item.name, section);
                              const rawBarPct = singleItem && totalUsedGb > 0
                                ? (item.gb / totalUsedGb) * 100
                                : (item.gb / maxGb) * 100;
                              const barWidthPct = Math.max(
                                item.gb > 0 ? 5 : 0,
                                Math.min(100, rawBarPct),
                              );
                              const sharePct =
                                pctDenom > 0 ? (item.gb / pctDenom) * 100 : 0;
                              const shareLabel =
                                item.gb > 0 && sharePct < 1
                                  ? '<1%'
                                  : `${Math.round(sharePct)}%`;
                              const isTrash = item.name.toLowerCase().includes('trash');
                              return (
                                <div
                                  key={`${section}-${item.name}`}
                                  className="grid grid-cols-[minmax(0,1fr)_48px_54px_28px] items-center gap-1.5 px-2 py-1 text-[9.5px] leading-tight"
                                >
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    {isTrash ? (
                                      <Trash2
                                        className="h-2.5 w-2.5 shrink-0"
                                        style={{color: accentHex}}
                                      />
                                    ) : section === 'other' ? (
                                      <Database
                                        className="h-2.5 w-2.5 shrink-0"
                                        style={{color: accentHex}}
                                      />
                                    ) : (
                                      <span
                                        className="h-2 w-2 shrink-0 rounded-full"
                                        style={{backgroundColor: accentHex}}
                                      />
                                    )}
                                    <span className="truncate font-medium text-ink">
                                      {item.name}
                                    </span>
                                    {typeof item.count === 'number' && item.count > 0 && (
                                      <span className="shrink-0 text-[8.5px] text-ink-soft tabular-nums">
                                        · {item.count}
                                      </span>
                                    )}
                                  </div>

                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas ring-1 ring-line-subtle/60">
                                    <div
                                      className="h-full rounded-full transition-all duration-300"
                                      style={{
                                        width: `${barWidthPct}%`,
                                        backgroundColor: accentHex,
                                      }}
                                    />
                                  </div>

                                  <span className="text-right font-bold text-ink tabular-nums">
                                    {formatStorageGb(item.gb)}
                                  </span>

                                  <span className="text-right text-[8.5px] font-medium text-ink-soft tabular-nums">
                                    {shareLabel}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      };

                      return (
                        <div className="overflow-hidden rounded-lg border-[1.5px] border-[#d97706]/50 bg-surface">
                          {otherQuotaParts.length > 0 && (
                            <section>
                              <div className="flex items-center justify-between gap-2 border-b border-[#f5d08a]/80 bg-[#fff8eb] px-2 py-1 text-[9px] leading-none">
                                <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wide text-[#92400e]">
                                  <FolderOpen className="h-2.5 w-2.5 shrink-0 text-[#d97706]" />
                                  <span>Other Quota</span>
                                </span>
                                <span className="font-semibold text-[#92400e] tabular-nums">
                                  {otherQuotaParts.length > 1
                                    ? formatStorageGb(otherQuotaTotal)
                                    : totalUsedGb > 0
                                      ? '% of used'
                                      : ''}
                                </span>
                              </div>
                              {renderAlignedRows(otherQuotaParts, 'other', otherQuotaTotal)}
                            </section>
                          )}

                          {driveDetailParts.length > 0 && (
                            <section className={otherQuotaParts.length > 0 ? 'border-t border-line' : ''}>
                              <div className="flex items-center justify-between gap-2 border-b border-line-subtle bg-[#eef8f3] px-2 py-1 text-[9px] leading-none">
                                <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wide text-accent">
                                  <HardDrive className="h-2.5 w-2.5 shrink-0 text-accent" />
                                  <span>Inside Drive</span>
                                </span>
                                <span className="font-semibold text-accent tabular-nums">
                                  {driveDetailParts.length > 1
                                    ? formatStorageGb(driveDetailTotal)
                                    : totalUsedGb > 0
                                      ? '% of used'
                                      : ''}
                                </span>
                              </div>
                              {renderAlignedRows(driveDetailParts, 'drive', driveDetailTotal)}
                            </section>
                          )}

                          {!hasAnyDetail && (
                            <div className="flex items-center justify-center gap-1.5 px-2 py-2 text-[9.5px] text-ink-soft">
                              <FolderOpen className="h-3 w-3 shrink-0 text-[#d97706]/70" />
                              <span>No trash or extra file details found.</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-lg border border-line bg-canvas/50 px-2 py-1 text-[9.5px] text-ink-muted">
                    <span>Storage breakdown not checked yet</span>
                    <button
                      type="button"
                      disabled={canSilentRefresh && activeLoginEmail !== null}
                      onClick={() =>
                        canSilentRefresh
                          ? void handleRefreshAccountOrLogin(acc.email)
                          : openEdit(acc)
                      }
                      className="font-semibold text-accent hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {canSilentRefresh ? 'Refresh now' : 'Connect Script'}
                    </button>
                  </div>
                )}

                {/* Compact Recent Account Activity Feed (Apps Script & Live Drive) */}
                {(() => {
                  const rawActivities = Array.isArray(acc.recentActivity) ? acc.recentActivity : [];
                  const seenActKeys = new Set<string>();
                  const alertSubLower = (acc.inactivationAlertSubject || '').trim().toLowerCase();
                  const activities = rawActivities.filter((act) => {
                    if (
                      acc.inactivationAlertDetected &&
                      act.source === 'security_mail' &&
                      alertSubLower &&
                      act.title.trim().toLowerCase() === alertSubLower
                    ) {
                      return false;
                    }
                    const key = `${act.source}::${act.title.trim().toLowerCase()}`;
                    if (seenActKeys.has(key)) return false;
                    seenActKeys.add(key);
                    return true;
                  });
                  if (activities.length === 0) return null;
                  const isExpanded = Boolean(expandedActivityIds[acc.id]);
                  const shown = isExpanded ? activities : activities.slice(0, 2);
                  return (
                    <div className="space-y-0.5 rounded-lg border border-line bg-canvas/55 px-1.5 py-1">
                      <div className="flex items-center justify-between gap-2 text-[9px] leading-tight">
                        <span className="inline-flex items-center gap-1 font-semibold text-ink-muted">
                          <Activity className="h-2.5 w-2.5 text-accent" />
                          <span>Recent Activity</span>
                        </span>
                        {activities.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedActivityIds((prev) => ({
                                ...prev,
                                [acc.id]: !prev[acc.id],
                              }))
                            }
                            className="inline-flex items-center gap-0.5 font-semibold text-accent hover:underline cursor-pointer"
                          >
                            <span>
                              {isExpanded ? 'Show less' : `All (${activities.length})`}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-2.5 w-2.5" />
                            ) : (
                              <ChevronDown className="h-2.5 w-2.5" />
                            )}
                          </button>
                        )}
                      </div>
                      <div className="space-y-0.5">
                        {shown.map((act) => (
                          <div
                            key={`${act.source}-${act.id}`}
                            className="flex items-center justify-between gap-1.5 rounded-md border border-line bg-surface px-1 py-0.5 text-[9px] leading-tight"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-1">
                              {act.source === 'drive' ? (
                                <HardDrive className="h-2.5 w-2.5 shrink-0 text-[#007a55]" />
                              ) : act.source === 'gmail_sent' ? (
                                <Send className="h-2.5 w-2.5 shrink-0 text-[#2563eb]" />
                              ) : act.source === 'security_mail' ? (
                                <ShieldAlert className="h-2.5 w-2.5 shrink-0 text-[#b42318]" />
                              ) : (
                                <Mail className="h-2.5 w-2.5 shrink-0 text-ink-muted" />
                              )}
                              <span className="min-w-0 truncate">
                                <span className="font-semibold text-ink">{act.title}</span>
                                {act.detail && (
                                  <span className="text-[8.5px] text-ink-soft"> · {act.detail}</span>
                                )}
                              </span>
                            </div>
                            <span className="shrink-0 whitespace-nowrap text-[8.5px] font-medium text-ink-soft tabular-nums">
                              {formatActivityTimestamp(act.timestampIso, nowMs)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {acc.notes && (
                  <div className="rounded-md border border-line bg-canvas/55 px-1.5 py-0.5 text-[9px] leading-tight text-ink-muted">
                    <span className="font-semibold text-ink">Note: </span>
                    <span>{acc.notes}</span>
                  </div>
                )}

                {/* Compact Footer Actions */}
                <div className="flex flex-wrap items-center justify-end gap-1 border-t border-line pt-1 text-[8.5px] leading-none text-ink-soft">
                  {acc.email !== OWNER_EMAIL && (
                    <button
                      type="button"
                      onClick={() => openEdit(acc)}
                      className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-medium cursor-pointer ${
                        hasLiveFeed
                          ? 'border-accent/40 bg-accent-soft text-accent'
                          : 'border-line bg-canvas text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Radio className="h-2.5 w-2.5" />
                      <span>{hasLiveFeed ? '24/7 Live' : 'Setup 24/7'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyEmail(acc.email)}
                    className="inline-flex items-center gap-0.5 rounded border border-line bg-canvas px-1.5 py-0.5 font-medium text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {copiedEmail === acc.email ? (
                      <Check className="h-2.5 w-2.5 text-accent" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" />
                    )}
                    <span>{copiedEmail === acc.email ? 'Copied' : 'Copy'}</span>
                  </button>
                  <a
                    href="https://one.google.com/storage"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 rounded border border-line bg-canvas px-1.5 py-0.5 font-medium text-accent hover:bg-accent-soft"
                  >
                    <span>Google One</span>
                    <ExternalLink className="h-2 w-2" />
                  </a>
                  <a
                    href="https://myaccount.google.com/security"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 rounded border border-line bg-canvas px-1.5 py-0.5 font-medium text-ink-muted hover:text-ink"
                  >
                    <span>Account</span>
                    <ExternalLink className="h-2 w-2" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Google API Clarity Note */}
      <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-[10px] leading-snug text-ink-muted">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
        <span>
          Live updates poll every 10s when active. Apps Script feeds automatically separate exact{' '}
          <strong className="font-semibold text-ink">Gmail &amp; Google Photos</strong> alongside Drive,
          Sheets, Docs, Slides &amp; named Others — tap{' '}
          <strong className="font-semibold text-ink">Setup 24/7</strong> on any extra account when ready to
          connect its own Apps Script.
        </span>
      </div>

      {/* Add / Edit Single Account Modal */}
      <BottomSheet
        open={editorOpen}
        title={editingId ? 'Edit account' : 'Add Google account'}
        subtitle="Purpose, Storage, Backup Method, Inactivation Mail & Notes"
        icon={<HardDrive className="h-4 w-4" />}
        onClose={() => {
          setEditorOpen(false);
          setConfirmDeleteId(null);
          setFormError(null);
        }}
      >
        <form onSubmit={handleSaveAccount} className="space-y-3">
          {/* 1. Account & Purpose */}
          <div className="space-y-2 rounded-xl border border-line bg-canvas/45 p-2.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
              1. Account &amp; Purpose
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] font-semibold text-ink-muted">Google Email</label>
                  {editingAccount && (
                    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-medium text-ink-soft">
                      <Lock className="h-2.5 w-2.5" />
                      <span>Locked</span>
                    </span>
                  )}
                </div>
                {editingAccount ? (
                  <div
                    aria-readonly="true"
                    className="flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-line bg-canvas/80 px-3 text-xs font-medium text-ink-muted select-all"
                  >
                    <span className="truncate">{editingAccount.email}</span>
                    <Lock className="h-3 w-3 shrink-0 text-ink-soft" />
                  </div>
                ) : (
                  <input
                    type="email"
                    required
                    value={emailDraft}
                    onChange={(e) => {
                      setEmailDraft(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="name@gmail.com (locked after save)"
                    className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                )}
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-ink-muted">Account Name / Label</label>
                <input
                  type="text"
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  placeholder="e.g. Zayaan Photos 2"
                  className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">
                Purpose (photos, backup, primary, etc. — as you write)
              </label>
              <input
                type="text"
                value={purposeDraft}
                onChange={(e) => setPurposeDraft(e.target.value)}
                placeholder="e.g. Zayaan Photos Backup · Secondary Drive"
                className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
              />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {PRESET_ACCOUNT_PURPOSES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => insertPresetIntoText(purposeDraft, p, setPurposeDraft)}
                    className="rounded-md border border-line bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-muted hover:border-accent/50 hover:text-accent cursor-pointer"
                  >
                    + {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">Filter Tags</label>
              <div className="flex flex-wrap gap-1">
                {Array.from(new Set([...PRESET_ACCOUNT_TAGS, ...tagsDraft])).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleDraftTag(tag)}
                    className={`rounded-lg border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                      tagsDraft.includes(tag)
                        ? 'border-accent bg-accent-soft text-accent font-semibold'
                        : 'border-line bg-surface text-ink-muted'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  value={customTagDraft}
                  onChange={(e) => setCustomTagDraft(e.target.value)}
                  placeholder="Custom filter tag…"
                  className="h-8 flex-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTag}
                  className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-accent hover:bg-accent-soft cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>
          </div>

          {/* 2. Storage, Quota & Last Active (Read-Only · System/Live Only) */}
          <div className="space-y-2 rounded-xl border border-line bg-canvas/45 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
                2. Storage, Quota &amp; Last Active
              </span>
              <span className="inline-flex items-center gap-1 text-[9.5px] font-medium text-ink-soft">
                <Lock className="h-2.5 w-2.5" />
                <span>Read-only · Live Google data</span>
              </span>
            </div>

            {editingAccount ? (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                <div className="rounded-lg border border-line-subtle bg-surface px-2 py-1.5">
                  <div className="text-[9.5px] font-medium text-ink-soft">Last Active</div>
                  <div className="truncate text-[11px] font-bold text-ink tabular-nums">
                    {editingAccount.lastActiveDateIso || 'Not checked'}
                  </div>
                </div>
                <div className="rounded-lg border border-line-subtle bg-surface px-2 py-1.5">
                  <div className="text-[9.5px] font-medium text-ink-soft">Quota Used</div>
                  <div className="truncate text-[11px] font-bold text-ink tabular-nums">
                    {editingAccount.storageUsedGb !== null
                      ? `${formatStorageGb(editingAccount.storageUsedGb)} / ${formatStorageGb(editingAccount.storageLimitGb)}`
                      : `— / ${formatStorageGb(editingAccount.storageLimitGb)}`}
                  </div>
                </div>
                <div className="rounded-lg border border-line-subtle bg-surface px-2 py-1.5">
                  <div className="text-[9.5px] font-medium text-ink-soft">Gmail</div>
                  <div className="truncate text-[11px] font-bold text-ink tabular-nums">
                    {editingAccount.storageGmailGb !== null &&
                    editingAccount.storageGmailGb !== undefined
                      ? formatStorageGb(editingAccount.storageGmailGb)
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-line-subtle bg-surface px-2 py-1.5">
                  <div className="text-[9.5px] font-medium text-ink-soft">Google Photos</div>
                  <div className="truncate text-[11px] font-bold text-ink tabular-nums">
                    {editingAccount.storagePhotosGb !== null &&
                    editingAccount.storagePhotosGb !== undefined
                      ? formatStorageGb(editingAccount.storagePhotosGb)
                      : '—'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-line-subtle bg-surface px-2.5 py-2 text-[10.5px] text-ink-muted">
                <Lock className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                <span>
                  Last active, storage, and quota cannot be edited manually — they update automatically via{' '}
                  <strong className="font-semibold text-ink">Apps Script</strong>.
                </span>
              </div>
            )}

            {emailDraft.trim().toLowerCase() !== OWNER_EMAIL && (
              <div className="space-y-2 rounded-xl border border-line bg-surface/80 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
                      <Radio className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <div className="text-[11px] font-semibold text-ink">
                        24/7 Apps Script Live Feed
                      </div>
                      <div className="text-[10px] text-ink-muted">
                        Auto-updates storage, recent Drive/Gmail activity &amp; inactivation mail on Android &amp; Web
                      </div>
                    </div>
                  </div>
                  {isValidLiveFeedUrl(liveFeedUrlDraft) && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                      <Check className="h-2.5 w-2.5" />
                      <span>Connected</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyQuotaScript()}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-accent hover:bg-accent-soft cursor-pointer"
                  >
                    {copiedScript ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedScript ? 'Script Copied!' : 'Copy Script'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowScriptCode((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2 py-1.5 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <span>{showScriptCode ? 'Hide' : 'Code'}</span>
                  </button>
                  <a
                    href="https://script.google.com/home/start"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-ink-muted hover:text-ink"
                  >
                    <span>Apps Script</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {showScriptCode && (
                  <textarea
                    readOnly
                    rows={5}
                    value={PER_ACCOUNT_QUOTA_SCRIPT_SNIPPET}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="Per-account Google Apps Script code"
                    className="w-full rounded-lg border border-line bg-canvas p-2 font-mono text-[10px] leading-tight text-ink focus:border-accent focus:outline-none"
                  />
                )}

                <p className="text-[10px] leading-snug text-ink-muted">
                  1. Open <strong className="font-semibold text-ink">Apps Script</strong> &amp; tap top-right profile icon to switch to{' '}
                  <strong className="font-semibold text-ink">
                    {(editingAccount?.email || emailDraft || 'this Gmail').trim() || 'this Gmail'}
                  </strong>{' '}
                  · 2. New Project → replace <code className="text-ink">Code.gs</code> &amp; save · 3. Left menu <strong className="font-semibold text-ink">Services (+) → Gmail API → Add</strong> (enables Gmail/Photos split &amp; mail scan) · 4. <strong className="font-semibold text-ink">Deploy → Web app</strong> (Execute as:{' '}
                  <strong className="font-semibold text-ink">Me</strong>, Who has access:{' '}
                  <strong className="font-semibold text-ink">Anyone</strong>) · 5. Paste{' '}
                  <code className="text-ink">/exec</code> URL below &amp; tap Test:
                </p>

                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={liveFeedUrlDraft}
                    onChange={(e) => {
                      setLiveFeedUrlDraft(e.target.value);
                      setFeedTestResult(null);
                      if (formError) setFormError(null);
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-[11px] text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={testingFeedUrl || !liveFeedUrlDraft.trim()}
                    onClick={() => void handleTestLiveFeedUrl()}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-line bg-accent-soft px-2.5 text-[11px] font-semibold text-accent hover:border-accent/45 disabled:opacity-50 cursor-pointer"
                  >
                    {testingFeedUrl && <RefreshCw className="h-3 w-3 animate-spin" />}
                    <span>{testingFeedUrl ? 'Testing…' : 'Test'}</span>
                  </button>
                </div>

                {feedTestResult && (
                  <div
                    className={`rounded-lg border px-2 py-1.5 text-[10px] leading-snug ${
                      feedTestResult.ok
                        ? 'border-accent/35 bg-accent-soft text-accent'
                        : 'border-[#e69f98] bg-[#fef4f3] text-[#b42318]'
                    }`}
                  >
                    {feedTestResult.text}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Account Backup Method */}
          <div className="space-y-2 rounded-xl border border-line bg-canvas/45 p-2.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
              3. Account Backup Method
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">
                How this account is backed up / recovered (as you write)
              </label>
              <input
                type="text"
                value={backupMethodDraft}
                onChange={(e) => setBackupMethodDraft(e.target.value)}
                placeholder="e.g. Google Photos Auto + Recovery Phone + Takeout"
                className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
              />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {PRESET_BACKUP_METHODS.map((bm) => (
                  <button
                    key={bm}
                    type="button"
                    onClick={() => insertPresetIntoText(backupMethodDraft, bm, setBackupMethodDraft)}
                    className="rounded-md border border-line bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-muted hover:border-accent/50 hover:text-accent cursor-pointer"
                  >
                    + {bm}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4. Inactivation Email Tracking */}
          <div className="space-y-2 rounded-xl border border-line bg-canvas/45 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
                4. Inactivation Warning Email Track
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={inactivationTrackedDraft}
                  onChange={(e) => setInactivationTrackedDraft(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#007a55]"
                />
                <span>Monitor mail</span>
              </label>
            </div>

            {inactivationTrackedDraft && (
              <div className="rounded-xl border border-line-subtle bg-surface px-2.5 py-2 text-[10.5px] text-ink-muted">
                {editingAccount?.inactivationAlertDetected ? (
                  <div className="space-y-0.5 text-[#9b2219]">
                    <div className="font-bold">
                      Detected alert{editingAccount.inactivationAlertDateIso ? ` (${editingAccount.inactivationAlertDateIso})` : ''}
                    </div>
                    {editingAccount.inactivationAlertSubject && (
                      <div className="truncate">{editingAccount.inactivationAlertSubject}</div>
                    )}
                  </div>
                ) : (
                  <span>
                    Auto-checked via Apps Script Gmail scan (alert status cannot be manually edited).
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 5. Account Note & Custom Details */}
          <div className="space-y-2 rounded-xl border border-line bg-canvas/45 p-2.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
              5. Account Note &amp; Extra Details
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">
                Account Note (no passwords)
              </label>
              <textarea
                rows={2}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="e.g. Recovery set to main phone, stores Zayaan 2026 baby videos"
                className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-ink-muted">
                  Custom Details (Optional)
                </label>
                <button
                  type="button"
                  onClick={handleAddCustomFieldRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-0.5 text-[10.5px] font-semibold text-accent hover:bg-accent-soft cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add field</span>
                </button>
              </div>
              {customFieldsDraft.map((cf, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={cf.key}
                    onChange={(e) => handleUpdateCustomFieldRow(idx, 'key', e.target.value)}
                    placeholder="Field (e.g. Recovery)"
                    className="h-8 w-2/5 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                  <input
                    type="text"
                    value={cf.value}
                    onChange={(e) => handleUpdateCustomFieldRow(idx, 'value', e.target.value)}
                    placeholder="Value"
                    className="h-8 flex-1 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomFieldRow(idx)}
                    aria-label="Remove custom field"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-soft hover:text-[#b42318] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[#e69f98] bg-[#fef4f3] px-2.5 py-2 text-[11px] text-[#b42318]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-line-subtle pt-2.5">
            {editingId ? (
              confirmDeleteId === editingId ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDelete(editingId)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#e69f98] bg-[#c62828] px-2.5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Confirm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-ink-muted cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(editingId)}
                  className="inline-flex items-center gap-1 rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-[#b42318] hover:bg-[#fef4f3] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              )
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
            >
              {editingId ? 'Save changes' : 'Save account'}
            </button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
