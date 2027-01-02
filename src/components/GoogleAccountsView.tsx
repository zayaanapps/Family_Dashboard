import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  Images,
  LogIn,
  Mail,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  fetchQuotaFromLiveFeedUrl,
  formatFreshnessLabel,
  formatStorageGb,
  getActiveSessionTokenCount,
  getInactivityStatus,
  getTodayIsoDate,
  hasActiveSessionToken,
  isValidLiveFeedUrl,
  loadAccountsLastSyncedAt,
  loadManagedAccounts,
  loginAndCheckGoogleAccount,
  mergeManagedAccounts,
  PER_ACCOUNT_QUOTA_SCRIPT_SNIPPET,
  PRESET_ACCOUNT_TAGS,
  refreshAccountViaSessionToken,
  saveAccountsLastSyncedAt,
  saveManagedAccounts,
  type DriveAccountLoginResult,
  type ManagedGoogleAccount,
} from '../services/googleAccountManagerService';
import {
  fetchOwnerGoogleAccounts,
  fetchOwnerLiveDriveQuota,
  OWNER_EMAIL,
  saveOwnerGoogleAccounts,
  type OwnerLiveDriveQuota,
} from '../services/sheetSyncService';
import {BottomSheet} from './BottomSheet';

interface GoogleAccountsViewProps {
  userEmail?: string | null;
  isOwner?: boolean;
}

