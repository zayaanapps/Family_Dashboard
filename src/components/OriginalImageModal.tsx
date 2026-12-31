import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Folder,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {useEffect, useRef, useState, type TouchEvent} from 'react';
import {
  downloadDriveFile,
  DriveApiError,
  fetchDriveFileBlob,
  formatFileSize,
  getSharpThumbnailUrl,
  type DriveFileItem,
} from '../services/driveService';

interface OriginalImageModalProps {
  token: string;
  file: DriveFileItem;
  subtitle?: string;
  index?: number;
  total?: number;
  hideSourceMeta?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onSessionExpired: () => void;
}

export function OriginalImageModal({
  token,
  file,
  subtitle,
  index,
  total,
  hideSourceMeta = false,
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
  const [isDownloading, setIsDownloading] = useState(false);

  const objectUrlRef = useRef<string | null>(null);
  const touchStartRef = useRef<{x: number; y: number; dist: number} | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const lastTapRef = useRef<number>(0);

  const fallbackThumb = getSharpThumbnailUrl(file.thumbnailLink, 2048);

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
    setDecodeFailed(false);
    setZoom(1);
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onPrev, onNext]);

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      if (originalBlob) {
        const url = URL.createObjectURL(originalBlob.blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = originalBlob.downloadName;
        anchor.rel = 'noopener';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } else {
        await downloadDriveFile(token, file);
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        onSessionExpired();
      } else {
        setLoadError(err instanceof Error ? err.message : 'Failed to download original file.');
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const getPinchDist = (e: TouchEvent) => {
    if (e.touches.length < 2) return 0;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      pinchStartZoomRef.current = zoom;
      touchStartRef.current = {x: 0, y: 0, dist: getPinchDist(e)};
    } else if (e.touches.length === 1) {
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        dist: 0,
      };
    }
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2 && touchStartRef.current?.dist) {
      const dist = getPinchDist(e);
      if (dist > 0) {
        const nextZoom = Math.min(
          4,
          Math.max(1, +(pinchStartZoomRef.current * (dist / touchStartRef.current.dist)).toFixed(2)),
        );
        setZoom(nextZoom);
      }
    }
  };

  const handleTouchEnd = (e: TouchEvent) => {
    if (
      zoom === 1 &&
      touchStartRef.current &&
      touchStartRef.current.dist === 0 &&
      e.changedTouches.length === 1
    ) {
      const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
      const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
      if (Math.abs(dx) > 64 && Math.abs(dy) < 60) {
        if (dx > 0 && onPrev) {
          onPrev();
        } else if (dx < 0 && onNext) {
          onNext();
        }
      }
    }
    touchStartRef.current = null;
  };

  const handleImageTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      lastTapRef.current = 0;
      setZoom((z) => (z === 1 ? 2.2 : 1));
    } else {
      lastTapRef.current = now;
    }
  };

  const sizeStr = formatFileSize(file.size);
  const metaParts = [
    naturalDims ? `${naturalDims.width} × ${naturalDims.height}` : null,
    sizeStr || null,
    originalUrl && !decodeFailed ? 'Original quality' : isLoadingOriginal ? 'Loading original…' : null,
  ].filter(Boolean);

  const activeImageSrc = !decodeFailed && originalUrl ? originalUrl : fallbackThumb;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#050505] text-white"
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
    >
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/80 px-2.5 py-2 backdrop-blur-md pt-safe">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/85 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white">{file.name}</h2>
            <p className="truncate text-[11px] text-white/70 tabular-nums">
              {subtitle || metaParts.join(' · ')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(2)))}
            disabled={zoom <= 1}
            aria-label="Zoom out"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/85 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, +(z + 0.5).toFixed(2)))}
            disabled={zoom >= 4}
            aria-label="Zoom in"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/85 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          {zoom > 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              aria-label="Reset zoom"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/85 hover:bg-white/10 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={isDownloading}
            aria-label="Download original file"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer disabled:opacity-60"
          >
            {isDownloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Original</span>
          </button>
          {!hideSourceMeta && file.webViewLink && (
            <a
              href={file.webViewLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open in Google Drive"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white/85 hover:bg-white/10"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </header>

      {/* Canvas */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#050505]"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {activeImageSrc ? (
          <img
            src={activeImageSrc}
            alt={file.name}
            referrerPolicy="no-referrer"
            onClick={handleImageTap}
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
              transform: `scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className={`max-h-full max-w-full select-none object-contain transition-transform duration-150 ${
              isLoadingOriginal && !originalUrl ? 'opacity-75' : 'opacity-100'
            } ${zoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
          />
        ) : isLoadingOriginal ? (
          <div className="text-center">
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-accent" />
            <p className="mt-2.5 text-xs text-white/75">Loading original photo…</p>
          </div>
        ) : (
          <div className="max-w-xs px-4 text-center">
            <p className="text-xs text-[#f2b8ad]">
              {loadError || 'Unable to preview this image format inline.'}
            </p>
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Download original</span>
            </button>
          </div>
        )}

        {isLoadingOriginal && activeImageSrc && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-[11px] text-white/90 backdrop-blur-sm">
            <Loader2 className="h-3 w-3 animate-spin text-accent" />
            <span>Loading original…</span>
          </div>
        )}

        {onPrev && (
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous photo"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/80 cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {onNext && (
          <button
            type="button"
            onClick={onNext}
            aria-label="Next photo"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/80 cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Bottom metadata bar */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/85 px-3.5 py-2.5 text-[11px] text-white/75 backdrop-blur-md pb-safe">
        <div className="flex min-w-0 items-center gap-2 truncate">
          {!hideSourceMeta && file.folderPath && (
            <span className="inline-flex min-w-0 items-center gap-1 truncate text-white/85">
              <Folder className="h-3.5 w-3.5 shrink-0 text-[#f2b705]" />
              <span className="truncate">{file.folderPath}</span>
            </span>
          )}
          {!hideSourceMeta && file.folderPath && metaParts.length > 0 && (
            <span aria-hidden="true">·</span>
          )}
          <span className="truncate tabular-nums">{metaParts.join(' · ')}</span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 tabular-nums text-white/70">
          {zoom > 1 && <span>{Math.round(zoom * 100)}%</span>}
          {typeof index === 'number' && typeof total === 'number' && total > 1 && (
            <span>
              {index + 1} / {total}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
