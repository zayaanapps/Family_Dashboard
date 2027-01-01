import {
  fetchDriveFileBlob,
  type DriveFileCategory,
  type DriveFileItem,
} from '../services/driveService';

const PRINT_SHEET_ID = 'app-print-sheet';
const NATIVE_STAGE_CHUNK_BYTES = 1_572_864; // 1.5 MiB per Capacitor bridge chunk

interface NativeFileActionsPlugin {
  beginStaging(): Promise<{sessionId: string}>;
  appendStaging(options: {sessionId: string; base64Chunk: string}): Promise<void>;
  discardStaging(options: {sessionId: string}): Promise<void>;
  commitDownload(options: {
    sessionId: string;
    fileName: string;
    mimeType?: string;
  }): Promise<{saved?: boolean; fileName?: string; location?: string}>;
  commitShare(options: {
    sessionId: string;
    fileName: string;
    mimeType?: string;
    title?: string;
  }): Promise<{shared?: boolean}>;
  commitPrintPdf(options: {
    sessionId: string;
    jobName: string;
  }): Promise<{started?: boolean}>;
  printWebView(options: {jobName: string}): Promise<{started?: boolean}>;
}

function getNativeFileActionsPlugin(): NativeFileActionsPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeFileActions?: NativeFileActionsPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeFileActions;
  if (
    win.Capacitor?.isNativePlatform?.() &&
    plugin &&
    typeof plugin.beginStaging === 'function' &&
    typeof plugin.commitDownload === 'function' &&
    typeof plugin.commitShare === 'function'
  ) {
    return plugin;
  }
  return null;
}

function blobSliceToBase64(slice: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => {
      reject(reader.error || new Error('Unable to read file data.'));
    };
    reader.readAsDataURL(slice);
  });
}

async function stageBlobToNative(
  plugin: NativeFileActionsPlugin,
  blob: Blob,
): Promise<string> {
  const {sessionId} = await plugin.beginStaging();
  try {
    if (blob.size > 0) {
      for (let offset = 0; offset < blob.size; offset += NATIVE_STAGE_CHUNK_BYTES) {
        const chunk = blob.slice(offset, offset + NATIVE_STAGE_CHUNK_BYTES);
        const base64Chunk = await blobSliceToBase64(chunk);
        await plugin.appendStaging({sessionId, base64Chunk});
      }
    }
    return sessionId;
  } catch (err) {
    void plugin.discardStaging({sessionId}).catch(() => {});
    throw err;
  }
}

export interface ShareActionResult {
  status: 'shared' | 'copied' | 'downloaded' | 'cancelled';
  message?: string;
}

export interface DownloadActionResult {
  fileName: string;
  savedTo?: string;
}

export function isFilePrintable(category: DriveFileCategory, mimeType?: string): boolean {
  if (
    category === 'pdf' ||
    category === 'image' ||
    category === 'doc' ||
    category === 'sheet' ||
    category === 'slide'
  ) {
    return true;
  }
  return Boolean(mimeType && mimeType.startsWith('text/'));
}

