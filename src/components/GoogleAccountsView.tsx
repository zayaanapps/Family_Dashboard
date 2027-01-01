import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {useMemo, useState, type FormEvent} from 'react';
import {
  fetchDriveStorageQuotaViaPopup,
  formatStorageGb,
  getInactivityStatus,
  getTodayIsoDate,
  loadManagedAccounts,
  PRESET_ACCOUNT_TAGS,
  saveManagedAccounts,
  type ManagedGoogleAccount,
} from '../services/googleAccountManagerService';
import {isNativeAndroidApk} from '../utils/platform';
import {BottomSheet} from './BottomSheet';

export function GoogleAccountsView() {
  const isApk = isNativeAndroidApk();
  const [accounts, setAccounts] = useState<ManagedGoogleAccount[]>(() => loadManagedAccounts());
  const [filterTag, setFilterTag] = useState<'all' | 'needs_check' | string>('all');
  const [isCheckingQuota, setIsCheckingQuota] = useState(false);
  const [notice, setNotice] = useState<{type: 'ok' | 'error'; text: string} | null>(null);

  // Add / Edit form state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState<string[]>([]);
  const [customTagDraft, setCustomTagDraft] = useState('');
  const [lastActiveDraft, setLastActiveDraft] = useState(getTodayIsoDate());
  const [usedGbDraft, setUsedGbDraft] = useState('');
  const [limitGbDraft, setLimitGbDraft] = useState('15');
  const [notesDraft, setNotesDraft] = useState('');

  const persist = (next: ManagedGoogleAccount[]) => {
    setAccounts(next);
    saveManagedAccounts(next);
  };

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
    let needsCheck = 0;
    let totalUsed = 0;
    let totalLimit = 0;
    for (const acc of accounts) {
      if (getInactivityStatus(acc.lastActiveDateIso).level !== 'active') {
        needsCheck += 1;
      }
      totalUsed += acc.storageUsedGb ?? 0;
      totalLimit += acc.storageLimitGb;
    }
    return {needsCheck, totalUsed, totalLimit};
  }, [accounts]);

  const visibleAccounts = useMemo(() => {
    return [...accounts]
      .filter((acc) => {
        if (filterTag === 'all') return true;
        if (filterTag === 'needs_check') {
          return getInactivityStatus(acc.lastActiveDateIso).level !== 'active';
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
    setEmailDraft('');
    setLabelDraft('');
    setTagsDraft(['Backup']);
    setCustomTagDraft('');
    setLastActiveDraft(getTodayIsoDate());
    setUsedGbDraft('');
    setLimitGbDraft('15');
    setNotesDraft('');
    setEditorOpen(true);
  };

  const openEdit = (acc: ManagedGoogleAccount) => {
    setEditingId(acc.id);
    setEmailDraft(acc.email);
    setLabelDraft(acc.label);
    setTagsDraft(acc.tags);
    setCustomTagDraft('');
    setLastActiveDraft(acc.lastActiveDateIso);
    setUsedGbDraft(acc.storageUsedGb !== null ? String(Number(acc.storageUsedGb.toFixed(2))) : '');
    setLimitGbDraft(String(acc.storageLimitGb));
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
    const parsedUsed = usedGbDraft.trim() === '' ? null : Number(usedGbDraft);
    const parsedLimit = Number(limitGbDraft);
    const safeUsed = parsedUsed !== null && Number.isFinite(parsedUsed) && parsedUsed >= 0 ? parsedUsed : null;
    const safeLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 15;

    const entry: ManagedGoogleAccount = {
      id: editingId || `ga-${Date.now()}`,
      email,
      label: labelDraft.trim(),
      tags: tagsDraft,
      lastActiveDateIso: lastActiveDraft || getTodayIsoDate(),
      storageUsedGb: safeUsed,
      storageLimitGb: safeLimit,
      storageCheckedAt: safeUsed !== null ? getTodayIsoDate() : null,
      notes: notesDraft.trim(),
    };

    const next = editingId
      ? accounts.map((a) => (a.id === editingId ? entry : a))
      : [entry, ...accounts];
    persist(next);
    setEditorOpen(false);
    setNotice({
      type: 'ok',
      text: editingId ? `Updated ${email}.` : `Added ${email}.`,
    });
  };

  const handleMarkActiveToday = (id: string) => {
    const today = getTodayIsoDate();
    const target = accounts.find((a) => a.id === id);
    persist(accounts.map((a) => (a.id === id ? {...a, lastActiveDateIso: today} : a)));
    if (target) {
      setNotice({type: 'ok', text: `Marked ${target.email} active today.`});
    }
  };

  const handleDelete = (id: string) => {
    persist(accounts.filter((a) => a.id !== id));
    setEditorOpen(false);
    setNotice({type: 'ok', text: 'Account removed from tracker.'});
  };

  const handleCheckQuotaLive = async () => {
    setIsCheckingQuota(true);
    setNotice(null);
    try {
      const quota = await fetchDriveStorageQuotaViaPopup();
      const today = getTodayIsoDate();
      const existing = accounts.find((a) => a.email === quota.email);
      if (existing) {
        persist(
          accounts.map((a) =>
            a.id === existing.id
              ? {
                  ...a,
                  lastActiveDateIso: today,
                  storageUsedGb: quota.usedGb,
                  storageLimitGb: quota.limitGb,
                  storageCheckedAt: today,
                }
              : a,
          ),
        );
        setNotice({
          type: 'ok',
          text: `Synced ${quota.email}: ${formatStorageGb(quota.usedGb)} / ${formatStorageGb(quota.limitGb)} used.`,
        });
      } else {
        const added: ManagedGoogleAccount = {
          id: `ga-${Date.now()}`,
          email: quota.email,
          label: '',
          tags: ['Backup'],
          lastActiveDateIso: today,
          storageUsedGb: quota.usedGb,
          storageLimitGb: quota.limitGb,
          storageCheckedAt: today,
          notes: '',
        };
        persist([added, ...accounts]);
        setNotice({
          type: 'ok',
          text: `Added ${quota.email} with live quota (${formatStorageGb(quota.usedGb)} / ${formatStorageGb(quota.limitGb)}).`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Quota check was cancelled or blocked.',
      });
    } finally {
      setIsCheckingQuota(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Summary bar */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-line bg-[#f4fbf7] px-2.5 py-2 text-center">
          <div className="text-base font-bold leading-tight text-ink tabular-nums">
            {accounts.length}
          </div>
          <div className="text-[10.5px] font-medium text-ink-muted">Accounts</div>
        </div>
        <div
          className={`rounded-xl border px-2.5 py-2 text-center ${
            stats.needsCheck > 0
              ? 'border-[#e8d1a8] bg-[#fdf6e7]'
              : 'border-line bg-[#f4fbf7]'
          }`}
        >
          <div
            className={`text-base font-bold leading-tight tabular-nums ${
              stats.needsCheck > 0 ? 'text-[#8a5216]' : 'text-accent'
            }`}
          >
            {stats.needsCheck}
          </div>
          <div className="text-[10.5px] font-medium text-ink-muted">Need check</div>
        </div>
        <div className="rounded-xl border border-line bg-[#f4fbf7] px-2.5 py-2 text-center">
          <div className="truncate text-sm font-bold leading-tight text-ink tabular-nums">
            {stats.totalUsed > 0 ? formatStorageGb(stats.totalUsed) : '—'}
          </div>
          <div className="text-[10.5px] font-medium text-ink-muted">
            of {stats.totalLimit > 0 ? `${Math.round(stats.totalLimit)} GB` : '—'}
          </div>
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Account</span>
        </button>
        {!isApk && (
          <button
            type="button"
            disabled={isCheckingQuota}
            onClick={() => void handleCheckQuotaLive()}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-accent hover:bg-accent-soft disabled:opacity-55 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isCheckingQuota ? 'animate-spin' : ''}`} />
            <span>Check Quota</span>
          </button>
        )}
      </div>

      {/* Tag filter row */}
      {accounts.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[
            {id: 'all', label: 'All'},
            {id: 'needs_check', label: 'Needs check'},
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

      {/* Account list */}
      {visibleAccounts.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface px-4 py-8 text-center">
          <HardDrive className="mx-auto h-6 w-6 text-ink-soft" strokeWidth={1.8} />
          <p className="mt-2 text-xs font-semibold text-ink">
            {accounts.length === 0 ? 'No accounts tracked yet' : 'No matching accounts'}
          </p>
          <p className="mt-1 text-[11px] text-ink-muted">
            {accounts.length === 0
              ? 'Add your Google accounts to track usage tags, storage quota, and Google’s 2-year inactivity limit.'
              : 'Try a different tag filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleAccounts.map((acc) => {
            const status = getInactivityStatus(acc.lastActiveDateIso);
            const pct =
              acc.storageUsedGb !== null && acc.storageLimitGb > 0
                ? Math.min(100, Math.round((acc.storageUsedGb / acc.storageLimitGb) * 100))
                : null;
            return (
              <div
                key={acc.id}
                className="rounded-2xl border border-line bg-surface p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-bold text-ink">
                        {acc.label || acc.email}
                      </span>
                    </div>
                    {acc.label && (
                      <div className="truncate text-[11px] text-ink-muted">{acc.email}</div>
                    )}
                    <div
                      className={`mt-1 text-[11px] font-semibold ${
                        status.level === 'urgent'
                          ? 'text-[#b33827]'
                          : status.level === 'soon'
                            ? 'text-[#8a5216]'
                            : 'text-accent'
                      }`}
                    >
                      {status.summary}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleMarkActiveToday(acc.id)}
                      title="Mark active today"
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-accent-soft px-2 text-[10.5px] font-semibold text-accent hover:border-accent/45 cursor-pointer"
                    >
                      <Check className="h-3 w-3" />
                      <span>Active</span>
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
                        className="rounded-md border border-line-subtle bg-[#f4fbf7] px-1.5 py-0.5 text-[10.5px] font-medium text-ink-muted"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Storage quota bar */}
                {pct !== null && acc.storageUsedGb !== null && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-ink-muted tabular-nums">
                      <span>Storage</span>
                      <span className="font-semibold text-ink">
                        {formatStorageGb(acc.storageUsedGb)} / {formatStorageGb(acc.storageLimitGb)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className={`h-full rounded-full transition-all ${
                          pct >= 90
                            ? 'bg-[#b33827]'
                            : pct >= 75
                              ? 'bg-[#c9872b]'
                              : 'bg-accent'
                        }`}
                        style={{width: `${pct}%`}}
                      />
                    </div>
                  </div>
                )}

                {acc.notes && (
                  <p className="text-[11px] text-ink-soft">{acc.notes}</p>
                )}

                <div className="flex items-center justify-between border-t border-line-subtle pt-1.5 text-[10.5px] text-ink-soft">
                  <span>Last used: {acc.lastActiveDateIso}</span>
                  <a
                    href="https://one.google.com/storage"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline"
                  >
                    <span>Google Storage</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Privacy reminder */}
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[11px] text-ink-muted">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span>Stored locally on this device. Never enter or save passwords here.</span>
      </div>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            notice.type === 'error'
              ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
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
        onClose={() => setEditorOpen(false)}
      >
        <form onSubmit={handleSaveAccount} className="space-y-3">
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
            <div className="flex items-center gap-1.5 pt-1">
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
              <button
                type="button"
                onClick={() => handleDelete(editingId)}
                className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-[#9b3d2b] hover:bg-[#fdf5f3] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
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
