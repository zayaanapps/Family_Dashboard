import {
  ArrowDownUp,
  ArrowUp,
  Calendar,
  Camera,
  Check,
  Clock,
  ExternalLink,
  Folder,
  FolderOpen,
  Grid2x2,
  Grid3x3,
  HardDrive,
  Image as ImageIcon,
  Images,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Sparkles,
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
  type DateSource,
  type TimelinePhoto,
} from '../utils/photoTimeline';
import {isNativeAndroidApk} from '../utils/platform';
import {BottomSheet} from './BottomSheet';
import {GoogleSignInButton} from './GoogleSignInButton';
import {OriginalImageModal} from './OriginalImageModal';

const ZAYAAN_PORTRAIT = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const ZAYAAN_BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025

type GridDensity = 'cozy' | 'balanced' | 'compact';

const DATE_SOURCE_LABELS: Record<DateSource, string> = {
  exif: 'Camera date',
  filename: 'File name',
  folder: 'Folder name',
  drive: 'Upload date',
};

const DATE_SOURCE_STYLES: Record<DateSource, string> = {
  exif: 'border-accent/25 bg-accent-soft text-accent',
  filename: 'border-[#c5d4e6] bg-[#edf3fa] text-[#2f5282]',
  folder: 'border-[#e8d1a8] bg-[#fdf4e3] text-[#8a5724]',
  drive: 'border-line bg-surface-muted text-ink-soft',
};

function formatZayaanAgeOnDate(targetDate: Date): string | null {
  const start = new Date(
    ZAYAAN_BIRTH_DATE.getFullYear(),
    ZAYAAN_BIRTH_DATE.getMonth(),
    ZAYAAN_BIRTH_DATE.getDate(),
  );
  const end = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
  );
  if (end < start) return null;

  const diffDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Birth day';

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  if (years > 0) {
    return months > 0 ? `${years}Y ${months}M old` : `${years}Y old`;
  }
  if (months > 0) {
    return days > 0 ? `${months}M ${days}D old` : `${months}M old`;
  }
  return `${days}D old`;
}

interface ZayaanGalleryProps {
  onOpenDrive?: () => void;
}

interface GalleryTileProps {
  photo: TimelinePhoto;
  density: GridDensity;
  onClick: () => void;
}

