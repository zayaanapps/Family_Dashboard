import {
  ArrowLeft,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Images,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  APPS_SCRIPT_TOKEN,
  crawlFolderPhotosRecursively,
  DriveApiError,
  fetchAppsScriptThumbnailUrl,
  getCachedAppsScriptThumbnailUrl,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  isAppsScriptToken,
  restoreVaultFileViaAppsScript,
  trashVaultFileViaAppsScript,
  type CrawlProgress,
  type DriveFileItem,
} from '../services/driveService';
import {
  clearAccessToken,
  googleSignIn,
  initGoogleAuth,
} from '../services/googleAuth';
import {getAppsScriptDriveUrl} from '../utils/appsScriptConfig';
import {
  loadCachedGalleryMeta,
  saveCachedGalleryMeta,
} from '../utils/imageCache';
import {
  buildTimelinePhotos,
  formatRelativeAge,
  groupTimelinePhotos,
  type DateSource,
  type TimelinePhoto,
} from '../utils/photoTimeline';
import {isNativeAndroidApk} from '../utils/platform';
import {BottomSheet} from './BottomSheet';
import {GoogleSignInButton} from './GoogleSignInButton';
import {OriginalImageModal} from './OriginalImageModal';

interface PhotosVaultViewProps {
  userEmail?: string | null;
  onBack: () => void;
}

const DEFAULT_PHOTOS_VAULT_FOLDER = {
  id: '1b0YVcE5bQavEC6AoaEx0YX4ic6q9NirT',
  name: 'Photos_Vault',
};
const PHOTOS_PER_PAGE = 50;
const PRIORITY_THUMB_COUNT = 12;
const BACKGROUND_SYNC_STALE_MS = 60 * 1000;
const BATCH_FLUSH_INTERVAL_MS = 1200;
const RESTORE_WINDOW_MS = 10 * 60 * 1000;
const RECENTLY_TRASHED_STORAGE_KEY = 'photos_vault_recently_trashed_v1';

interface RecentlyTrashedEntry {
  file: DriveFileItem;
  trashedAt: number;
}

function loadRecentlyTrashed(): RecentlyTrashedEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENTLY_TRASHED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - RESTORE_WINDOW_MS;
    return parsed.filter(
      (item): item is RecentlyTrashedEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RecentlyTrashedEntry).trashedAt === 'number' &&
        (item as RecentlyTrashedEntry).trashedAt > cutoff &&
        Boolean((item as RecentlyTrashedEntry).file?.id),
    );
  } catch {
    return [];
  }
}

function saveRecentlyTrashed(entries: RecentlyTrashedEntry[]): void {
  try {
    const cutoff = Date.now() - RESTORE_WINDOW_MS;
    const active = entries.filter((item) => item.trashedAt > cutoff);
    if (active.length === 0) {
      window.localStorage.removeItem(RECENTLY_TRASHED_STORAGE_KEY);
    } else {
      window.localStorage.setItem(RECENTLY_TRASHED_STORAGE_KEY, JSON.stringify(active));
    }
  } catch {
    // Ignore storage errors.
  }
}

function formatRemainingRestoreTime(trashedAt: number, nowMs: number): string {
  const remainingMs = Math.max(0, trashedAt + RESTORE_WINDOW_MS - nowMs);
  const totalSeconds = Math.ceil(remainingMs / 1000);
  if (totalSeconds >= 60) {
    return `${Math.ceil(totalSeconds / 60)}m left`;
  }
  return `${totalSeconds}s left`;
}

let sessionVaultCache: {
  folderId: string;
  folderName: string;
  photos: DriveFileItem[];
  savedAt: number;
} | null = null;

type GridDensity = 'cozy' | 'balanced' | 'compact';

function getGridThumbSize(density: GridDensity): number {
  return density === 'cozy' ? 200 : 160;
}

const DATE_SOURCE_LABELS: Record<DateSource, string> = {
  exif: 'Camera date',
  filename: 'File date',
  folder: 'Album date',
  drive: 'Added date',
};

const DATE_SOURCE_STYLES: Record<DateSource, string> = {
  exif: 'border-accent/25 bg-accent-soft text-accent',
  filename: 'border-[#c5d4e6] bg-[#edf3fa] text-[#2f5282]',
  folder: 'border-[#e8d1a8] bg-[#fdf4e3] text-[#8a5724]',
  drive: 'border-line bg-surface-muted text-ink-soft',
};

interface VaultTileProps {
  photo: TimelinePhoto;
  density: GridDensity;
  priority?: boolean;
  onClick: () => void;
  onDelete?: () => void;
}

