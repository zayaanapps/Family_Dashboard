import {
  AlertCircle,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderOpen,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Images,
  Loader2,
  Lock,
  RefreshCw,
  ScanFace,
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
  getCachedAppsScriptThumbnailUrl,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  isAppsScriptToken,
  listPrivatePhotos,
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
  fixPhotoDateAndFolder,
  formatPhotoFolderPreview,
  movePhotoToPrivate,
  OWNER_EMAIL,
  restorePhotoFromPrivate,
  uploadFileToDrive,
} from '../services/sheetSyncService';
import {syncUserWorkspacePatch} from '../services/userWorkspaceSyncService';
import {getActiveAppsScriptEmail, getAppsScriptDriveUrl} from '../utils/appsScriptConfig';
import {getActiveUserEmail} from '../utils/userStorage';
import {
  clearPersistentGalleryCache,
  deleteCachedThumbnail,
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
import {DevicePhotoSyncPanel} from './DevicePhotoSyncPanel';
import {GoogleSignInButton} from './GoogleSignInButton';
import {OriginalImageModal} from './OriginalImageModal';

const ZAYAAN_PORTRAIT = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const ZAYAAN_BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025
const PHOTOS_PER_PAGE = 50;
const PRIORITY_THUMB_COUNT = 12;
const BACKGROUND_SYNC_STALE_MS = 60 * 1000;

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
  priority?: boolean;
  onClick: () => void;
}