export function GoogleAccountsView({
  userEmail,
  isOwner = false,
}: GoogleAccountsViewProps) {
  const [accounts, setAccounts] = useState<ManagedGoogleAccount[]>(() => loadManagedAccounts());
  const [filterTag, setFilterTag] = useState<'all' | 'needs_check' | 'near_full' | string>('all');
  const [activeLoginEmail, setActiveLoginEmail] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState<{type: 'ok' | 'error'; text: string} | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Owner Sheet & live quota sync state
  const [sheetSyncing, setSheetSyncing] = useState(false);
  const [sheetSyncError, setSheetSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() =>
    loadAccountsLastSyncedAt(),
  );
  const hasPulledOwnerSheetRef = useRef(false);
  const accountsRef = useRef<ManagedGoogleAccount[]>(accounts);
  accountsRef.current = accounts;

  // Add / Edit form state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState<string[]>([]);
  const [customTagDraft, setCustomTagDraft] = useState('');
  const [lastActiveDraft, setLastActiveDraft] = useState(getTodayIsoDate());
  const [usedGbDraft, setUsedGbDraft] = useState('');
  const [limitGbDraft, setLimitGbDraft] = useState('15');
  const [liveFeedUrlDraft, setLiveFeedUrlDraft] = useState('');
  const [copiedScript, setCopiedScript] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');

  // Keep relative freshness badges ("Live · Just now", "2m ago") updating cleanly.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const pushToOwnerSheet = useCallback(
    async (nextAccounts: ManagedGoogleAccount[]) => {
      if (!isOwner || !userEmail) return;
      setSheetSyncing(true);
      setSheetSyncError(null);
      try {
        const res = await saveOwnerGoogleAccounts(userEmail, nextAccounts);
        saveAccountsLastSyncedAt(res.savedAt);
        setLastSyncedAt(res.savedAt);
      } catch (err) {
        setSheetSyncError(
          err instanceof Error ? err.message : 'Could not sync accounts to Google Sheet.',
        );
      } finally {
        setSheetSyncing(false);
      }
    },
    [isOwner, userEmail],
  );

  const persist = useCallback(
    (next: ManagedGoogleAccount[]) => {
      accountsRef.current = next;
      setAccounts(next);
      saveManagedAccounts(next);
      if (isOwner && userEmail) {
        void pushToOwnerSheet(next);
      }
    },
    [isOwner, userEmail, pushToOwnerSheet],
  );

  const mergeQuotaIntoAccount = (
    acc: ManagedGoogleAccount,
    q: DriveAccountLoginResult,
  ): ManagedGoogleAccount => {
    const today = getTodayIsoDate();
    const nowIso = q.checkedIso || new Date().toISOString();
    return {
      ...acc,
      displayName: q.displayName || acc.displayName || '',
      photoUrl: q.photoUrl || acc.photoUrl || '',
      lastActiveDateIso: today,
      storageUsedGb: q.usedGb,
      storageLimitGb: q.limitGb,
      storageDriveGb: q.driveGb,
      storageTrashGb: q.trashGb,
      storagePhotosMailGb: q.photosMailGb,
      storageSheetsGb: q.sheetsGb,
      storageDocsGb: q.docsGb,
      storageMediaGb: q.mediaGb,
      storageOtherGb: q.otherGb,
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
    const existing = current.find((a) => a.email === targetEmail);
    if (existing) {
      return current.map((a) =>
        a.email === targetEmail
          ? {
              ...a,
              displayName: q.displayName || a.displayName || '',
              photoUrl: q.photoUrl || a.photoUrl || '',
              lastActiveDateIso: today,
              storageUsedGb: q.usedGb,
              storageLimitGb: q.limitGb,
              storageDriveGb: q.driveGb,
              storageTrashGb: q.trashGb,
              storagePhotosMailGb: q.photosMailGb,
              storageSheetsGb: q.sheetsGb,
              storageDocsGb: q.docsGb,
              storageMediaGb: q.mediaGb,
              storageOtherGb: q.otherGb,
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
      storageUsedGb: q.usedGb,
      storageLimitGb: q.limitGb,
      storageDriveGb: q.driveGb,
      storageTrashGb: q.trashGb,
      storagePhotosMailGb: q.photosMailGb,
      storageSheetsGb: q.sheetsGb,
      storageDocsGb: q.docsGb,
      storageMediaGb: q.mediaGb,
      storageOtherGb: q.otherGb,
      storageCheckedAt: today,
      storageCheckedIso: nowIso,
      notes: 'Auto-synced real-time via Apps Script',
      updatedAt: nowIso,
    };
    return [created, ...current];
  };

  const refreshLiveStorageAll = useCallback(
    async (options?: {pullSheetFirst?: boolean}) => {
      setSheetSyncing(true);
      setSheetSyncError(null);
      try {
        let working = loadManagedAccounts();
        let remoteCount = 0;

        let ownerQuotaUpdated = false;
        if (isOwner && userEmail) {
          if (options?.pullSheetFirst) {
            const remote = await fetchOwnerGoogleAccounts(userEmail);
            remoteCount = remote.accounts.length;
            working = mergeManagedAccounts(working, remote.accounts);
          }

          // Automatically pull real-time Drive/Sheets/Docs/Media/Photos+Mail quota for owner account
          try {
            const ownerQuota = await fetchOwnerLiveDriveQuota(userEmail);
            working = applyOwnerQuotaToList(working, ownerQuota);
            ownerQuotaUpdated = true;
          } catch (quotaErr) {
            // Non-fatal if older Apps Script deployment hasn't been updated yet
            if (options?.pullSheetFirst) {
              setSheetSyncError(
                quotaErr instanceof Error
                  ? quotaErr.message
                  : 'Push latest Apps Script to enable automatic owner live quota.',
              );
            }
          }
        }

        // Refresh accounts configured with a 24/7 Live Feed URL OR active in-memory RAM token
        const refreshedPairs = await Promise.all(
          working.map(async (acc) => {
            if (acc.email === OWNER_EMAIL && ownerQuotaUpdated) {
              return null;
            }
            if (isValidLiveFeedUrl(acc.liveFeedUrl || '')) {
              try {
                const res = await fetchQuotaFromLiveFeedUrl(acc.liveFeedUrl!);
                if (res.email && res.email !== acc.email) {
                  return null;
                }
                return {email: acc.email, res};
              } catch {
                // Fall back to RAM token if live feed temporarily failed
              }
            }
            if (!hasActiveSessionToken(acc.email)) return null;
            const res = await refreshAccountViaSessionToken(acc.email);
            return res ? {email: acc.email, res} : null;
          }),
        );

        let liveRefreshedCount = 0;
        for (const item of refreshedPairs) {
          if (!item) continue;
          liveRefreshedCount += 1;
          working = working.map((a) =>
            a.email === item.email ? mergeQuotaIntoAccount(a, item.res) : a,
          );
        }

        accountsRef.current = working;
        setAccounts(working);
        saveManagedAccounts(working);
        setNowMs(Date.now());

        if (
          isOwner &&
          userEmail &&
          (working.length > remoteCount ||
            ownerQuotaUpdated ||
            liveRefreshedCount > 0 ||
            options?.pullSheetFirst)
        ) {
          const saved = await saveOwnerGoogleAccounts(userEmail, working);
          saveAccountsLastSyncedAt(saved.savedAt);
          setLastSyncedAt(saved.savedAt);
        }
      } catch (err) {
        setSheetSyncError(
          err instanceof Error ? err.message : 'Unable to sync real-time Google storage.',
        );
      } finally {
        setSheetSyncing(false);
      }
    },
    [isOwner, userEmail],
  );

  const hasLiveFeedAccounts = useMemo(
    () => accounts.some((a) => isValidLiveFeedUrl(a.liveFeedUrl || '')),
    [accounts],
  );

  // Pull & refresh on mount for owner or whenever any 24/7 live feed URLs are configured
  useEffect(() => {
    if (isOwner && userEmail) {
      if (hasPulledOwnerSheetRef.current) return;
      hasPulledOwnerSheetRef.current = true;
      void refreshLiveStorageAll({pullSheetFirst: true});
      return;
    }
    hasPulledOwnerSheetRef.current = false;
    if (hasLiveFeedAccounts) {
      void refreshLiveStorageAll({pullSheetFirst: false});
    }
  }, [isOwner, userEmail, hasLiveFeedAccounts, refreshLiveStorageAll]);

  // Real-time background poll every 30s while Google Manager sheet is visible
  useEffect(() => {
    const hasAutoSources =
      (isOwner && Boolean(userEmail)) ||
      getActiveSessionTokenCount() > 0 ||
      hasLiveFeedAccounts;
    if (!hasAutoSources) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshLiveStorageAll({pullSheetFirst: false});
      }
    }, 30_000);
    return () => window.clearInterval(id);
  }, [isOwner, userEmail, hasLiveFeedAccounts, refreshLiveStorageAll]);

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
    let totalDrive = 0;
    let totalPhotosMail = 0;
    let nearFullCount = 0;
    let needsCheckCount = 0;

    for (const acc of accounts) {
      const needsCheck = getInactivityStatus(acc.lastActiveDateIso).level !== 'active';
      const pct =
        acc.storageUsedGb !== null && acc.storageLimitGb > 0
          ? (acc.storageUsedGb / acc.storageLimitGb) * 100
          : 0;
      const isNearFull = acc.storageUsedGb !== null && pct >= 80;
      if (needsCheck) needsCheckCount += 1;
      if (isNearFull) nearFullCount += 1;
      if (needsCheck || isNearFull) alertsCount += 1;
      totalUsed += acc.storageUsedGb ?? 0;
      totalLimit += acc.storageLimitGb;
      totalDrive += acc.storageDriveGb ?? 0;
      totalPhotosMail += acc.storagePhotosMailGb ?? 0;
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
      totalUsed,
      totalLimit,
      totalFree,
      totalDrive,
      totalPhotosMail,
    };
  }, [accounts]);

  const visibleAccounts = useMemo(() => {
    return [...accounts]
      .filter((acc) => {
        if (filterTag === 'all') return true;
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
      })
      .sort((a, b) => {
        const sa = getInactivityStatus(a.lastActiveDateIso).daysSinceActive;
        const sb = getInactivityStatus(b.lastActiveDateIso).daysSinceActive;
        return sb - sa;
      });
  }, [accounts, filterTag]);

  const openAdd = () => {
    setEditingId(null);
    setConfirmDeleteId(null);
    setEmailDraft('');
    setLabelDraft('');
    setTagsDraft(['Backup']);
    setCustomTagDraft('');
    setLastActiveDraft(getTodayIsoDate());
    setUsedGbDraft('');
    setLimitGbDraft('15');
    setLiveFeedUrlDraft('');
    setCopiedScript(false);
    setNotesDraft('');
    setEditorOpen(true);
  };

  const openEdit = (acc: ManagedGoogleAccount) => {
    setEditingId(acc.id);
    setConfirmDeleteId(null);
    setEmailDraft(acc.email);
    setLabelDraft(acc.label);
    setTagsDraft(acc.tags);
    setCustomTagDraft('');
    setLastActiveDraft(acc.lastActiveDateIso);
    setUsedGbDraft(acc.storageUsedGb !== null ? String(Number(acc.storageUsedGb.toFixed(2))) : '');
    setLimitGbDraft(String(acc.storageLimitGb));
    setLiveFeedUrlDraft(acc.liveFeedUrl || '');
    setCopiedScript(false);
    setNotesDraft(acc.notes);
    setEditorOpen(true);
  };

  const toggleDraftTag = (tag: string) => {
    setTagsDraft((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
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
    const email = emailDraft.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setNotice({type: 'error', text: 'Enter a valid Google email address.'});
      return;
    }
    const trimmedFeedUrl = liveFeedUrlDraft.trim();
    if (trimmedFeedUrl && !isValidLiveFeedUrl(trimmedFeedUrl)) {
      setNotice({
        type: 'error',
        text: 'Live Feed URL must start with https://script.google.com/macros/',
      });
      return;
    }

    const parsedUsed = usedGbDraft.trim() === '' ? null : Number(usedGbDraft);
    const parsedLimit = Number(limitGbDraft);
    const safeUsed =
      parsedUsed !== null && Number.isFinite(parsedUsed) && parsedUsed >= 0 ? parsedUsed : null;
    const safeLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 15;
    const existing = editingId
      ? accounts.find((a) => a.id === editingId)
      : accounts.find((a) => a.email === email);

    const entry: ManagedGoogleAccount = {
      id: existing?.id || editingId || `ga-${Date.now()}`,
      email,
      displayName: existing?.displayName || '',
      photoUrl: existing?.photoUrl || '',
      label: labelDraft.trim(),
      tags: tagsDraft,
      lastActiveDateIso: lastActiveDraft || getTodayIsoDate(),
      storageUsedGb: safeUsed,
      storageLimitGb: safeLimit,
      storageDriveGb: existing?.storageDriveGb ?? null,
      storageTrashGb: existing?.storageTrashGb ?? null,
      storagePhotosMailGb: existing?.storagePhotosMailGb ?? null,
      storageSheetsGb: existing?.storageSheetsGb ?? null,
      storageDocsGb: existing?.storageDocsGb ?? null,
      storageMediaGb: existing?.storageMediaGb ?? null,
      storageOtherGb: existing?.storageOtherGb ?? null,
      storageCheckedAt: safeUsed !== null ? existing?.storageCheckedAt || getTodayIsoDate() : null,
      storageCheckedIso: existing?.storageCheckedIso ?? null,
      liveFeedUrl: trimmedFeedUrl,
      notes: notesDraft.trim(),
      updatedAt: new Date().toISOString(),
    };

    const next = existing
      ? accounts.map((a) => (a.id === existing.id ? entry : a))
      : [entry, ...accounts];
    persist(next);
    setEditorOpen(false);
    setNotice({
      type: 'ok',
      text: existing ? `Updated ${email}.` : `Added ${email}.`,
    });
    if (trimmedFeedUrl) {
      void handleRefreshAccountOrLogin(email);
    }
  };

  const handleMarkActiveToday = (id: string) => {
    const today = getTodayIsoDate();
    const target = accounts.find((a) => a.id === id);
    persist(
      accounts.map((a) =>
        a.id === id ? {...a, lastActiveDateIso: today, updatedAt: new Date().toISOString()} : a,
      ),
    );
    if (target) {
      setNotice({type: 'ok', text: `Marked ${target.email} active today.`});
    }
  };

  const handleDelete = (id: string) => {
    persist(accounts.filter((a) => a.id !== id));
    setEditorOpen(false);
    setConfirmDeleteId(null);
    setNotice({type: 'ok', text: 'Account removed from vault.'});
  };

  const handleRefreshAccountOrLogin = async (loginHint?: string) => {
    if (activeLoginEmail !== null) return;
    setActiveLoginEmail(loginHint || '__new__');
    setNotice(null);
    try {
      const normalizedHint = loginHint?.trim().toLowerCase();

      // 1. Instant real-time refresh for owner account via Apps Script (zero login popup!)
      if (normalizedHint && normalizedHint === OWNER_EMAIL && isOwner && userEmail) {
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
          // Fall back to standard login if older Apps Script deployment doesn't support owner_drive_quota yet
        }
      }

      // 2. Instant 24/7 real-time refresh via per-account Apps Script Live Feed URL (APK + Web)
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
          a.id === targetAccount.id ? mergeQuotaIntoAccount(a, liveQuota) : a,
        );
        persist(next);
        setNowMs(Date.now());
        setNotice({
          type: 'ok',
          text: `Live quota refreshed for ${targetAccount.email}: ${formatStorageGb(freeGb)} free.`,
        });
        return;
      }

      // 3. Instant real-time refresh if account has an active short-lived RAM token (~50 min)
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

      // 4. Full in-app browser login (Web popup / APK Chrome Custom Tab)
      const quota = await loginAndCheckGoogleAccount(loginHint);
      const today = getTodayIsoDate();
      const nowIso = quota.checkedIso || new Date().toISOString();
      const freeGb = Math.max(0, quota.limitGb - quota.usedGb);
      const existing = accountsRef.current.find((a) => a.email === quota.email);

      if (existing) {
        persist(
          accountsRef.current.map((a) =>
            a.id === existing.id ? mergeQuotaIntoAccount(a, quota) : a,
          ),
        );
        setNotice({
          type: 'ok',
          text: `Live synced ${quota.email}: ${formatStorageGb(freeGb)} free (${formatStorageGb(quota.usedGb)} / ${formatStorageGb(quota.limitGb)}).`,
        });
      } else {
        const added: ManagedGoogleAccount = {
          id: `ga-${Date.now()}`,
          email: quota.email,
          displayName: quota.displayName || '',
          photoUrl: quota.photoUrl || '',
          label: quota.displayName || '',
          tags: ['Backup'],
          lastActiveDateIso: today,
          storageUsedGb: quota.usedGb,
          storageLimitGb: quota.limitGb,
          storageDriveGb: quota.driveGb,
          storageTrashGb: quota.trashGb,
          storagePhotosMailGb: quota.photosMailGb,
          storageSheetsGb: quota.sheetsGb,
          storageDocsGb: quota.docsGb,
          storageMediaGb: quota.mediaGb,
          storageOtherGb: quota.otherGb,
          storageCheckedAt: today,
          storageCheckedIso: nowIso,
          liveFeedUrl: '',
          notes: '',
          updatedAt: nowIso,
        };
        persist([added, ...accountsRef.current]);
        setNotice({
          type: 'ok',
          text: `Added ${quota.email} · ${formatStorageGb(freeGb)} free of ${formatStorageGb(quota.limitGb)}.`,
        });
      }
      setNowMs(Date.now());
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Google login was cancelled or blocked.',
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
      setNotice({type: 'error', text: 'Clipboard blocked. Please allow clipboard access.'});
    }
  };

  const syncedTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="space-y-2.5">
      {/* Owner-only Sheet Sync & Real-Time Strip */}
      <div
        className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${
          sheetSyncError
            ? 'border-[#e69f98] bg-[#fef4f3]'
            : isOwner
              ? 'border-line bg-[#f4fbf7]'
              : 'border-[#e4d2b4] bg-[#fdf4e6]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
              sheetSyncError
                ? 'border-[#e69f98] bg-[#fde4e1] text-[#b42318]'
                : isOwner
                  ? 'border-line bg-accent-soft text-accent'
                  : 'border-[#e4d2b4] bg-[#faebd2] text-[#8a5724]'
            }`}
          >
            {isOwner ? <Cloud className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold text-ink">
              {isOwner
                ? 'Real-Time Quota & Sheet Sync'
                : hasLiveFeedAccounts
                  ? '24/7 Live Feeds Active'
                  : 'Device-Only Mode'}
            </p>
            <p className="truncate text-[10px] text-ink-muted">
              {sheetSyncError
                ? sheetSyncError
                : isOwner
                  ? sheetSyncing
                    ? 'Refreshing live Google storage…'
                    : syncedTimeLabel
                      ? `Auto-live (30s) · Synced ${syncedTimeLabel}`
                      : `Auto-live (30s) for ${OWNER_EMAIL} + 24/7 feeds`
                  : hasLiveFeedAccounts
                    ? sheetSyncing
                      ? 'Refreshing live feeds…'
                      : 'Auto-updating every 30s · Sign in as owner for Sheet sync'
                    : `Sign in as ${OWNER_EMAIL} to sync across devices`}
            </p>
          </div>
        </div>
        {(isOwner || getActiveSessionTokenCount() > 0 || hasLiveFeedAccounts) && (
          <button
            type="button"
            disabled={sheetSyncing}
            onClick={() => void refreshLiveStorageAll({pullSheetFirst: isOwner})}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-accent hover:bg-accent-soft cursor-pointer disabled:opacity-55"
          >
            <RefreshCw className={`h-3 w-3 ${sheetSyncing ? 'animate-spin' : ''}`} />
            <span>Live</span>
          </button>
        )}
      </div>

      {/* Compact 3-tile Summary Bar */}
      <div className="grid grid-cols-3 gap-1.5">
        <div className="rounded-xl border border-line bg-canvas/70 px-2 py-2 text-center">
          <div className="inline-flex items-center gap-1 text-ink-muted">
            <Database className="h-3 w-3 text-accent" />
            <span className="text-[10px] font-medium">Free Total</span>
          </div>
          <div className="mt-0.5 truncate text-sm font-bold leading-tight text-accent tabular-nums">
            {accounts.length > 0 ? formatStorageGb(stats.totalFree) : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-canvas/70 px-2 py-2 text-center">
          <div className="inline-flex items-center gap-1 text-ink-muted">
            <HardDrive className="h-3 w-3 text-accent" />
            <span className="text-[10px] font-medium">Used / Cap</span>
          </div>
          <div className="mt-0.5 truncate text-[12px] font-bold leading-tight text-ink tabular-nums">
            {accounts.length > 0
              ? `${formatStorageGb(stats.totalUsed)} / ${Math.round(stats.totalLimit)}G`
              : '—'}
          </div>
        </div>

        <div
          className={`rounded-xl border px-2 py-2 text-center ${
            stats.alertsCount > 0
              ? 'border-[#e69f98] bg-[#fef4f3]'
              : 'border-line bg-canvas/70'
          }`}
        >
          <div
            className={`inline-flex items-center gap-1 ${
              stats.alertsCount > 0 ? 'text-[#b42318]' : 'text-ink-muted'
            }`}
          >
            {stats.alertsCount > 0 ? (
              <AlertTriangle className="h-3 w-3" />
            ) : (
              <CheckCircle2 className="h-3 w-3 text-accent" />
            )}
            <span className="text-[10px] font-medium">Alerts</span>
          </div>
          <div
            className={`mt-0.5 text-sm font-bold leading-tight tabular-nums ${
              stats.alertsCount > 0 ? 'text-[#b42318]' : 'text-accent'
            }`}
          >
            {stats.alertsCount}
          </div>
        </div>
      </div>

      {/* Primary Action Row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={activeLoginEmail !== null}
          onClick={() => void handleRefreshAccountOrLogin()}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60 cursor-pointer"
        >
          {activeLoginEmail === '__new__' ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogIn className="h-3.5 w-3.5" />
          )}
          <span>
            {activeLoginEmail === '__new__'
              ? 'Checking storage…'
              : 'Add via Google Login'}
          </span>
        </button>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink hover:border-accent/45 hover:bg-accent-soft/50 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 text-accent" />
          <span>Manual</span>
        </button>
      </div>

      {/* Filter Row */}
      {accounts.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[
            {id: 'all', label: `All (${accounts.length})`},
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
                stats.nearFullCount > 0
                  ? `Near full (${stats.nearFullCount})`
                  : 'Near full',
            },
            ...allTags.map((t) => ({id: t, label: t})),
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilterTag(opt.id)}
              className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                filterTag === opt.id
                  ? 'border-accent bg-accent-soft text-accent font-semibold'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Account List */}
      {visibleAccounts.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface px-4 py-7 text-center">
          <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent">
            <HardDrive className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <p className="mt-2.5 text-xs font-semibold text-ink">
            {accounts.length === 0 ? 'No Google accounts added yet' : 'No matching accounts'}
          </p>
          <p className="mt-1 text-[11px] leading-snug text-ink-muted">
            {accounts.length === 0
              ? 'Tap “Add via Google Login” to view real-time Drive, Sheets, Docs, Photos & Mail usage without adding accounts to your phone Settings.'
              : 'Try switching to All or a different filter tag.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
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
            const isOwnerAutoAccount = acc.email === OWNER_EMAIL && isOwner && Boolean(userEmail);
            const canSilentRefresh =
              isOwnerAutoAccount || hasLiveFeed || hasActiveSessionToken(acc.email);

            // Stacked bar segments (% of storageLimitGb)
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

            const drivePct = Math.min(100, (driveActiveGb / limitSafe) * 100);
            const photosMailPct = Math.min(100 - drivePct, (photosMailGb / limitSafe) * 100);
            const trashPct = Math.min(100 - drivePct - photosMailPct, (trashGb / limitSafe) * 100);

            return (
              <div
                key={acc.id}
                className={`rounded-2xl border bg-surface p-2.5 space-y-2 ${
                  status.level === 'urgent' || (pct !== null && pct >= 90)
                    ? 'border-[#e69f98]'
                    : 'border-line'
                }`}
              >
                {/* Header Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    {acc.photoUrl ? (
                      <img
                        src={acc.photoUrl}
                        alt=""
                        className="mt-0.5 h-8 w-8 shrink-0 rounded-xl border border-line object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent">
                        <Mail className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-bold leading-tight text-ink">
                          {primaryTitle}
                        </span>
                      </div>
                      {primaryTitle !== acc.email && (
                        <div className="truncate text-[10.5px] text-ink-muted">{acc.email}</div>
                      )}
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          className={`inline-flex items-center gap-1 text-[10.5px] font-semibold ${
                            status.level === 'urgent'
                              ? 'text-[#b42318]'
                              : status.level === 'soon'
                                ? 'text-[#8a5724]'
                                : 'text-accent'
                          }`}
                        >
                          {status.level === 'urgent' ? (
                            <ShieldAlert className="h-3 w-3 shrink-0" />
                          ) : status.level === 'soon' ? (
                            <CalendarClock className="h-3 w-3 shrink-0" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                          )}
                          <span>{status.summary}</span>
                        </span>
                        {acc.storageCheckedAt && (
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-medium tabular-nums ${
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

                  {/* Compact Iconed Action Strip */}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={activeLoginEmail !== null}
                      onClick={() => void handleRefreshAccountOrLogin(acc.email)}
                      title={
                        hasLiveFeed || isOwnerAutoAccount
                          ? '24/7 live storage refresh'
                          : canSilentRefresh
                            ? 'Live refresh storage'
                            : 'Refresh via Google Login'
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-accent-soft px-2 text-[10.5px] font-semibold text-accent hover:border-accent/45 disabled:opacity-50 cursor-pointer"
                    >
                      {isRefreshingThis ? (
                        <RefreshCw className="h-3 w-3 animate-spin" />
                      ) : hasLiveFeed || isOwnerAutoAccount ? (
                        <Radio className="h-3 w-3" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      <span>{isRefreshingThis ? '…' : canSilentRefresh ? 'Live' : 'Login'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMarkActiveToday(acc.id)}
                      title="Mark active today"
                      aria-label={`Mark ${acc.email} active today`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-canvas text-accent hover:bg-accent-soft cursor-pointer"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(acc)}
                      aria-label={`Edit ${acc.email}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Tags */}
                {acc.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {acc.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-md border border-line-subtle bg-[#f4fbf7] px-1.5 py-0.5 text-[10px] font-medium text-ink-muted"
                      >
                        <Tag className="h-2.5 w-2.5 text-accent" />
                        <span>{tag}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Detailed Real-Time Storage Breakdown */}
                {pct !== null && acc.storageUsedGb !== null && freeGb !== null ? (
                  <div className="space-y-2 rounded-xl border border-line-subtle bg-canvas/60 p-2">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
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

                    {/* Stacked Segmented Bar */}
                    {hasSegmentedData ? (
                      <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                        {drivePct > 0 && (
                          <div
                            className="h-full bg-[#007a55]"
                            style={{width: `${drivePct}%`}}
                            title={`Google Drive: ${formatStorageGb(driveActiveGb)}`}
                          />
                        )}
                        {photosMailPct > 0 && (
                          <div
                            className="h-full bg-[#2563eb]"
                            style={{width: `${photosMailPct}%`}}
                            title={`Google Photos & Gmail: ${formatStorageGb(photosMailGb)}`}
                          />
                        )}
                        {trashPct > 0 && (
                          <div
                            className="h-full bg-[#d97706]"
                            style={{width: `${trashPct}%`}}
                            title={`Drive Trash: ${formatStorageGb(trashGb)}`}
                          />
                        )}
                      </div>
                    ) : (
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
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

                    {/* Detailed Service Breakdown Grid */}
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      <div className="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-2 py-1">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent-soft text-[#007a55]">
                          <HardDrive className="h-3 w-3" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[9.5px] leading-tight text-ink-soft">Google Drive</div>
                          <div className="truncate text-[10.5px] font-bold leading-tight text-ink tabular-nums">
                            {acc.storageDriveGb !== null && acc.storageDriveGb !== undefined
                              ? formatStorageGb(driveActiveGb)
                              : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-2 py-1">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#eff6ff] text-[#2563eb]">
                          <Images className="h-3 w-3" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[9.5px] leading-tight text-ink-soft">
                            Photos &amp; Gmail
                          </div>
                          <div className="truncate text-[10.5px] font-bold leading-tight text-ink tabular-nums">
                            {acc.storageDriveGb !== null && acc.storageDriveGb !== undefined
                              ? formatStorageGb(photosMailGb)
                              : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-2 py-1">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#ecfdf5] text-[#15803d]">
                          <FileSpreadsheet className="h-3 w-3" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[9.5px] leading-tight text-ink-soft">Sheets</div>
                          <div className="truncate text-[10.5px] font-bold leading-tight text-ink tabular-nums">
                            {acc.storageSheetsGb !== null && acc.storageSheetsGb !== undefined
                              ? formatStorageGb(acc.storageSheetsGb)
                              : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-2 py-1">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#eef2ff] text-[#4f46e5]">
                          <FileText className="h-3 w-3" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[9.5px] leading-tight text-ink-soft">
                            Docs &amp; Slides
                          </div>
                          <div className="truncate text-[10.5px] font-bold leading-tight text-ink tabular-nums">
                            {acc.storageDocsGb !== null && acc.storageDocsGb !== undefined
                              ? formatStorageGb(acc.storageDocsGb)
                              : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-2 py-1">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#ecfeff] text-[#0e7490]">
                          <Film className="h-3 w-3" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[9.5px] leading-tight text-ink-soft">
                            Drive Media
                          </div>
                          <div className="truncate text-[10.5px] font-bold leading-tight text-ink tabular-nums">
                            {acc.storageMediaGb !== null && acc.storageMediaGb !== undefined
                              ? formatStorageGb(acc.storageMediaGb)
                              : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-2 py-1">
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${
                            trashGb >= 0.1
                              ? 'bg-[#fef3c7] text-[#b45309]'
                              : 'bg-surface-muted text-ink-muted'
                          }`}
                        >
                          {trashGb >= 0.1 ? (
                            <Trash2 className="h-3 w-3" />
                          ) : (
                            <FolderOpen className="h-3 w-3" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[9.5px] leading-tight text-ink-soft">
                            {trashGb >= 0.01 ? 'Trash / Files' : 'Files & PDFs'}
                          </div>
                          <div className="truncate text-[10.5px] font-bold leading-tight text-ink tabular-nums">
                            {trashGb >= 0.01
                              ? `${formatStorageGb(trashGb)} trash`
                              : acc.storageOtherGb !== null && acc.storageOtherGb !== undefined
                                ? formatStorageGb(acc.storageOtherGb)
                                : '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-xl border border-line-subtle bg-canvas/50 px-2.5 py-1.5 text-[10.5px] text-ink-muted">
                    <span>Storage breakdown not checked yet</span>
                    <button
                      type="button"
                      disabled={activeLoginEmail !== null}
                      onClick={() => void handleRefreshAccountOrLogin(acc.email)}
                      className="font-semibold text-accent hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Check live
                    </button>
                  </div>
                )}

                {acc.notes && <p className="text-[11px] text-ink-soft">{acc.notes}</p>}

                {/* Footer Links */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-1.5 text-[10px] text-ink-soft">
                  <span className="tabular-nums">Active: {acc.lastActiveDateIso}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {acc.email !== OWNER_EMAIL && (
                      <button
                        type="button"
                        onClick={() => openEdit(acc)}
                        className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-medium cursor-pointer ${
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
                      className="inline-flex items-center gap-0.5 rounded-md border border-line bg-canvas px-1.5 py-0.5 font-medium text-ink-muted hover:text-ink cursor-pointer"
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
                      className="inline-flex items-center gap-0.5 rounded-md border border-line bg-canvas px-1.5 py-0.5 font-medium text-accent hover:bg-accent-soft"
                    >
                      <span>Photos/Mail Split</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    <a
                      href="https://myaccount.google.com/security"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 rounded-md border border-line bg-canvas px-1.5 py-0.5 font-medium text-ink-muted hover:text-ink"
                    >
                      <span>Account</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Privacy & Google API Clarity Note */}
      <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-[10.5px] leading-snug text-ink-muted">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
        <span>
          Google’s API reports Drive, Sheets, Docs &amp; Trash individually and combines Google Photos +
          Gmail together. Tap <strong className="font-semibold text-ink">Photos/Mail Split</strong>{' '}
          on any card to view Google One’s exact Photos vs. Gmail numbers.
        </span>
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

      {/* Add / Edit Account BottomSheet */}
      <BottomSheet
        open={editorOpen}
        title={editingId ? 'Edit account' : 'Add Google account'}
        subtitle="Track tags, inactivity & storage quota"
        icon={<HardDrive className="h-4 w-4" />}
        onClose={() => {
          setEditorOpen(false);
          setConfirmDeleteId(null);
        }}
      >
        <form onSubmit={handleSaveAccount} className="space-y-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-ink-muted">Google Email</label>
            <input
              type="email"
              required
              value={emailDraft}
              onChange={(e) => setEmailDraft(e.target.value)}
              placeholder="name@gmail.com"
              className="h-9 w-full rounded-xl border border-line bg-canvas px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-ink-muted">Label (optional)</label>
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              placeholder="e.g. Zayaan Photos Backup"
              className="h-9 w-full rounded-xl border border-line bg-canvas px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-ink-muted">Usage Tags</label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set([...PRESET_ACCOUNT_TAGS, ...tagsDraft])).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleDraftTag(tag)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                    tagsDraft.includes(tag)
                      ? 'border-accent bg-accent-soft text-accent font-semibold'
                      : 'border-line bg-canvas text-ink-muted'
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
                placeholder="Custom tag…"
                className="h-8 flex-1 rounded-lg border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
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

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">Last Active</label>
              <input
                type="date"
                value={lastActiveDraft}
                onChange={(e) => setLastActiveDraft(e.target.value)}
                className="h-9 w-full rounded-xl border border-line bg-canvas px-2 text-[11px] text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">Used (GB)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={usedGbDraft}
                onChange={(e) => setUsedGbDraft(e.target.value)}
                placeholder="e.g. 4.2"
                className="h-9 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">Limit (GB)</label>
              <input
                type="number"
                step="1"
                min="1"
                value={limitGbDraft}
                onChange={(e) => setLimitGbDraft(e.target.value)}
                className="h-9 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {/* 24/7 Live Quota Feed (Optional per-account Apps Script URL) */}
          {emailDraft.trim().toLowerCase() !== OWNER_EMAIL && (
            <div className="space-y-2 rounded-xl border border-line bg-canvas/70 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
                    <Radio className="h-3.5 w-3.5" />
                  </span>
                  <div>
                    <div className="text-[11px] font-semibold text-ink">
                      24/7 Live Quota Feed (Optional)
                    </div>
                    <div className="text-[10px] text-ink-muted">
                      Auto-updates storage on Android &amp; Web without re-login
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

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyQuotaScript()}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-accent hover:bg-accent-soft cursor-pointer"
                >
                  {copiedScript ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedScript ? 'Script Copied!' : 'Copy Quota Script'}</span>
                </button>
                <a
                  href="https://script.google.com/home/start"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-muted hover:text-ink"
                >
                  <span>script.google.com</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <p className="text-[10px] leading-snug text-ink-muted">
                1. Open <strong className="font-semibold text-ink">script.google.com</strong> signed
                into this Gmail · 2. Paste script → <strong className="font-semibold text-ink">Deploy → Web app</strong>{' '}
                (Access: <strong className="font-semibold text-ink">Anyone</strong>) · 3. Paste{' '}
                <code className="text-ink">/exec</code> URL below:
              </p>

              <input
                type="url"
                value={liveFeedUrlDraft}
                onChange={(e) => setLiveFeedUrlDraft(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-[11px] text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-ink-muted">Notes (no passwords)</label>
            <textarea
              rows={2}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="e.g. Recovery set to main phone, stores baby videos"
              className="w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
          </div>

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