function VaultTile({photo, density, priority = false, onClick, onDelete}: VaultTileProps) {
  const tileRef = useRef<HTMLButtonElement | null>(null);
  const [thumbMode, setThumbMode] = useState<'low' | 'raw' | 'failed'>('low');
  const [isLoaded, setIsLoaded] = useState(false);
  const targetThumbSize = getGridThumbSize(density);
  const isScriptThumb = isAppsScriptThumbLink(photo.file.thumbnailLink);
  const [shouldLoad, setShouldLoad] = useState(() =>
    priority ||
    Boolean(
      isScriptThumb && getCachedAppsScriptThumbnailUrl(photo.file.thumbnailLink, targetThumbSize),
    ),
  );
  const [scriptThumbUrl, setScriptThumbUrl] = useState<string | null>(() =>
    isScriptThumb
      ? getCachedAppsScriptThumbnailUrl(photo.file.thumbnailLink, targetThumbSize)
      : null,
  );
  const lowUrl = getSharpThumbnailUrl(photo.file.thumbnailLink, targetThumbSize);
  const rawUrl = isScriptThumb ? undefined : photo.file.thumbnailLink;
  const activeSrc = !shouldLoad
    ? undefined
    : isScriptThumb
      ? scriptThumbUrl || undefined
      : thumbMode === 'low'
        ? lowUrl || rawUrl
        : thumbMode === 'raw'
          ? rawUrl
          : undefined;

  useEffect(() => {
    if (priority) {
      setShouldLoad(true);
      return;
    }
    if (shouldLoad) return;
    const node = tileRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      {rootMargin: '240px 0px'},
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [priority, shouldLoad]);

  useEffect(() => {
    let active = true;
    if (!isScriptThumb || !photo.file.thumbnailLink) {
      setScriptThumbUrl(null);
      return;
    }
    const cached = getCachedAppsScriptThumbnailUrl(photo.file.thumbnailLink, targetThumbSize);
    if (cached) {
      setScriptThumbUrl(cached);
      return;
    }
    if (!shouldLoad) return;
    void fetchAppsScriptThumbnailUrl(photo.file.thumbnailLink, targetThumbSize).then((url) => {
      if (active) {
        setScriptThumbUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [isScriptThumb, photo.file.thumbnailLink, targetThumbSize, shouldLoad]);

  const isCompact = density === 'compact';

  return (
    <div className="relative">
      <button
        ref={tileRef}
        type="button"
        onClick={onClick}
        aria-label={`Photo from ${photo.capturedAt.toLocaleDateString()}`}
        className={`group flex w-full flex-col overflow-hidden text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
          isCompact
            ? 'rounded-lg border border-line/80 bg-surface active:scale-[0.97]'
            : 'rounded-2xl border border-line bg-surface p-1 shadow-[0_2px_8px_-4px_rgba(18,24,24,0.18)] hover:border-accent/45 hover:shadow-sm active:scale-[0.985]'
        }`}
      >
        <div
          className={`relative aspect-square w-full overflow-hidden bg-[#eef2f1] ${
            isCompact ? '' : 'rounded-xl border border-line-subtle'
          }`}
        >
          {activeSrc ? (
            <img
              src={activeSrc}
              alt={photo.file.name}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={priority ? 'high' : 'low'}
              referrerPolicy="no-referrer"
              onLoad={() => setIsLoaded(true)}
              onError={() => {
                if (thumbMode === 'low' && rawUrl && rawUrl !== lowUrl) {
                  setThumbMode('raw');
                } else {
                  setThumbMode('failed');
                }
              }}
              className={`h-full w-full object-cover object-center transition-all duration-200 group-hover:scale-[1.04] ${
                isLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center p-2 text-ink-soft">
              <ImageIcon className="h-5 w-5" strokeWidth={1.7} />
            </div>
          )}
        </div>
      </button>
      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label={`Move ${photo.file.name} to Trash`}
          title="Move to Trash"
          className={`absolute z-10 inline-flex items-center justify-center rounded-full border border-white/25 bg-black/60 text-white shadow-sm backdrop-blur-[2px] transition-colors hover:bg-[#c62828] active:scale-95 cursor-pointer ${
            isCompact ? 'top-1 right-1 h-6 w-6' : 'top-2 right-2 h-7 w-7'
          }`}
        >
          <Trash2 className={isCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'} strokeWidth={2.2} />
        </button>
      )}
    </div>
  );
}

function formatVaultError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (msg.includes('outside the shared folder')) {
    return 'Push and sync your latest updates to GitHub so Google Apps Script can load Photos_Vault.';
  }
  return msg || 'Unable to load photos right now.';
}

export function PhotosVaultView({userEmail, onBack}: PhotosVaultViewProps) {
  const [token, setToken] = useState<string | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string>(userEmail || '');
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [rawPhotos, setRawPhotos] = useState<DriveFileItem[]>(() =>
    sessionVaultCache && sessionVaultCache.folderId === DEFAULT_PHOTOS_VAULT_FOLDER.id
      ? sessionVaultCache.photos
      : [],
  );
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);

  const [density, setDensity] = useState<GridDensity>('balanced');
  const [activeMonthKey, setActiveMonthKey] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [recentlyTrashed, setRecentlyTrashed] = useState<RecentlyTrashedEntry[]>(() =>
    loadRecentlyTrashed(),
  );
  const [showRestoreSheet, setShowRestoreSheet] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());

  const abortRef = useRef<AbortController | null>(null);
  const galleryTopRef = useRef<HTMLDivElement | null>(null);
  const rawPhotosRef = useRef<DriveFileItem[]>(rawPhotos);
  const isCrawlingRef = useRef(false);
  const refreshTimerRef = useRef<number | null>(null);
  const batchTimerRef = useRef<number | null>(null);

  rawPhotosRef.current = rawPhotos;

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
      if (batchTimerRef.current !== null) window.clearTimeout(batchTimerRef.current);
    };
  }, []);

  // Keep the 10-minute restore window updated and prune expired entries automatically.
  useEffect(() => {
    if (recentlyTrashed.length === 0) return;
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      setClockTick(nowMs);
      setRecentlyTrashed((prev) => {
        const cutoff = nowMs - RESTORE_WINDOW_MS;
        const active = prev.filter((item) => item.trashedAt > cutoff);
        if (active.length !== prev.length) {
          saveRecentlyTrashed(active);
          if (active.length === 0) setShowRestoreSheet(false);
          return active;
        }
        return prev;
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [recentlyTrashed.length]);

  const effectiveEmail = (userEmail || signedInEmail || '').trim();
  const canTrash = Boolean(effectiveEmail);

  useEffect(() => {
    if (userEmail) {
      setSignedInEmail(userEmail);
    }
  }, [userEmail]);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Same Google Sign-In gate as Zayaan Gallery (no separate Drive login popup)
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, accessToken) => {
        if (signedInUser?.email) {
          setSignedInEmail(signedInUser.email);
        }
        if (getAppsScriptDriveUrl()) {
          setToken(APPS_SCRIPT_TOKEN);
          setNeedsAuth(false);
        } else if (accessToken) {
          setToken(accessToken);
          setNeedsAuth(false);
        } else {
          setToken(null);
          setNeedsAuth(true);
        }
        setIsCheckingAuth(false);
      },
      () => {
        abortRef.current?.abort();
        sessionVaultCache = null;
        setRawPhotos([]);
        setLightboxIndex(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  const showTransientRefreshNotice = useCallback((message: string) => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    setRefreshNotice(message);
    refreshTimerRef.current = window.setTimeout(() => {
      setRefreshNotice(null);
      refreshTimerRef.current = null;
    }, 3500);
  }, []);

  const runCrawl = useCallback(
    async (activeToken: string, forceRefresh = false, background = false) => {
      const folder = DEFAULT_PHOTOS_VAULT_FOLDER;

      if (
        !forceRefresh &&
        !background &&
        sessionVaultCache &&
        sessionVaultCache.folderId === folder.id &&
        sessionVaultCache.photos.length > 0
      ) {
        setRawPhotos(sessionVaultCache.photos);
        if (Date.now() - sessionVaultCache.savedAt > BACKGROUND_SYNC_STALE_MS) {
          void runCrawl(activeToken, false, true);
        }
        return;
      }

      if (!forceRefresh && !background) {
        const persisted = await loadCachedGalleryMeta(folder.id);
        if (persisted && persisted.photos.length > 0) {
          const savedAt = persisted.savedAt || 0;
          sessionVaultCache = {
            folderId: persisted.folderId,
            folderName: persisted.folderName || folder.name,
            photos: persisted.photos,
            savedAt,
          };
          setRawPhotos(persisted.photos);
          if (Date.now() - savedAt > BACKGROUND_SYNC_STALE_MS) {
            void runCrawl(activeToken, false, true);
          }
          return;
        }
      }

      // Preserve existing loaded/cached photos and scan strictly for new photos when available.
      let existingPhotos: DriveFileItem[] = [];
      if (rawPhotosRef.current.length > 0) {
        existingPhotos = rawPhotosRef.current;
      } else if (
        sessionVaultCache &&
        sessionVaultCache.folderId === folder.id &&
        sessionVaultCache.photos.length > 0
      ) {
        existingPhotos = sessionVaultCache.photos;
      } else {
        const persisted = await loadCachedGalleryMeta(folder.id);
        if (persisted && persisted.photos.length > 0) {
          existingPhotos = persisted.photos;
          setRawPhotos(existingPhotos);
        }
      }

      const isIncrementalCheck = existingPhotos.length > 0;
      const existingIds = isIncrementalCheck
        ? new Set(existingPhotos.map((p) => p.id))
        : undefined;

      abortRef.current?.abort();
      if (batchTimerRef.current !== null) {
        window.clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      isCrawlingRef.current = true;

      let shownFirstBatch = isIncrementalCheck;
      let pendingBatch: DriveFileItem[] | null = null;

      if (!background) {
        setIsScanning(true);
        setLoadError(null);
        setRefreshNotice(null);
        setProgress({
          foldersScanned: 0,
          photosFound: 0,
          currentFolder: '',
        });
      }

      const flushPendingBatch = () => {
        batchTimerRef.current = null;
        if (controller.signal.aborted || !pendingBatch) return;
        const batch = pendingBatch;
        pendingBatch = null;
        if (isIncrementalCheck) {
          if (batch.length > 0) {
            setRawPhotos([...batch, ...existingPhotos]);
          }
        } else {
          setRawPhotos(batch);
        }
      };

      try {
        const result = await crawlFolderPhotosRecursively(
          activeToken,
          folder.id,
          folder.name,
          {
            existingPhotoIds: existingIds,
            signal: controller.signal,
            onProgress: background ? undefined : (p) => setProgress(p),
            onBatch: background
              ? undefined
              : (partialNewPhotos) => {
                  if (controller.signal.aborted) return;
                  if (isIncrementalCheck) {
                    if (partialNewPhotos.length > 0) {
                      pendingBatch = partialNewPhotos;
                      if (batchTimerRef.current === null) {
                        batchTimerRef.current = window.setTimeout(
                          flushPendingBatch,
                          BATCH_FLUSH_INTERVAL_MS,
                        );
                      }
                    }
                    return;
                  }

                  // Cold load: immediately reveal the very first scanned photos (5–20+)
                  // so the user sees images right away, then smoothly add the rest in background.
                  if (!shownFirstBatch) {
                    shownFirstBatch = true;
                    setRawPhotos(partialNewPhotos);
                    return;
                  }

                  pendingBatch = partialNewPhotos;
                  if (batchTimerRef.current === null) {
                    batchTimerRef.current = window.setTimeout(
                      flushPendingBatch,
                      BATCH_FLUSH_INTERVAL_MS,
                    );
                  }
                },
          },
        );
        if (controller.signal.aborted) return;
        if (batchTimerRef.current !== null) {
          window.clearTimeout(batchTimerRef.current);
          batchTimerRef.current = null;
        }
        pendingBatch = null;

        const nowTs = Date.now();
        if (isIncrementalCheck) {
          const newPhotos = result.photos.filter((p) => !existingIds?.has(p.id));
          if (newPhotos.length > 0) {
            const merged = [...newPhotos, ...existingPhotos];
            sessionVaultCache = {
              folderId: folder.id,
              folderName: folder.name,
              photos: merged,
              savedAt: nowTs,
            };
            setRawPhotos(merged);
            void saveCachedGalleryMeta({
              folderId: folder.id,
              folderName: folder.name,
              photos: merged,
              savedAt: nowTs,
            });
            if (!background) {
              showTransientRefreshNotice(
                `Added ${newPhotos.length} new photo${newPhotos.length === 1 ? '' : 's'}.`,
              );
            }
          } else {
            sessionVaultCache = {
              folderId: folder.id,
              folderName: folder.name,
              photos: existingPhotos,
              savedAt: nowTs,
            };
            void saveCachedGalleryMeta({
              folderId: folder.id,
              folderName: folder.name,
              photos: existingPhotos,
              savedAt: nowTs,
            });
            if (!background) {
              showTransientRefreshNotice('No new photos found.');
            }
          }
        } else {
          sessionVaultCache = {
            folderId: folder.id,
            folderName: folder.name,
            photos: result.photos,
            savedAt: nowTs,
          };
          setRawPhotos(result.photos);
          void saveCachedGalleryMeta({
            folderId: folder.id,
            folderName: folder.name,
            photos: result.photos,
            savedAt: nowTs,
          });
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (background) {
          // Keep cached gallery visible silently when background refresh fails offline.
          return;
        }
        if (err instanceof DriveApiError && err.status === 401 && !isAppsScriptToken(activeToken)) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your session expired. Please sign in again.');
        } else if (err instanceof DriveApiError && err.status === 403) {
          setLoadError('Access denied. Please sign in with an authorized account.');
        } else {
          setLoadError(formatVaultError(err));
        }
      } finally {
        if (abortRef.current === controller) {
          isCrawlingRef.current = false;
        }
        if (!controller.signal.aborted && !background) {
          setIsScanning(false);
          setProgress(null);
        }
      }
    },
    [showTransientRefreshNotice],
  );

  useEffect(() => {
    if (!token || needsAuth) return;
    const syncIfStale = () => {
      if (document.visibilityState === 'hidden' || isCrawlingRef.current) return;
      if (
        !sessionVaultCache ||
        sessionVaultCache.folderId !== DEFAULT_PHOTOS_VAULT_FOLDER.id ||
        Date.now() - sessionVaultCache.savedAt > BACKGROUND_SYNC_STALE_MS
      ) {
        void runCrawl(token, false, true);
      }
    };
    window.addEventListener('focus', syncIfStale);
    document.addEventListener('visibilitychange', syncIfStale);
    return () => {
      window.removeEventListener('focus', syncIfStale);
      document.removeEventListener('visibilitychange', syncIfStale);
    };
  }, [token, needsAuth, runCrawl]);

  useEffect(() => {
    if (!token || needsAuth) return;
    void runCrawl(token, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [token, needsAuth, runCrawl]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setLoadError(null);
    try {
      const result = await googleSignIn();
      if (result.user?.email) {
        setSignedInEmail(result.user.email);
      }
      const nextToken = getAppsScriptDriveUrl() ? APPS_SCRIPT_TOKEN : result.accessToken;
      setToken(nextToken);
      setNeedsAuth(!nextToken);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code: unknown}).code)
          : '';
      const message = err instanceof Error ? err.message : '';
      if (isNativeAndroidApk() && code === 'DEVELOPER_ERROR') {
        setAuthNotice(
          'Add the Android app (com.zayaanapps.familydashboard) and your APK SHA-1 fingerprint in Firebase Console → Project settings.',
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

  // Zayaan Gallery exact photo show rules: newest first, grouped by day & month
  const now = useMemo(() => new Date(), []);
  const timelinePhotos = useMemo(() => buildTimelinePhotos(rawPhotos), [rawPhotos]);
  const {months, orderedPhotos: allOrderedPhotos} = useMemo(
    () => groupTimelinePhotos(timelinePhotos, 'newest', now),
    [timelinePhotos, now],
  );

  const filteredOrderedPhotos = useMemo(() => {
    if (!activeMonthKey) return allOrderedPhotos;
    return allOrderedPhotos.filter((p) => p.monthKey === activeMonthKey);
  }, [allOrderedPhotos, activeMonthKey]);

  const totalPages = Math.max(1, Math.ceil(filteredOrderedPhotos.length / PHOTOS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PHOTOS_PER_PAGE;
  const pageEnd = Math.min(pageStart + PHOTOS_PER_PAGE, filteredOrderedPhotos.length);
  const pagePhotos = useMemo(
    () => filteredOrderedPhotos.slice(pageStart, pageEnd),
    [filteredOrderedPhotos, pageStart, pageEnd],
  );

  const {groups: pageGroups} = useMemo(
    () => groupTimelinePhotos(pagePhotos, 'newest', now),
    [pagePhotos, now],
  );

  // Warm upcoming thumbnails gently after first screen paints
  useEffect(() => {
    if (needsAuth || !token || allOrderedPhotos.length === 0) return;
    let cancelled = false;
    const warmSize = getGridThumbSize(density);
    const scriptThumbs = filteredOrderedPhotos
      .slice(pageEnd, pageEnd + 16)
      .map((p) => p.file.thumbnailLink)
      .filter(
        (link): link is string =>
          Boolean(link) &&
          isAppsScriptThumbLink(link) &&
          !getCachedAppsScriptThumbnailUrl(link, warmSize),
      );
    if (scriptThumbs.length === 0) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        for (const link of scriptThumbs) {
          if (cancelled) break;
          await fetchAppsScriptThumbnailUrl(link, warmSize);
        }
      })();
    }, 1200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsAuth, token, allOrderedPhotos, filteredOrderedPhotos, pageEnd, density]);

  const photoIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    filteredOrderedPhotos.forEach((item, idx) => map.set(item.file.id, idx));
    return map;
  }, [filteredOrderedPhotos]);

  const spanText = useMemo(() => {
    if (allOrderedPhotos.length === 0) return '';
    const newest = allOrderedPhotos[0];
    const oldest = allOrderedPhotos[allOrderedPhotos.length - 1];
    const fmt = (item: TimelinePhoto) =>
      item.datePrecision === 'year'
        ? String(item.capturedAt.getFullYear())
        : item.capturedAt.toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
    const newestLabel = fmt(newest);
    const oldestLabel = fmt(oldest);
    return oldestLabel === newestLabel ? newestLabel : `${oldestLabel} – ${newestLabel}`;
  }, [allOrderedPhotos]);

  const handleSelectMonth = (monthKey: string | null) => {
    setActiveMonthKey(monthKey);
    setCurrentPage(1);
    galleryTopRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  const handlePageChange = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setCurrentPage(clamped);
    galleryTopRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  const cycleDensity = () => {
    setDensity((prev) =>
      prev === 'balanced' ? 'cozy' : prev === 'cozy' ? 'compact' : 'balanced',
    );
  };

  const gridClass =
    density === 'cozy'
      ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4'
      : density === 'compact'
        ? 'grid grid-cols-4 gap-1.5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8'
        : 'grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6';

  const persistVaultPhotos = useCallback((updated: DriveFileItem[]) => {
    const nowTs = Date.now();
    sessionVaultCache = {
      folderId: DEFAULT_PHOTOS_VAULT_FOLDER.id,
      folderName: DEFAULT_PHOTOS_VAULT_FOLDER.name,
      photos: updated,
      savedAt: nowTs,
    };
    void saveCachedGalleryMeta({
      folderId: DEFAULT_PHOTOS_VAULT_FOLDER.id,
      folderName: DEFAULT_PHOTOS_VAULT_FOLDER.name,
      photos: updated,
      savedAt: nowTs,
    });
  }, []);

  const handleInstantTrash = useCallback(
    async (file: DriveFileItem, closeLightbox = false) => {
      if (!effectiveEmail) return;
      setLoadError(null);

      // Optimistically remove right away for fast cleanup.
      setRawPhotos((prev) => {
        const updated = prev.filter((p) => p.id !== file.id);
        persistVaultPhotos(updated);
        return updated;
      });
      if (closeLightbox) {
        setLightboxIndex(null);
      }

      const entry: RecentlyTrashedEntry = {file, trashedAt: Date.now()};
      setClockTick(entry.trashedAt);
      setRecentlyTrashed((prev) => {
        const cutoff = Date.now() - RESTORE_WINDOW_MS;
        const next = [entry, ...prev.filter((item) => item.file.id !== file.id && item.trashedAt > cutoff)];
        saveRecentlyTrashed(next);
        return next;
      });

      try {
        await trashVaultFileViaAppsScript(file.id, effectiveEmail);
      } catch (err) {
        // Put photo back if moving to Drive Trash failed.
        setRawPhotos((prev) => {
          if (prev.some((p) => p.id === file.id)) return prev;
          const reverted = [file, ...prev];
          persistVaultPhotos(reverted);
          return reverted;
        });
        setRecentlyTrashed((prev) => {
          const next = prev.filter((item) => item.file.id !== file.id);
          saveRecentlyTrashed(next);
          return next;
        });
        setLoadError(formatVaultError(err));
      }
    },
    [effectiveEmail, persistVaultPhotos],
  );

  const handleRestorePhoto = useCallback(
    async (entry: RecentlyTrashedEntry) => {
      if (!effectiveEmail) return;
      if (Date.now() - entry.trashedAt > RESTORE_WINDOW_MS) {
        setRecentlyTrashed((prev) => {
          const next = prev.filter((item) => item.file.id !== entry.file.id);
          saveRecentlyTrashed(next);
          return next;
        });
        return;
      }

      setRestoringId(entry.file.id);
      setLoadError(null);
      try {
        await restoreVaultFileViaAppsScript(entry.file.id, effectiveEmail);
        setRawPhotos((prev) => {
          if (prev.some((p) => p.id === entry.file.id)) return prev;
          const updated = [entry.file, ...prev];
          persistVaultPhotos(updated);
          return updated;
        });
        setRecentlyTrashed((prev) => {
          const next = prev.filter((item) => item.file.id !== entry.file.id);
          saveRecentlyTrashed(next);
          if (next.length === 0) setShowRestoreSheet(false);
          return next;
        });
        showTransientRefreshNotice(`Restored "${entry.file.name}".`);
      } catch (err) {
        setLoadError(formatVaultError(err));
      } finally {
        setRestoringId(null);
      }
    },
    [effectiveEmail, persistVaultPhotos, showTransientRefreshNotice],
  );

  const renderPagination = (label: string) => (
    <nav
      aria-label={label}
      className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-2.5 py-2 shadow-2xs sm:px-3 sm:py-2.5"
    >
      <button
        type="button"
        onClick={() => handlePageChange(safePage - 1)}
        disabled={safePage <= 1}
        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-line bg-canvas px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed sm:min-h-[40px] sm:px-3"
      >
        <ChevronLeft className="h-4 w-4" />
        <span className="hidden sm:inline">Previous</span>
        <span className="sm:hidden">Prev</span>
      </button>

      <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink tabular-nums">
        <span className="text-ink-muted font-medium">Page</span>
        <select
          aria-label={`${label} selector`}
          value={safePage}
          onChange={(e) => handlePageChange(Number(e.target.value))}
          className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs font-semibold text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer tabular-nums"
        >
          {Array.from({length: totalPages}, (_, i) => i + 1).map((pageNum) => (
            <option key={pageNum} value={pageNum}>
              {pageNum}
            </option>
          ))}
        </select>
        <span className="text-ink-muted font-medium">of {totalPages}</span>
        <span className="ml-1 hidden text-[11px] font-normal text-ink-soft sm:inline">
          ({pageStart + 1}–{pageEnd} of {filteredOrderedPhotos.length})
        </span>
      </div>

      <button
        type="button"
        onClick={() => handlePageChange(safePage + 1)}
        disabled={safePage >= totalPages}
        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-line bg-canvas px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed sm:min-h-[40px] sm:px-3"
      >
        <span>Next</span>
        <ChevronRight className="h-4 w-4" />
      </button>
    </nav>
  );

  if (isCheckingAuth) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-8 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
        <p className="mt-2.5 text-xs text-ink-muted">Loading gallery…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 text-xs font-semibold text-ink-muted hover:border-accent/40 hover:text-accent cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>

        <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-xs">
          <div className="bg-gradient-to-br from-[#fdf5e6] via-surface to-[#e9f5f3] px-5 py-7 text-center">
            <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-2xl border-2 border-[#d4a24c] bg-[#f6f1e4] text-accent shadow-md">
              <Images className="h-10 w-10" strokeWidth={1.9} />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold tracking-tight text-ink">
              Photos Vault
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
              Sign in with Google to view every photo in a date-ordered timeline, sorted newest
              first.
            </p>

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
      </div>
    );
  }

  const activeLightboxPhoto =
    lightboxIndex !== null && filteredOrderedPhotos[lightboxIndex]
      ? filteredOrderedPhotos[lightboxIndex]
      : null;

  return (
    <div ref={galleryTopRef} className="scroll-mt-14 space-y-2.5 sm:space-y-3">
      {/* Header matching Zayaan Gallery */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_3px_12px_-6px_rgba(18,24,24,0.18)]">
        <div className="flex items-center justify-between gap-2.5 bg-gradient-to-r from-[#fff8ec] via-surface to-[#eff8f6] px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#d4a24c] bg-[#f6f1e4] text-accent shadow-xs">
              <Images className="h-5 w-5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-[15px] font-bold tracking-tight text-ink sm:text-base">
                Photos Vault
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-medium text-ink-muted tabular-nums">
                {`${allOrderedPhotos.length} photo${allOrderedPhotos.length === 1 ? '' : 's'}${spanText ? ` · ${spanText}` : ''}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={cycleDensity}
              title={`Photo size: ${density} (tap to switch)`}
              aria-label={`Change grid size (currently ${density})`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-accent transition-colors hover:bg-surface-muted cursor-pointer"
            >
              {density === 'cozy' ? (
                <Grid2x2 className="h-4 w-4" />
              ) : density === 'compact' ? (
                <Grid3x3 className="h-4 w-4" />
              ) : (
                <Images className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (token) void runCrawl(token, true);
              }}
              disabled={isScanning || !token}
              title="Check for new photos"
              aria-label="Check for new photos"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin text-accent' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      {/* 10-minute Undo / Restore Bar for recently deleted photos */}
      {recentlyTrashed.length > 0 && (() => {
        const latest = recentlyTrashed[0];
        const isRestoringLatest = restoringId === latest.file.id;
        return (
          <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e3c3bc] bg-[#fff5f3] px-3 py-2 text-xs text-[#6e241b] shadow-sm">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Trash2 className="h-3.5 w-3.5 shrink-0 text-[#c62828]" />
              <span className="truncate font-medium">
                Deleted <strong className="font-semibold">{latest.file.name}</strong>
                <span className="ml-1.5 text-[11px] font-normal text-[#9b3d2b] tabular-nums">
                  {formatRemainingRestoreTime(latest.trashedAt, clockTick)}
                </span>
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {recentlyTrashed.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowRestoreSheet(true)}
                  className="inline-flex h-8 items-center rounded-lg border border-[#e3c3bc] bg-white px-2.5 text-[11px] font-semibold text-[#6e241b] hover:bg-[#fdebe7] cursor-pointer tabular-nums"
                >
                  All ({recentlyTrashed.length})
                </button>
              )}
              <button
                type="button"
                disabled={isRestoringLatest}
                onClick={() => void handleRestorePhoto(latest)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0d6f67] px-2.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
              >
                {isRestoringLatest ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RotateCcw className="h-3 w-3" />
                )}
                <span>Undo</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Compact Month + Page toolbar (newest first automatic) */}
      {(months.length > 1 || totalPages > 1) && (
        <div
          aria-label="Gallery filters"
          className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2 py-1.5 shadow-2xs"
        >
          {months.length > 1 ? (
            <label className="relative flex min-w-0 flex-1 items-center">
              <Calendar
                aria-hidden="true"
                className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-accent"
                strokeWidth={2}
              />
              <select
                aria-label="Filter by month"
                value={activeMonthKey ?? ''}
                onChange={(e) => handleSelectMonth(e.target.value || null)}
                className="h-8 w-full max-w-[190px] truncate rounded-lg border border-line bg-canvas pl-7 pr-6 text-[11px] font-semibold text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer tabular-nums"
              >
                <option value="">All ({allOrderedPhotos.length})</option>
                {months.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label} ({m.count})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="text-[11px] font-medium text-ink-soft tabular-nums pl-1">
              {filteredOrderedPhotos.length} photo{filteredOrderedPhotos.length === 1 ? '' : 's'}
            </span>
          )}

          {totalPages > 1 && (
            <nav
              aria-label="Gallery pages top"
              className="flex shrink-0 items-center gap-1 tabular-nums"
            >
              <button
                type="button"
                onClick={() => handlePageChange(safePage - 1)}
                disabled={safePage <= 1}
                aria-label="Previous page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas text-ink transition-colors hover:bg-surface-muted disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <select
                aria-label="Jump to page"
                value={safePage}
                onChange={(e) => handlePageChange(Number(e.target.value))}
                className="h-8 rounded-lg border border-line bg-canvas px-1.5 text-[11px] font-semibold text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer tabular-nums"
              >
                {Array.from({length: totalPages}, (_, i) => i + 1).map((pageNum) => (
                  <option key={pageNum} value={pageNum}>
                    {pageNum}/{totalPages}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handlePageChange(safePage + 1)}
                disabled={safePage >= totalPages}
                aria-label="Next page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas text-ink transition-colors hover:bg-surface-muted disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </nav>
          )}
        </div>
      )}

      {/* Quiet Scan Progress Banner */}
      {isScanning && progress && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-accent/25 bg-accent-soft/60 px-3.5 py-2.5 text-xs font-medium text-ink">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
          <span className="min-w-0 flex-1 truncate tabular-nums">
            {rawPhotos.length > 0
              ? progress.photosFound > 0
                ? `Loading more in background… ${progress.photosFound} found`
                : 'Checking for new photos…'
              : `Loading photos… ${progress.photosFound} found`}
          </span>
        </div>
      )}

      {!isScanning && refreshNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-accent/25 bg-accent-soft/60 px-3.5 py-2 text-xs font-medium text-accent"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{refreshNotice}</span>
        </div>
      )}

      {/* Error / Skeleton / Empty / Timeline */}
      {loadError ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-7 text-center">
          <p className="mx-auto max-w-sm text-xs text-[#9b3d2b]">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              if (token) void runCrawl(token, true);
            }}
            className="mt-3.5 min-h-[40px] rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
          >
            Retry
          </button>
        </section>
      ) : isScanning && rawPhotos.length === 0 ? (
        <div className={gridClass}>
          {Array.from({length: 12}, (_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-2xl border border-line bg-surface p-1 animate-pulse"
            >
              <div className="aspect-square rounded-xl bg-surface-muted" />
            </div>
          ))}
        </div>
      ) : pageGroups.length === 0 ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-10 text-center">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-canvas text-ink-soft">
            <Images className="h-6 w-6" strokeWidth={1.7} />
          </span>
          <p className="mt-3 text-xs text-ink-muted">
            {allOrderedPhotos.length === 0 ? 'No photos found yet.' : 'No photos in this month.'}
          </p>
          {activeMonthKey && (
            <button
              type="button"
              onClick={() => handleSelectMonth(null)}
              className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              Show all months
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-3.5">
          {(() => {
            let renderedTileCount = 0;
            return pageGroups.map((group) => {
              const firstPhoto = group.photos[0];
              const isExactDay = group.datePrecision === 'day';
              const daySource = firstPhoto?.dateSource ?? 'drive';

              return (
                <section key={group.dayKey} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface/90 px-2.5 py-2 shadow-[0_1px_4px_-2px_rgba(18,24,24,0.12)] sm:px-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-soft text-accent"
                      >
                        <Calendar className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-[13px] font-bold tracking-tight text-ink">
                          {group.dateLabel}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted tabular-nums">
                          {isExactDay && (
                            <span className="inline-flex items-center gap-1 font-medium text-accent">
                              <Clock className="h-3 w-3 shrink-0" strokeWidth={2} />
                              {group.relativeLabel}
                            </span>
                          )}
                          <span
                            className={`rounded border px-1.5 py-px text-[9.5px] font-medium leading-tight ${DATE_SOURCE_STYLES[daySource]}`}
                          >
                            {DATE_SOURCE_LABELS[daySource]}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink tabular-nums">
                      <Images className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={2} />
                      <span>{group.photos.length}</span>
                    </span>
                  </div>

                  <div className={gridClass}>
                    {group.photos.map((photo) => {
                      const globalIdx = photoIndexMap.get(photo.file.id) ?? 0;
                      const isPriority = renderedTileCount < PRIORITY_THUMB_COUNT;
                      renderedTileCount += 1;
                      return (
                        <VaultTile
                          key={photo.file.id}
                          photo={photo}
                          density={density}
                          priority={isPriority}
                          onClick={() => setLightboxIndex(globalIdx)}
                          onDelete={canTrash ? () => void handleInstantTrash(photo.file) : undefined}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            });
          })()}

          {totalPages > 1 && renderPagination('Gallery pages bottom')}
        </div>
      )}

      {/* Back-to-Top floating button when scrolled */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
          aria-label="Scroll back to top"
          className="fixed right-4 bottom-[calc(68px+env(safe-area-inset-bottom,0px))] z-20 inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-accent border-b-[4px] border-b-[#0a4f4a] bg-surface text-accent shadow-lg transition-transform active:translate-y-[2px] cursor-pointer"
        >
          <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}

      {/* Original Quality Lightbox matching Zayaan Gallery */}
      {token && activeLightboxPhoto && lightboxIndex !== null && (
        <OriginalImageModal
          token={token}
          file={activeLightboxPhoto.file}
          hideSourceMeta
          canDelete={canTrash}
          onDelete={(file) => void handleInstantTrash(file, true)}
          subtitle={[
            activeLightboxPhoto.datePrecision === 'month'
              ? activeLightboxPhoto.capturedAt.toLocaleDateString(undefined, {
                  month: 'long',
                  year: 'numeric',
                })
              : activeLightboxPhoto.datePrecision === 'year'
                ? String(activeLightboxPhoto.capturedAt.getFullYear())
                : activeLightboxPhoto.capturedAt.toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  }),
            activeLightboxPhoto.datePrecision === 'day'
              ? formatRelativeAge(activeLightboxPhoto.capturedAt, now)
              : null,
            DATE_SOURCE_LABELS[activeLightboxPhoto.dateSource],
          ]
            .filter(Boolean)
            .join(' · ')}
          index={lightboxIndex}
          total={filteredOrderedPhotos.length}
          onPrev={
            filteredOrderedPhotos.length > 1
              ? () =>
                  setLightboxIndex(
                    (lightboxIndex - 1 + filteredOrderedPhotos.length) %
                      filteredOrderedPhotos.length,
                  )
              : undefined
          }
          onNext={
            filteredOrderedPhotos.length > 1
              ? () =>
                  setLightboxIndex((lightboxIndex + 1) % filteredOrderedPhotos.length)
              : undefined
          }
          onClose={() => setLightboxIndex(null)}
          onSessionExpired={() => {
            setLightboxIndex(null);
            clearAccessToken();
            setToken(null);
            setNeedsAuth(true);
            setAuthNotice('Your session expired. Please sign in again.');
          }}
        />
      )}

      {/* Recently Deleted (10-minute Restore Window) Sheet */}
      <BottomSheet
        open={showRestoreSheet}
        onClose={() => setShowRestoreSheet(false)}
        title="Restore Recently Deleted"
      >
        <div className="space-y-2">
          <p className="text-[11px] text-ink-muted">
            Photos deleted in the last 10 minutes can be restored immediately with one tap.
          </p>
          {recentlyTrashed.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink-muted">No recently deleted photos.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-line-subtle overflow-y-auto rounded-xl border border-line bg-canvas/50">
              {recentlyTrashed.map((entry) => {
                const isBusy = restoringId === entry.file.id;
                return (
                  <li
                    key={entry.file.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-ink">{entry.file.name}</p>
                      <p className="text-[11px] text-ink-soft tabular-nums">
                        {formatRemainingRestoreTime(entry.trashedAt, clockTick)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRestorePhoto(entry)}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3 w-3" />
                      )}
                      <span>Restore</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