function GalleryTile({photo, density, priority = false, onClick}: GalleryTileProps) {
  const tileRef = useRef<HTMLButtonElement | null>(null);
  const [thumbMode, setThumbMode] = useState<'low' | 'raw' | 'failed'>('low');
  const [isLoaded, setIsLoaded] = useState(false);
  // Always load a small, lightweight thumbnail in the grid; clicking opens the original image.
  const targetThumbSize = getGridThumbSize(density);
  const isScriptThumb = isAppsScriptThumbLink(photo.file.thumbnailLink);
  const [shouldLoad, setShouldLoad] = useState(() =>
    priority || Boolean(isScriptThumb && getCachedAppsScriptThumbnailUrl(photo.file.thumbnailLink, targetThumbSize)),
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
  const isCozy = density === 'cozy';
  const ageOnDate =
    photo.datePrecision === 'day' ? formatZayaanAgeOnDate(photo.capturedAt) : null;

  return (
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
            alt="Habibullah Zayaan"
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
  savedAt: number;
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
}

interface QueuedUploadPhoto {
  id: string;
  file: File;
  dateIso: string;
  timeIso: string;
  sourceLabel: string;
  hasEmbeddedDate: boolean;
  userEditedDate?: boolean;
}

export function ZayaanGallery({userEmail}: ZayaanGalleryProps = {}) {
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
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);

  const [density, setDensity] = useState<GridDensity>('compact');
  const [activeMonthKey, setActiveMonthKey] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [now] = useState(() => new Date());

  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [showDeviceSync, setShowDeviceSync] = useState(false);
  const [privateMode, setPrivateMode] = useState(false);
  const [privatePhotos, setPrivatePhotos] = useState<DriveFileItem[]>([]);
  const [isLoadingPrivate, setIsLoadingPrivate] = useState(false);
  const [privateError, setPrivateError] = useState<string | null>(null);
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

  const effectiveEmail = (userEmail || getActiveAppsScriptEmail() || '').trim().toLowerCase();
  const isOwner = effectiveEmail === OWNER_EMAIL.toLowerCase();

  const abortRef = useRef<AbortController | null>(null);
  const isCrawlingRef = useRef(false);
  const rawPhotosRef = useRef<DriveFileItem[]>(rawPhotos);
  const refreshTimerRef = useRef<number | null>(null);
  const galleryTopRef = useRef<HTMLDivElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    rawPhotosRef.current = rawPhotos;
  }, [rawPhotos]);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  const handleFixPhotoDate = async (
    file: DriveFileItem,
    targetDateIso: string,
  ): Promise<string> => {
    if (!isOwner) {
      throw new Error(`Sign in as ${OWNER_EMAIL} to change photo dates.`);
    }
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
          const nowTs = Date.now();
          sessionGalleryCache = {
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: nowTs,
          };
          void saveCachedGalleryMeta({
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: nowTs,
          });
        }
        return updated;
      });

      return `Moved "${res.fileName}" to ${res.folderPath}.`;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to move photo date.';
      throw new Error(
        /unknown post action/i.test(rawMsg)
          ? 'Push updates to GitHub first so Google Apps Script gets the date-fix tool.'
          : rawMsg,
      );
    }
  };

  useEffect(() => {
    if (!isOwner) {
      setPrivateMode(false);
      setPrivatePhotos([]);
      setPrivateError(null);
    }
  }, [isOwner]);

  const loadPrivateGallery = useCallback(async () => {
    if (!isOwner || !effectiveEmail) return;
    setIsLoadingPrivate(true);
    setPrivateError(null);
    try {
      const items = await listPrivatePhotos(effectiveEmail);
      setPrivatePhotos(items.filter((item) => item.category === 'image'));
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to load private photos.';
      setPrivateError(
        /unknown action/i.test(rawMsg)
          ? 'Push updates to GitHub first so Google Apps Script gets Private folder support.'
          : rawMsg,
      );
    } finally {
      setIsLoadingPrivate(false);
    }
  }, [isOwner, effectiveEmail]);

  const handleTogglePrivateMode = () => {
    if (!isOwner) return;
    const next = !privateMode;
    setPrivateMode(next);
    setShowDeviceSync(false);
    setShowUploadPanel(false);
    setActiveMonthKey(null);
    setCurrentPage(1);
    setLightboxIndex(null);
    if (next) {
      void loadPrivateGallery();
    }
  };

  const handleMoveToPrivate = async (file: DriveFileItem): Promise<string> => {
    if (!isOwner) {
      throw new Error(`Only ${OWNER_EMAIL} can move photos to Private.`);
    }
    try {
      const res = await movePhotoToPrivate({
        email: effectiveEmail,
        fileId: file.id,
        folderId: selectedFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
      });

      void deleteCachedThumbnail(file.id);

      setRawPhotos((prev) => {
        const updated = prev.filter((item) => item.id !== file.id);
        if (selectedFolder) {
          const nowTs = Date.now();
          sessionGalleryCache = {
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: nowTs,
          };
          void saveCachedGalleryMeta({
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: nowTs,
          });
        }
        return updated;
      });

      setPrivatePhotos((prev) => {
        const withoutDup = prev.filter((item) => item.id !== file.id);
        return [{...file, folderPath: res.folderPath}, ...withoutDup];
      });

      setLightboxIndex(null);
      showTransientRefreshNotice(`Moved "${res.fileName}" to Private (${OWNER_EMAIL} only).`);
      return `Moved to Private (${OWNER_EMAIL} only).`;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to move photo to Private.';
      throw new Error(
        /unknown post action/i.test(rawMsg)
          ? 'Push updates to GitHub first so Google Apps Script gets Private folder support.'
          : rawMsg,
      );
    }
  };

  const handleRestoreFromPrivate = async (file: DriveFileItem): Promise<string> => {
    if (!isOwner) {
      throw new Error(`Only ${OWNER_EMAIL} can restore private photos.`);
    }
    try {
      const res = await restorePhotoFromPrivate({
        email: effectiveEmail,
        fileId: file.id,
        folderId: selectedFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
      });

      setPrivatePhotos((prev) => prev.filter((item) => item.id !== file.id));

      const restoredItem: DriveFileItem = {
        ...file,
        folderPath: res.folderPath,
        imageMediaMetadata: res.capturedTimeIso
          ? {...file.imageMediaMetadata, time: res.capturedTimeIso}
          : file.imageMediaMetadata,
      };

      setRawPhotos((prev) => {
        const withoutDup = prev.filter((item) => item.id !== file.id);
        const updated = [restoredItem, ...withoutDup];
        if (selectedFolder) {
          const nowTs = Date.now();
          sessionGalleryCache = {
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: nowTs,
          };
          void saveCachedGalleryMeta({
            folderId: selectedFolder.id,
            folderName: selectedFolder.name,
            photos: updated,
            savedAt: nowTs,
          });
        }
        return updated;
      });

      setLightboxIndex(null);
      showTransientRefreshNotice(`Moved "${res.fileName}" back to Zayaan Gallery.`);
      return `Moved back to ${res.folderPath}.`;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to restore private photo.';
      throw new Error(
        /unknown post action/i.test(rawMsg)
          ? 'Push updates to GitHub first so Google Apps Script gets Private folder support.'
          : rawMsg,
      );
    }
  };

  const handlePickUploadFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const pickedRaw = Array.from(e.target.files ?? []).filter((f) =>
      f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name),
    );
    e.target.value = '';
    if (pickedRaw.length === 0) return;

    const seenKeys = new Set<string>();
    const picked = pickedRaw.filter((f) => {
      const key = `${f.name.toLowerCase()}::${f.size}::${f.lastModified}`;
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    });

    setShowUploadPanel(true);
    setUploadNotice(null);
    setIsReadingDates(true);

    try {
      const items = await Promise.all(
        picked.map(async (file, idx) => {
          const captured = await extractPhotoCaptureDate(file);
          const hasEmbeddedDate =
            captured.source === 'exif' || captured.source === 'filename';
          return {
            id: `${Date.now()}-${idx}-${file.name}`,
            file,
            dateIso: captured.dateIso,
            timeIso: captured.timeIso,
            sourceLabel: hasEmbeddedDate ? captured.sourceLabel : 'No image date',
            hasEmbeddedDate,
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
          hasEmbeddedDate: true,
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
    let duplicateCount = 0;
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
        if (res.duplicate) {
          duplicateCount++;
        } else {
          const resolvedTime = res.capturedTimeIso || entry.timeIso;
          uploadedItems.push({
            ...res.file,
            folderPath: res.folderPath,
            imageMediaMetadata: resolvedTime ? {time: resolvedTime} : res.file.imageMediaMetadata,
            category: 'image',
          });
        }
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
        const nowTs = Date.now();
        sessionGalleryCache = {
          folderId: selectedFolder.id,
          folderName: selectedFolder.name,
          photos: merged,
          savedAt: nowTs,
        };
        void saveCachedGalleryMeta({
          folderId: selectedFolder.id,
          folderName: selectedFolder.name,
          photos: merged,
          savedAt: nowTs,
        });
        return merged;
      });
    }

    setIsUploading(false);
    setUploadProgress(null);

    const folderSummary =
      targetFolders.size === 1
        ? Array.from(targetFolders)[0]
        : `${targetFolders.size} date folders inside Pictures`;

    if (firstError && uploadedItems.length === 0 && duplicateCount === 0) {
      setUploadNotice({type: 'error', text: firstError});
    } else if (firstError) {
      setQueuedPhotos([]);
      setUploadNotice({
        type: 'error',
        text: `Saved ${uploadedItems.length} of ${queuedPhotos.length} to ${folderSummary}${duplicateCount > 0 ? ` (${duplicateCount} duplicate skipped)` : ''}. ${firstError}`,
      });
    } else if (uploadedItems.length === 0 && duplicateCount > 0) {
      setQueuedPhotos([]);
      setUploadNotice({
        type: 'ok',
        text: `Skipped ${duplicateCount} duplicate photo${duplicateCount === 1 ? '' : 's'} — already in ${folderSummary}.`,
      });
    } else {
      setQueuedPhotos([]);
      const dupText =
        duplicateCount > 0
          ? ` · Skipped ${duplicateCount} duplicate${duplicateCount === 1 ? '' : 's'}`
          : '';
      setUploadNotice({
        type: 'ok',
        text: `Saved ${uploadedItems.length} photo${uploadedItems.length === 1 ? '' : 's'} to ${folderSummary}${dupText}.`,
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
    async (
      activeToken: string,
      folder: {id: string; name: string},
      forceRefresh = false,
      background = false,
    ) => {
      if (
        !forceRefresh &&
        !background &&
        sessionGalleryCache &&
        sessionGalleryCache.folderId === folder.id &&
        sessionGalleryCache.photos.length > 0
      ) {
        setRawPhotos(sessionGalleryCache.photos);
        if (Date.now() - sessionGalleryCache.savedAt > BACKGROUND_SYNC_STALE_MS) {
          void runCrawl(activeToken, folder, false, true);
        }
        return;
      }

      if (!forceRefresh && !background) {
        const persisted = await loadCachedGalleryMeta(folder.id);
        if (persisted && persisted.photos.length > 0) {
          const savedAt = persisted.savedAt || 0;
          sessionGalleryCache = {
            folderId: persisted.folderId,
            folderName: persisted.folderName || folder.name,
            photos: persisted.photos,
            savedAt,
          };
          setRawPhotos(persisted.photos);
          if (Date.now() - savedAt > BACKGROUND_SYNC_STALE_MS) {
            void runCrawl(activeToken, folder, false, true);
          }
          return;
        }
      }

      // Preserve existing loaded/cached photos and scan strictly for new photos when available.
      let existingPhotos: DriveFileItem[] = [];
      if (rawPhotosRef.current.length > 0) {
        existingPhotos = rawPhotosRef.current;
      } else if (
        sessionGalleryCache &&
        sessionGalleryCache.folderId === folder.id &&
        sessionGalleryCache.photos.length > 0
      ) {
        existingPhotos = sessionGalleryCache.photos;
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
      const controller = new AbortController();
      abortRef.current = controller;
      isCrawlingRef.current = true;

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

      try {
        const result = await crawlFolderPhotosRecursively(
          activeToken,
          folder.id,
          folder.name,
          {
            existingPhotoIds: existingIds,
            signal: controller.signal,
            onProgress: background ? undefined : (info) => setProgress(info),
            onBatch: background
              ? undefined
              : (partialNewPhotos) => {
                  if (controller.signal.aborted) return;
                  if (isIncrementalCheck) {
                    if (partialNewPhotos.length > 0) {
                      setRawPhotos([...partialNewPhotos, ...existingPhotos]);
                    }
                  } else {
                    setRawPhotos(partialNewPhotos);
                  }
                },
          },
        );
        if (controller.signal.aborted) return;

        const nowTs = Date.now();
        if (isIncrementalCheck) {
          const newPhotos = result.photos.filter((p) => !existingIds?.has(p.id));
          if (newPhotos.length > 0) {
            const merged = [...newPhotos, ...existingPhotos];
            sessionGalleryCache = {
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
            // Keep existing photos & thumbnails completely untouched when no new photos exist.
            sessionGalleryCache = {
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
          sessionGalleryCache = {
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
          // Keep cached gallery visible silently when a background refresh fails offline.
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
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load photos right now.',
          );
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
    if (!token || needsAuth || !selectedFolder) return;
    const syncIfStale = () => {
      if (document.visibilityState === 'hidden' || isCrawlingRef.current) return;
      if (
        !sessionGalleryCache ||
        sessionGalleryCache.folderId !== selectedFolder.id ||
        Date.now() - sessionGalleryCache.savedAt > BACKGROUND_SYNC_STALE_MS
      ) {
        void runCrawl(token, selectedFolder, false, true);
      }
    };
    window.addEventListener('focus', syncIfStale);
    document.addEventListener('visibilitychange', syncIfStale);
    return () => {
      window.removeEventListener('focus', syncIfStale);
      document.removeEventListener('visibilitychange', syncIfStale);
    };
  }, [token, needsAuth, selectedFolder, runCrawl]);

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
          syncUserWorkspacePatch(getActiveAppsScriptEmail() || getActiveUserEmail(), {
            includeLocalSettings: true,
          });
          setSelectedFolder(picked);
          setNeedsManualPick(false);
          await runCrawl(token!, picked, false);
        } else if (discovery.folders.length === 1) {
          const only = {id: discovery.folders[0].id, name: discovery.folders[0].name};
          saveZayaanFolder(only);
          syncUserWorkspacePatch(getActiveAppsScriptEmail() || getActiveUserEmail(), {
            includeLocalSettings: true,
          });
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
    syncUserWorkspacePatch(getActiveAppsScriptEmail() || getActiveUserEmail(), {
      includeLocalSettings: true,
      immediate: true,
    });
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
  const activePhotoSource = isOwner && privateMode ? privatePhotos : rawPhotos;
  const timelinePhotos = useMemo(
    () => buildTimelinePhotos(activePhotoSource),
    [activePhotoSource],
  );

  const {months, orderedPhotos: allOrderedPhotos} = useMemo(
    () => groupTimelinePhotos(timelinePhotos, 'newest', now),
    [timelinePhotos, now],
  );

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

  // Pin the first 50 newest gallery photos on device and gently warm thumbnails in the
  // background strictly AFTER visible first-page tiles get priority:
  //   1. Remainder of the active page (below the fold)
  //   2. First batch of the next page
  useEffect(() => {
    if (needsAuth || !token || allOrderedPhotos.length === 0) return;

    const firstBatch = allOrderedPhotos.slice(0, MAX_CACHED_GALLERY_PHOTOS);
    setPinnedGalleryPhotoIds(firstBatch.map((p) => p.file.id));

    let cancelled = false;
    const warmSize = getGridThumbSize(density);
    const currentPageRemainder = pagePhotos.slice(PRIORITY_THUMB_COUNT);
    const nextPagePreview = filteredOrderedPhotos.slice(pageEnd, pageEnd + 16);
    const queue = [...currentPageRemainder, ...nextPagePreview];

    const scriptThumbs = queue
      .map((p) => p.file.thumbnailLink)
      .filter(
        (link): link is string =>
          Boolean(link && isAppsScriptThumbLink(link) && !getCachedAppsScriptThumbnailUrl(link, warmSize)),
      );

    if (scriptThumbs.length === 0) return;

    // Wait briefly so visible first-screen thumbnails finish with full bandwidth first.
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
  }, [needsAuth, token, allOrderedPhotos, filteredOrderedPhotos, pagePhotos, pageEnd, density]);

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

  if (needsManualPick) {
    return (
      <section className="rounded-2xl border border-line bg-surface p-4 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Select Photo Collection</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Choose Habibullah Zayaan’s photo collection to start viewing.
          </p>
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
                {isOwner && privateMode ? 'Private Vault' : 'Habibullah Zayaan'}
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-medium text-ink-muted tabular-nums">
                {isOwner && privateMode
                  ? `${allOrderedPhotos.length} private photo${allOrderedPhotos.length === 1 ? '' : 's'} · ${OWNER_EMAIL} only`
                  : `${allOrderedPhotos.length} photo${allOrderedPhotos.length === 1 ? '' : 's'}${spanText ? ` · ${spanText}` : ''}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void handlePickUploadFiles(e)}
              className="hidden"
            />
            {isOwner && (
              <button
                type="button"
                onClick={handleTogglePrivateMode}
                title={
                  privateMode
                    ? 'Back to Zayaan Gallery'
                    : `Private photos (${OWNER_EMAIL} only)`
                }
                aria-label={
                  privateMode ? 'Back to Zayaan Gallery' : 'Open Private photos'
                }
                aria-pressed={privateMode}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  privateMode
                    ? 'border-[#b46a14] bg-[#8a5724] text-white'
                    : 'border-line bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <Lock className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPrivateMode(false);
                setShowDeviceSync((prev) => !prev);
                setShowUploadPanel(false);
              }}
              disabled={!selectedFolder}
              title="Auto-detect Zayaan photos on phone"
              aria-label="Auto-detect Zayaan photos on phone"
              aria-pressed={showDeviceSync}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
                showDeviceSync
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-accent hover:bg-surface-muted'
              }`}
            >
              <ScanFace className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPrivateMode(false);
                setUploadNotice(null);
                setShowDeviceSync(false);
                setShowUploadPanel((prev) => !prev);
              }}
              disabled={isUploading || !selectedFolder}
              title="Upload photos to Zayaan Gallery"
              aria-label="Upload photos to Zayaan Gallery"
              aria-pressed={showUploadPanel}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
                showUploadPanel
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <Upload className="h-4 w-4" />
            </button>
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
                if (isOwner && privateMode) {
                  void loadPrivateGallery();
                } else if (token && selectedFolder) {
                  void runCrawl(token, selectedFolder, true);
                }
              }}
              disabled={
                (isOwner && privateMode ? isLoadingPrivate : isScanning) ||
                (!privateMode && !selectedFolder)
              }
              title="Check for new photos"
              aria-label="Check for new photos"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  (isOwner && privateMode ? isLoadingPrivate : isScanning)
                    ? 'animate-spin text-accent'
                    : ''
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {isOwner && privateMode && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#e3d2b4] bg-[#fdf6e7] px-3 py-2 text-xs text-[#6f4e22]">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-medium">
              Private folder · only viewable by {OWNER_EMAIL}
            </span>
          </div>
          <button
            type="button"
            onClick={handleTogglePrivateMode}
            className="shrink-0 rounded-lg border border-[#d6be96] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#6f4e22] hover:bg-[#fbf1dc] cursor-pointer"
          >
            Back to Gallery
          </button>
        </div>
      )}

      {showDeviceSync && selectedFolder && (
        <DevicePhotoSyncPanel
          libraryPhotos={allOrderedPhotos.map((p) => p.file)}
          token={token}
          folderId={selectedFolder.id}
          userEmail={userEmail}
          onClose={() => setShowDeviceSync(false)}
          onPhotosUploaded={(uploaded) => {
            if (uploaded.length === 0) return;
            setRawPhotos((prev) => {
              const existingIds = new Set(prev.map((p) => p.id));
              const fresh = uploaded.filter((u) => !existingIds.has(u.id));
              const merged = [...fresh, ...prev];
              const nowTs = Date.now();
              sessionGalleryCache = {
                folderId: selectedFolder.id,
                folderName: selectedFolder.name,
                photos: merged,
                savedAt: nowTs,
              };
              void saveCachedGalleryMeta({
                folderId: selectedFolder.id,
                folderName: selectedFolder.name,
                photos: merged,
                savedAt: nowTs,
              });
              return merged;
            });
          }}
        />
      )}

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

          {!effectiveEmail && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-canvas/70 px-3 py-2.5 text-center">
              <p className="text-[11px] text-ink-muted">
                Any Google account can upload photos to Zayaan Gallery. Sign in once to upload:
              </p>
              <GoogleSignInButton
                onClick={() => void handleLogin()}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Connecting…' : 'Sign in with Google'}
              />
            </div>
          )}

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
              disabled={isUploading || isReadingDates || queuedPhotos.length === 0 || !effectiveEmail}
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
                      <span
                        className={`font-medium ${
                          item.hasEmbeddedDate ? 'text-accent' : 'text-[#b26b14]'
                        }`}
                      >
                        {item.hasEmbeddedDate
                          ? item.sourceLabel
                          : 'No image date — check date'}
                      </span>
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
                    className={`h-7 rounded-lg border px-1.5 text-[11px] font-medium text-ink focus:border-accent focus:outline-none ${
                      item.hasEmbeddedDate
                        ? 'border-line bg-surface'
                        : 'border-[#d99b43] bg-[#fffaf0]'
                    }`}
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
            {rawPhotos.length > 0
              ? progress.photosFound > 0
                ? `Checking for new photos… ${progress.photosFound} new found`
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

      {/* Error / Empty / Photo Timeline */}
      {(isOwner && privateMode ? privateError : loadError) ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-7 text-center">
          <p className="mx-auto max-w-sm text-xs text-[#9b3d2b]">
            {isOwner && privateMode ? privateError : loadError}
          </p>
          <button
            type="button"
            onClick={() => {
              if (isOwner && privateMode) {
                void loadPrivateGallery();
              } else if (token && selectedFolder) {
                void runCrawl(token, selectedFolder, true);
              }
            }}
            className="mt-3.5 min-h-[40px] rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
          >
            Retry
          </button>
        </section>
      ) : (isOwner && privateMode
          ? isLoadingPrivate && privatePhotos.length === 0
          : isScanning && rawPhotos.length === 0) ? (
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
            {isOwner && privateMode ? (
              <Lock className="h-6 w-6" strokeWidth={1.7} />
            ) : (
              <Images className="h-6 w-6" strokeWidth={1.7} />
            )}
          </span>
          <p className="mt-3 text-xs text-ink-muted">
            {isOwner && privateMode
              ? 'No private photos yet. Open any photo and tap Private to move it here.'
              : allOrderedPhotos.length === 0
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

          {(() => {
            let renderedTileCount = 0;
            return pageGroups.map((group) => {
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
                      const isPriority = renderedTileCount < PRIORITY_THUMB_COUNT;
                      renderedTileCount += 1;
                      return (
                        <GalleryTile
                          key={photo.file.id}
                          photo={photo}
                          density={density}
                          priority={isPriority}
                          onClick={() => setLightboxIndex(globalIdx)}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            });
          })()}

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
          canEditDate={isOwner && !privateMode}
          currentDateIso={toDayKey(activeLightboxPhoto.capturedAt)}
          onChangePhotoDate={handleFixPhotoDate}
          canMoveToPrivate={isOwner}
          isPrivateItem={isOwner && privateMode}
          onMoveToPrivate={handleMoveToPrivate}
          onRestoreFromPrivate={handleRestoreFromPrivate}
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
