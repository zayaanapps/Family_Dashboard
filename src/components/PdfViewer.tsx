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
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  zoom,
  onVisible,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);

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
      {threshold: 0.45},
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onVisible]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas || containerWidth <= 0) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({scale: 1});
        const fitWidth = Math.max(containerWidth - 16, 220);
        const fitScale = Math.min(fitWidth / baseViewport.width, 2.2);
        const cssScale = fitScale * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const cssViewport = page.getViewport({scale: cssScale});
        const renderViewport = page.getViewport({scale: cssScale * dpr});

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx || cancelled) return;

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
        // Ignore cancellations when zooming or closing quickly.
      }
    }

    void draw();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, containerWidth, zoom]);

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      className="relative flex justify-center"
    >
      <div className="overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <canvas ref={canvasRef} className="block" />
        {!rendered && (
          <div className="flex h-40 w-56 items-center justify-center bg-surface text-xs text-ink-soft">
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
              disabled={zoom <= 0.75}
              aria-label="Zoom out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Reset zoom"
              className="min-w-[44px] rounded-lg px-1.5 py-1 text-center text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink tabular-nums cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
              disabled={zoom >= 2.5}
              aria-label="Zoom in"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Fit width"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable HiDPI PDF pages */}
      <div
        ref={scrollRef}
        aria-label={`PDF document ${fileName}`}
        className="flex-1 overflow-auto bg-[#e8eceb] px-2 py-3"
      >
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-accent" />
            <p className="text-xs text-ink-muted">Rendering PDF pages…</p>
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
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
