import {
  AlertCircle,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderOpen,
  FolderSync,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Images,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent} from 'react';
import {
  APPS_SCRIPT_TOKEN,
  clearAppsScriptThumbCache,
  crawlFolderPhotosRecursively,
  DEFAULT_DRIVE_FOLDER_ID,
  discoverFolderChoices,
  DriveApiError,
  fetchAppsScriptThumbnailUrl,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  isAppsScriptToken,
  loadSavedZayaanFolder,
  saveZayaanFolder,
  type CrawlProgress,
  type DriveFileItem,
  type FolderChoice,
} from '../services/driveService';
import {
  clearAccessToken,
  googleSignIn,
  initGoogleAuth,
} from '../services/googleAuth';
import {
  cleanEmptyPictureFolders,
  fixPhotoDateAndFolder,
  formatPhotoFolderPreview,
  organizeExistingPhotos,
  OWNER_EMAIL,
  uploadFileToDrive,
  type OrganizePhotosResult,
} from '../services/sheetSyncService';
import {getActiveAppsScriptEmail, getAppsScriptDriveUrl} from '../utils/appsScriptConfig';
import {
  clearPersistentGalleryCache,
  loadCachedGalleryMeta,
  MAX_CACHED_GALLERY_PHOTOS,
  saveCachedGalleryMeta,
  setPinnedGalleryPhotoIds,
} from '../utils/imageCache';
import {extractPhotoCaptureDate} from '../utils/photoExifDate';
import {
  buildTimelinePhotos,
  calculateCalendarAge,
  formatRelativeAge,
  groupTimelinePhotos,
  toDayKey,
  type DateSource,
  type TimelinePhoto,
} from '../utils/photoTimeline';
import {isNativeAndroidApk} from '../utils/platform';
import {GoogleSignInButton} from './GoogleSignInButton';
import {OriginalImageModal} from './OriginalImageModal';

const ZAYAAN_PORTRAIT = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const ZAYAAN_BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025
const PHOTOS_PER_PAGE = 50;

type GridDensity = 'cozy' | 'balanced' | 'compact';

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

function formatZayaanAgeOnDate(targetDate: Date): string | null {
  const {years, months, days, totalDays} = calculateCalendarAge(
    ZAYAAN_BIRTH_DATE,
    targetDate,
  );
  if (totalDays < 0) return null;
  if (totalDays === 0) return 'Birth day';

  const parts: string[] = [];
  if (years > 0) parts.push(`${years}Y`);
  if (months > 0) parts.push(`${months}M`);
  if (days > 0 || parts.length === 0) parts.push(`${days}D`);
  return `${parts.join(' ')} old`;
}

interface GalleryTileProps {
  photo: TimelinePhoto;
  density: GridDensity;
  onClick: () => void;
}

