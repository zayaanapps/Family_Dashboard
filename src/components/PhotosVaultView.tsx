import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Images,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  clearMemoryDirectDriveSession,
  connectDirectDriveReadOnly,
  crawlFolderPhotosRecursively,
  downloadDriveFile,
  DriveApiError,
  fetchDriveFileBlob,
  getMemoryDirectDriveSession,
  getSharpThumbnailUrl,
  listDriveRootFolders,
  trashDriveFile,
  type CrawlProgress,
  type DirectDriveSession,
  type DriveFileItem,
} from '../services/driveService';
import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';
import {BottomSheet} from './BottomSheet';

interface PhotosVaultViewProps {
  userEmail?: string | null;
  onBack: () => void;
}

const VAULT_FOLDER_KEY = 'family_photos_vault_folder_v1';
const DEFAULT_PHOTOS_VAULT_FOLDER: SavedVaultFolder = {
  id: '11g5MvjsWQ42IzbcdhFiELXxVQBnhfGa9',
  name: 'Photos_Vault',
};
const PHOTOS_PER_PAGE = 60;

interface SavedVaultFolder {
  id: string;
  name: string;
}

function loadSavedVaultFolder(email?: string | null): SavedVaultFolder | null {
  try {
    const raw = readUserScopedItem(VAULT_FOLDER_KEY, VAULT_FOLDER_KEY, email);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {id?: unknown; name?: unknown};
    if (typeof parsed.id === 'string' && parsed.id.trim()) {
      return {
        id: parsed.id.trim(),
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : 'Photos_Vault',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveVaultFolder(folder: SavedVaultFolder, email?: string | null): void {
  try {
    writeUserScopedItem(VAULT_FOLDER_KEY, JSON.stringify(folder), email);
  } catch {
    // Ignore storage errors.
  }
}

function extractPhotoDateKey(file: DriveFileItem): {dateIso: string; year: string; monthKey: string; monthLabel: string} {
  const metaTime = file.imageMediaMetadata?.time || '';
  const metaMatch = metaTime.match(/^(\d{4}):(\d{2}):(\d{2})/);
  const nameMatch = file.name.match(/(20\d{2}|19\d{2})(\d{2})(\d{2})/);
  const folderMatch = (file.folderPath || '').match(/(20\d{2}|19\d{2})[-_/](\d{2})/);
  const createdMatch = (file.createdTime || file.modifiedTime || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

  let y = '';
  let m = '';
  let d = '01';
  if (metaMatch) {
    y = metaMatch[1];
    m = metaMatch[2];
    d = metaMatch[3];
  } else if (nameMatch) {
    y = nameMatch[1];
    m = nameMatch[2];
    d = nameMatch[3];
  } else if (folderMatch) {
    y = folderMatch[1];
    m = folderMatch[2];
  } else if (createdMatch) {
    y = createdMatch[1];
    m = createdMatch[2];
    d = createdMatch[3];
  }

  if (y && m) {
    const idx = Math.max(0, Math.min(11, Number(m) - 1));
    const mName = new Date(Number(y), idx, 1).toLocaleDateString(undefined, {month: 'long'});
    return {
      dateIso: `${y}-${m}-${d}`,
      year: y,
      monthKey: `${y}-${m}`,
      monthLabel: `${mName} ${y}`,
    };
  }

  return {
    dateIso: '',
    year: 'Other',
    monthKey: '0000-00',
    monthLabel: file.folderPath || 'Other Photos',
  };
}

function formatDriveErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (err instanceof DriveApiError && err.status === 401) {
    return 'Google Drive session expired. Tap Connect Photos_Vault again.';
  }
  if (
    msg.includes('accessNotConfigured') ||
    msg.includes('Google Drive API has not been used') ||
    msg.includes('drive.googleapis.com')
  ) {
    return 'Enable "Google Drive API" once in Google Cloud Console for your Firebase project (family-dashboard-a11bb), then tap Connect again.';
  }
  return msg || 'Could not load photos from Google Drive.';
}

export function PhotosVaultView({userEmail, onBack}: PhotosVaultViewProps) {
  const [session, setSession] = useState<DirectDriveSession | null>(() => getMemoryDirectDriveSession());
  const [selectedFolder, setSelectedFolder] = useState<SavedVaultFolder>(
    () => loadSavedVaultFolder(userEmail) || DEFAULT_PHOTOS_VAULT_FOLDER,
  );
  const [photos, setPhotos] = useState<DriveFileItem[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);

  // Folder picker modal
  const [showFolderSheet, setShowFolderSheet] = useState(false);
  const [rootFolders, setRootFolders] = useState<SavedVaultFolder[]>([]);
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);

  // Lightbox viewer
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);
  const [fullImgUrl, setFullImgUrl] = useState<string | null>(null);
  const [isLoadingFullImg, setIsLoadingFullImg] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [trashTarget, setTrashTarget] = useState<DriveFileItem | null>(null);
  const [isTrashing, setIsTrashing] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const scanFolder = useCallback(
    async (activeSession: DirectDriveSession, folder: SavedVaultFolder) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsScanning(true);
      setErrorMsg(null);
      setProgress({foldersScanned: 0, photosFound: 0, currentFolder: folder.name});

      try {
        const result = await crawlFolderPhotosRecursively(
          activeSession.accessToken,
          folder.id,
          folder.name,
          {
            signal: controller.signal,
            onProgress: (p) => setProgress(p),
            onBatch: (batch) => {
              if (!controller.signal.aborted) setPhotos(batch);
            },
          },
        );
        if (!controller.signal.aborted) {
          setPhotos(result.photos);
          setCurrentPage(1);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DriveApiError && err.status === 401) {
          clearMemoryDirectDriveSession();
          setSession(null);
        }
        setErrorMsg(formatDriveErrorMessage(err));
      } finally {
        if (!controller.signal.aborted) {
          setIsScanning(false);
          setProgress(null);
        }
      }
    },
    [],
  );

  const handleConnect = async () => {
    setIsConnecting(true);
    setErrorMsg(null);
    try {
      const nextSession = await connectDirectDriveReadOnly();
      setSession(nextSession);

      const target =
        loadSavedVaultFolder(nextSession.email || userEmail) || DEFAULT_PHOTOS_VAULT_FOLDER;
      saveVaultFolder(target, nextSession.email || userEmail);
      setSelectedFolder(target);
      void scanFolder(nextSession, target);
    } catch (err) {
      setErrorMsg(formatDriveErrorMessage(err));
    } finally {
      setIsConnecting(false);
    }
  };

  // Auto-scan when reopening screen with an active in-memory session
  useEffect(() => {
    if (!session || photos.length > 0 || isScanning) return;
    const target =
      selectedFolder || loadSavedVaultFolder(session.email || userEmail) || DEFAULT_PHOTOS_VAULT_FOLDER;
    void scanFolder(session, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const handleOpenFolderPicker = async () => {
    if (!session) {
      await handleConnect();
      return;
    }
    setShowFolderSheet(true);
    setIsLoadingFolders(true);
    try {
      const folders = await listDriveRootFolders(session.accessToken);
      setRootFolders(folders);
    } catch (err) {
      setErrorMsg(formatDriveErrorMessage(err));
    } finally {
      setIsLoadingFolders(false);
    }
  };

  const handlePickFolder = (folder: SavedVaultFolder) => {
    if (!session) return;
    saveVaultFolder(folder, session.email || userEmail);
    setSelectedFolder(folder);
    setYearFilter('all');
    setMonthFilter('all');
    setShowFolderSheet(false);
    void scanFolder(session, folder);
  };

  const handleDisconnect = () => {
    abortRef.current?.abort();
    clearMemoryDirectDriveSession();
    setSession(null);
    setPhotos([]);
    setActivePhotoIndex(null);
    setErrorMsg(null);
  };

  const decoratedPhotos = useMemo(() => {
    return photos
      .map((file) => ({
        file,
        ...extractPhotoDateKey(file),
      }))
      .sort((a, b) => {
        if (a.dateIso && b.dateIso && a.dateIso !== b.dateIso) {
          return b.dateIso.localeCompare(a.dateIso);
        }
        if (a.dateIso && !b.dateIso) return -1;
        if (!a.dateIso && b.dateIso) return 1;
        return b.file.name.localeCompare(a.file.name);
      });
  }, [photos]);

  const years = useMemo(() => {
    const set = new Set<string>();
    for (const p of decoratedPhotos) set.add(p.year);
    return Array.from(set).sort((a, b) => {
      if (a === 'Other') return 1;
      if (b === 'Other') return -1;
      return b.localeCompare(a);
    });
  }, [decoratedPhotos]);

  const months = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of decoratedPhotos) {
      if (yearFilter !== 'all' && p.year !== yearFilter) continue;
      map.set(p.monthKey, p.monthLabel);
    }
    return Array.from(map.entries())
      .map(([key, label]) => ({key, label}))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [decoratedPhotos, yearFilter]);

  const filteredPhotos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return decoratedPhotos.filter((p) => {
      if (yearFilter !== 'all' && p.year !== yearFilter) return false;
      if (monthFilter !== 'all' && p.monthKey !== monthFilter) return false;
      if (q) {
        const hay = `${p.file.name} ${p.file.folderPath || ''} ${p.dateIso}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [decoratedPhotos, yearFilter, monthFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredPhotos.length / PHOTOS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PHOTOS_PER_PAGE;
  const pageItems = useMemo(
    () => filteredPhotos.slice(pageStart, pageStart + PHOTOS_PER_PAGE),
    [filteredPhotos, pageStart],
  );

  const pageGroups = useMemo(() => {
    const map = new Map<string, {monthKey: string; monthLabel: string; entries: Array<{file: DriveFileItem; dateIso: string; flatIndex: number}>}>();
    pageItems.forEach((p, idx) => {
      const flatIndex = pageStart + idx;
      const existing = map.get(p.monthKey);
      if (existing) {
        existing.entries.push({file: p.file, dateIso: p.dateIso, flatIndex});
      } else {
        map.set(p.monthKey, {
          monthKey: p.monthKey,
          monthLabel: p.monthLabel,
          entries: [{file: p.file, dateIso: p.dateIso, flatIndex}],
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  }, [pageItems, pageStart]);

  const activeEntry = activePhotoIndex !== null ? filteredPhotos[activePhotoIndex] ?? null : null;

  // Fetch crisp high-res photo blob for the lightbox
  useEffect(() => {
    if (!activeEntry || !session) {
      setFullImgUrl(null);
      return;
    }
    let objectUrl: string | null = null;
    const controller = new AbortController();
    setIsLoadingFullImg(true);
    setFullImgUrl(getSharpThumbnailUrl(activeEntry.file.thumbnailLink, 1400) || null);

    fetchDriveFileBlob(session.accessToken, activeEntry.file, controller.signal)
      .then(({blob}) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setFullImgUrl(objectUrl);
      })
      .catch(() => {
        // Keep high-res thumbnail preview if blob download fails.
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingFullImg(false);
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeEntry, session]);

  const handleDownloadActive = async () => {
    if (!activeEntry || !session) return;
    setIsDownloading(true);
    try {
      await downloadDriveFile(session.accessToken, activeEntry.file);
    } catch (err) {
      setErrorMsg(formatDriveErrorMessage(err));
    } finally {
      setIsDownloading(false);
    }
  };

  const handleConfirmTrash = async () => {
    if (!trashTarget || !session) return;
    setIsTrashing(true);
    setErrorMsg(null);
    try {
      await trashDriveFile(session.accessToken, trashTarget.id);
      setPhotos((prev) => prev.filter((p) => p.id !== trashTarget.id));
      setActivePhotoIndex(null);
      setTrashTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof DriveApiError && err.status === 403
          ? 'Could not move to Trash. Make sure this folder is shared with Editor access (only the owner can permanently delete files).'
          : formatDriveErrorMessage(err),
      );
      setTrashTarget(null);
    } finally {
      setIsTrashing(false);
    }
  };

  return (
    <div ref={topRef} className="mx-auto max-w-4xl space-y-2.5 pb-6">
      {/* Compact Header */}
      <section className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3 py-2.5 shadow-[0_3px_12px_-6px_rgba(0,122,85,0.14)]">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted hover:border-accent/40 hover:text-accent cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent">
            <Images className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-sm font-bold tracking-tight text-ink">
              My Photos Vault
            </h1>
            <p className="truncate text-[11px] text-ink-soft tabular-nums">
              {selectedFolder ? selectedFolder.name : 'Photos_Vault'}
              {photos.length > 0 ? ` · ${photos.length} photos` : ''}
            </p>
          </div>
        </div>

        {session && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenFolderPicker}
              aria-label="Change Drive folder"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted hover:border-accent/40 hover:text-accent cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => selectedFolder && void scanFolder(session, selectedFolder)}
              disabled={isScanning}
              aria-label="Refresh photos"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted hover:border-accent/40 hover:text-accent disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin text-accent' : ''}`} />
            </button>
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-[#e69f98] bg-[#fef2f1] px-3 py-2 text-xs text-[#9b2219]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Disconnected Connect Screen */}
      {!session && (
        <section className="rounded-3xl border border-line bg-surface px-5 py-8 text-center space-y-4">
          <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-accent-soft text-accent">
            <Images className="h-7 w-7" />
          </span>
          <div className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-ink">
              Connect Your Google Drive Photos
            </h2>
            <p className="mx-auto max-w-sm text-xs leading-relaxed text-ink-muted">
              Sign in with <strong>{userEmail || 'your Google account'}</strong> to view every photo inside your <strong>Photos_Vault</strong> folder — sorted newest first by year and month, with zero extra storage or copying.
            </p>
          </div>
          <div className="flex flex-col items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleConnect}
              disabled={isConnecting}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-5 text-xs font-semibold text-white shadow-sm hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
            >
              {isConnecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Images className="h-4 w-4" />
              )}
              <span>{isConnecting ? 'Connecting…' : 'Connect Photos_Vault'}</span>
            </button>
            <p className="max-w-xs text-[10.5px] text-ink-soft">
              View, download, and move photos to Google Drive Trash (with confirmation before deleting).
            </p>
          </div>
        </section>
      )}

      {/* Active Session Content */}
      {session && (
        <>
          {/* Compact Session & Filter Bar */}
          <section className="space-y-2 rounded-2xl border border-line bg-surface p-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span className="truncate">
                Drive: <strong className="text-ink">{session.email || 'Connected'}</strong>
              </span>
              <button
                type="button"
                onClick={handleDisconnect}
                className="shrink-0 font-semibold text-ink-soft hover:text-ink cursor-pointer"
              >
                Switch account
              </button>
            </div>

            {isScanning && progress && (
              <div className="flex items-center gap-2 rounded-xl border border-accent/25 bg-accent-soft/50 px-2.5 py-1.5 text-[11px] text-accent">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span className="truncate">
                  Scanning {progress.currentFolder || 'folders'}… {progress.photosFound} photos found
                </span>
              </div>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search filename or date…"
                className="h-9 w-full rounded-xl border border-line bg-canvas pl-8 pr-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
              />
            </div>

            {years.length > 1 && (
              <div className="flex flex-wrap items-center gap-1">
                {(['all', ...years] as const).map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      setYearFilter(y);
                      setMonthFilter('all');
                      setCurrentPage(1);
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      yearFilter === y
                        ? 'bg-accent-soft text-accent font-semibold'
                        : 'text-ink-muted hover:bg-surface-muted'
                    }`}
                  >
                    {y === 'all' ? 'All years' : y}
                  </button>
                ))}
              </div>
            )}

            {months.length > 1 && (
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter('all');
                    setCurrentPage(1);
                  }}
                  className={`shrink-0 rounded-lg px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                    monthFilter === 'all'
                      ? 'bg-surface-muted text-ink font-semibold'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  All months
                </button>
                {months.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      setMonthFilter(m.key);
                      setCurrentPage(1);
                    }}
                    className={`shrink-0 rounded-lg px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                      monthFilter === m.key
                        ? 'bg-surface-muted text-ink font-semibold'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Empty State */}
          {!isScanning && filteredPhotos.length === 0 && (
            <section className="rounded-2xl border border-line bg-surface px-4 py-8 text-center space-y-2.5">
              <ImageIcon className="mx-auto h-7 w-7 text-ink-soft" />
              <p className="text-xs font-semibold text-ink">
                {photos.length === 0
                  ? 'No photos found in this folder yet.'
                  : 'No photos match your filter.'}
              </p>
              {photos.length === 0 && (
                <button
                  type="button"
                  onClick={handleOpenFolderPicker}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Choose Folder
                </button>
              )}
            </section>
          )}

          {/* Photo Groups */}
          {pageGroups.map((group) => (
            <section key={group.monthKey} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-bold tracking-tight text-ink">
                  {group.monthLabel}
                </h2>
                <span className="text-[11px] text-ink-soft tabular-nums">
                  {group.entries.length} shown
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                {group.entries.map(({file, flatIndex}) => {
                  const thumb = getSharpThumbnailUrl(file.thumbnailLink, 360) || file.thumbnailLink;
                  return (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => setActivePhotoIndex(flatIndex)}
                      className="group relative aspect-square overflow-hidden rounded-xl border border-line bg-surface-muted cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={file.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-ink-soft">
                          <ImageIcon className="h-5 w-5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {/* Pagination */}
          {totalPages > 1 && (
            <nav className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3 py-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => {
                  setCurrentPage((p) => Math.max(1, p - 1));
                  topRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
                }}
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </button>
              <span className="text-xs font-semibold text-ink tabular-nums">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => {
                  setCurrentPage((p) => Math.min(totalPages, p + 1));
                  topRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
                }}
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </button>
            </nav>
          )}
        </>
      )}

      {/* Fullscreen Lightbox */}
      {activeEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeEntry.file.name}
          className="fixed inset-0 z-50 flex flex-col bg-black/92 text-white"
          onClick={() => setActivePhotoIndex(null)}
        >
          <div
            className="flex items-center justify-between gap-2 px-3 py-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{activeEntry.file.name}</p>
              <p className="truncate text-[10.5px] text-white/65 tabular-nums">
                {activeEntry.dateIso || activeEntry.monthLabel}
                {activePhotoIndex !== null ? ` · ${activePhotoIndex + 1} / ${filteredPhotos.length}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadActive}
                disabled={isDownloading}
                aria-label="Download photo"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-50 cursor-pointer"
              >
                {isDownloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
              </button>
              {activeEntry.file.webViewLink && (
                <a
                  href={activeEntry.file.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open in Google Drive"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setTrashTarget(activeEntry.file)}
                aria-label="Move photo to Trash"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-red-300 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActivePhotoIndex(null)}
                aria-label="Close viewer"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className="relative flex min-h-0 flex-1 items-center justify-center p-2"
            onClick={(e) => e.stopPropagation()}
          >
            {fullImgUrl ? (
              <img
                src={fullImgUrl}
                alt={activeEntry.file.name}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            ) : (
              <Loader2 className="h-7 w-7 animate-spin text-white/70" />
            )}
            {isLoadingFullImg && fullImgUrl && (
              <span className="absolute bottom-3 right-3 rounded-full bg-black/60 p-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
              </span>
            )}
          </div>

          <div
            className="flex items-center justify-center gap-3 px-3 py-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={activePhotoIndex === null || activePhotoIndex <= 0}
              onClick={() => setActivePhotoIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
              className="inline-flex h-10 items-center gap-1 rounded-xl bg-white/15 px-4 text-xs font-semibold hover:bg-white/25 disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <button
              type="button"
              disabled={activePhotoIndex === null || activePhotoIndex >= filteredPhotos.length - 1}
              onClick={() =>
                setActivePhotoIndex((i) =>
                  i !== null && i < filteredPhotos.length - 1 ? i + 1 : i,
                )
              }
              className="inline-flex h-10 items-center gap-1 rounded-xl bg-white/15 px-4 text-xs font-semibold hover:bg-white/25 disabled:opacity-30 cursor-pointer"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Folder Picker Sheet */}
      <BottomSheet
        open={showFolderSheet}
        onClose={() => setShowFolderSheet(false)}
        title="Choose Google Drive Folder"
      >
        <div className="space-y-2">
          {isLoadingFolders ? (
            <div className="py-6 text-center">
              <Loader2 className="mx-auto h-5 w-5 animate-spin text-accent" />
            </div>
          ) : rootFolders.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink-muted">
              No top-level folders found in this Google Drive account.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto">
              {rootFolders.map((folder) => {
                const isSelected = selectedFolder?.id === folder.id;
                return (
                  <li key={folder.id}>
                    <button
                      type="button"
                      onClick={() => handlePickFolder(folder)}
                      className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold cursor-pointer ${
                        isSelected
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-line bg-canvas text-ink hover:border-accent/40'
                      }`}
                    >
                      <FolderOpen className="h-4 w-4 shrink-0" />
                      <span className="truncate">{folder.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </BottomSheet>

      {/* Confirm Move to Trash Sheet */}
      <BottomSheet
        open={Boolean(trashTarget)}
        onClose={() => {
          if (!isTrashing) setTrashTarget(null);
        }}
        title="Move Photo to Trash?"
      >
        <div className="space-y-3">
          <p className="text-xs text-ink-muted">
            Move <strong className="text-ink">{trashTarget?.name}</strong> to Google Drive Trash?
            You can restore it within 30 days from Drive Trash. (Only the file owner can empty Trash permanently.)
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isTrashing}
              onClick={() => setTrashTarget(null)}
              className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-ink-muted disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isTrashing}
              onClick={() => void handleConfirmTrash()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#c62828] px-4 text-xs font-semibold text-white hover:bg-[#a61f1f] disabled:opacity-60 cursor-pointer"
            >
              {isTrashing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Move to Trash</span>
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
