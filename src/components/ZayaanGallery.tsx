import {
  ArrowDownUp,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Images,
  Loader2,
  LogOut,
  Maximize2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  crawlFolderPhotosRecursively,
  DEFAULT_DRIVE_FOLDER_ID,
  discoverFolderChoices,
  DriveApiError,
  formatFileSize,
  getSharpThumbnailUrl,
  loadSavedZayaanFolder,
  saveZayaanFolder,
  type CrawlProgress,
  type DriveFileItem,
  type FolderChoice,
} from '../services/driveService';
import {
  clearAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
  type GoogleAccountProfile,
} from '../services/googleAuth';
import {
  buildTimelinePhotos,
  formatRelativeAge,
  groupTimelinePhotos,
  type TimelinePhoto,
} from '../utils/photoTimeline';
import {isNativeAndroidApk} from '../utils/platform';
import {BottomSheet} from './BottomSheet';
import {GoogleSignInButton} from './GoogleSignInButton';
import {OriginalImageModal} from './OriginalImageModal';

interface ZayaanGalleryProps {
  onOpenDrive?: () => void;
}

interface GalleryTileProps {
  photo: TimelinePhoto;
  onClick: () => void;
}

function GalleryTile({photo, onClick}: GalleryTileProps) {
  const [thumbMode, setThumbMode] = useState<'sharp' | 'raw' | 'failed'>('sharp');
  const sharpUrl = getSharpThumbnailUrl(photo.file.thumbnailLink, 480);
  const rawUrl = photo.file.thumbnailLink;
  const activeSrc =
    thumbMode === 'sharp' ? sharpUrl || rawUrl : thumbMode === 'raw' ? rawUrl : undefined;
  const sizeStr = formatFileSize(photo.file.size);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${photo.file.name}, ${photo.capturedAt.toLocaleDateString()}`}
      className="group flex w-full flex-col overflow-hidden rounded-xl border border-line bg-surface p-1 text-left transition-all duration-150 hover:border-accent/50 hover:shadow-xs active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-[8px] border border-line-subtle bg-[#eef2f1]">
        {activeSrc ? (
          <img
            src={activeSrc}
            alt={photo.file.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => {
              if (thumbMode === 'sharp' && rawUrl && rawUrl !== sharpUrl) {
                setThumbMode('raw');
              } else {
                setThumbMode('failed');
              }
            }}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-ink-soft">
            <ImageIcon className="h-5 w-5" strokeWidth={1.7} />
            <span className="line-clamp-1 text-[10px]">{photo.file.name}</span>
          </div>
        )}

        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-md border border-white/25 bg-black/45 text-white/90 backdrop-blur-[2px] opacity-80 transition-opacity group-hover:opacity-100"
        >
          <Maximize2 className="h-2.5 w-2.5" strokeWidth={2.2} />
        </span>
      </div>

      <div className="flex items-center justify-between gap-1 px-1 pt-1 pb-0.5 text-[10px] leading-none text-ink-soft">
        <span className="inline-flex min-w-0 items-center gap-1 truncate">
          <Folder className="h-2.5 w-2.5 shrink-0 text-[#b46a14]" strokeWidth={2} />
          <span className="truncate font-medium text-ink-muted">{photo.folderName}</span>
        </span>
        {sizeStr && (
          <span className="hidden sm:inline shrink-0 tabular-nums text-[9.5px] text-ink-soft">
            {sizeStr}
          </span>
        )}
      </div>
    </button>
  );
}

// Keep crawled gallery data in memory during app session so navigating tabs feels instant.
let sessionGalleryCache: {
  folderId: string;
  folderName: string;
  photos: DriveFileItem[];
  foldersScanned: number;
} | null = null;

export function ZayaanGallery({onOpenDrive}: ZayaanGalleryProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<GoogleAccountProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [selectedFolder, setSelectedFolder] = useState<{id: string; name: string} | null>(() =>
    loadSavedZayaanFolder(),
  );
  const [folderChoices, setFolderChoices] = useState<FolderChoice[]>([]);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [needsManualFolderPick, setNeedsManualFolderPick] = useState(false);

  const [rawPhotos, setRawPhotos] = useState<DriveFileItem[]>(
    () => sessionGalleryCache?.photos ?? [],
  );
  const [foldersScanned, setFoldersScanned] = useState<number>(
    () => sessionGalleryCache?.foldersScanned ?? 0,
  );
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [activeMonthKey, setActiveMonthKey] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const timelineContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  const runCrawl = useCallback(
    async (
      activeToken: string,
      folder: {id: string; name: string},
      forceRefresh = false,
    ) => {
      if (
        !forceRefresh &&
        sessionGalleryCache &&
        sessionGalleryCache.folderId === folder.id &&
        sessionGalleryCache.photos.length > 0
      ) {
        setRawPhotos(sessionGalleryCache.photos);
        setFoldersScanned(sessionGalleryCache.foldersScanned);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsScanning(true);
      setLoadError(null);
      setProgress({
        foldersScanned: 0,
        photosFound: 0,
        currentFolder: folder.name,
      });

      try {
        const result = await crawlFolderPhotosRecursively(
          activeToken,
          folder.id,
          folder.name,
          {
            signal: controller.signal,
            onProgress: (info) => setProgress(info),
          },
        );
        if (controller.signal.aborted) return;

        sessionGalleryCache = {
          folderId: folder.id,
          folderName: folder.name,
          photos: result.photos,
          foldersScanned: result.foldersScanned,
        };
        setRawPhotos(result.photos);
        setFoldersScanned(result.foldersScanned);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DriveApiError && err.status === 401) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your Google Drive session expired. Please sign in again.');
        } else if (err instanceof DriveApiError && err.status === 403) {
          setLoadError(
            'Access denied. Check that Google Drive permission was granted and this account can view Habibullah Zayaan’s folder.',
          );
        } else {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to scan photos from Google Drive.',
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsScanning(false);
          setProgress(null);
        }
      }
    },
    [],
  );

  // Discover Zayaan's folder automatically once signed in, or load folder choices in the background.
  useEffect(() => {
    if (!token || needsAuth) return;
    let active = true;
    const controller = new AbortController();

    async function bootstrap() {
      try {
        const saved = loadSavedZayaanFolder();
        if (saved) {
          if (!active) return;
          setSelectedFolder(saved);
          setNeedsManualFolderPick(false);
          void runCrawl(token!, saved, false);
          // Populate folder choices silently for the Change Folder button.
          discoverFolderChoices(token!, DEFAULT_DRIVE_FOLDER_ID, controller.signal)
            .then((res) => {
              if (active) setFolderChoices(res.folders);
            })
            .catch(() => {});
          return;
        }

        setIsScanning(true);
        setProgress({
          foldersScanned: 0,
          photosFound: 0,
          currentFolder: 'Finding Habibullah Zayaan’s folder…',
        });

        const discovery = await discoverFolderChoices(
          token!,
          DEFAULT_DRIVE_FOLDER_ID,
          controller.signal,
        );
        if (!active) return;

        setFolderChoices(discovery.folders);

        if (discovery.bestMatch) {
          const picked = {id: discovery.bestMatch.id, name: discovery.bestMatch.name};
          saveZayaanFolder(picked);
          setSelectedFolder(picked);
          setNeedsManualFolderPick(false);
          await runCrawl(token!, picked, false);
        } else if (discovery.folders.length === 1) {
          const only = {id: discovery.folders[0].id, name: discovery.folders[0].name};
          saveZayaanFolder(only);
          setSelectedFolder(only);
          setNeedsManualFolderPick(false);
          await runCrawl(token!, only, false);
        } else {
          // Let user confirm which folder belongs to Habibullah Zayaan with 1 tap.
          setIsScanning(false);
          setProgress(null);
          setNeedsManualFolderPick(true);
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setIsScanning(false);
        setProgress(null);
        if (err instanceof DriveApiError && err.status === 401) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your Google Drive session expired. Please sign in again.');
        } else {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to locate Zayaan’s Drive folder.',
          );
        }
      }
    }

    void bootstrap();
    return () => {
      active = false;
      controller.abort();
      abortRef.current?.abort();
    };
  }, [token, needsAuth, runCrawl]);

  const handleChooseFolder = async (choice: FolderChoice) => {
    const picked = {id: choice.id, name: choice.name};
    saveZayaanFolder(picked);
    setSelectedFolder(picked);
    setNeedsManualFolderPick(false);
    setShowFolderPicker(false);
    setFolderFilter('all');
    setActiveMonthKey(null);
    sessionGalleryCache = null;
    if (token) {
      await runCrawl(token, picked, true);
    }
  };

  const handleOpenFolderPicker = async () => {
    setShowFolderPicker(true);
    if (token && folderChoices.length === 0) {
      try {
        const discovery = await discoverFolderChoices(token, DEFAULT_DRIVE_FOLDER_ID);
        setFolderChoices(discovery.folders);
      } catch {
        // Keep current list if offline.
      }
    }
  };

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setLoadError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      setNeedsAuth(false);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code: unknown}).code)
          : '';
      const message = err instanceof Error ? err.message : '';
      if (isNativeAndroidApk() && code === 'DEVELOPER_ERROR') {
        setAuthNotice(
          'Add the Android app (com.zayaanapps.familydashboard) and your APK SHA-1 fingerprint in Firebase Console → family-dashboard-a11bb → Project settings.',
        );
      } else if (code === 'SIGN_IN_CANCELLED') {
        setAuthNotice('Sign-in was cancelled.');
      } else {
        setAuthNotice(message || 'Sign-in was cancelled or blocked. Please try again.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    abortRef.current?.abort();
    sessionGalleryCache = null;
    await googleSignOut();
    setUser(null);
    setToken(null);
    setRawPhotos([]);
    setNeedsAuth(true);
  };

  const timelinePhotos = useMemo(() => buildTimelinePhotos(rawPhotos), [rawPhotos]);

  const subfolderNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of timelinePhotos) {
      counts.set(p.folderName, (counts.get(p.folderName) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [timelinePhotos]);

  const filteredPhotos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return timelinePhotos.filter((p) => {
      if (folderFilter !== 'all' && p.folderName !== folderFilter) return false;
      if (q) {
        const hay = `${p.file.name} ${p.file.folderPath || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [timelinePhotos, folderFilter, search]);

  const now = useMemo(() => new Date(), []);

  const {groups, months, orderedPhotos} = useMemo(
    () => groupTimelinePhotos(filteredPhotos, sortOrder, now),
    [filteredPhotos, sortOrder, now],
  );

  const spanText = useMemo(() => {
    if (orderedPhotos.length === 0) return '';
    const newest = orderedPhotos[0].capturedAt;
    const oldest = orderedPhotos[orderedPhotos.length - 1].capturedAt;
    const first = sortOrder === 'newest' ? oldest : newest;
    const last = sortOrder === 'newest' ? newest : oldest;
    const fmt = (d: Date) =>
      d.toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
    return first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()
      ? fmt(last)
      : `${fmt(first)} – ${fmt(last)}`;
  }, [orderedPhotos, sortOrder]);

  const handleJumpMonth = (monthKey: string | null) => {
    setActiveMonthKey(monthKey);
    if (!monthKey) {
      timelineContainerRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
      return;
    }
    const target = timelineContainerRef.current?.querySelector(
      `[data-month-anchor="${monthKey}"]`,
    );
    if (target && 'scrollIntoView' in target) {
      target.scrollIntoView({behavior: 'smooth', block: 'start'});
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-8 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
        <p className="mt-2.5 text-xs text-ink-muted">Checking Google Drive connection…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <section className="overflow-hidden rounded-3xl border border-line bg-surface">
        <div className="bg-gradient-to-br from-[#f6efe5] via-surface to-[#e9f2f0] px-5 py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#6f4e22] text-white shadow-sm">
            <Images className="h-7 w-7" strokeWidth={1.8} />
          </div>
          <h2 className="mt-4 text-lg font-semibold tracking-tight text-ink">
            Habibullah Zayaan Gallery
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
            Sign in with Google to gather all of Zayaan’s photos across every subfolder into one
            timeline with capture dates, how long ago each photo was taken, and full original
            quality viewing.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-[11px] font-medium text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#6f4e22]" />
              Date timeline
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Folder className="h-3.5 w-3.5 text-[#b46a14]" />
              All subfolders merged
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5 text-accent" />
              Original quality
            </span>
          </div>

          <div className="mt-5 flex justify-center">
            <GoogleSignInButton
              onClick={() => void handleLogin()}
              disabled={isLoggingIn}
              label={isLoggingIn ? 'Connecting…' : 'Sign in with Google'}
            />
          </div>

          {authNotice && (
            <p className="mx-auto mt-3 max-w-sm text-xs text-[#9b3d2b]" role="alert">
              {authNotice}
            </p>
          )}
        </div>
      </section>
    );
  }

  if (needsManualFolderPick) {
    return (
      <section className="rounded-2xl border border-line bg-surface p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Select Habibullah Zayaan’s Folder
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Choose the folder in Family Drive that holds Zayaan’s photos. All nested subfolders
              inside it will be merged into one timeline automatically.
            </p>
          </div>
          {onOpenDrive && (
            <button
              type="button"
              onClick={onOpenDrive}
              className="shrink-0 rounded-xl border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              Browse Drive
            </button>
          )}
        </div>

        <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle bg-canvas/40">
          {folderChoices.map((choice) => (
            <li key={choice.id}>
              <button
                type="button"
                onClick={() => void handleChooseFolder(choice)}
                className="flex w-full min-h-[52px] items-center gap-3 px-3.5 py-2.5 text-left hover:bg-surface-muted/70 cursor-pointer"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fdf3e3] text-[#b46a14]">
                  <Folder className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{choice.name}</p>
                  {choice.path !== choice.name && (
                    <p className="truncate text-[11px] text-ink-soft">{choice.path}</p>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const activeLightboxPhoto =
    lightboxIndex !== null && orderedPhotos[lightboxIndex]
      ? orderedPhotos[lightboxIndex]
      : null;

  const seenMonthAnchors = new Set<string>();

  return (
    <div ref={timelineContainerRef} className="space-y-3">
      {/* Gallery Header Card */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-start justify-between gap-2.5 px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f1e8dc] font-display text-xs font-bold text-[#6f4e22]"
              aria-hidden="true"
            >
              HZ
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink">
                Habibullah Zayaan Gallery
              </h2>
              <p className="truncate text-[11px] text-ink-soft tabular-nums">
                {rawPhotos.length} photo{rawPhotos.length === 1 ? '' : 's'}
                {foldersScanned > 0 && ` · ${foldersScanned} folder${foldersScanned === 1 ? '' : 's'}`}
                {spanText && ` · ${spanText}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            {onOpenDrive && (
              <button
                type="button"
                onClick={onOpenDrive}
                title="Browse all Family Drive files"
                aria-label="Open Family Drive files"
                className="inline-flex h-9 items-center gap-1 rounded-xl px-2 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <HardDrive className="h-4 w-4 text-accent" />
                <span className="hidden sm:inline">Files</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleOpenFolderPicker()}
              title="Change source folder"
              aria-label="Change source folder"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <Folder className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                token &&
                selectedFolder &&
                void runCrawl(token, selectedFolder, true)
              }
              disabled={isScanning || !selectedFolder}
              title="Rescan all folders"
              aria-label="Refresh gallery"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out of Google Drive"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Source folder & account strip */}
        <div className="flex items-center justify-between gap-2 border-t border-line-subtle bg-canvas/50 px-3.5 py-2 text-[11px] text-ink-muted">
          <button
            type="button"
            onClick={() => void handleOpenFolderPicker()}
            className="inline-flex min-w-0 items-center gap-1.5 hover:text-accent cursor-pointer"
          >
            <Folder className="h-3.5 w-3.5 shrink-0 text-[#b46a14]" />
            <span className="truncate font-medium">
              Source: {selectedFolder?.name ?? 'Habibullah Zayaan'} (all subfolders)
            </span>
          </button>
          {selectedFolder && (
            <a
              href={`https://drive.google.com/drive/folders/${selectedFolder.id}`}
              target="_blank"
              rel="noopener noreferrer"
              title={user?.email ? `Open in Drive (${user.email})` : 'Open in Google Drive'}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-accent hover:underline"
            >
              <span className="hidden sm:inline">Drive</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </section>

      {/* Search + Order + Subfolder Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-[180px] flex-1 items-center gap-2 rounded-2xl border border-line bg-surface px-3">
          <Search className="h-4 w-4 shrink-0 text-ink-soft" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search photos or folder…"
            aria-label="Search Zayaan photos"
            className="min-h-[42px] flex-1 bg-transparent text-sm text-ink placeholder:text-ink-soft focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
          className="inline-flex h-[44px] shrink-0 items-center gap-1.5 rounded-2xl border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
        >
          <ArrowDownUp className="h-3.5 w-3.5 text-ink-muted" />
          <span>{sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}</span>
        </button>

        {subfolderNames.length > 1 && (
          <select
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            aria-label="Filter by subfolder"
            className="h-[44px] max-w-[170px] rounded-2xl border border-line bg-surface px-3 text-xs font-medium text-ink focus:border-accent focus:outline-none"
          >
            <option value="all">All folders ({timelinePhotos.length})</option>
            {subfolderNames.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Google Photos-style Month Jump Timeline Strip */}
      {months.length > 1 && (
        <div
          aria-label="Jump to month"
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          <button
            type="button"
            onClick={() => handleJumpMonth(null)}
            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeMonthKey === null
                ? 'border-accent bg-accent text-white'
                : 'border-line bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Timeline</span>
          </button>
          {months.map((m) => {
            const isActive = activeMonthKey === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => handleJumpMonth(m.key)}
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  isActive
                    ? 'border-accent bg-accent text-white'
                    : 'border-line bg-surface text-ink-muted hover:border-accent/40 hover:text-ink'
                }`}
              >
                <span>{m.label}</span>
                <span className={isActive ? 'text-white/80' : 'text-ink-soft'}>{m.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Live Recursive Scan Progress Banner */}
      {isScanning && progress && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-xs text-ink-muted">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
          <span className="min-w-0 flex-1 truncate tabular-nums">
            Scanning folders ({progress.foldersScanned} checked · {progress.photosFound} photos
            found) — {progress.currentFolder}
          </span>
        </div>
      )}

      {/* Error / Empty / Photo Timeline */}
      {loadError ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-7 text-center">
          <p className="mx-auto max-w-sm text-xs text-[#9b3d2b]">{loadError}</p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                token && selectedFolder && void runCrawl(token, selectedFolder, true)
              }
              className="min-h-[40px] rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void handleOpenFolderPicker()}
              className="min-h-[40px] rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              Change folder
            </button>
          </div>
        </section>
      ) : isScanning && rawPhotos.length === 0 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({length: 12}, (_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-xl border border-line bg-surface p-1 animate-pulse"
            >
              <div className="aspect-square rounded-[8px] bg-surface-muted" />
              <div className="mx-1 mt-1.5 mb-0.5 h-2.5 w-2/3 rounded bg-surface-muted" />
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-10 text-center">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-canvas text-ink-soft">
            <FolderOpen className="h-6 w-6" strokeWidth={1.7} />
          </span>
          <p className="mt-3 text-xs text-ink-muted">
            {rawPhotos.length === 0
              ? `No photos found inside "${selectedFolder?.name ?? 'this folder'}" or its subfolders.`
              : 'No photos match your search or folder filter.'}
          </p>
          {rawPhotos.length === 0 && (
            <button
              type="button"
              onClick={() => void handleOpenFolderPicker()}
              className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              <Folder className="h-4 w-4" />
              <span>Pick a different folder</span>
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => {
            const isFirstOfMonth = !seenMonthAnchors.has(group.monthKey);
            if (isFirstOfMonth) {
              seenMonthAnchors.add(group.monthKey);
            }

            return (
              <section
                key={group.dayKey}
                data-month-anchor={isFirstOfMonth ? group.monthKey : undefined}
                className="scroll-mt-[68px] space-y-2"
              >
                {/* Compact, iconed, bordered timeline day header */}
                <div className="flex items-center justify-between gap-2 border-b border-line-subtle pb-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent shadow-2xs"
                    >
                      <Calendar className="h-3.5 w-3.5" strokeWidth={2} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] font-semibold tracking-tight text-ink">
                        {group.dateLabel}
                      </h3>
                      <p className="flex items-center gap-1 truncate text-[11px] font-medium text-accent tabular-nums">
                        <Clock className="h-3 w-3 shrink-0" strokeWidth={2} />
                        <span>{group.relativeLabel}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-ink-soft tabular-nums">
                    {group.folderSummary && (
                      <span className="hidden sm:inline-flex max-w-[160px] items-center gap-1 truncate">
                        <Folder className="h-3 w-3 shrink-0 text-[#b46a14]" strokeWidth={1.9} />
                        <span className="truncate">{group.folderSummary}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-medium text-ink-muted">
                      <Images className="h-3 w-3 shrink-0 text-ink-soft" strokeWidth={1.9} />
                      <span>{group.photos.length}</span>
                    </span>
                  </div>
                </div>

                {/* Compact bordered iconed photo grid */}
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                  {group.photos.map((photo) => {
                    const globalIdx = orderedPhotos.findIndex(
                      (item) => item.file.id === photo.file.id,
                    );
                    return (
                      <GalleryTile
                        key={photo.file.id}
                        photo={photo}
                        onClick={() => setLightboxIndex(globalIdx >= 0 ? globalIdx : 0)}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Folder Picker Sheet */}
      <BottomSheet
        open={showFolderPicker}
        title="Choose Zayaan’s Drive Folder"
        subtitle="All nested subfolders inside the selected folder will be combined"
        onClose={() => setShowFolderPicker(false)}
      >
        {folderChoices.length === 0 ? (
          <div className="py-6 text-center">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-accent" />
            <p className="mt-2 text-xs text-ink-muted">Loading Drive folders…</p>
          </div>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {folderChoices.map((choice) => {
              const isCurrent = selectedFolder?.id === choice.id;
              return (
                <li key={choice.id}>
                  <button
                    type="button"
                    onClick={() => void handleChooseFolder(choice)}
                    className="flex w-full min-h-[50px] items-center gap-3 py-2.5 text-left cursor-pointer"
                  >
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fdf3e3] text-[#b46a14]">
                      <Folder className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{choice.name}</p>
                      {choice.path !== choice.name && (
                        <p className="truncate text-[11px] text-ink-soft">{choice.path}</p>
                      )}
                    </div>
                    {isCurrent && <Check className="h-4 w-4 shrink-0 text-accent" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </BottomSheet>

      {/* Original Quality Lightbox */}
      {token && activeLightboxPhoto && lightboxIndex !== null && (
        <OriginalImageModal
          token={token}
          file={activeLightboxPhoto.file}
          subtitle={`${formatRelativeAge(activeLightboxPhoto.capturedAt, now)} · ${activeLightboxPhoto.capturedAt.toLocaleDateString(
            undefined,
            {day: 'numeric', month: 'short', year: 'numeric'},
          )}`}
          index={lightboxIndex}
          total={orderedPhotos.length}
          onPrev={
            orderedPhotos.length > 1
              ? () =>
                  setLightboxIndex(
                    (lightboxIndex - 1 + orderedPhotos.length) % orderedPhotos.length,
                  )
              : undefined
          }
          onNext={
            orderedPhotos.length > 1
              ? () => setLightboxIndex((lightboxIndex + 1) % orderedPhotos.length)
              : undefined
          }
          onClose={() => setLightboxIndex(null)}
          onSessionExpired={() => {
            setLightboxIndex(null);
            clearAccessToken();
            setToken(null);
            setNeedsAuth(true);
            setAuthNotice('Session expired. Please sign in again to view original photos.');
          }}
        />
      )}
    </div>
  );
}
