import {parseDateFromFileName} from './photoTimeline';

export type ExtractedDateSource = 'exif' | 'filename' | 'file' | 'today';

export interface ExtractedPhotoCapture {
  dateIso: string; // YYYY-MM-DD
  timeIso: string; // YYYY-MM-DDTHH:mm:ss
  source: ExtractedDateSource;
  sourceLabel: string;
}

const EXIF_SLICE_BYTES = 256 * 1024;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatDateTimeIso(d: Date): string {
  return `${formatDateIso(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function parseExifString(raw: string): Date | null {
  const m = raw
    .trim()
    .match(/^(\d{4}):(\d{2}):(\d{2})(?:[\sT](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = m[4] ? Number(m[4]) : 12;
  const minute = m[5] ? Number(m[5]) : 0;
  const second = m[6] ? Number(m[6]) : 0;

  if (year < 1995 || year > 2045) return null;
  const d = new Date(year, month, day, hour, minute, second);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

function readAscii(view: DataView, offset: number, length: number): string {
  const max = Math.min(view.byteLength, offset + length);
  let out = '';
  for (let i = offset; i < max; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function readIfdTags(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
): {
  dateTimeOriginal?: string;
  dateTimeDigitized?: string;
  dateTime?: string;
  exifIfdPointer?: number;
} {
  const absOffset = tiffStart + ifdOffset;
  if (absOffset < 0 || absOffset + 2 > view.byteLength) return {};

  const entryCount = view.getUint16(absOffset, littleEndian);
  const result: {
    dateTimeOriginal?: string;
    dateTimeDigitized?: string;
    dateTime?: string;
    exifIfdPointer?: number;
  } = {};

  for (let i = 0; i < entryCount; i++) {
    const entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);

    if (tag === 0x8769 && (type === 4 || type === 9)) {
      result.exifIfdPointer = view.getUint32(entryOffset + 8, littleEndian);
      continue;
    }

    if (
      (tag === 0x9003 || tag === 0x9004 || tag === 0x0132) &&
      type === 2 &&
      count > 0 &&
      count <= 64
    ) {
      const valueOffset =
        count <= 4
          ? entryOffset + 8
          : tiffStart + view.getUint32(entryOffset + 8, littleEndian);
      if (valueOffset >= 0 && valueOffset < view.byteLength) {
        const text = readAscii(view, valueOffset, count);
        if (tag === 0x9003) result.dateTimeOriginal = text;
        else if (tag === 0x9004) result.dateTimeDigitized = text;
        else if (tag === 0x0132) result.dateTime = text;
      }
    }
  }

  return result;
}

function parseTiffExif(view: DataView, tiffStart: number): Date | null {
  if (tiffStart + 8 > view.byteLength) return null;
  const endianMark = view.getUint16(tiffStart, false);
  let littleEndian: boolean;
  if (endianMark === 0x4949) {
    littleEndian = true;
  } else if (endianMark === 0x4d4d) {
    littleEndian = false;
  } else {
    return null;
  }

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;
  const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0 = readIfdTags(view, tiffStart, firstIfdOffset, littleEndian);

  let exifSub: ReturnType<typeof readIfdTags> = {};
  if (typeof ifd0.exifIfdPointer === 'number' && ifd0.exifIfdPointer > 0) {
    exifSub = readIfdTags(view, tiffStart, ifd0.exifIfdPointer, littleEndian);
  }

  const candidates = [
    exifSub.dateTimeOriginal,
    exifSub.dateTimeDigitized,
    ifd0.dateTimeOriginal,
    ifd0.dateTime,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const parsed = parseExifString(raw);
    if (parsed) return parsed;
  }
  return null;
}

function extractExifDateFromBuffer(buffer: ArrayBuffer): Date | null {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return null;

  // 1. JPEG: starts with 0xFFD8
  if (view.getUint16(0, false) === 0xffd8) {
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xffda || marker === 0xffd9) break; // SOS / EOI
      if ((marker & 0xff00) !== 0xff00) break;

      const segmentLength = view.getUint16(offset, false);
      if (segmentLength < 2) break;

      if (
        marker === 0xffe1 &&
        offset + 8 <= view.byteLength &&
        readAscii(view, offset + 2, 4) === 'Exif'
      ) {
        const tiffStart = offset + 8;
        const parsed = parseTiffExif(view, tiffStart);
        if (parsed) return parsed;
      }

      offset += segmentLength;
    }
    return null;
  }

  // 2. PNG eXIf chunk: signature 89 50 4E 47
  if (view.getUint32(0, false) === 0x89504e47) {
    let offset = 8;
    while (offset + 12 <= view.byteLength) {
      const chunkLen = view.getUint32(offset, false);
      const chunkType = readAscii(view, offset + 4, 4);
      if (chunkType === 'eXIf') {
        const parsed = parseTiffExif(view, offset + 8);
        if (parsed) return parsed;
      }
      if (chunkType === 'IDAT' || chunkType === 'IEND') break;
      offset += 12 + chunkLen;
    }
    return null;
  }

  // 3. WebP RIFF EXIF chunk: "RIFF....WEBP"
  if (readAscii(view, 0, 4) === 'RIFF' && readAscii(view, 8, 4) === 'WEBP') {
    let offset = 12;
    while (offset + 8 <= view.byteLength) {
      const chunkId = readAscii(view, offset, 4);
      const chunkLen = view.getUint32(offset + 4, true);
      if (chunkId === 'EXIF') {
        const tiffStart =
          readAscii(view, offset + 8, 4) === 'Exif' ? offset + 14 : offset + 8;
        const parsed = parseTiffExif(view, tiffStart);
        if (parsed) return parsed;
      }
      offset += 8 + chunkLen + (chunkLen % 2);
    }
  }

  return null;
}

export async function extractPhotoCaptureDate(file: File): Promise<ExtractedPhotoCapture> {
  // 1. Camera EXIF DateTimeOriginal / CreateDate / DateTime from image bytes (not upload time)
  try {
    const slice = file.slice(0, EXIF_SLICE_BYTES);
    const buf = await slice.arrayBuffer();
    const exifDate = extractExifDateFromBuffer(buf);
    if (exifDate) {
      return {
        dateIso: formatDateIso(exifDate),
        timeIso: formatDateTimeIso(exifDate),
        source: 'exif',
        sourceLabel: 'EXIF date',
      };
    }
  } catch {
    // Fall through to filename / file modified time.
  }

  // 2. Capture date encoded in filename (e.g., IMG_20251112_183045.jpg, PXL_..., Screenshot_...)
  const fromName = parseDateFromFileName(file.name);
  if (fromName) {
    return {
      dateIso: formatDateIso(fromName),
      timeIso: formatDateTimeIso(fromName),
      source: 'filename',
      sourceLabel: 'Filename date',
    };
  }

  // 3. File's original modified timestamp (if present)
  if (file.lastModified && file.lastModified > 0) {
    const d = new Date(file.lastModified);
    if (!Number.isNaN(d.getTime())) {
      return {
        dateIso: formatDateIso(d),
        timeIso: formatDateTimeIso(d),
        source: 'file',
        sourceLabel: 'File date',
      };
    }
  }

  const now = new Date();
  return {
    dateIso: formatDateIso(now),
    timeIso: formatDateTimeIso(now),
    source: 'today',
    sourceLabel: 'Today',
  };
}