export function triggerBlobDownload(blob: Blob, downloadName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = downloadName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

export async function saveBlobToDevice(
  blob: Blob,
  downloadName: string,
  mimeType?: string,
): Promise<DownloadActionResult> {
  const native = getNativeFileActionsPlugin();
  if (native) {
    const sessionId = await stageBlobToNative(native, blob);
    const res = await native.commitDownload({
      sessionId,
      fileName: downloadName,
      mimeType: mimeType || blob.type || undefined,
    });
    return {
      fileName: res.fileName || downloadName,
      savedTo: res.location || 'Downloads',
    };
  }

  triggerBlobDownload(blob, downloadName);
  return {fileName: downloadName};
}

export async function shareFileBlob(options: {
  blob: Blob;
  fileName: string;
  mimeType?: string;
  title?: string;
  webViewLink?: string;
  hideSourceMeta?: boolean;
}): Promise<ShareActionResult> {
  const {blob, fileName, mimeType, title, webViewLink, hideSourceMeta = false} = options;
  const effectiveMime = mimeType || blob.type || 'application/octet-stream';
  const shareTitle = title || fileName;

  const native = getNativeFileActionsPlugin();
  if (native) {
    const sessionId = await stageBlobToNative(native, blob);
    await native.commitShare({
      sessionId,
      fileName,
      mimeType: effectiveMime,
      title: shareTitle,
    });
    return {status: 'shared'};
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const shareFile = new File([blob], fileName, {type: effectiveMime});
    let canShareFiles = false;
    try {
      canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({files: [shareFile]}) : false;
    } catch {
      canShareFiles = false;
    }

    if (canShareFiles) {
      try {
        await navigator.share({files: [shareFile], title: shareTitle});
        return {status: 'shared'};
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return {status: 'cancelled'};
        }
      }
    }

    if (!hideSourceMeta && webViewLink) {
      try {
        await navigator.share({title: shareTitle, url: webViewLink});
        return {status: 'shared'};
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return {status: 'cancelled'};
        }
      }
    }
  }

  if (!hideSourceMeta && webViewLink && typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(webViewLink);
      return {status: 'copied', message: 'Link copied to clipboard to share.'};
    } catch {
      // Fall through to saving a local copy if clipboard write is blocked.
    }
  }

  triggerBlobDownload(blob, fileName);
  return {
    status: 'downloaded',
    message: 'File downloaded so you can share it from your device.',
  };
}

function clearPrintSheet(): void {
  document.body.classList.remove('is-printing-sheet');
  const existing = document.getElementById(PRINT_SHEET_ID);
  if (existing) {
    existing.remove();
  }
}

async function mountAndPrintSheet(
  nodes: HTMLElement[],
  jobName: string,
  onDispose?: () => void,
): Promise<void> {
  clearPrintSheet();

  const sheet = document.createElement('div');
  sheet.id = PRINT_SHEET_ID;
  sheet.className = 'app-print-sheet';
  sheet.setAttribute('aria-hidden', 'true');
  for (const node of nodes) {
    sheet.appendChild(node);
  }

  document.body.appendChild(sheet);
  document.body.classList.add('is-printing-sheet');

  let cleaned = false;
  let fallbackTimer = 0;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('afterprint', cleanup);
    window.clearTimeout(fallbackTimer);
    clearPrintSheet();
    onDispose?.();
  };

  const native = getNativeFileActionsPlugin();
  if (native && typeof native.printWebView === 'function') {
    fallbackTimer = window.setTimeout(cleanup, 20_000);
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    try {
      await native.printWebView({jobName});
    } catch (err) {
      cleanup();
      throw err;
    }
    return;
  }

  window.addEventListener('afterprint', cleanup, {once: true});
  fallbackTimer = window.setTimeout(cleanup, 120_000);

  window.requestAnimationFrame(() => {
    try {
      window.print();
    } catch {
      cleanup();
    }
  });
}

function waitForImageElement(img: HTMLImageElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(resolve, resolve);
      } else {
        resolve();
      }
      return;
    }
    const handleLoad = () => {
      cleanup();
      if (typeof img.decode === 'function') {
        img.decode().then(resolve, resolve);
      } else {
        resolve();
      }
    };
    const handleError = () => {
      cleanup();
      reject(new Error('Could not load image for printing.'));
    };
    const cleanup = () => {
      img.removeEventListener('load', handleLoad);
      img.removeEventListener('error', handleError);
    };
    img.addEventListener('load', handleLoad);
    img.addEventListener('error', handleError);
  });
}

export async function printImageUrl(
  src: string,
  title?: string,
  onDispose?: () => void,
): Promise<void> {
  const img = document.createElement('img');
  img.className = 'app-print-image';
  img.alt = title || 'Printable image';
  img.referrerPolicy = 'no-referrer';
  img.src = src;

  await waitForImageElement(img);
  await mountAndPrintSheet([img], title || 'Photo', onDispose);
}

