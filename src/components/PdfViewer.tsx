import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
if (
  typeof window !== 'undefined' &&
  typeof Worker !== 'undefined' &&
  !pdfjsLib.GlobalWorkerOptions.workerPort
) {
  try {
    pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(
      new URL('../workers/pdfWorker.ts', import.meta.url),
      {type: 'module'},
    );
  } catch {
    // Fall back to workerSrc if module worker creation is restricted.
  }
}

interface PdfViewerProps {
  blobUrl: string;
  fileName: string;
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  containerWidth: number;
  zoom: number;
  onVisible: (page: number) => void;
  onDoubleTap: (clientX: number, clientY: number) => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;
const MAX_CANVAS_PIXELS = 12_500_000;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  zoom,
  onVisible,
  onDoubleTap,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastTapRef = useRef<{time: number; x: number; y: number}>({time: 0, x: 0, y: 0});
  const [rendered, setRendered] = useState(false);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 2);
  const [boxSize, setBoxSize] = useState<{width: number; height: number}>({
    width: Math.max(containerWidth - 16, 220),
    height: Math.round(Math.max(containerWidth - 16, 220) * 1.414),
  });

  // Track active visibility for page counter.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            onVisible(pageNumber);
          }
        }
      },
      {threshold: 0.35},
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onVisible]);

  // Pre-render pages near the viewport while releasing far-offscreen canvases to preserve mobile RAM.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setShouldRender(entry.isIntersecting);
        }
      },
      {rootMargin: '850px 0px'},
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function draw() {
      const canvas = canvasRef.current;
      if (containerWidth <= 0) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({scale: 1});
        const fitWidth = Math.max(containerWidth - 16, 220);
        const fitScale = Math.min(fitWidth / baseViewport.width, 2.5);
        const cssScale = fitScale * zoom;
        const cssViewport = page.getViewport({scale: cssScale});

        const cssW = Math.max(1, Math.floor(cssViewport.width));
        const cssH = Math.max(1, Math.floor(cssViewport.height));
        setBoxSize({width: cssW, height: cssH});

        if (!shouldRender || !canvas) {
          if (!shouldRender && canvas) {
            canvas.width = 0;
            canvas.height = 0;
            setRendered(false);
          }
          return;
        }

        // Minimum 2.5x supersampling (up to 3.5x on high-DPI phones) bounded by safe canvas pixel cap.
        const nativeDpr = window.devicePixelRatio || 1;
        const targetDpr = Math.min(Math.max(nativeDpr, 2.5), 3.5);
        const maxSafeDpr = Math.sqrt(MAX_CANVAS_PIXELS / (cssW * cssH));
        const renderScaleFactor = Math.max(1, Math.min(targetDpr, maxSafeDpr));

        const renderViewport = page.getViewport({scale: cssScale * renderScaleFactor});

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const ctx = canvas.getContext('2d', {alpha: false});
        if (!ctx || cancelled) return;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        await renderTask.promise;
        if (!cancelled) {
          setRendered(true);
        }
      } catch {
        // Ignore cancellations when zooming, scrolling rapidly, or closing.
      }
    }

    void draw();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, containerWidth, zoom, shouldRender]);

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const now = Date.now();
    const prev = lastTapRef.current;
    const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
    if (now - prev.time < 320 && dist < 44) {
      lastTapRef.current = {time: 0, x: 0, y: 0};
      onDoubleTap(e.clientX, e.clientY);
    } else {
      lastTapRef.current = {time: now, x: e.clientX, y: e.clientY};
    }
  };

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      onClick={handleClick}
      className="relative flex justify-center"
    >
      <div
        className="relative overflow-hidden rounded-lg border border-[#c4d0ce] bg-white shadow-sm"
        style={{width: `${boxSize.width}px`, minHeight: `${boxSize.height}px`}}
      >
        <canvas ref={canvasRef} className="block" />
        {!rendered && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface text-xs text-ink-soft">
            Page {pageNumber}
          </div>
        )}
      </div>
    </div>
  );
}

