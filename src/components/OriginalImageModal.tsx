import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Folder,
  Loader2,
  Lock,
  Printer,
  RotateCcw,
  Share2,
  Trash2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  downloadDriveFile,
  DriveApiError,
  fetchAppsScriptThumbnailUrl,
  fetchDriveFileBlob,
  formatFileSize,
  getCachedAppsScriptThumbnailUrl,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  type DriveFileItem,
} from '../services/driveService';
import {useBackHandler} from '../utils/backNavigation';
import {
  printImageUrl,
  saveBlobToDevice,
  shareFileBlob,
} from '../utils/fileActions';

interface OriginalImageModalProps {
  token: string;
  file: DriveFileItem;
  subtitle?: string;
  index?: number;
  total?: number;
  hideSourceMeta?: boolean;
  canEditDate?: boolean;
  currentDateIso?: string;
  onChangePhotoDate?: (file: DriveFileItem, targetDateIso: string) => Promise<string | void>;
  canMoveToPrivate?: boolean;
  isPrivateItem?: boolean;
  onMoveToPrivate?: (file: DriveFileItem) => Promise<string | void>;
  onRestoreFromPrivate?: (file: DriveFileItem) => Promise<string | void>;
  canDelete?: boolean;
  onDelete?: (file: DriveFileItem) => void;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onSessionExpired: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

export function OriginalImageModal({
  token,
  file,
  subtitle,
  index,
  total,
  hideSourceMeta = false,
  canEditDate = false,
  currentDateIso,
  onChangePhotoDate,
  canMoveToPrivate = false,
  isPrivateItem = false,
  onMoveToPrivate,
  onRestoreFromPrivate,
  canDelete = false,
  onDelete,
  onPrev,
  onNext,
  onClose,
  onSessionExpired,
}: OriginalImageModalProps) {
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [originalBlob, setOriginalBlob] = useState<{blob: Blob; downloadName: string} | null>(
    null,
  );
  const [isLoadingOriginal, setIsLoadingOriginal] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decodeFailed, setDecodeFailed] = useState(false);
  const [naturalDims, setNaturalDims] = useState<{width: number; height: number} | null>(() =>
    file.imageMediaMetadata?.width && file.imageMediaMetadata?.height
      ? {width: file.imageMediaMetadata.width, height: file.imageMediaMetadata.height}
      : null,
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({x: 0, y: 0});
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [showDateEditor, setShowDateEditor] = useState(false);
  const [dateDraft, setDateDraft] = useState(currentDateIso || '2025-11-13');
  const [isSavingDate, setIsSavingDate] = useState(false);
  const [showPrivateConfirm, setShowPrivateConfirm] = useState(false);
  const [isMovingPrivate, setIsMovingPrivate] = useState(false);
  const [actionStatus, setActionStatus] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);

