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
import {useEffect, useRef, useState} from 'react';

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
  onToggleDoubleTapZoom: () => void;
}

const MAX_CANVAS_PIXELS = 12_500_000;

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  zoom,
  onVisible,
  onToggleDoubleTapZoom,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastTapRef = useRef<number>(0);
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
      {threshold: 0.4},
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
      {rootMargin: '750px 0px'},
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

  const handleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      lastTapRef.current = 0;
      onToggleDoubleTapZoom();
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      onClick={handleTap}
      className="relative flex justify-center"
    >
      <div
        className="relative overflow-hidden rounded-lg border border-line bg-white shadow-sm"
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

  const jumpToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(numPages, target));
    setCurrentPage(clamped);
    const node = scrollRef.current?.querySelector(`[data-pdf-page="${clamped}"]`);
    if (node && 'scrollIntoView' in node) {
      node.scrollIntoView({behavior: 'smooth', block: 'start'});
    }
  };

  return (
    <div className="flex h-full w-full flex-col">
      {/* Compact Android-friendly PDF toolbar */}
      {numPages > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-2.5 py-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => jumpToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[60px] text-center text-xs font-medium text-ink tabular-nums">
              {currentPage} / {numPages}
            </span>
            <button
              type="button"
              onClick={() => jumpToPage(currentPage + 1)}
              disabled={currentPage >= numPages}
              aria-label="Next page"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.5).toFixed(2)))}
              disabled={zoom <= 0.75}
              aria-label="Zoom out"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Reset zoom"
              className="min-w-[46px] rounded-lg px-1.5 py-1 text-center text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink tabular-nums cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, +(z + 0.5).toFixed(2)))}
              disabled={zoom >= 4}
              aria-label="Zoom in"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Fit width"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable supersampled HiDPI PDF pages */}
      <div
        ref={scrollRef}
        aria-label={`PDF document ${fileName}`}
        className="flex-1 overflow-auto bg-[#e8eceb] px-2 py-3"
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
          <div className="mx-auto flex w-fit flex-col gap-3 pb-4">
            {Array.from({length: numPages}, (_, i) => (
              <PdfPageCanvas
                key={`${blobUrl}-p-${i + 1}`}
                pdfDoc={pdfDoc}
                pageNumber={i + 1}
                containerWidth={containerWidth}
                zoom={zoom}
                onVisible={setCurrentPage}
                onToggleDoubleTapZoom={() => setZoom((z) => (z === 1 ? 2 : 1))}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