export async function printPdfUrl(
  pdfUrl: string,
  title?: string,
  onDispose?: () => void,
): Promise<void> {
  const native = getNativeFileActionsPlugin();
  if (native && typeof native.commitPrintPdf === 'function') {
    const res = await fetch(pdfUrl);
    const pdfBlob = await res.blob();
    const sessionId = await stageBlobToNative(native, pdfBlob);
    try {
      await native.commitPrintPdf({
        sessionId,
        jobName: title || 'Document.pdf',
      });
    } finally {
      onDispose?.();
    }
    return;
  }

  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  }

  const loadingTask = pdfjsLib.getDocument({url: pdfUrl});
  try {
    const pdfDoc = await loadingTask.promise;
    const pageImages: HTMLImageElement[] = [];

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({scale: 1});
      const printScale = Math.max(1.5, Math.min(2.4, 1500 / Math.max(baseViewport.width, 1)));
      const viewport = page.getViewport({scale: printScale});

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      const ctx = canvas.getContext('2d', {alpha: false});
      if (!ctx) {
        throw new Error('Could not prepare PDF page for printing.');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({canvas, canvasContext: ctx, viewport}).promise;
      const dataUrl = canvas.toDataURL('image/png');
      canvas.width = 0;
      canvas.height = 0;

      const img = document.createElement('img');
      img.className = 'app-print-pdf-page';
      img.alt = `${title || 'PDF'} — Page ${pageNum}`;
      img.src = dataUrl;
      await waitForImageElement(img);
      pageImages.push(img);
    }

    await mountAndPrintSheet(pageImages, title || 'Document', onDispose);
  } finally {
    void loadingTask.destroy().catch(() => {});
  }
}

export async function printTextContent(
  text: string,
  title?: string,
  onDispose?: () => void,
): Promise<void> {
  const pre = document.createElement('pre');
  pre.className = 'app-print-text';
  pre.textContent = text;
  await mountAndPrintSheet([pre], title || 'Document', onDispose);
}

export async function printDriveItem(
  token: string,
  file: DriveFileItem,
  cached?: {blob?: Blob | null; previewMime?: string; url?: string | null},
): Promise<void> {
  if (!isFilePrintable(file.category, cached?.previewMime || file.mimeType)) {
    throw new Error('This file type cannot be printed directly. Download it first.');
  }

  let blob = cached?.blob || null;
  let previewMime = cached?.previewMime || file.mimeType;
  let objectUrl = cached?.url || null;
  let ownsObjectUrl = false;

  if (!blob && objectUrl && objectUrl.startsWith('blob:')) {
    try {
      const res = await fetch(objectUrl);
      blob = await res.blob();
    } catch {
      blob = null;
    }
  }

  if (!blob) {
    const fetched = await fetchDriveFileBlob(token, file);
    blob = fetched.blob;
    previewMime = fetched.previewMime;
  }

  if (previewMime === 'application/pdf') {
    const native = getNativeFileActionsPlugin();
    if (native && typeof native.commitPrintPdf === 'function') {
      const sessionId = await stageBlobToNative(native, blob);
      await native.commitPrintPdf({sessionId, jobName: file.name});
      return;
    }

    if (!objectUrl) {
      objectUrl = URL.createObjectURL(blob);
      ownsObjectUrl = true;
    }
    const disposeUrl = ownsObjectUrl ? objectUrl : null;
    await printPdfUrl(objectUrl, file.name, () => {
      if (disposeUrl) URL.revokeObjectURL(disposeUrl);
    });
    return;
  }

  if (previewMime.startsWith('image/')) {
    if (!objectUrl) {
      objectUrl = URL.createObjectURL(blob);
      ownsObjectUrl = true;
    }
    const disposeUrl = ownsObjectUrl ? objectUrl : null;
    await printImageUrl(objectUrl, file.name, () => {
      if (disposeUrl) URL.revokeObjectURL(disposeUrl);
    });
    return;
  }

  if (previewMime.startsWith('text/')) {
    const text = await blob.text();
    await printTextContent(text, file.name);
    return;
  }

  throw new Error('This file type cannot be printed directly. Download it first.');
}