export function PdfViewer({blobUrl, fileName}: PdfViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(360);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDraggingPan, setIsDraggingPan] = useState(false);

  // Live pinch preview (CSS scale during 2-finger pinch; commits to crisp PDF.js zoom on release).
  const [pinchPreview, setPinchPreview] = useState<{
    ratio: number;
    originX: number;
    originY: number;
  } | null>(null);

  const pendingScrollAnchorRef = useRef<{
    ratio: number;
    viewX: number;
    viewY: number;
    prevScrollLeft: number;
    prevScrollTop: number;
  } | null>(null);

  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    ratio: number;
    originX: number;
    originY: number;
    viewX: number;
    viewY: number;
  } | null>(null);

  const dragPanRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateWidth = () => {
      setContainerWidth(el.clientWidth || 360);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError(null);
    setCurrentPage(1);
    setNumPages(0);
    setZoom(1);
    setPinchPreview(null);
    pendingScrollAnchorRef.current = null;

    const loadingTask = pdfjsLib.getDocument({url: blobUrl});
    loadingTask.promise
      .then((doc) => {
        if (!active) {
          void loadingTask.destroy().catch(() => {});
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError('Could not render this PDF inline. Tap Download to open it on your device.');
        setLoading(false);
      });

    return () => {
      active = false;
      void loadingTask.destroy().catch(() => {});
      setPdfDoc(null);
    };
  }, [blobUrl]);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const el = scrollRef.current;
      const nextZoom = clampZoom(nextZoomRaw);
      if (nextZoom === zoom) return;

      if (el) {
        const rect = el.getBoundingClientRect();
        const viewX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
        const viewY = clientY !== undefined ? clientY - rect.top : rect.height / 2;
        pendingScrollAnchorRef.current = {
          ratio: nextZoom / zoom,
          viewX,
          viewY,
          prevScrollLeft: el.scrollLeft,
          prevScrollTop: el.scrollTop,
        };
      }
      setZoom(nextZoom);
    },
    [zoom],
  );

  // Preserve the focal reading point smoothly whenever zoom commits.
  useLayoutEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    const el = scrollRef.current;
    if (!anchor || !el) return;
    pendingScrollAnchorRef.current = null;
    el.scrollLeft = Math.max(0, (anchor.prevScrollLeft + anchor.viewX) * anchor.ratio - anchor.viewX);
    el.scrollTop = Math.max(0, (anchor.prevScrollTop + anchor.viewY) * anchor.ratio - anchor.viewY);
  }, [zoom]);

  const jumpToPage = useCallback(
    (target: number) => {
      const clamped = Math.max(1, Math.min(numPages, target));
      setCurrentPage(clamped);
      const node = scrollRef.current?.querySelector(`[data-pdf-page="${clamped}"]`);
      if (node && 'scrollIntoView' in node) {
        node.scrollIntoView({behavior: 'smooth', block: 'start'});
      }
    },
    [numPages],
  );

  // Keyboard navigation for zoom & pages.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        applyZoomAtPoint(zoom + ZOOM_STEP);
      } else if (e.key === '-') {
        e.preventDefault();
        applyZoomAtPoint(zoom - ZOOM_STEP);
      } else if (e.key === '0') {
        e.preventDefault();
        applyZoomAtPoint(1);
      } else if (e.key === 'PageDown' || (e.key === 'ArrowRight' && zoom <= 1)) {
        jumpToPage(currentPage + 1);
      } else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && zoom <= 1)) {
        jumpToPage(currentPage - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyZoomAtPoint, zoom, jumpToPage, currentPage]);

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 2) return;
    const el = scrollRef.current;
    if (!el) return;
    const t1 = e.touches[0];
    const t2 = e.touches[1];
    const startDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    if (startDist < 8) return;

    const rect = el.getBoundingClientRect();
    const midClientX = (t1.clientX + t2.clientX) / 2;
    const midClientY = (t1.clientY + t2.clientY) / 2;
    const viewX = midClientX - rect.left;
    const viewY = midClientY - rect.top;
    const originX = el.scrollLeft + viewX;
    const originY = el.scrollTop + viewY;

    pinchStateRef.current = {
      startDist,
      startZoom: zoom,
      ratio: 1,
      originX,
      originY,
      viewX,
      viewY,
    };
    setPinchPreview({ratio: 1, originX, originY});
  };

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    const pinch = pinchStateRef.current;
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const t1 = e.touches[0];
    const t2 = e.touches[1];
    const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    const targetZoom = clampZoom(pinch.startZoom * (dist / pinch.startDist));
    const ratio = targetZoom / pinch.startZoom;
    pinch.ratio = ratio;
    setPinchPreview({ratio, originX: pinch.originX, originY: pinch.originY});
  };

  const commitPinch = () => {
    const pinch = pinchStateRef.current;
    if (!pinch) return;
    pinchStateRef.current = null;
    setPinchPreview(null);

    const nextZoom = clampZoom(pinch.startZoom * pinch.ratio);
    if (nextZoom !== zoom) {
      const el = scrollRef.current;
      if (el) {
        pendingScrollAnchorRef.current = {
          ratio: nextZoom / zoom,
          viewX: pinch.viewX,
          viewY: pinch.viewY,
          prevScrollLeft: el.scrollLeft,
          prevScrollTop: el.scrollTop,
        };
      }
      setZoom(nextZoom);
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    applyZoomAtPoint(zoom + delta, e.clientX, e.clientY);
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || zoom <= 1 || e.button !== 0) return;
    dragPanRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setIsDraggingPan(true);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const drag = dragPanRef.current;
    const el = scrollRef.current;
    if (!drag || !el) return;
    el.scrollLeft = drag.scrollLeft - (e.clientX - drag.startX);
    el.scrollTop = drag.scrollTop - (e.clientY - drag.startY);
  };

  const endMousePan = () => {
    if (dragPanRef.current) {
      dragPanRef.current = null;
      setIsDraggingPan(false);
    }
  };

  const displayPercent = Math.round(
    (pinchPreview ? clampZoom(zoom * pinchPreview.ratio) : zoom) * 100,
  );

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      {/* Compact Android-friendly PDF toolbar */}
      {numPages > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#c4d0ce] bg-surface px-2.5 py-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => jumpToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted hover:border-accent/45 hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="inline-flex items-center gap-1 rounded-lg border border-[#c4d0ce] bg-canvas px-1.5 py-0.5 text-xs font-semibold text-ink tabular-nums">
              <select
                aria-label="Jump to page"
                value={currentPage}
                onChange={(e) => jumpToPage(Number(e.target.value))}
                className="h-6 bg-transparent text-xs font-semibold text-ink focus:outline-none cursor-pointer tabular-nums"
              >
                {Array.from({length: numPages}, (_, i) => i + 1).map((pageNum) => (
                  <option key={pageNum} value={pageNum}>
                    {pageNum}
                  </option>
                ))}
              </select>
              <span className="text-[11px] font-medium text-ink-muted">/ {numPages}</span>
            </div>

            <button
              type="button"
              onClick={() => jumpToPage(currentPage + 1)}
              disabled={currentPage >= numPages}
              aria-label="Next page"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted hover:border-accent/45 hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => applyZoomAtPoint(zoom - ZOOM_STEP)}
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted hover:border-accent/45 hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyZoomAtPoint(1)}
              title="Reset zoom to fit width"
              className={`inline-flex h-8 min-w-[48px] items-center justify-center rounded-lg border px-1.5 text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                zoom !== 1
                  ? 'border-accent/35 bg-accent-soft text-accent'
                  : 'border-[#c4d0ce] bg-canvas text-ink-muted hover:text-ink'
              }`}
            >
              {displayPercent}%
            </button>
            <button
              type="button"
              onClick={() => applyZoomAtPoint(zoom + ZOOM_STEP)}
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted hover:border-accent/45 hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => applyZoomAtPoint(1)}
                aria-label="Fit width"
                title="Fit width"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted hover:border-accent/45 hover:text-ink cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable supersampled HiDPI PDF pages with 2-finger pinch & drag-pan */}
      <div
        ref={scrollRef}
        aria-label={`PDF document ${fileName}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={commitPinch}
        onTouchCancel={commitPinch}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endMousePan}
        onMouseLeave={endMousePan}
        className={`min-h-0 flex-1 overflow-auto overscroll-contain bg-[#e8eceb] px-2 py-3 select-none ${
          zoom > 1 ? (isDraggingPan ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
        style={{touchAction: 'pan-x pan-y'}}
      >
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-accent" />
            <p className="text-xs text-ink-muted">Rendering crisp original PDF…</p>
          </div>
        ) : error ? (
          <div className="flex h-64 flex-col items-center justify-center px-4 text-center">
            <p className="max-w-xs text-xs text-[#9b3d2b]">{error}</p>
          </div>
        ) : pdfDoc ? (
          <div
            className="flex min-w-full w-max flex-col items-center gap-3 pb-4"
            style={
              pinchPreview
                ? {
                    transform: `scale(${pinchPreview.ratio})`,
                    transformOrigin: `${pinchPreview.originX}px ${pinchPreview.originY}px`,
                    willChange: 'transform',
                  }
                : undefined
            }
          >
            {Array.from({length: numPages}, (_, i) => (
              <PdfPageCanvas
                key={`${blobUrl}-p-${i + 1}`}
                pdfDoc={pdfDoc}
                pageNumber={i + 1}
                containerWidth={containerWidth}
                zoom={zoom}
                onVisible={setCurrentPage}
                onDoubleTap={(clientX, clientY) =>
                  applyZoomAtPoint(zoom === 1 ? 2 : 1, clientX, clientY)
                }
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