function GalleryTile({photo, density, onClick}: GalleryTileProps) {
  const [thumbMode, setThumbMode] = useState<'low' | 'raw' | 'failed'>('low');
  const [isLoaded, setIsLoaded] = useState(false);
  const [scriptThumbUrl, setScriptThumbUrl] = useState<string | null>(null);
  // Load lightweight low-res thumbnails in the grid so pages open fast; tapping opens original quality.
  const targetThumbSize = density === 'cozy' ? 280 : density === 'balanced' ? 200 : 140;
  const isScriptThumb = isAppsScriptThumbLink(photo.file.thumbnailLink);
  const lowUrl = getSharpThumbnailUrl(photo.file.thumbnailLink, targetThumbSize);
  const rawUrl = isScriptThumb ? undefined : photo.file.thumbnailLink;
  const activeSrc = isScriptThumb
    ? scriptThumbUrl || undefined
    : thumbMode === 'low'
      ? lowUrl || rawUrl
      : thumbMode === 'raw'
        ? rawUrl
        : undefined;

  useEffect(() => {
    let active = true;
    if (!isScriptThumb || !photo.file.thumbnailLink) {
      setScriptThumbUrl(null);
      return;
    }
    void fetchAppsScriptThumbnailUrl(photo.file.thumbnailLink, targetThumbSize).then((url) => {
      if (active) {
        setScriptThumbUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [isScriptThumb, photo.file.thumbnailLink, targetThumbSize]);

  const isCompact = density === 'compact';
  const isCozy = density === 'cozy';
  const ageOnDate =
    photo.datePrecision === 'day' ? formatZayaanAgeOnDate(photo.capturedAt) : null;

  return (
    <button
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
            alt="Habibullah Zayaan"
            loading="lazy"
            decoding="async"
            fetchPriority="low"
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

        {isCozy && ageOnDate && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/50 via-black/15 to-transparent"
          />
        )}

        {isCozy && ageOnDate && (
          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-[2px] tabular-nums">
            {ageOnDate}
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
} | null = null;

export function clearSessionGalleryCache(): void {
  sessionGalleryCache = null;
  clearAppsScriptThumbCache();
  void clearPersistentGalleryCache();
}

function dateToIso(date: Date): string {
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const y = safe.getFullYear();
  const m = String(safe.getMonth() + 1).padStart(2, '0');
  const d = String(safe.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface ZayaanGalleryProps {
  userEmail?: string | null;
  initialOpenRearrange?: boolean;
}

interface QueuedUploadPhoto {
  id: string;
  file: File;
  dateIso: string;
  timeIso: string;
  sourceLabel: string;
  userEditedDate?: boolean;
}

export function ZayaanGallery({userEmail, initialOpenRearrange = false}: ZayaanGalleryProps = {}) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [selectedFolder, setSelectedFolder] = useState<{id: string; name: string} | null>(() =>
    loadSavedZayaanFolder(),
  );
  const [folderChoices, setFolderChoices] = useState<FolderChoice[]>([]);
  const [needsManualPick, setNeedsManualPick] = useState(false);

  const [rawPhotos, setRawPhotos] = useState<DriveFileItem[]>(
    () => sessionGalleryCache?.photos ?? [],
  );
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [density, setDensity] = useState<GridDensity>('cozy');
  const [activeMonthKey, setActiveMonthKey] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [now] = useState(() => new Date());

  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [showRearrangePanel, setShowRearrangePanel] = useState(Boolean(initialOpenRearrange));
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedUploadPhoto[]>([]);
  const [isReadingDates, setIsReadingDates] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{done: number; total: number} | null>(
    null,
  );
  const [uploadNotice, setUploadNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const [organizePreview, setOrganizePreview] = useState<OrganizePhotosResult | null>(null);
  const [isOrganizing, setIsOrganizing] = useState(false);
  const [isCleaningFolders, setIsCleaningFolders] = useState(false);
  const [fixingPhotoId, setFixingPhotoId] = useState<string | null>(null);
  const [quickFixDateIso, setQuickFixDateIso] = useState('2025-11-13');
  const [organizeProgressText, setOrganizeProgressText] = useState<string | null>(null);
  const [organizeError, setOrganizeError] = useState<string | null>(null);

  const effectiveEmail = (userEmail || getActiveAppsScriptEmail() || '').trim().toLowerCase();
  const isOwner = effectiveEmail === OWNER_EMAIL.toLowerCase();

  useEffect(() => {
    if (initialOpenRearrange) {
      setShowRearrangePanel(true);
      setShowUploadPanel(false);
    }
  }, [initialOpenRearrange]);

  const abortRef = useRef<AbortController | null>(null);
  const galleryTopRef = useRef<HTMLDivElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const handlePreviewOrganize = async () => {
    if (!isOwner || isOrganizing) return;
    setIsOrganizing(true);
    setOrganizeError(null);
    setOrganizeProgressText('Scanning existing photos…');
    try {
      const res = await organizeExistingPhotos({
        email: effectiveEmail,
        folderId: selectedFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
        dryRun: true,
      });
      setOrganizePreview(res);
      setOrganizeProgressText(null);
    } catch (err) {
      setOrganizeProgressText(null);
      const rawMsg =
        err instanceof Error ? err.message : 'Unable to scan existing photos right now.';
      setOrganizeError(
        /unknown post action/i.test(rawMsg)
          ? 'Your live Google Apps Script does not have the photo sorter yet. Push this project to GitHub so Apps Script deploys automatically.'
          : rawMsg,
      );
    } finally {
      setIsOrganizing(false);
    }
  };

  const handleRunOrganize = async () => {
    if (!isOwner || isOrganizing) return;
    setIsOrganizing(true);
    setOrganizeError(null);
    let totalMoved = 0;

    try {
      for (let round = 0; round < 50; round++) {
        setOrganizeProgressText(
          totalMoved > 0
            ? `Moved ${totalMoved} photo${totalMoved === 1 ? '' : 's'}… continuing`
            : 'Moving first batch…',
        );
        const res = await organizeExistingPhotos({
          email: effectiveEmail,
          folderId: selectedFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
          dryRun: false,
          batchLimit: 25,
        });
        totalMoved += res.movedCount || 0;
        if (res.done || !res.movedCount) {
          const cleaned = res.cleanedFoldersCount || 0;
          setOrganizePreview({
            ...res,
            movedCount: totalMoved,
            wouldMove: 0,
            remaining: 0,
            emptyFoldersCount: 0,
            done: true,
          });
          setOrganizeProgressText(
            totalMoved > 0
              ? `Done! Rearranged ${totalMoved} photo${totalMoved === 1 ? '' : 's'}${cleaned > 0 ? ` and removed ${cleaned} empty folder${cleaned === 1 ? '' : 's'}` : ''}.`
              : cleaned > 0
                ? `All photos are organized. Removed ${cleaned} empty folder${cleaned === 1 ? '' : 's'} inside Picture.`
                : 'All existing photos and folders are already clean.',
          );
          if (totalMoved > 0 && token && selectedFolder) {
            void runCrawl(token, selectedFolder, true);
          }
          break;
        }
      }
    } catch (err) {
      setOrganizeProgressText(null);
      const rawMsg =
        err instanceof Error ? err.message : 'Unable to finish organizing existing photos.';
      setOrganizeError(
        /unknown post action/i.test(rawMsg)
          ? 'Your live Google Apps Script does not have the latest sorter yet. Push this project to GitHub so Apps Script deploys automatically.'
          : rawMsg,
      );
    } finally {
      setIsOrganizing(false);
    }
  };

  const handleCleanEmptyFolders = async () => {
    if (!isOwner || isOrganizing || isCleaningFolders) return;
    setIsCleaningFolders(true);
    setOrganizeError(null);
    setOrganizeProgressText('Removing empty folders inside Picture…');
    try {
      const res = await cleanEmptyPictureFolders({
        email: effectiveEmail,
        folderId: selectedFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
      });
      setOrganizePreview((prev) =>
        prev ? {...prev, emptyFoldersCount: 0, cleanedFoldersCount: res.removedCount} : prev,
      );
      setOrganizeProgressText(
        res.removedCount > 0
          ? `Removed ${res.removedCount} empty folder${res.removedCount === 1 ? '' : 's'} inside Picture${res.removedNames.length > 0 ? ` (${res.removedNames.slice(0, 4).join(', ')}${res.removedNames.length > 4 ? '…' : ''})` : ''}.`
          : 'No empty folders found inside Picture.',
      );
    } catch (err) {
      setOrganizeProgressText(null);
      const rawMsg =
        err instanceof Error ? err.message : 'Unable to remove empty folders right now.';
      setOrganizeError(
        /unknown post action/i.test(rawMsg)
          ? 'Push these updates to GitHub first so Google Apps Script gets the folder cleaner.'
          : rawMsg,
      );
    } finally {
      setIsCleaningFolders(false);
    }
  };

  const handleFixPhotoDate = async (
    file: DriveFileItem,
    targetDateIso: string,
  ): Promise<string> => {
    if (!isOwner) {
      throw new Error(`Sign in as ${OWNER_EMAIL} to change photo dates.`);
    }
    setFixingPhotoId(file.id);
    setOrganizeError(null);
    try {
      const res = await fixPhotoDateAndFolder({
        email: effectiveEmail,
        fileId: file.id,
        folderId: selectedFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
        targetDateIso,
      });

      setRawPhotos((prev) => {
        const updated = prev.map((item) =>
          item.id === file.id
            ? {
                ...item,
                folderPath: res.folderPath,
                imageMediaMetadata: res.capturedTimeIso
                  ? {...item.imageMediaMetadata, time: res.capturedTimeIso}
                  : item.imageMediaMetadata,
              }
            : item,
        );
        if (selectedFolder) {
          sessionGalleryCache = {
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
          };
          void saveCachedGalleryMeta({
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: Date.now(),
          });
        }
        return updated;
      });

      const cleanedMsg =
        res.cleanedFolders.length > 0
          ? ` Removed empty folder: ${res.cleanedFolders.join(', ')}.`
          : '';
      const statusMsg = `Moved "${res.fileName}" to ${res.folderPath}.${cleanedMsg}`;
      setOrganizeProgressText(statusMsg);
      return statusMsg;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to move photo date.';
      const niceMsg = /unknown post action/i.test(rawMsg)
        ? 'Push these updates to GitHub first so Google Apps Script gets the date-fix tool.'
        : rawMsg;
      setOrganizeError(niceMsg);
      throw new Error(niceMsg);
    } finally {
      setFixingPhotoId(null);
    }
  };

  const handlePickUploadFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []).filter((f) =>
      f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name),
    );
    e.target.value = '';
    if (picked.length === 0) return;

    setShowUploadPanel(true);
    setUploadNotice(null);
    setIsReadingDates(true);

    try {
      const items = await Promise.all(
        picked.map(async (file, idx) => {
          const captured = await extractPhotoCaptureDate(file);
          return {
            id: `${Date.now()}-${idx}-${file.name}`,
            file,
            dateIso: captured.dateIso,
            timeIso: captured.timeIso,
            sourceLabel: captured.sourceLabel,
          };
        }),
      );
      setQueuedPhotos(items);
    } finally {
      setIsReadingDates(false);
    }
  };

  const handleUpdateQueuedDate = (id: string, nextDateIso: string) => {
    if (!nextDateIso) return;
    setQueuedPhotos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const timePart = item.timeIso.includes('T') ? item.timeIso.split('T')[1] : '12:00:00';
        return {
          ...item,
          dateIso: nextDateIso,
          timeIso: `${nextDateIso}T${timePart}`,
          sourceLabel: 'Custom date',
          userEditedDate: true,
        };
      }),
    );
  };

  const handleUploadPhotos = async () => {
    if (!selectedFolder || queuedPhotos.length === 0 || isUploading) return;
    const activeEmail = (userEmail || getActiveAppsScriptEmail() || '').trim();
    if (!activeEmail) {
      setUploadNotice({
        type: 'error',
        text: 'Please sign in with Google to upload photos.',
      });
      return;
    }

    setIsUploading(true);
    setUploadNotice(null);
    setUploadProgress({done: 0, total: queuedPhotos.length});

    const uploadedItems: DriveFileItem[] = [];
    const targetFolders = new Set<string>();
    let firstError: string | null = null;

    for (let i = 0; i < queuedPhotos.length; i++) {
      const entry = queuedPhotos[i];
      const safeDateIso = entry.dateIso || dateToIso(new Date());
      try {
        const res = await uploadFileToDrive({
          email: activeEmail,
          folderId: selectedFolder.id,
          file: entry.file,
          uploadScope: 'zayaan_gallery',
          organizeByDate: true,
          photoDateIso: safeDateIso,
          capturedTimeIso: entry.timeIso,
          userOverrideDate: Boolean(entry.userEditedDate),
        });
        if (res.folderPath) {
          targetFolders.add(res.folderPath);
        }
        const resolvedTime = res.capturedTimeIso || entry.timeIso;
        uploadedItems.push({
          ...res.file,
          folderPath: res.folderPath,
          imageMediaMetadata: resolvedTime ? {time: resolvedTime} : res.file.imageMediaMetadata,
          category: 'image',
        });
      } catch (err) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : `Could not upload ${entry.file.name}.`;
        }
      }
      setUploadProgress({done: i + 1, total: queuedPhotos.length});
    }

    if (uploadedItems.length > 0) {
      setRawPhotos((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const fresh = uploadedItems.filter((item) => !existingIds.has(item.id));
        const merged = [...fresh, ...prev];
        sessionGalleryCache = {
          folderId: selectedFolder.id,
          folderName: selectedFolder.name,
          photos: merged,
        };
        void saveCachedGalleryMeta({
          folderId: selectedFolder.id,
          folderName: selectedFolder.name,
          photos: merged,
          savedAt: Date.now(),
        });
        return merged;
      });
    }

    setIsUploading(false);
    setUploadProgress(null);

    const folderSummary =
      targetFolders.size === 1
        ? Array.from(targetFolders)[0]
        : `${targetFolders.size} date folders inside Picture`;

    if (firstError && uploadedItems.length === 0) {
      setUploadNotice({type: 'error', text: firstError});
    } else if (firstError) {
      setQueuedPhotos([]);
      setUploadNotice({
        type: 'error',
        text: `Uploaded ${uploadedItems.length} of ${queuedPhotos.length} to ${folderSummary}. ${firstError}`,
      });
    } else {
      setQueuedPhotos([]);
      setUploadNotice({
        type: 'ok',
        text: `Saved ${uploadedItems.length} photo${uploadedItems.length === 1 ? '' : 's'} to ${folderSummary}.`,
      });
    }
  };

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (_signedInUser, accessToken) => {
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
        sessionGalleryCache = null;
        setRawPhotos([]);
        setLightboxIndex(null);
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
        return;
      }

      if (!forceRefresh) {
        const persisted = await loadCachedGalleryMeta(folder.id);
        if (persisted && persisted.photos.length > 0) {
          sessionGalleryCache = {
            folderId: persisted.folderId,
            folderName: persisted.folderName || folder.name,
            photos: persisted.photos,
          };
          setRawPhotos(persisted.photos);
          return;
        }
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsScanning(true);
      setLoadError(null);
      setProgress({
        foldersScanned: 0,
        photosFound: 0,
        currentFolder: '',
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
        };
        setRawPhotos(result.photos);
        void saveCachedGalleryMeta({
          folderId: folder.id,
          folderName: folder.name,
          photos: result.photos,
          savedAt: Date.now(),
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DriveApiError && err.status === 401 && !isAppsScriptToken(activeToken)) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your session expired. Please sign in again.');
        } else if (err instanceof DriveApiError && err.status === 403) {
          setLoadError('Access denied. Please sign in with an authorized account.');
        } else {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load photos right now.',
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
          setNeedsManualPick(false);
          void runCrawl(token!, saved, false);
          return;
        }

        setIsScanning(true);
        setProgress({
          foldersScanned: 0,
          photosFound: 0,
          currentFolder: '',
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
          setNeedsManualPick(false);
          await runCrawl(token!, picked, false);
        } else if (discovery.folders.length === 1) {
          const only = {id: discovery.folders[0].id, name: discovery.folders[0].name};
          saveZayaanFolder(only);
          setSelectedFolder(only);
          setNeedsManualPick(false);
          await runCrawl(token!, only, false);
        } else {
          setIsScanning(false);
          setProgress(null);
          setNeedsManualPick(true);
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setIsScanning(false);
        setProgress(null);
        if (err instanceof DriveApiError && err.status === 401) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your session expired. Please sign in again.');
        } else {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load photos right now.',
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

  const handleChooseCollection = async (choice: FolderChoice) => {
    const picked = {id: choice.id, name: choice.name};
    saveZayaanFolder(picked);
    setSelectedFolder(picked);
    setNeedsManualPick(false);
    setActiveMonthKey(null);
    setCurrentPage(1);
    sessionGalleryCache = null;
    if (token) {
      await runCrawl(token, picked, true);
    }
  };

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setLoadError(null);
    try {
      const result = await googleSignIn();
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

  // Always newest first automatically.
  const timelinePhotos = useMemo(() => buildTimelinePhotos(rawPhotos), [rawPhotos]);

  const {months, orderedPhotos: allOrderedPhotos} = useMemo(
    () => groupTimelinePhotos(timelinePhotos, 'newest', now),
    [timelinePhotos, now],
  );

  // Pin & gently pre-cache the first 50 newest gallery photos on device so
  // subsequent APK launches show them immediately without re-downloading.
  useEffect(() => {
    if (needsAuth || !token || allOrderedPhotos.length === 0) return;

    const firstBatch = allOrderedPhotos.slice(0, MAX_CACHED_GALLERY_PHOTOS);
    setPinnedGalleryPhotoIds(firstBatch.map((p) => p.file.id));

    let cancelled = false;
    const warmSize = density === 'cozy' ? 280 : density === 'balanced' ? 200 : 140;
    const scriptThumbs = firstBatch
      .map((p) => p.file.thumbnailLink)
      .filter((link): link is string => Boolean(link && isAppsScriptThumbLink(link)));

    if (scriptThumbs.length === 0) return;

    // Warm sequentially after a short delay so visible tiles get first priority.
    const timer = window.setTimeout(() => {
      void (async () => {
        for (const link of scriptThumbs) {
          if (cancelled) break;
          await fetchAppsScriptThumbnailUrl(link, warmSize);
        }
      })();
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsAuth, token, allOrderedPhotos, density]);

  // Filter strictly by selected month (no folder filter, no search).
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

  // O(1) index lookup for opening the lightbox across the full filtered timeline.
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
            Sign in with Google to view Zayaan’s photos in a date-ordered timeline with his age
            on every moment.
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
    );
  }

  const renderRearrangePanel = () => (
    <section className="rounded-2xl border border-accent/35 bg-surface p-3 space-y-2.5 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <FolderSync className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Rearrange Existing Photos (Free)</p>
            <p className="text-[11px] text-ink-muted">
              Sorts old photos into{' '}
              <span className="font-semibold text-[#6f4e22]">
                Picture › YYYY › MMM-YY › DD-MMM-YY
              </span>{' '}
              using camera EXIF, timestamps &amp; folder dates ($0 / no paid AI needed).
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={isOrganizing}
          onClick={() => setShowRearrangePanel(false)}
          aria-label="Close rearrange panel"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!effectiveEmail ? (
        <div className="rounded-xl border border-line bg-canvas/70 p-3 text-center space-y-2.5">
          <p className="text-xs text-ink-muted">
            Sign in with the owner Google account (<strong className="text-ink">{OWNER_EMAIL}</strong>
            ) to scan and rearrange existing Drive photos.
          </p>
          <div className="flex justify-center">
            <GoogleSignInButton
              onClick={() => void handleLogin()}
              disabled={isLoggingIn}
              label={isLoggingIn ? 'Connecting…' : 'Sign in with Google'}
            />
          </div>
          {authNotice && (
            <p className="text-[11px] text-[#9b3d2b]" role="alert">
              {authNotice}
            </p>
          )}
        </div>
      ) : !isOwner ? (
        <div className="rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-3 py-2.5 text-[11px] text-[#9b3d2b]">
          Signed in as <strong>{effectiveEmail}</strong>. Rearranging existing Drive folders is
          locked to the owner account (<strong>{OWNER_EMAIL}</strong>).
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isOrganizing || isUploading || isCleaningFolders}
              onClick={() => void handlePreviewOrganize()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer disabled:opacity-55"
            >
              {isOrganizing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderSync className="h-3.5 w-3.5" />
              )}
              <span>Preview Sort</span>
            </button>

            <button
              type="button"
              disabled={isOrganizing || isUploading || isCleaningFolders}
              onClick={() => void handleCleanEmptyFolders()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer disabled:opacity-55"
            >
              {isCleaningFolders ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              ) : (
                <Trash2 className="h-3.5 w-3.5 text-[#9b3d2b]" />
              )}
              <span>
                Clean Empty Folders
                {organizePreview?.emptyFoldersCount ? ` (${organizePreview.emptyFoldersCount})` : ''}
              </span>
            </button>

            {organizePreview && organizePreview.wouldMove > 0 && (
              <button
                type="button"
                disabled={isOrganizing || isCleaningFolders}
                onClick={() => void handleRunOrganize()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#cfa96e] bg-[#fff9ee] px-3.5 text-xs font-semibold text-[#6f4e22] hover:bg-[#f9efe0] cursor-pointer disabled:opacity-55"
              >
                Move {organizePreview.wouldMove} now
              </button>
            )}
          </div>

          {(() => {
            const dec31Photos = timelinePhotos.filter((p) => p.dayKey === '2026-12-31');
            if (dec31Photos.length === 0) return null;
            return (
              <div className="rounded-xl border border-[#e3d2b4] bg-[#fffaf0] p-2.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#6f4e22]">
                  Fix photo(s) dated 31 Dec 2026 ({dec31Photos.length} found)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={quickFixDateIso}
                    disabled={fixingPhotoId !== null}
                    onChange={(e) => setQuickFixDateIso(e.target.value)}
                    aria-label="Target date for 31 Dec 2026 photo"
                    className="h-8 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-ink focus:border-accent focus:outline-none"
                  />
                  {dec31Photos.map((p) => (
                    <button
                      key={p.file.id}
                      type="button"
                      disabled={fixingPhotoId !== null || !quickFixDateIso}
                      onClick={() => void handleFixPhotoDate(p.file, quickFixDateIso).catch(() => {})}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-2.5 text-[11px] font-semibold text-white hover:bg-accent-hover cursor-pointer disabled:opacity-55"
                    >
                      {fixingPhotoId === p.file.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Calendar className="h-3 w-3" />
                      )}
                      <span>
                        Move “{p.file.name}” → {formatPhotoFolderPreview(quickFixDateIso).replace(/^Picture\s*›\s*/i, '')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          <p className="text-[10.5px] text-ink-soft">
            Tip: You can also tap any photo in the gallery and tap the Calendar icon to change its
            date &amp; folder.
          </p>

          {organizeProgressText && (
            <p className="rounded-xl border border-accent/25 bg-accent-soft px-2.5 py-2 text-[11px] font-medium text-accent">
              {organizeProgressText}
            </p>
          )}

          {organizeError && (
            <p className="rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-2.5 py-2 text-[11px] text-[#9b3d2b]">
              {organizeError}
            </p>
          )}

          {organizePreview && (
            <div className="rounded-xl border border-line bg-canvas/65 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-ink-muted tabular-nums">
                  Found <strong className="text-ink">{organizePreview.totalImages}</strong> · Already
                  sorted <strong className="text-ink">{organizePreview.alreadyOrganized}</strong> ·
                  To move <strong className="text-[#8a5724]">{organizePreview.wouldMove}</strong>
                  {typeof organizePreview.emptyFoldersCount === 'number' &&
                    organizePreview.emptyFoldersCount > 0 && (
                      <>
                        {' '}
                        · Empty folders{' '}
                        <strong className="text-[#9b3d2b]">
                          {organizePreview.emptyFoldersCount}
                        </strong>
                      </>
                    )}
                </span>
              </div>

              {organizePreview.samples.length > 0 && organizePreview.wouldMove > 0 && (
                <ul className="max-h-40 divide-y divide-line-subtle overflow-y-auto rounded-lg border border-line bg-surface">
                  {organizePreview.samples.map((s, idx) => (
                    <li key={`${s.name}-${idx}`} className="px-2 py-1.5 text-[10.5px]">
                      <p className="truncate font-semibold text-ink">{s.name}</p>
                      <p className="truncate text-ink-soft">
                        {s.fromPath} →{' '}
                        <span className="font-medium text-[#6f4e22]">{s.toPath}</span> (
                        {s.sourceLabel})
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );

  if (needsManualPick) {
    return (
      <div className="space-y-3">
        {showRearrangePanel && renderRearrangePanel()}
        <section className="rounded-2xl border border-line bg-surface p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">Select Photo Collection</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Choose Habibullah Zayaan’s photo collection to start viewing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRearrangePanel((prev) => !prev)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
            >
              <FolderSync className="h-3.5 w-3.5 text-accent" />
              <span>Rearrange Old</span>
            </button>
          </div>

          <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle bg-canvas/40">
            {folderChoices.map((choice) => (
              <li key={choice.id}>
                <button
                  type="button"
                  onClick={() => void handleChooseCollection(choice)}
                  className="flex w-full min-h-[50px] items-center gap-3 px-3.5 py-2.5 text-left hover:bg-surface-muted/70 cursor-pointer"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fdf3e3] text-[#8a5724]">
                    <Images className="h-4 w-4" />
                  </span>
                  <p className="truncate text-sm font-semibold text-ink">{choice.name}</p>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  const activeLightboxPhoto =
    lightboxIndex !== null && filteredOrderedPhotos[lightboxIndex]
      ? filteredOrderedPhotos[lightboxIndex]
      : null;

  const lightboxAge =
    activeLightboxPhoto && activeLightboxPhoto.datePrecision === 'day'
      ? formatZayaanAgeOnDate(activeLightboxPhoto.capturedAt)
      : null;

  return (
    <div ref={galleryTopRef} className="scroll-mt-14 space-y-2.5 sm:space-y-3">
      {/* Clean Keepsake Gallery Header Card (no folder name, no Drive branding) */}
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
                {allOrderedPhotos.length} photo{allOrderedPhotos.length === 1 ? '' : 's'}
                {spanText && ` · ${spanText}`}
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
              onClick={() =>
                token &&
                selectedFolder &&
                void runCrawl(token, selectedFolder, true)
              }
              disabled={isScanning || !selectedFolder}
              title="Refresh gallery"
              aria-label="Refresh gallery"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin text-accent' : ''}`} />
            </button>
          </div>
        </div>

        {/* Dedicated mobile-friendly Upload & Rearrange bar */}
        <div className="grid grid-cols-2 gap-2 border-t border-line-subtle bg-canvas/55 px-3 py-2 sm:px-4">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handlePickUploadFiles(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => {
              setUploadNotice(null);
              setShowRearrangePanel(false);
              setShowUploadPanel((prev) => !prev);
            }}
            disabled={isUploading || !selectedFolder}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              showUploadPanel
                ? 'border-accent bg-accent text-white'
                : 'border-[#cfa96e] bg-[#fff9ee] text-[#6f4e22] hover:bg-[#f9efe0]'
            }`}
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>Upload Photos</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOrganizeError(null);
              setShowUploadPanel(false);
              setShowRearrangePanel((prev) => !prev);
            }}
            disabled={isOrganizing}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              showRearrangePanel
                ? 'border-accent bg-accent text-white'
                : 'border-line bg-surface text-ink hover:bg-surface-muted'
            }`}
          >
            <FolderSync className="h-3.5 w-3.5 shrink-0" />
            <span>Rearrange Old</span>
          </button>
        </div>
      </section>

      {showUploadPanel && selectedFolder && (
        <section className="rounded-2xl border border-[#e3d2b4] bg-surface p-3 space-y-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#fdf3e3] text-[#8a5724]">
                <FolderOpen className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">Upload to Habibullah Zayaan</p>
                <p className="truncate text-[11px] text-ink-muted">
                  Uploads to Temp, reads photo date, then moves to{' '}
                  <span className="font-semibold text-[#6f4e22]">
                    Picture › YYYY › MMM-YY › DD-MMM-YY
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                setShowUploadPanel(false);
                setUploadNotice(null);
              }}
              aria-label="Close upload panel"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isUploading || isReadingDates}
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer disabled:opacity-50"
            >
              {isReadingDates ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              ) : (
                <Images className="h-3.5 w-3.5 text-accent" />
              )}
              <span>
                {isReadingDates
                  ? 'Reading photo dates…'
                  : queuedPhotos.length > 0
                    ? `${queuedPhotos.length} photo${queuedPhotos.length === 1 ? '' : 's'} picked`
                    : 'Choose photos'}
              </span>
            </button>

            <button
              type="button"
              disabled={isUploading || isReadingDates || queuedPhotos.length === 0}
              onClick={() => void handleUploadPhotos()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer disabled:opacity-55"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>
                {isUploading && uploadProgress
                  ? `Uploading ${uploadProgress.done}/${uploadProgress.total}…`
                  : 'Upload'}
              </span>
            </button>
          </div>

          {queuedPhotos.length > 0 && (
            <ul className="max-h-48 divide-y divide-line-subtle overflow-y-auto rounded-xl border border-line bg-canvas/55">
              {queuedPhotos.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-ink">{item.file.name}</p>
                    <p className="truncate text-[10.5px] text-ink-muted">
                      <span className="font-medium text-accent">{item.sourceLabel}</span>
                      {' · '}
                      <span className="font-medium text-[#6f4e22]">
                        {formatPhotoFolderPreview(item.dateIso)}
                      </span>
                    </p>
                  </div>
                  <input
                    type="date"
                    value={item.dateIso}
                    disabled={isUploading}
                    aria-label={`Photo date for ${item.file.name}`}
                    onChange={(e) => handleUpdateQueuedDate(item.id, e.target.value)}
                    className="h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px] font-medium text-ink focus:border-accent focus:outline-none"
                  />
                </li>
              ))}
            </ul>
          )}

          {uploadNotice && (
            <div
              role={uploadNotice.type === 'error' ? 'alert' : 'status'}
              className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] ${
                uploadNotice.type === 'error'
                  ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                  : 'border-accent/30 bg-accent-soft text-accent'
              }`}
            >
              {uploadNotice.type === 'error' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{uploadNotice.text}</span>
            </div>
          )}
        </section>
      )}

      {showRearrangePanel && renderRearrangePanel()}

      {/* Compact, minimal Month + Page toolbar (newest first automatic) */}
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

      {/* Quiet Scan Progress Banner (no folder names, no Drive label) */}
      {isScanning && progress && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-accent/25 bg-accent-soft/60 px-3.5 py-2.5 text-xs font-medium text-ink">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
          <span className="min-w-0 flex-1 truncate tabular-nums">
            Loading photos… {progress.photosFound} found
          </span>
        </div>
      )}

      {/* Error / Empty / Photo Timeline */}
      {loadError ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-7 text-center">
          <p className="mx-auto max-w-sm text-xs text-[#9b3d2b]">{loadError}</p>
          <button
            type="button"
            onClick={() =>
              token && selectedFolder && void runCrawl(token, selectedFolder, true)
            }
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
            {allOrderedPhotos.length === 0
              ? 'No photos found yet.'
              : 'No photos in this month.'}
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

          {pageGroups.map((group) => {
            const firstPhoto = group.photos[0];
            const isExactDay = group.datePrecision === 'day';
            const zayaanAge =
              isExactDay && firstPhoto
                ? formatZayaanAgeOnDate(firstPhoto.capturedAt)
                : null;
            const daySource = firstPhoto?.dateSource ?? 'drive';

            return (
              <section key={group.dayKey} className="space-y-2">
                {/* Clean, warm timeline day header (no folder names) */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface/90 px-2.5 py-2 shadow-[0_1px_4px_-2px_rgba(18,24,24,0.12)] sm:px-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-soft text-accent"
                    >
                      <Calendar className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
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

          {/* Fixed 50-per-page Pagination Controls */}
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

      {/* Original Quality Lightbox (no folder name, no Drive link) */}
      {token && activeLightboxPhoto && lightboxIndex !== null && (
        <OriginalImageModal
          token={token}
          file={activeLightboxPhoto.file}
          hideSourceMeta
          canEditDate={isOwner}
          currentDateIso={toDayKey(activeLightboxPhoto.capturedAt)}
          onChangePhotoDate={handleFixPhotoDate}
          subtitle={[
            lightboxAge,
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
                  setLightboxIndex(
                    (lightboxIndex + 1) % filteredOrderedPhotos.length,
                  )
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
    </div>
  );
}
