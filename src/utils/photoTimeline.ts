import type {DriveFileItem} from '../services/driveService';

export type DateSource = 'exif' | 'filename' | 'folder' | 'drive';
export type DatePrecision = 'day' | 'month' | 'year';

export interface TimelinePhoto {
  file: DriveFileItem;
  capturedAt: Date;
  dateSource: DateSource;
  datePrecision: DatePrecision;
  dayKey: string;
  monthKey: string;
  monthLabel: string;
  folderName: string;
}

export interface TimelineDayGroup {
  dayKey: string;
  dateLabel: string;
  relativeLabel: string;
  monthKey: string;
  monthLabel: string;
  folderSummary: string;
  datePrecision: DatePrecision;
  photos: TimelinePhoto[];
}

export interface TimelineMonthNav {
  key: string;
  label: string;
  count: number;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const BANGLA_MONTH_REPLACEMENTS: Array<[RegExp, string]> = [
  [/জানুয়ারি|জানুয়ারী|জানুয়ারি|জানুয়ারী/g, 'january'],
  [/ফেব্রুয়ারি|ফেব্রুয়ারী|ফেব্রুয়ারি|ফেব্রুয়ারী/g, 'february'],
  [/মার্চ/g, 'march'],
  [/এপ্রিল/g, 'april'],
  [/জুন/g, 'june'],
  [/জুলাই/g, 'july'],
  [/আগস্ট|অগাস্ট/g, 'august'],
  [/সেপ্টেম্বর/g, 'september'],
  [/অক্টোবর/g, 'october'],
  [/নভেম্বর/g, 'november'],
  [/ডিসেম্বর/g, 'december'],
  [/(?<![\u0980-\u09FF])মে(?![\u0980-\u09FF])/g, 'may'],
];

function normalizeDateText(text: string): string {
  let normalized = text
    .normalize('NFC')
    .replace(/[০-৯]/g, (digit) => BANGLA_DIGITS[digit] ?? digit)
    .replace(/(\d+)\s*(?:ই|শে|লা|রা|ঠা|তম)(?=[\s,.\-_/]|$)/g, '$1');

  for (const [pattern, replacement] of BANGLA_MONTH_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized;
}

function makeSafeLocalDate(
  year: number,
  monthZeroBased: number,
  day: number,
  hour = 12,
  minute = 0,
  second = 0,
): Date | null {
  if (year < 1995 || year > 2045) return null;
  if (monthZeroBased < 0 || monthZeroBased > 11) return null;
  if (day < 1 || day > 31) return null;
  const d = new Date(year, monthZeroBased, day, hour, minute, second);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== monthZeroBased ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

function parseExifTime(raw?: string): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const normalized = trimmed.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
    const ms = Date.parse(normalized);
    if (Number.isFinite(ms)) {
      const parsed = new Date(ms);
      const y = parsed.getFullYear();
      if (y >= 1995 && y <= 2045) return parsed;
    }
  }
  const match = trimmed.match(
    /^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = match[4] ? Number(match[4]) : 12;
  const min = match[5] ? Number(match[5]) : 0;
  const sec = match[6] ? Number(match[6]) : 0;
  return makeSafeLocalDate(year, month, day, hour, min, sec);
}

export function parseDateFromFileName(rawText: string): Date | null {
  const text = normalizeDateText(rawText);
  // 1. YYYY-MM-DD / YYYY_MM_DD / YYYY.MM.DD / YYYYMMDD with optional HH:MM:SS / HH.MM.SS / HHMMSS(mmm)
  const ymd = text.match(
    /(?:^|[^\d])(20\d{2}|199\d)[-_.\/]?(0[1-9]|1[0-2])[-_.\/]?(0[1-9]|[12]\d|3[01])(?:[T _\-]?([01]\d|2[0-3])[:.\-]?([0-5]\d)[:.\-]?([0-5]\d)(?:\d{1,3})?)?(?!\d)/,
  );
  if (ymd) {
    const parsed = makeSafeLocalDate(
      Number(ymd[1]),
      Number(ymd[2]) - 1,
      Number(ymd[3]),
      ymd[4] ? Number(ymd[4]) : 12,
      ymd[5] ? Number(ymd[5]) : 0,
      ymd[6] ? Number(ymd[6]) : 0,
    );
    if (parsed) return parsed;
  }

  // 2. DD-MM-YYYY / DD.MM.YYYY / DD/MM/YYYY
  const dmy = text.match(
    /(?:^|[^\d])(0?[1-9]|[12]\d|3[01])[-_.\/](0?[1-9]|1[0-2])[-_.\/](20\d{2})(?!\d)/,
  );
  if (dmy) {
    const parsed = makeSafeLocalDate(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    if (parsed) return parsed;
  }

  // 2b. DD-MM-YY / DD.MM.YY / DD/MM/YY (e.g. 21-12-26)
  const dmyShort = text.match(
    /(?:^|[^\d])(0?[1-9]|[12]\d|3[01])[-_.\/](0?[1-9]|1[0-2])[-_.\/](\d{2})(?!\d)/,
  );
  if (dmyShort) {
    const yr = 2000 + Number(dmyShort[3]);
    const parsed = makeSafeLocalDate(yr, Number(dmyShort[2]) - 1, Number(dmyShort[1]));
    if (parsed) return parsed;
  }

  // 2c. Unambiguous US MM-DD-YYYY / MM/DD/YYYY (day 13..31 so no conflict with DD-MM-YYYY)
  const mdy = text.match(
    /(?:^|[^\d])(0?[1-9]|1[0-2])[-_.\/](1[3-9]|2\d|3[01])[-_.\/](20\d{2})(?!\d)/,
  );
  if (mdy) {
    const parsed = makeSafeLocalDate(Number(mdy[3]), Number(mdy[1]) - 1, Number(mdy[2]));
    if (parsed) return parsed;
  }

  // 2d. Unambiguous US MM-DD-YY / MM/DD/YY (day 13..31)
  const mdyShort = text.match(
    /(?:^|[^\d])(0?[1-9]|1[0-2])[-_.\/](1[3-9]|2\d|3[01])[-_.\/](\d{2})(?!\d)/,
  );
  if (mdyShort) {
    const yr = 2000 + Number(mdyShort[3]);
    const parsed = makeSafeLocalDate(yr, Number(mdyShort[1]) - 1, Number(mdyShort[2]));
    if (parsed) return parsed;
  }

  // 2e. Compact DDMMYYYY (e.g. photo_13112025.jpg)
  const dmyCompact = text.match(
    /(?:^|[^\d])(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20\d{2})(?!\d)/,
  );
  if (dmyCompact) {
    const parsed = makeSafeLocalDate(
      Number(dmyCompact[3]),
      Number(dmyCompact[2]) - 1,
      Number(dmyCompact[1]),
    );
    if (parsed) return parsed;
  }

  // 3. Named month with day & year ("12 Apr 2025", "21st Dec 2026", "13Nov2025", "Apr 12th, 2025", "12-April-26")
  const dMonthY = text.match(
    /(?:^|[^\w])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[\s\-_,]*([a-zA-Z]{3,9})[\s\-_,]+(20\d{2}|\d{2})(?!\d)/i,
  );
  if (dMonthY) {
    const mIdx = MONTH_NAMES[dMonthY[2].toLowerCase()];
    if (mIdx !== undefined) {
      const rawYear = Number(dMonthY[3]);
      const fullYear = rawYear < 100 ? 2000 + rawYear : rawYear;
      const parsed = makeSafeLocalDate(fullYear, mIdx, Number(dMonthY[1]));
      if (parsed) return parsed;
    }
  }

  const dMonthYCompact = text.match(
    /(?:^|[^\w])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[\s\-_,]*([a-zA-Z]{3,9})(20\d{2})(?!\d)/i,
  );
  if (dMonthYCompact) {
    const mIdx = MONTH_NAMES[dMonthYCompact[2].toLowerCase()];
    if (mIdx !== undefined) {
      const parsed = makeSafeLocalDate(
        Number(dMonthYCompact[3]),
        mIdx,
        Number(dMonthYCompact[1]),
      );
      if (parsed) return parsed;
    }
  }

  const monthDY = text.match(
    /(?:^|[^\w])([a-zA-Z]{3,9})[\s\-_,]*(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[\s\-_,]+(20\d{2}|\d{2})(?!\d)/i,
  );
  if (monthDY) {
    const mIdx = MONTH_NAMES[monthDY[1].toLowerCase()];
    if (mIdx !== undefined) {
      const rawYear = Number(monthDY[3]);
      const fullYear = rawYear < 100 ? 2000 + rawYear : rawYear;
      const parsed = makeSafeLocalDate(fullYear, mIdx, Number(monthDY[2]));
      if (parsed) return parsed;
    }
  }

  // 4. 13-digit Unix millisecond timestamps in filenames (e.g. FB_IMG_1735660800000.jpg)
  const epochMsMatch = text.match(/(?:^|[^\d])(1[4-9]\d{11}|20\d{11})(?!\d)/);
  if (epochMsMatch) {
    const ms = Number(epochMsMatch[1]);
    if (ms >= Date.UTC(2015, 0, 1) && ms <= Date.UTC(2035, 11, 31)) {
      const parsed = new Date(ms);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
  }

  return null;
}

function parseYearFromText(text: string): number | null {
  const match = text.match(/(?:^|[^\d])(20\d{2}|199\d)(?!\d)/);
  if (!match) return null;
  const year = Number(match[1]);
  return year >= 1995 && year <= 2045 ? year : null;
}

function parseMonthYearFromText(
  text: string,
): {year: number; monthZeroBased: number} | null {
  // 1. "November 2025", "Nov-2025", "Nov_2025"
  const monthY = text.match(
    /(?:^|[^\w])([a-zA-Z]{3,9})[\s\-_.,\/]+(20\d{2}|199\d)(?!\d)/,
  );
  if (monthY) {
    const mIdx = MONTH_NAMES[monthY[1].toLowerCase()];
    if (mIdx !== undefined) {
      return {year: Number(monthY[2]), monthZeroBased: mIdx};
    }
  }

  // 2. "2025 November", "2025-Nov", "2025_Nov"
  const yMonth = text.match(
    /(?:^|[^\d])(20\d{2}|199\d)[\s\-_.,\/]+([a-zA-Z]{3,9})(?:[^\w]|$)/,
  );
  if (yMonth) {
    const mIdx = MONTH_NAMES[yMonth[2].toLowerCase()];
    if (mIdx !== undefined) {
      return {year: Number(yMonth[1]), monthZeroBased: mIdx};
    }
  }

  // 3. "2025-11", "2025_11", "2025.11", "2025/11"
  const yNumM = text.match(
    /(?:^|[^\d])(20\d{2}|199\d)[-_.\/](0[1-9]|1[0-2])(?!\d)/,
  );
  if (yNumM) {
    return {year: Number(yNumM[1]), monthZeroBased: Number(yNumM[2]) - 1};
  }

  // 4. "11-2025", "11_2025", "11.2025", "11/2025"
  const numMY = text.match(
    /(?:^|[^\d])(0?[1-9]|1[0-2])[-_.\/](20\d{2}|199\d)(?!\d)/,
  );
  if (numMY) {
    return {year: Number(numMY[2]), monthZeroBased: Number(numMY[1]) - 1};
  }

  return null;
}

function parseDayMonthWithoutYear(
  text: string,
): {monthZeroBased: number; day: number} | null {
  const dMonth = text.match(
    /(?:^|[^\w])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[\s\-_,]+([a-zA-Z]{3,9})(?:[^\w]|$)/i,
  );
  if (dMonth) {
    const mIdx = MONTH_NAMES[dMonth[2].toLowerCase()];
    if (mIdx !== undefined) {
      return {monthZeroBased: mIdx, day: Number(dMonth[1])};
    }
  }

  const monthD = text.match(
    /(?:^|[^\w])([a-zA-Z]{3,9})[\s\-_,]+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?!\d)/i,
  );
  if (monthD) {
    const mIdx = MONTH_NAMES[monthD[1].toLowerCase()];
    if (mIdx !== undefined) {
      return {monthZeroBased: mIdx, day: Number(monthD[2])};
    }
  }

  return null;
}

function parseMonthNameOnly(text: string): number | null {
  const words = text.split(/[^a-zA-Z]+/).filter(Boolean);
  for (const word of words) {
    const mIdx = MONTH_NAMES[word.toLowerCase()];
    if (mIdx !== undefined) return mIdx;
  }
  return null;
}

function getDriveFallbackDate(file: DriveFileItem): Date | null {
  const createdMs = file.createdTime ? Date.parse(file.createdTime) : NaN;
  const modifiedMs = file.modifiedTime ? Date.parse(file.modifiedTime) : NaN;
  if (Number.isFinite(createdMs) && Number.isFinite(modifiedMs)) {
    return new Date(Math.min(createdMs, modifiedMs));
  }
  if (Number.isFinite(createdMs)) return new Date(createdMs);
  if (Number.isFinite(modifiedMs)) return new Date(modifiedMs);
  return null;
}

function parseDateFromFolderPath(
  folderPath: string | undefined,
  driveDate: Date | null,
): {date: Date; source: DateSource; precision: DatePrecision} | null {
  if (!folderPath) return null;
  const segments = folderPath
    .split('›')
    .map((s) => normalizeDateText(s.trim()))
    .filter(Boolean);
  if (segments.length === 0) return null;

  // Walk from deepest subfolder up to parent folders so specific folder dates win.
  const deepestFirst = [...segments].reverse();

  // 1. Full date in any folder name ("12 Nov 2025", "21st Dec 2026", "2025-11-12", "12-11-2025", etc.)
  for (const seg of deepestFirst) {
    const full = parseDateFromFileName(seg);
    if (full) {
      return {date: full, source: 'folder', precision: 'day'};
    }
  }

  // 2. Parent folder has a year + child folder has day+month (e.g., "2026 › 21st Dec")
  const parentYear =
    deepestFirst.map(parseYearFromText).find((y): y is number => y !== null) ?? null;
  if (parentYear !== null) {
    for (const seg of deepestFirst) {
      const dm = parseDayMonthWithoutYear(seg);
      if (dm) {
        const parsed = makeSafeLocalDate(parentYear, dm.monthZeroBased, dm.day);
        if (parsed) {
          return {date: parsed, source: 'folder', precision: 'day'};
        }
      }
    }
  }

  // 3. Month + Year in any folder name ("November 2025", "Nov 2025", "2025-11", "11-2025")
  for (const seg of deepestFirst) {
    const my = parseMonthYearFromText(seg);
    if (my) {
      if (
        driveDate &&
        driveDate.getFullYear() === my.year &&
        driveDate.getMonth() === my.monthZeroBased
      ) {
        // Upload date already falls in this folder month — label honestly as upload date.
        return {date: driveDate, source: 'drive', precision: 'day'};
      }
      const parsed = makeSafeLocalDate(my.year, my.monthZeroBased, 1);
      if (parsed) {
        return {date: parsed, source: 'folder', precision: 'month'};
      }
    }
  }

  // 4. Parent folder has a year + child folder has month name (e.g., "2026 › December")
  if (parentYear !== null) {
    for (const seg of deepestFirst) {
      const mIdx = parseMonthNameOnly(seg);
      if (mIdx !== null) {
        if (
          driveDate &&
          driveDate.getFullYear() === parentYear &&
          driveDate.getMonth() === mIdx
        ) {
          return {date: driveDate, source: 'drive', precision: 'day'};
        }
        const parsed = makeSafeLocalDate(parentYear, mIdx, 1);
        if (parsed) {
          return {date: parsed, source: 'folder', precision: 'month'};
        }
      }
    }
    // Year-only folder: keep exact upload date if it already falls in that year (honestly labeled 'drive').
    if (driveDate && driveDate.getFullYear() === parentYear) {
      return {date: driveDate, source: 'drive', precision: 'day'};
    }
    const yearDate = makeSafeLocalDate(parentYear, 0, 1);
    if (yearDate) {
      return {date: yearDate, source: 'folder', precision: 'year'};
    }
  }

  return null;
}

export function resolvePhotoDate(file: DriveFileItem): {
  date: Date;
  source: DateSource;
  precision: DatePrecision;
} {
  const exif = parseExifTime(file.imageMediaMetadata?.time);
  if (exif) {
    return {date: exif, source: 'exif', precision: 'day'};
  }

  const fromName = parseDateFromFileName(file.name);
  if (fromName) {
    return {date: fromName, source: 'filename', precision: 'day'};
  }

  const driveDate = getDriveFallbackDate(file);
  const fromFolder = parseDateFromFolderPath(file.folderPath, driveDate);
  if (fromFolder) {
    return fromFolder;
  }

  if (driveDate) {
    return {date: driveDate, source: 'drive', precision: 'day'};
  }

  return {date: new Date(), source: 'drive', precision: 'day'};
}

export function toDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toMonthKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function calculateCalendarAge(
  startDate: Date,
  endDate: Date,
): {years: number; months: number; days: number; totalDays: number} {
  const start = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate(),
  );
  const end = new Date(
    endDate.getFullYear(),
    endDate.getMonth(),
    endDate.getDate(),
  );

  const totalDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  if (totalDays <= 0) {
    return {years: 0, months: 0, days: 0, totalDays};
  }

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
    days = end.getDate() + Math.max(0, prevMonthLastDay - start.getDate());
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  return {years, months, days, totalDays};
}

export function formatRelativeAge(targetDate: Date, nowInput = new Date()): string {
  const {years, months, days, totalDays} = calculateCalendarAge(targetDate, nowInput);

  if (totalDays < 0) {
    const ahead = Math.abs(totalDays);
    return ahead === 1 ? 'Tomorrow' : `In ${ahead} days`;
  }
  if (totalDays === 0) return 'Today';
  if (totalDays === 1) return 'Yesterday';
  if (totalDays < 30 && years === 0 && months === 0) return `${totalDays} days ago`;

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} yr${years > 1 ? 's' : ''}`);
  if (months > 0) parts.push(`${months} mo`);
  if (days > 0) parts.push(`${days} day${days > 1 ? 's' : ''}`);

  return parts.length > 0 ? `${parts.join(', ')} ago` : 'Today';
}

export function buildTimelinePhotos(files: DriveFileItem[]): TimelinePhoto[] {
  return files.map((file) => {
    const {date, source, precision} = resolvePhotoDate(file);
    const segments = (file.folderPath || '').split('›').map((s) => s.trim()).filter(Boolean);
    const folderName = segments[segments.length - 1] || 'Habibullah Zayaan';
    const dayKey =
      precision === 'day'
        ? toDayKey(date)
        : precision === 'month'
          ? `${toMonthKey(date)}-month`
          : `${date.getFullYear()}-year`;
    const monthKey = precision === 'year' ? `${date.getFullYear()}-year` : toMonthKey(date);
    const monthLabel =
      precision === 'year'
        ? String(date.getFullYear())
        : date.toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
    return {
      file,
      capturedAt: date,
      dateSource: source,
      datePrecision: precision,
      dayKey,
      monthKey,
      monthLabel,
      folderName,
    };
  });
}

export function groupTimelinePhotos(
  items: TimelinePhoto[],
  order: 'newest' | 'oldest',
  now = new Date(),
): {groups: TimelineDayGroup[]; months: TimelineMonthNav[]; orderedPhotos: TimelinePhoto[]} {
  const sorted = [...items].sort((a, b) => {
    const diff = b.capturedAt.getTime() - a.capturedAt.getTime();
    if (diff !== 0) return order === 'newest' ? diff : -diff;
    return a.file.name.localeCompare(b.file.name);
  });

  const groupsMap = new Map<string, TimelineDayGroup>();
  const monthsMap = new Map<string, TimelineMonthNav>();

  for (const item of sorted) {
    const existingMonth = monthsMap.get(item.monthKey);
    if (existingMonth) {
      existingMonth.count += 1;
    } else {
      monthsMap.set(item.monthKey, {
        key: item.monthKey,
        label: item.monthLabel,
        count: 1,
      });
    }

    const existingGroup = groupsMap.get(item.dayKey);
    if (existingGroup) {
      existingGroup.photos.push(item);
    } else {
      const dateLabel =
        item.datePrecision === 'month'
          ? item.capturedAt.toLocaleDateString(undefined, {
              month: 'long',
              year: 'numeric',
            })
          : item.datePrecision === 'year'
            ? String(item.capturedAt.getFullYear())
            : item.capturedAt.toLocaleDateString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              });
      groupsMap.set(item.dayKey, {
        dayKey: item.dayKey,
        dateLabel,
        relativeLabel:
          item.datePrecision === 'day'
            ? formatRelativeAge(item.capturedAt, now)
            : item.datePrecision === 'month'
              ? item.capturedAt.toLocaleDateString(undefined, {month: 'long', year: 'numeric'})
              : String(item.capturedAt.getFullYear()),
        monthKey: item.monthKey,
        monthLabel: item.monthLabel,
        folderSummary: item.folderName,
        datePrecision: item.datePrecision,
        photos: [item],
      });
    }
  }

  for (const group of groupsMap.values()) {
    const uniqueFolders = Array.from(new Set(group.photos.map((p) => p.folderName)));
    group.folderSummary =
      uniqueFolders.length <= 2
        ? uniqueFolders.join(' · ')
        : `${uniqueFolders[0]} +${uniqueFolders.length - 1} folders`;
  }

  return {
    groups: Array.from(groupsMap.values()),
    months: Array.from(monthsMap.values()),
    orderedPhotos: sorted,
  };
}