function GalleryTile({photo, density, onClick}: GalleryTileProps) {
  const [thumbMode, setThumbMode] = useState<'sharp' | 'raw' | 'failed'>('sharp');
  const targetThumbSize = density === 'cozy' ? 720 : density === 'balanced' ? 480 : 320;
  const sharpUrl = getSharpThumbnailUrl(photo.file.thumbnailLink, targetThumbSize);
  const rawUrl = photo.file.thumbnailLink;
  const activeSrc =
    thumbMode === 'sharp' ? sharpUrl || rawUrl : thumbMode === 'raw' ? rawUrl : undefined;
  const sizeStr = formatFileSize(photo.file.size);
  const isCompact = density === 'compact';
  const isCozy = density === 'cozy';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${photo.file.name}, ${photo.capturedAt.toLocaleDateString()}`}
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
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => {
              if (thumbMode === 'sharp' && rawUrl && rawUrl !== sharpUrl) {
                setThumbMode('raw');
              } else {
                setThumbMode('failed');
              }
            }}
            className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-ink-soft">
            <ImageIcon className="h-5 w-5" strokeWidth={1.7} />
            {!isCompact && (
              <span className="line-clamp-1 text-[10px]">{photo.file.name}</span>
            )}
          </div>
        )}

        {isCozy && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/45 via-black/15 to-transparent"
          />
        )}

        {isCozy && (
          <span className="absolute bottom-1.5 left-1.5 inline-flex max-w-[85%] items-center gap-1 rounded-md bg-black/45 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-[2px]">
            <Camera className="h-2.5 w-2.5 shrink-0 opacity-90" strokeWidth={2} />
            <span className="truncate">{DATE_SOURCE_LABELS[photo.dateSource]}</span>
          </span>
        )}
      </div>

      {!isCompact && (
        <div
          className={`flex items-center justify-between gap-1 px-1.5 ${
            isCozy ? 'pt-1.5 pb-1 text-[11px]' : 'pt-1 pb-0.5 text-[10px]'
          } leading-none text-ink-soft`}
        >
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            <Folder className="h-2.5 w-2.5 shrink-0 text-[#b46a14]" strokeWidth={2.1} />
            <span className="truncate font-medium text-ink-muted">{photo.folderName}</span>
          </span>
          {sizeStr && (
            <span
              className={`${
                isCozy ? 'inline' : 'hidden sm:inline'
              } shrink-0 tabular-nums text-[9.5px] text-ink-soft`}
            >
              {sizeStr}
            </span>
          )}
        </div>
      )}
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
  const [density, setDensity] = useState<GridDensity>('balanced');
  const [activeMonthKey, setActiveMonthKey] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const timelineContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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

  // O(1) index lookup for opening the lightbox cleanly even with large photo collections.
  const photoIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    orderedPhotos.forEach((item, idx) => map.set(item.file.id, idx));
    return map;
  }, [orderedPhotos]);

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

  const handleOpenMemory = () => {
    if (orderedPhotos.length === 0) return;
    const randomIdx = Math.floor(Math.random() * orderedPhotos.length);
    setLightboxIndex(randomIdx);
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
      <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-xs">
        <div className="bg-gradient-to-br from-[#fdf5e6] via-surface to-[#e9f5f3] px-5 py-7 text-center">
          <div className="mx-auto h-24 w-24 overflow-hidden rounded-2xl border-2 border-[#d4a24c] bg-[#f6f1e4] shadow-md">
            <img
              src={ZAYAAN_PORTRAIT}
              alt="Habibullah Zayaan"
              className="h-full w-full object-cover object-top"
              referrerPolicy="no-referrer"
            />
          </div>
          <h2 className="mt-4 font-display text-lg font-bold tracking-tight text-ink">
            Habibullah Zayaan Gallery
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
            Sign in with Google to view all of Zayaan’s photos in a date-ordered timeline with
            his age on each moment and full original quality viewing.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] font-medium text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#8a5724]" />
              Smart date timeline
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

  const lightboxAge = activeLightboxPhoto
    ? formatZayaanAgeOnDate(activeLightboxPhoto.capturedAt)
    : null;

  const seenMonthAnchors = new Set<string>();

  return (
    <div ref={timelineContainerRef} className="space-y-2.5 sm:space-y-3">
      {/* Warm Keepsake Gallery Header Card */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_3px_12px_-6px_rgba(18,24,24,0.18)]">
        <div className="flex items-center justify-between gap-2.5 bg-gradient-to-r from-[#fff8ec] via-surface to-[#eff8f6] px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border-2 border-[#d4a24c] bg-[#f6f1e4] shadow-xs">
              <img
                src={ZAYAAN_PORTRAIT}
                alt="Habibullah Zayaan"
                className="h-full w-full object-cover object-top"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-[15px] font-bold tracking-tight text-ink sm:text-base">
                Habibullah Zayaan
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-medium text-ink-muted tabular-nums">
                {rawPhotos.length} photo{rawPhotos.length === 1 ? '' : 's'}
                {foldersScanned > 0 && ` · ${foldersScanned} folder${foldersScanned === 1 ? '' : 's'}`}
                {spanText && ` · ${spanText}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {orderedPhotos.length > 0 && (
              <button
                type="button"
                onClick={handleOpenMemory}
                title="View a random memory"
                aria-label="Open a random memory"
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#e3b96e] border-b-2 border-b-[#c08c32] bg-gradient-to-b from-[#fffaf0] to-[#fcebc6] px-2.5 text-xs font-semibold text-[#6b460a] transition-all active:translate-y-[1px] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" strokeWidth={2.2} />
                <span className="hidden sm:inline">Memory</span>
              </button>
            )}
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin text-accent' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out of Google Drive"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Handy Source Folder & Drive Actions Strip */}
        <div className="flex items-center justify-between gap-2 border-t border-line-subtle bg-canvas/55 px-3 py-1.5 text-[11px] text-ink-muted sm:px-4">
          <button
            type="button"
            onClick={() => void handleOpenFolderPicker()}
            className="inline-flex min-w-0 items-center gap-1.5 font-medium hover:text-accent cursor-pointer"
          >
            <Folder className="h-3.5 w-3.5 shrink-0 text-[#b46a14]" />
            <span className="truncate">
              {selectedFolder?.name ?? 'Habibullah Zayaan'} · Change folder
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-2.5">
            {onOpenDrive && (
              <button
                type="button"
                onClick={onOpenDrive}
                className="inline-flex items-center gap-1 font-medium text-ink-muted hover:text-accent cursor-pointer"
              >
                <HardDrive className="h-3 w-3 text-accent" />
                <span>Files</span>
              </button>
            )}
            {selectedFolder && (
              <a
                href={`https://drive.google.com/drive/folders/${selectedFolder.id}`}
                target="_blank"
                rel="noopener noreferrer"
                title={user?.email ? `Open in Drive (${user.email})` : 'Open in Google Drive'}
                className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
              >
                <span>Drive</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Search + Sort + Grid View Toggle */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line bg-surface px-3 shadow-2xs">
          <Search className="h-4 w-4 shrink-0 text-ink-soft" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search photos or folder…"
            aria-label="Search Zayaan photos"
            className="min-h-[40px] min-w-0 flex-1 bg-transparent text-xs sm:text-sm text-ink placeholder:text-ink-soft focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
          title={sortOrder === 'newest' ? 'Showing newest first' : 'Showing oldest first'}
          className="inline-flex h-[42px] shrink-0 items-center gap-1 rounded-2xl border border-line bg-surface px-2.5 text-xs font-semibold text-ink shadow-2xs transition-colors hover:bg-surface-muted cursor-pointer sm:px-3"
        >
          <ArrowDownUp className="h-3.5 w-3.5 text-accent" />
          <span>{sortOrder === 'newest' ? 'Newest' : 'Oldest'}</span>
        </button>

        <button
          type="button"
          onClick={cycleDensity}
          title={`Photo size: ${density} (tap to switch)`}
          aria-label={`Change grid size (currently ${density})`}
          className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl border border-line bg-surface text-ink shadow-2xs transition-colors hover:bg-surface-muted cursor-pointer"
        >
          {density === 'cozy' ? (
            <Grid2x2 className="h-4 w-4 text-accent" />
          ) : density === 'compact' ? (
            <Grid3x3 className="h-4 w-4 text-accent" />
          ) : (
            <Images className="h-4 w-4 text-accent" />
          )}
        </button>
      </div>

      {/* Scrollable Subfolder Filter Chips */}
      {subfolderNames.length > 1 && (
        <div
          aria-label="Filter by subfolder"
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          <button
            type="button"
            onClick={() => {
              setFolderFilter('all');
              setActiveMonthKey(null);
            }}
            className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              folderFilter === 'all'
                ? 'border-[#b87b1e] bg-[#fdf3e3] text-[#7a4e0c]'
                : 'border-line bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Folder className="h-3 w-3 shrink-0" />
            <span>All</span>
            <span className="opacity-70">{timelinePhotos.length}</span>
          </button>
          {subfolderNames.map(([name, count]) => {
            const isActive = folderFilter === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => {
                  setFolderFilter(isActive ? 'all' : name);
                  setActiveMonthKey(null);
                }}
                className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  isActive
                    ? 'border-[#b87b1e] bg-[#fdf3e3] font-semibold text-[#7a4e0c]'
                    : 'border-line bg-surface text-ink-muted hover:border-[#d4a24c]/50 hover:text-ink'
                }`}
              >
                <span className="max-w-[140px] truncate">{name}</span>
                <span className="opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Month Jump Timeline Strip */}
      {months.length > 1 && (
        <div
          aria-label="Jump to month"
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          <button
            type="button"
            onClick={() => handleJumpMonth(null)}
            className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeMonthKey === null
                ? 'border-accent bg-accent text-white shadow-2xs'
                : 'border-line bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Calendar className="h-3 w-3" />
            <span>All months</span>
          </button>
          {months.map((m) => {
            const isActive = activeMonthKey === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => handleJumpMonth(m.key)}
                className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  isActive
                    ? 'border-accent bg-accent font-semibold text-white shadow-2xs'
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
        <div className="flex items-center gap-2.5 rounded-2xl border border-accent/25 bg-accent-soft/60 px-3.5 py-2.5 text-xs font-medium text-ink">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
          <span className="min-w-0 flex-1 truncate tabular-nums">
            Scanning {progress.foldersScanned} folders · {progress.photosFound} photos —{' '}
            <span className="text-ink-muted">{progress.currentFolder}</span>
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
              className="min-h-[40px] rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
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
        <div className={gridClass}>
          {Array.from({length: 12}, (_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-2xl border border-line bg-surface p-1 animate-pulse"
            >
              <div className="aspect-square rounded-xl bg-surface-muted" />
              <div className="mx-1.5 mt-1.5 mb-0.5 h-2.5 w-2/3 rounded bg-surface-muted" />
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
          {(search || folderFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFolderFilter('all');
              }}
              className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              Clear filters
            </button>
          )}
          {rawPhotos.length === 0 && (
            <button
              type="button"
              onClick={() => void handleOpenFolderPicker()}
              className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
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
            const firstPhoto = group.photos[0];
            const zayaanAge = firstPhoto ? formatZayaanAgeOnDate(firstPhoto.capturedAt) : null;
            const daySource = firstPhoto?.dateSource ?? 'drive';

            return (
              <section
                key={group.dayKey}
                data-month-anchor={isFirstOfMonth ? group.monthKey : undefined}
                className="scroll-mt-[56px] space-y-2"
              >
                {/* Clean, warm, informative timeline day header */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface/90 px-2.5 py-2 shadow-[0_1px_4px_-2px_rgba(18,24,24,0.12)] sm:px-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-soft text-accent"
                    >
                      <Calendar className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-[13px] font-bold tracking-tight text-ink">
                          {group.dateLabel}
                        </h3>
                        {zayaanAge && (
                          <span className="shrink-0 rounded-md bg-[#fdf3e3] px-1.5 py-0.5 text-[10px] font-semibold text-[#8a5724] tabular-nums">
                            {zayaanAge}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted tabular-nums">
                        <span className="inline-flex items-center gap-1 font-medium text-accent">
                          <Clock className="h-3 w-3 shrink-0" strokeWidth={2} />
                          {group.relativeLabel}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-px text-[9.5px] font-medium leading-tight ${DATE_SOURCE_STYLES[daySource]}`}
                        >
                          {DATE_SOURCE_LABELS[daySource]}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-0.5 text-[11px] tabular-nums">
                    <span className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Images className="h-3 w-3 shrink-0 text-accent" strokeWidth={2} />
                      <span>{group.photos.length}</span>
                    </span>
                    {group.folderSummary && (
                      <span className="max-w-[110px] truncate text-[10px] text-ink-soft sm:max-w-[180px]">
                        {group.folderSummary}
                      </span>
                    )}
                  </div>
                </div>

                {/* Responsive photo grid */}
                <div className={gridClass}>
                  {group.photos.map((photo) => {
                    const globalIdx = photoIndexMap.get(photo.file.id) ?? 0;
                    return (
                      <GalleryTile
                        key={photo.file.id}
                        photo={photo}
                        density={density}
                        onClick={() => setLightboxIndex(globalIdx)}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Handy Back-to-Top floating button when scrolled deep */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
          aria-label="Scroll back to top"
          className="fixed right-4 bottom-5 z-30 inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-accent border-b-[4px] border-b-[#0a4f4a] bg-surface text-accent shadow-lg transition-transform active:translate-y-[2px] cursor-pointer"
        >
          <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
        </button>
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
          subtitle={[
            lightboxAge,
            activeLightboxPhoto.capturedAt.toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            }),
            formatRelativeAge(activeLightboxPhoto.capturedAt, now),
            DATE_SOURCE_LABELS[activeLightboxPhoto.dateSource],
          ]
            .filter(Boolean)
            .join(' · ')}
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