  const objectUrlRef = useRef<string | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    dist: number;
    panX: number;
    panY: number;
  } | null>(null);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);
  const pinchStartZoomRef = useRef(1);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef(0);

  const isScriptThumb = isAppsScriptThumbLink(file.thumbnailLink);
  const [resolvedScriptThumb, setResolvedScriptThumb] = useState<string | null>(() =>
    isScriptThumb
      ? getCachedAppsScriptThumbnailUrl(file.thumbnailLink, 200) ||
        getCachedAppsScriptThumbnailUrl(file.thumbnailLink, 160)
      : null,
  );
  const quickPreviewThumb = isScriptThumb
    ? resolvedScriptThumb || undefined
    : getSharpThumbnailUrl(file.thumbnailLink, 200) || file.thumbnailLink;
  const fallbackThumb = isScriptThumb
    ? resolvedScriptThumb || undefined
    : getSharpThumbnailUrl(file.thumbnailLink, 1600);

  useEffect(() => {
    let active = true;
    const cached = isScriptThumb
      ? getCachedAppsScriptThumbnailUrl(file.thumbnailLink, 200) ||
        getCachedAppsScriptThumbnailUrl(file.thumbnailLink, 160)
      : null;
    setResolvedScriptThumb(cached);
    if (!isScriptThumb || !file.thumbnailLink || cached) return;
    void fetchAppsScriptThumbnailUrl(file.thumbnailLink, 200).then((url) => {
      if (active && url) {
        setResolvedScriptThumb(url);
      }
    });
    return () => {
      active = false;
    };
  }, [file.thumbnailLink, isScriptThumb]);

  const clampPan = (x: number, y: number, scale: number) => {
    if (scale <= 1) return {x: 0, y: 0};
    const rect = viewportRef.current?.getBoundingClientRect();
    const maxX = rect ? (rect.width * (scale - 1)) / 2 : 300 * (scale - 1);
    const maxY = rect ? (rect.height * (scale - 1)) / 2 : 300 * (scale - 1);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const applyZoom = (next: number) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +next.toFixed(2)));
    setZoom(clamped);
    setPan((prev) => clampPan(prev.x, prev.y, clamped));
  };

  const resetView = () => {
    setZoom(1);
    setPan({x: 0, y: 0});
  };

  useBackHandler(true, () => {
    onClose();
    return true;
  });

  // Prevent background page scrolling while viewing full-screen.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    setOriginalUrl(null);
    setOriginalBlob(null);
    setIsLoadingOriginal(true);
    setLoadError(null);
    setActionStatus(null);
    setShowDateEditor(false);
    setShowPrivateConfirm(false);
    setDateDraft(currentDateIso || '2025-11-13');
    setDecodeFailed(false);
    setZoom(1);
    setPan({x: 0, y: 0});
    setNaturalDims(
      file.imageMediaMetadata?.width && file.imageMediaMetadata?.height
        ? {width: file.imageMediaMetadata.width, height: file.imageMediaMetadata.height}
        : null,
    );

    fetchDriveFileBlob(token, file, controller.signal)
      .then(({blob, downloadName}) => {
        if (!active) return;
        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;
        setOriginalBlob({blob, downloadName});
        setOriginalUrl(url);
        setIsLoadingOriginal(false);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        if (err instanceof DriveApiError && err.status === 401) {
          onSessionExpired();
          return;
        }
        setLoadError(err instanceof Error ? err.message : 'Unable to load original photo.');
        setIsLoadingOriginal(false);
      });

    return () => {
      active = false;
      controller.abort();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [token, file, onSessionExpired]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && onPrev) {
        onPrev();
      } else if (e.key === 'ArrowRight' && onNext) {
        onNext();
      } else if (e.key === '+' || e.key === '=') {
        applyZoom(zoom + 0.5);
      } else if (e.key === '-') {
        applyZoom(zoom - 0.5);
      } else if (e.key === '0') {
        resetView();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onPrev, onNext, zoom]);

  useEffect(() => {
    if (!actionStatus) return;
    const timer = window.setTimeout(() => setActionStatus(null), 4000);
    return () => window.clearTimeout(timer);
  }, [actionStatus]);

  const handleDownload = async () => {
    setIsDownloading(true);
    setActionStatus(null);
    try {
      const res = originalBlob
        ? await saveBlobToDevice(
            originalBlob.blob,
            originalBlob.downloadName,
            originalBlob.blob.type || file.mimeType,
          )
        : await downloadDriveFile(token, file);
      if (res.savedTo) {
        setActionStatus({
          type: 'info',
          text: `Saved to ${res.savedTo}.`,
        });
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        onSessionExpired();
      } else {
        setActionStatus({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to download original file.',
        });
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePrint = async () => {
    setIsPrinting(true);
    setActionStatus(null);
    try {
      if (originalUrl && !decodeFailed) {
        await printImageUrl(originalUrl, primaryTitle);
      } else {
        const {blob} = originalBlob || (await fetchDriveFileBlob(token, file));
        const tempUrl = URL.createObjectURL(blob);
        await printImageUrl(tempUrl, primaryTitle, () => URL.revokeObjectURL(tempUrl));
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        onSessionExpired();
      } else {
        setActionStatus({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to print this photo.',
        });
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handleShare = async () => {
    setIsSharing(true);
    setActionStatus(null);
    try {
      const resolved = originalBlob
        ? {
            blob: originalBlob.blob,
            downloadName: originalBlob.downloadName,
            previewMime: originalBlob.blob.type || file.mimeType,
          }
        : await fetchDriveFileBlob(token, file);

      const result = await shareFileBlob({
        blob: resolved.blob,
        fileName: resolved.downloadName,
        mimeType: resolved.previewMime,
        title: primaryTitle,
        webViewLink: hideSourceMeta ? undefined : file.webViewLink,
        hideSourceMeta,
      });

      if (result.message) {
        setActionStatus({type: 'info', text: result.message});
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        onSessionExpired();
      } else {
        setActionStatus({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to share this photo.',
        });
      }
    } finally {
      setIsSharing(false);
    }
  };

  const getPinchDist = (e: ReactTouchEvent) => {
    if (e.touches.length < 2) return 0;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: ReactTouchEvent) => {
    if (e.touches.length === 2) {
      pinchStartZoomRef.current = zoom;
      touchStartRef.current = {
        x: 0,
        y: 0,
        dist: getPinchDist(e),
        panX: pan.x,
        panY: pan.y,
      };
    } else if (e.touches.length === 1) {
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        dist: 0,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const handleTouchMove = (e: ReactTouchEvent) => {
    if (e.touches.length === 2 && touchStartRef.current?.dist) {
      const dist = getPinchDist(e);
      if (dist > 0) {
        applyZoom(pinchStartZoomRef.current * (dist / touchStartRef.current.dist));
      }
    } else if (
      e.touches.length === 1 &&
      zoom > 1 &&
      touchStartRef.current &&
      touchStartRef.current.dist === 0
    ) {
      const dx = e.touches[0].clientX - touchStartRef.current.x;
      const dy = e.touches[0].clientY - touchStartRef.current.y;
      setPan(clampPan(touchStartRef.current.panX + dx, touchStartRef.current.panY + dy, zoom));
    }
  };

  const handleTouchEnd = (e: ReactTouchEvent) => {
    if (
      zoom === 1 &&
      touchStartRef.current &&
      touchStartRef.current.dist === 0 &&
      e.changedTouches.length === 1
    ) {
      const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
      const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
      if (Math.abs(dx) > 56 && Math.abs(dy) < 64) {
        if (dx > 0 && onPrev) {
          onPrev();
        } else if (dx < 0 && onNext) {
          onNext();
        }
      }
    }
    touchStartRef.current = null;
  };

  const handleMouseDown = (e: ReactMouseEvent) => {
    if (zoom <= 1 || e.button !== 0) return;
    e.preventDefault();
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: ReactMouseEvent) => {
    if (!dragStartRef.current || zoom <= 1) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      dragStartRef.current.moved = true;
    }
    setPan(clampPan(dragStartRef.current.panX + dx, dragStartRef.current.panY + dy, zoom));
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    window.setTimeout(() => {
      dragStartRef.current = null;
    }, 0);
  };

  const handleWheel = (e: ReactWheelEvent) => {
    if (!e.ctrlKey && zoom === 1 && Math.abs(e.deltaY) < 20) return;
    const delta = e.deltaY < 0 ? 0.3 : -0.3;
    applyZoom(zoom + delta);
  };

  const handleImageClick = () => {
    if (dragStartRef.current?.moved) return;

    const now = Date.now();
    if (now - lastTapRef.current < 270) {
      lastTapRef.current = 0;
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      if (zoom > 1) {
        resetView();
      } else {
        applyZoom(2.2);
      }
      return;
    }

    lastTapRef.current = now;
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
    }
    tapTimerRef.current = window.setTimeout(() => {
      setControlsVisible((v) => !v);
      tapTimerRef.current = null;
    }, 260);
  };

  const sizeStr = formatFileSize(file.size);
  const metaParts = [
    naturalDims ? `${naturalDims.width} × ${naturalDims.height}` : null,
    sizeStr || null,
    originalUrl && !decodeFailed
      ? 'Original'
      : isLoadingOriginal
        ? 'Loading original…'
        : null,
  ].filter(Boolean);

  const activeImageSrc =
    !decodeFailed && originalUrl
      ? originalUrl
      : decodeFailed
        ? fallbackThumb
        : quickPreviewThumb || fallbackThumb;

  const primaryTitle = hideSourceMeta && subtitle ? subtitle : file.name;
  const secondaryLine = hideSourceMeta
    ? metaParts.join(' · ')
    : subtitle || metaParts.join(' · ');

  const hasMultiple = typeof total === 'number' && total > 1;
  const counterText =
    typeof index === 'number' && hasMultiple ? `${index + 1} / ${total}` : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#050505] text-white"
      role="dialog"
      aria-modal="true"
      aria-label={primaryTitle}
    >
      {/* Top Bar — always keep Close, Print, Share, and Download visible */}
      <header className="fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/85 via-black/55 to-transparent px-2.5 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/80 active:scale-95 cursor-pointer"
          >
            <X className="h-5 w-5" strokeWidth={2.1} />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-[13px] font-semibold leading-tight text-white drop-shadow-sm sm:text-sm">
              {primaryTitle}
            </h2>
            {(counterText || secondaryLine) && (
              <p className="mt-0.5 truncate text-[11px] leading-tight text-white/75 tabular-nums">
                {[counterText, secondaryLine].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {canMoveToPrivate && !isPrivateItem && onMoveToPrivate && (
            <button
              type="button"
              onClick={() => {
                setShowDateEditor(false);
                setShowPrivateConfirm((prev) => !prev);
              }}
              disabled={isMovingPrivate}
              aria-label="Move photo to Private"
              title="Move to Private (zayaanapps@gmail.com only)"
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold backdrop-blur-md transition-colors active:scale-95 cursor-pointer disabled:opacity-60 sm:h-10 sm:px-3 ${
                showPrivateConfirm
                  ? 'border-[#d4a24c] bg-[#d4a24c] text-black'
                  : 'border-white/20 bg-black/60 text-white hover:bg-black/85'
              }`}
            >
              <Lock className="h-4 w-4" strokeWidth={2.1} />
              <span className="hidden sm:inline">Private</span>
            </button>
          )}
          {canMoveToPrivate && isPrivateItem && onRestoreFromPrivate && (
            <button
              type="button"
              onClick={() => {
                setShowDateEditor(false);
                setShowPrivateConfirm((prev) => !prev);
              }}
              disabled={isMovingPrivate}
              aria-label="Move photo back to Gallery"
              title="Move back to Zayaan Gallery"
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold backdrop-blur-md transition-colors active:scale-95 cursor-pointer disabled:opacity-60 sm:h-10 sm:px-3 ${
                showPrivateConfirm
                  ? 'border-[#d4a24c] bg-[#d4a24c] text-black'
                  : 'border-white/20 bg-black/60 text-white hover:bg-black/85'
              }`}
            >
              <Unlock className="h-4 w-4" strokeWidth={2.1} />
              <span className="hidden sm:inline">Restore</span>
            </button>
          )}
          {canEditDate && onChangePhotoDate && (
            <button
              type="button"
              onClick={() => {
                setShowPrivateConfirm(false);
                setDateDraft(currentDateIso || '2025-11-13');
                setShowDateEditor((prev) => !prev);
              }}
              disabled={isSavingDate}
              aria-label="Fix photo date and folder"
              title="Fix date & folder"
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold backdrop-blur-md transition-colors active:scale-95 cursor-pointer disabled:opacity-60 sm:h-10 sm:px-3 ${
                showDateEditor
                  ? 'border-[#d4a24c] bg-[#d4a24c] text-black'
                  : 'border-white/20 bg-black/60 text-white hover:bg-black/85'
              }`}
            >
              <Calendar className="h-4 w-4" strokeWidth={2.1} />
              <span className="hidden sm:inline">Fix date</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handlePrint()}
            disabled={isPrinting}
            aria-label="Print photo"
            title="Print"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-2.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/85 active:scale-95 cursor-pointer disabled:opacity-60 sm:h-10 sm:px-3"
          >
            {isPrinting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Printer className="h-4 w-4" strokeWidth={2.1} />
            )}
            <span className="hidden sm:inline">Print</span>
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            disabled={isSharing}
            aria-label="Share photo"
            title="Share"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-2.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/85 active:scale-95 cursor-pointer disabled:opacity-60 sm:h-10 sm:px-3"
          >
            {isSharing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Share2 className="h-4 w-4" strokeWidth={2.1} />
            )}
            <span className="hidden sm:inline">Share</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={isDownloading}
            aria-label="Download original photo"
            title="Download"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-accent/60 bg-accent px-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover active:scale-95 cursor-pointer disabled:opacity-60 sm:h-10 sm:px-3.5"
          >
            {isDownloading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" strokeWidth={2.1} />
            )}
            <span className="hidden sm:inline">Download</span>
          </button>
          {canDelete && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(file)}
              aria-label="Move photo to Trash"
              title="Move to Trash"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-red-400/35 bg-black/60 text-red-300 backdrop-blur-md transition-colors hover:bg-red-500/25 active:scale-95 cursor-pointer sm:h-10 sm:w-10"
            >
              <Trash2 className="h-4 w-4" strokeWidth={2.1} />
            </button>
          )}
          {!hideSourceMeta && file.webViewLink && (
            <a
              href={file.webViewLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open in Google Drive"
              title="Open in Drive"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/90 backdrop-blur-md transition-colors hover:bg-black/80 sm:h-10 sm:w-10"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </header>

      {showPrivateConfirm && canMoveToPrivate && (
        <div className="fixed top-[calc(3.75rem+env(safe-area-inset-top,0px))] left-1/2 z-30 flex w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 flex-col gap-2.5 rounded-2xl border border-white/20 bg-black/90 p-3.5 text-white shadow-xl backdrop-blur-md">
          <div>
            <p className="text-xs font-semibold">
              {isPrivateItem ? 'Move photo back to Zayaan Gallery?' : 'Move photo to Private?'}
            </p>
            <p className="mt-0.5 text-[11px] text-white/75">
              {isPrivateItem
                ? 'Family members will be able to see this photo in Zayaan Gallery again.'
                : 'Only zayaanapps@gmail.com will be able to view this photo.'}
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isMovingPrivate}
              onClick={() => setShowPrivateConfirm(false)}
              className="h-8 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isMovingPrivate}
              onClick={() => {
                const action = isPrivateItem ? onRestoreFromPrivate : onMoveToPrivate;
                if (!action) return;
                setIsMovingPrivate(true);
                void action(file)
                  .then((msg) => {
                    setShowPrivateConfirm(false);
                    if (msg) {
                      setActionStatus({type: 'info', text: msg});
                    }
                  })
                  .catch((err) => {
                    setActionStatus({
                      type: 'error',
                      text:
                        err instanceof Error
                          ? err.message
                          : 'Unable to update photo privacy right now.',
                    });
                  })
                  .finally(() => {
                    setIsMovingPrivate(false);
                  });
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer disabled:opacity-55"
            >
              {isMovingPrivate && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isPrivateItem ? 'Move to Gallery' : 'Move to Private'}</span>
            </button>
          </div>
        </div>
      )}

      {showDateEditor && canEditDate && onChangePhotoDate && (
        <div className="fixed top-[calc(3.75rem+env(safe-area-inset-top,0px))] left-1/2 z-30 flex w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 flex-col gap-2 rounded-2xl border border-white/20 bg-black/90 p-3 text-white shadow-xl backdrop-blur-md">
          <p className="text-xs font-semibold">Move photo to correct date &amp; folder</p>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateDraft}
              disabled={isSavingDate}
              onChange={(e) => setDateDraft(e.target.value)}
              aria-label="Correct photo date"
              className="h-9 flex-1 rounded-xl border border-white/25 bg-white/10 px-2.5 text-xs font-semibold text-white focus:border-[#d4a24c] focus:outline-none"
            />
            <button
              type="button"
              disabled={isSavingDate || !dateDraft}
              onClick={() => {
                setIsSavingDate(true);
                void onChangePhotoDate(file, dateDraft)
                  .then((msg) => {
                    setShowDateEditor(false);
                    setActionStatus({
                      type: 'info',
                      text: msg || 'Photo date & folder updated.',
                    });
                  })
                  .catch((err) => {
                    setActionStatus({
                      type: 'error',
                      text:
                        err instanceof Error ? err.message : 'Unable to move photo date folder.',
                    });
                  })
                  .finally(() => {
                    setIsSavingDate(false);
                  });
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer disabled:opacity-55"
            >
              {isSavingDate && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save &amp; Move</span>
            </button>
          </div>
        </div>
      )}

      {/* Full-screen Interactive Canvas */}
      <div
        ref={viewportRef}
        className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-[#050505] select-none ${
          zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-pointer'
        }`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        {activeImageSrc ? (
          <img
            src={activeImageSrc}
            alt={primaryTitle}
            draggable={false}
            referrerPolicy="no-referrer"
            onClick={handleImageClick}
            onLoad={(e) => {
              if (originalUrl && e.currentTarget.src === originalUrl) {
                setNaturalDims({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                });
              }
            }}
            onError={() => {
              if (originalUrl && !decodeFailed) {
                setDecodeFailed(true);
              }
            }}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
              touchAction: zoom > 1 ? 'none' : 'pan-y pinch-zoom',
            }}
            className={`max-h-full max-w-full object-contain ${
              isDragging ? '' : 'transition-transform duration-150 ease-out'
            } ${isLoadingOriginal && !originalUrl ? 'opacity-80' : 'opacity-100'}`}
          />
        ) : isLoadingOriginal ? (
          <div className="text-center">
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-accent" />
            <p className="mt-2.5 text-xs text-white/75">Loading photo…</p>
          </div>
        ) : (
          <div className="max-w-xs px-4 text-center">
            <p className="text-xs text-[#f2b8ad]">
              {loadError || 'Unable to preview this image format inline.'}
            </p>
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="mt-3 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Download original</span>
            </button>
          </div>
        )}

        {isLoadingOriginal && activeImageSrc && (
          <div className="pointer-events-none fixed top-[calc(4rem+env(safe-area-inset-top,0px))] left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/10 bg-black/70 px-3 py-1 text-[11px] text-white/90 backdrop-blur-md">
            <Loader2 className="h-3 w-3 animate-spin text-accent" />
            <span>Loading full quality…</span>
          </div>
        )}

        {actionStatus && (
          <div
            role={actionStatus.type === 'error' ? 'alert' : 'status'}
            className={`fixed top-[calc(4.25rem+env(safe-area-inset-top,0px))] left-1/2 z-30 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs shadow-lg backdrop-blur-md ${
              actionStatus.type === 'error'
                ? 'border-[#e3c3bc]/40 bg-[#4b1d14]/90 text-[#ffd8d0]'
                : 'border-white/15 bg-black/80 text-white'
            }`}
          >
            <span className="truncate">{actionStatus.text}</span>
            <button
              type="button"
              onClick={() => setActionStatus(null)}
              aria-label="Dismiss notice"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:bg-white/15 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Edge Prev/Next buttons on tablets & desktop (mobile uses swipe + bottom dock) */}
        {onPrev && (
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous photo"
            className={`hidden md:inline-flex fixed left-4 top-1/2 z-20 h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-md transition-all hover:bg-black/80 active:scale-95 cursor-pointer ${
              controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {onNext && (
          <button
            type="button"
            onClick={onNext}
            aria-label="Next photo"
            className={`hidden md:inline-flex fixed right-4 top-1/2 z-20 h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-md transition-all hover:bg-black/80 active:scale-95 cursor-pointer ${
              controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Bottom Floating Control Dock — big easy tap targets */}
      <footer
        className={`fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3 pt-6 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/65 p-1 backdrop-blur-md shadow-lg">
          {onPrev && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous photo"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 active:scale-95 cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {onPrev && <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/15" />}

          <button
            type="button"
            onClick={() => applyZoom(zoom - 0.5)}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-35 active:scale-95 cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={resetView}
            disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
            aria-label="Reset zoom"
            title={zoom > 1 ? 'Tap to reset zoom' : 'Zoom level'}
            className="inline-flex h-10 min-w-[54px] items-center justify-center gap-1 rounded-full px-2 text-xs font-semibold text-white tabular-nums transition-colors hover:bg-white/15 disabled:opacity-75 cursor-pointer"
          >
            {zoom > 1 && <RotateCcw className="h-3 w-3 text-white/80" />}
            <span>{Math.round(zoom * 100)}%</span>
          </button>

          <button
            type="button"
            onClick={() => applyZoom(zoom + 0.5)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-35 active:scale-95 cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          {onNext && <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/15" />}

          {onNext && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Next photo"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 active:scale-95 cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        {!hideSourceMeta && file.folderPath && (
          <div className="flex max-w-full items-center gap-1.5 text-[11px] text-white/75">
            <Folder className="h-3.5 w-3.5 shrink-0 text-[#f2b705]" />
            <span className="truncate">{file.folderPath}</span>
          </div>
        )}
      </footer>
    </div>
  );
}
