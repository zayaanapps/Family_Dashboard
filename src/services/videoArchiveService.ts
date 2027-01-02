import {
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import {getApp, getApps, initializeApp} from 'firebase/app';
import {familyFirebaseConfig} from '../config/firebase';
import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';

export const VIDEO_ARCHIVE_STORAGE_KEY = 'family_video_archive_v1';
export const YOUTUBE_DAILY_UPLOAD_CAP = 6;

const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const YOUTUBE_UPLOAD_ENDPOINT =
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

export type VideoArchiveStatus = 'pending' | 'uploaded' | 'skipped';

export interface VideoArchiveItem {
  id: string;
  title: string;
  filename: string;
  folder: string; // e.g. "Photos_Vault/2025/2025-05" or "2025-05"
  sizeMb: number;
  dateIso: string; // YYYY-MM-DD
  youtubeId: string; // empty when pending
  status: VideoArchiveStatus;
  driveFileId?: string;
  uploadedAt?: string;
}

export interface VideoArchiveData {
  items: VideoArchiveItem[];
  playlistUrl: string;
  dailyUploadDate: string; // YYYY-MM-DD
  dailyUploadCount: number;
  updatedAtIso: string;
}

export interface YouTubeSession {
  accessToken: string;
  email: string | null;
  hasDriveAccess: boolean;
  connectedAt: number;
}

// Strictly in-memory token — never persisted to localStorage/sessionStorage.
let memoryYouTubeSession: YouTubeSession | null = null;

export function getMemoryYouTubeSession(): YouTubeSession | null {
  return memoryYouTubeSession;
}

export function clearMemoryYouTubeSession(): void {
  memoryYouTubeSession = null;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createEmptyVideoArchive(): VideoArchiveData {
  return {
    items: [],
    playlistUrl: '',
    dailyUploadDate: getTodayIso(),
    dailyUploadCount: 0,
    updatedAtIso: '',
  };
}

export function generateVideoItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vid_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function normalizeVideoArchiveItem(raw: unknown): VideoArchiveItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<VideoArchiveItem>;
  const filename = typeof obj.filename === 'string' ? obj.filename.trim() : '';
  const title = typeof obj.title === 'string' ? obj.title.trim() : filename;
  const youtubeId = extractYouTubeVideoId(typeof obj.youtubeId === 'string' ? obj.youtubeId : '') || '';
  if (!title && !filename && !youtubeId) return null;

  const sizeMbNum = Number(obj.sizeMb);
  const status: VideoArchiveStatus =
    youtubeId
      ? 'uploaded'
      : obj.status === 'skipped'
        ? 'skipped'
        : obj.status === 'uploaded'
          ? 'uploaded'
          : 'pending';

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateVideoItemId(),
    title: title || filename || 'Family Video',
    filename: filename || `${title || 'video'}.mp4`,
    folder: typeof obj.folder === 'string' ? obj.folder.trim() : '',
    sizeMb: Number.isFinite(sizeMbNum) && sizeMbNum >= 0 ? Math.round(sizeMbNum * 100) / 100 : 0,
    dateIso: typeof obj.dateIso === 'string' ? obj.dateIso.trim().slice(0, 10) : '',
    youtubeId,
    status,
    driveFileId:
      typeof obj.driveFileId === 'string' && obj.driveFileId.trim()
        ? obj.driveFileId.trim()
        : undefined,
    uploadedAt:
      typeof obj.uploadedAt === 'string' && obj.uploadedAt.trim()
        ? obj.uploadedAt.trim()
        : undefined,
  };
}

export function loadVideoArchive(userEmail?: string | null): VideoArchiveData {
  try {
    const raw = readUserScopedItem(
      VIDEO_ARCHIVE_STORAGE_KEY,
      VIDEO_ARCHIVE_STORAGE_KEY,
      userEmail,
    );
    if (!raw) return createEmptyVideoArchive();
    const parsed = JSON.parse(raw) as Partial<VideoArchiveData>;
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((item) => normalizeVideoArchiveItem(item))
          .filter((item): item is VideoArchiveItem => item !== null)
      : [];
    const today = getTodayIso();
    const sameDay = parsed.dailyUploadDate === today;
    return {
      items,
      playlistUrl: typeof parsed.playlistUrl === 'string' ? parsed.playlistUrl.trim() : '',
      dailyUploadDate: today,
      dailyUploadCount: sameDay && Number.isFinite(Number(parsed.dailyUploadCount))
        ? Math.max(0, Number(parsed.dailyUploadCount))
        : 0,
      updatedAtIso: typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : '',
    };
  } catch {
    return createEmptyVideoArchive();
  }
}

export function saveVideoArchive(
  data: VideoArchiveData,
  userEmail?: string | null,
): VideoArchiveData {
  const next: VideoArchiveData = {
    ...data,
    updatedAtIso: data.updatedAtIso || new Date().toISOString(),
  };
  try {
    writeUserScopedItem(VIDEO_ARCHIVE_STORAGE_KEY, JSON.stringify(next), userEmail);
  } catch {
    // Ignore storage quota errors.
  }
  return next;
}

export function mergeVideoArchiveItems(
  localItems: VideoArchiveItem[],
  remoteItems: VideoArchiveItem[],
): VideoArchiveItem[] {
  const byKey = new Map<string, VideoArchiveItem>();

  const itemKey = (item: VideoArchiveItem) => {
    if (item.youtubeId) return `yt:${item.youtubeId}`;
    const folder = item.folder.trim().toLowerCase();
    const fname = item.filename.trim().toLowerCase();
    return fname ? `f:${folder}/${fname}` : `id:${item.id}`;
  };

  for (const item of [...localItems, ...remoteItems]) {
    const key = itemKey(item);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }
    // Prefer uploaded status & keep richer metadata.
    const mergedYoutubeId = existing.youtubeId || item.youtubeId;
    byKey.set(key, {
      ...existing,
      ...item,
      id: existing.id || item.id,
      title: existing.title || item.title,
      filename: existing.filename || item.filename,
      folder: existing.folder || item.folder,
      sizeMb: existing.sizeMb || item.sizeMb,
      dateIso: existing.dateIso || item.dateIso,
      youtubeId: mergedYoutubeId,
      status: mergedYoutubeId ? 'uploaded' : item.status === 'skipped' || existing.status === 'skipped' ? 'skipped' : 'pending',
      driveFileId: item.driveFileId || existing.driveFileId,
      uploadedAt: existing.uploadedAt || item.uploadedAt,
    });
  }

  return Array.from(byKey.values());
}

export function videoArchiveSignature(data: VideoArchiveData | null | undefined): string {
  if (!data) return '';
  return JSON.stringify({
    p: data.playlistUrl || '',
    c: data.dailyUploadCount || 0,
    d: data.dailyUploadDate || '',
    i: (data.items || []).map((it) => [
      it.filename,
      it.folder,
      it.title,
      it.youtubeId,
      it.status,
      it.sizeMb,
      it.dateIso,
      it.driveFileId || '',
    ]),
  });
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = url.searchParams.get('v') || '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        const candidate = parts[1];
        if (/^[a-zA-Z0-9_-]{11}$/.test(candidate)) return candidate;
      }
    }
  } catch {
    // Fallback regex below.
  }

  const match = trimmed.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

export function extractYouTubePlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^(PL|UU|FL|OLAK5uy_)[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const list = url.searchParams.get('list') || '';
    if (/^[a-zA-Z0-9_-]{10,}$/.test(list)) return list;
  } catch {
    // Ignore parse error.
  }
  return null;
}

export function getYouTubeThumbUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function getYouTubeEmbedUrl(videoId: string, autoplay = true): string {
  const params = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
  });
  if (autoplay) params.set('autoplay', '1');
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params}`;
}

export function getYouTubePlaylistEmbedUrl(playlistId: string): string {
  const params = new URLSearchParams({
    list: playlistId,
    rel: '0',
  });
  return `https://www.youtube-nocookie.com/embed/videoseries?${params}`;
}

export function formatFolderLabel(folder: string): string {
  const cleaned = folder
    .replace(/^Photos_Vault\//i, '')
    .replace(/^\(MyDrive Root\)$/i, 'Root')
    .trim();
  return cleaned || 'Family Videos';
}

export function extractDateIsoFromText(filename: string, folder: string, fallbackDate = ''): string {
  const fileMatch = filename.match(/(20\d{2})(\d{2})(\d{2})/);
  if (fileMatch) {
    return `${fileMatch[1]}-${fileMatch[2]}-${fileMatch[3]}`;
  }
  const isoMatch = fallbackDate.match(/(20\d{2}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const ymMatch = folder.match(/(20\d{2})[-_/](\d{2})/);
  if (ymMatch) return `${ymMatch[1]}-${ymMatch[2]}-01`;
  const yearMatch = folder.match(/\b(20\d{2})\b/);
  if (yearMatch) return `${yearMatch[1]}-01-01`;
  return '';
}

export function formatVideoTitleFromCsv(filename: string, folder: string): string {
  const base = filename.replace(/\.[^.]+$/, '').trim() || 'Family Video';
  const shortFolder = folder
    .split('/')
    .filter(Boolean)
    .pop();
  const label =
    shortFolder && shortFolder !== '(MyDrive Root)' && !base.includes(shortFolder)
      ? `${shortFolder} - ${base}`
      : base;
  return label.replace(/[<>]/g, '').slice(0, 100);
}

export function getYearAndMonthGroup(item: VideoArchiveItem): {
  year: string;
  monthKey: string;
  monthLabel: string;
} {
  const dateSource = item.dateIso || extractDateIsoFromText(item.filename, item.folder);
  const ym = dateSource.match(/^(20\d{2})-(\d{2})/);
  if (ym) {
    const year = ym[1];
    const monthIdx = Math.max(0, Math.min(11, Number(ym[2]) - 1));
    const monthName = new Date(Number(year), monthIdx, 1).toLocaleDateString(undefined, {
      month: 'long',
    });
    return {
      year,
      monthKey: `${year}-${ym[2]}`,
      monthLabel: `${monthName} ${year}`,
    };
  }
  const folderYm = item.folder.match(/(20\d{2})[-_/](\d{2})/);
  if (folderYm) {
    const year = folderYm[1];
    const monthIdx = Math.max(0, Math.min(11, Number(folderYm[2]) - 1));
    const monthName = new Date(Number(year), monthIdx, 1).toLocaleDateString(undefined, {
      month: 'long',
    });
    return {
      year,
      monthKey: `${year}-${folderYm[2]}`,
      monthLabel: `${monthName} ${year}`,
    };
  }
  return {
    year: 'Other',
    monthKey: '0000-00',
    monthLabel: formatFolderLabel(item.folder) || 'Other Videos',
  };
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      if (row.some((c) => c.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

export function parseVideosIndexCsv(csvText: string): VideoArchiveItem[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);

  const idxFilename = col('filename');
  const idxFolder = col('original_folder');
  const idxSize = col('size_mb');
  const idxMod = col('modified_date');
  const idxYtId = col('youtube_video_id');
  const idxYtUrl = col('youtube_url');
  const idxStatus = col('status');
  const idxTitle = col('title');
  const idxUploadedAt = col('uploaded_at');

  const items: VideoArchiveItem[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r];
    const filename = (idxFilename >= 0 ? cells[idxFilename] : '').trim();
    const folder = (idxFolder >= 0 ? cells[idxFolder] : '').trim();
    const sizeRaw = (idxSize >= 0 ? cells[idxSize] : '').trim();
    const modRaw = (idxMod >= 0 ? cells[idxMod] : '').trim();
    const rawYtId = (idxYtId >= 0 ? cells[idxYtId] : '').trim();
    const rawYtUrl = (idxYtUrl >= 0 ? cells[idxYtUrl] : '').trim();
    const rawStatus = (idxStatus >= 0 ? cells[idxStatus] : '').trim().toUpperCase();
    const rawTitle = (idxTitle >= 0 ? cells[idxTitle] : '').trim();
    const uploadedAt = (idxUploadedAt >= 0 ? cells[idxUploadedAt] : '').trim();

    if (!filename && !rawYtId && !rawYtUrl) continue;

    const youtubeId =
      extractYouTubeVideoId(rawYtId) || extractYouTubeVideoId(rawYtUrl) || '';
    const sizeMb = Number.parseFloat(sizeRaw) || 0;
    const status: VideoArchiveStatus = youtubeId
      ? 'uploaded'
      : rawStatus.includes('SKIP')
        ? 'skipped'
        : 'pending';

    items.push({
      id: generateVideoItemId(),
      title: rawTitle || formatVideoTitleFromCsv(filename || 'video.mp4', folder),
      filename: filename || 'video.mp4',
      folder,
      sizeMb: Math.round(Math.max(0, sizeMb) * 100) / 100,
      dateIso: extractDateIsoFromText(filename, folder, modRaw),
      youtubeId,
      status,
      uploadedAt: uploadedAt || undefined,
    });
  }

  return items;
}

function escapeCsvCell(value: string | number | undefined): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportVideosIndexCsv(items: VideoArchiveItem[]): string {
  const header = [
    'filename',
    'title',
    'original_folder',
    'size_mb',
    'modified_date',
    'youtube_video_id',
    'youtube_url',
    'status',
    'uploaded_at',
  ];
  const lines = [header.join(',')];
  for (const item of items) {
    lines.push(
      [
        item.filename,
        item.title,
        item.folder,
        item.sizeMb.toFixed(2),
        item.dateIso,
        item.youtubeId,
        item.youtubeId ? `https://www.youtube.com/watch?v=${item.youtubeId}` : '',
        item.status === 'uploaded' ? 'UPLOADED' : item.status === 'skipped' ? 'SKIPPED_EMPTY' : 'MOVED',
        item.uploadedAt || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}

export function formatStorageGb(totalMb: number): string {
  if (totalMb >= 1024) {
    return `${(totalMb / 1024).toFixed(2)} GB`;
  }
  return `${Math.round(totalMb)} MB`;
}

export async function connectYouTubeAndDrive(includeDrive = true): Promise<YouTubeSession> {
  const app = getApps().length > 0 ? getApp() : initializeApp(familyFirebaseConfig);
  const auth = getAuth(app);

  const provider = new GoogleAuthProvider();
  provider.addScope(YOUTUBE_UPLOAD_SCOPE);
  if (includeDrive) {
    provider.addScope(DRIVE_READONLY_SCOPE);
  }
  provider.setCustomParameters({prompt: 'consent'});

  const result = auth.currentUser
    ? await reauthenticateWithPopup(auth.currentUser, provider)
    : await signInWithPopup(auth, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Google access token. Allow pop-ups and try again.');
  }

  const session: YouTubeSession = {
    accessToken: credential.accessToken,
    email: result.user.email,
    hasDriveAccess: includeDrive,
    connectedAt: Date.now(),
  };
  memoryYouTubeSession = session;
  return session;
}

export interface DriveVideoScanResult {
  folderFound: boolean;
  csvItems: VideoArchiveItem[];
  videoFiles: VideoArchiveItem[];
}

export async function scanDriveVideosToYouTubeFolder(
  accessToken: string,
  onProgress?: (msg: string) => void,
): Promise<DriveVideoScanResult> {
  const headers = {Authorization: `Bearer ${accessToken}`};

  const findFolderRes = await fetch(
    `${DRIVE_API_BASE}/files?${new URLSearchParams({
      q: "name = 'Videos_To_YouTube' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
      fields: 'files(id,name)',
      pageSize: '5',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    })}`,
    {headers},
  );
  if (findFolderRes.status === 401 || findFolderRes.status === 403) {
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!findFolderRes.ok) {
    throw new Error(`Could not search Google Drive (${findFolderRes.status}).`);
  }
  const folderJson = (await findFolderRes.json()) as {files?: Array<{id: string; name: string}>};
  const rootFolder = folderJson.files?.[0];
  if (!rootFolder) {
    return {folderFound: false, csvItems: [], videoFiles: []};
  }

  onProgress?.('Found Videos_To_YouTube — scanning subfolders…');

  const queue: Array<{id: string; path: string}> = [{id: rootFolder.id, path: ''}];
  const seen = new Set<string>([rootFolder.id]);
  let csvFileId: string | null = null;
  const videoFiles: VideoArchiveItem[] = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        q: `'${current.id.replace(/'/g, "\\'")}' in parents and trashed = false`,
        fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime)',
        pageSize: '200',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await fetch(`${DRIVE_API_BASE}/files?${params}`, {headers});
      if (res.status === 401 || res.status === 403) {
        throw new Error('DRIVE_AUTH_REQUIRED');
      }
      if (!res.ok) {
        throw new Error(`Drive listing failed (${res.status}).`);
      }
      const data = (await res.json()) as {
        nextPageToken?: string;
        files?: Array<{
          id: string;
          name: string;
          mimeType: string;
          size?: string;
          modifiedTime?: string;
        }>;
      };

      for (const file of data.files ?? []) {
        if (file.mimeType === 'application/vnd.google-apps.folder') {
          if (!seen.has(file.id)) {
            seen.add(file.id);
            const nextPath = current.path ? `${current.path}/${file.name}` : file.name;
            queue.push({id: file.id, path: nextPath});
          }
        } else if (
          file.name.toLowerCase() === 'videos_index.csv' &&
          current.path === ''
        ) {
          csvFileId = file.id;
        } else if (
          file.mimeType.startsWith('video/') ||
          /\.(mp4|mov|mkv|avi|3gp|3g2|m4v|webm|mts|m2ts|wmv|flv|mpg|mpeg|vob|ogv)$/i.test(
            file.name,
          )
        ) {
          const sizeBytes = Number(file.size || 0);
          const sizeMb = Number.isFinite(sizeBytes) ? Math.round((sizeBytes / (1024 * 1024)) * 100) / 100 : 0;
          const folder = current.path || 'Videos_To_YouTube';
          videoFiles.push({
            id: generateVideoItemId(),
            title: formatVideoTitleFromCsv(file.name, folder),
            filename: file.name,
            folder,
            sizeMb,
            dateIso: extractDateIsoFromText(file.name, folder, file.modifiedTime || ''),
            youtubeId: '',
            status: sizeBytes === 0 ? 'skipped' : 'pending',
            driveFileId: file.id,
          });
        }
      }

      pageToken = data.nextPageToken;
    } while (pageToken);

    onProgress?.(`Scanned ${seen.size - queue.length} folder(s) · Found ${videoFiles.length} video(s)…`);
  }

  let csvItems: VideoArchiveItem[] = [];
  if (csvFileId) {
    try {
      const csvRes = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(csvFileId)}?alt=media`, {
        headers,
      });
      if (csvRes.ok) {
        csvItems = parseVideosIndexCsv(await csvRes.text());
      }
    } catch {
      // Fall back to Drive scan entries.
    }
  }

  return {folderFound: true, csvItems, videoFiles};
}

export async function downloadDriveVideoBlob(
  accessToken: string,
  driveFileId: string,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: {Authorization: `Bearer ${accessToken}`},
      signal,
    },
  );
  if (res.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!res.ok) {
    throw new Error(`Could not download video from Drive (${res.status}).`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  if (!res.body || !totalBytes) {
    onProgress?.(50);
    const blob = await res.blob();
    onProgress?.(100);
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.(Math.min(100, Math.round((loaded / totalBytes) * 100)));
    }
  }

  const mime = res.headers.get('content-type') || 'video/mp4';
  return new Blob(chunks as BlobPart[], {type: mime});
}

export async function uploadBlobToYouTubeResumable(options: {
  accessToken: string;
  blob: Blob;
  title: string;
  description: string;
  privacyStatus: 'unlisted' | 'private';
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const {accessToken, blob, title, description, privacyStatus, onProgress, signal} = options;
  const cleanTitle = title.replace(/[<>]/g, '').trim().slice(0, 100) || 'Family Video';
  const mimeType = blob.type || 'video/mp4';

  // 1. Start resumable upload session
  const initRes = await fetch(YOUTUBE_UPLOAD_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(blob.size),
      'X-Upload-Content-Type': mimeType,
    },
    body: JSON.stringify({
      snippet: {
        title: cleanTitle,
        description,
        categoryId: '22',
      },
      status: {
        privacyStatus,
        selfDeclaredMadeForKids: false,
      },
    }),
    signal,
  });

  if (initRes.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    if (errText.includes('quotaExceeded')) throw new Error('QUOTA_EXCEEDED');
    if (errText.includes('uploadLimitExceeded')) throw new Error('UPLOAD_LIMIT_EXCEEDED');
    if (errText.includes('accessNotConfigured') || errText.includes('YouTube Data API')) {
      throw new Error('YOUTUBE_API_DISABLED');
    }
    throw new Error(`YouTube upload start failed (${initRes.status}).`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return an upload session URL.');
  }

  // 2. Stream blob via XMLHttpRequest for accurate real-time upload progress %
  const videoId = await new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    if (signal) {
      if (signal.aborted) {
        reject(new Error('ABORTED'));
        return;
      }
      const onAbort = () => xhr.abort();
      signal.addEventListener('abort', onAbort, {once: true});
      xhr.onloadend = () => signal.removeEventListener('abort', onAbort);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress?.(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading to YouTube.'));
    xhr.onabort = () => reject(new Error('ABORTED'));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as {id?: string};
          if (parsed.id) {
            onProgress?.(100);
            resolve(parsed.id);
          } else {
            reject(new Error('YouTube finished without returning a video ID.'));
          }
        } catch {
          reject(new Error('Invalid response from YouTube after upload.'));
        }
      } else {
        const body = xhr.responseText || '';
        if (body.includes('quotaExceeded')) reject(new Error('QUOTA_EXCEEDED'));
        else if (body.includes('uploadLimitExceeded')) reject(new Error('UPLOAD_LIMIT_EXCEEDED'));
        else if (xhr.status === 401) reject(new Error('AUTH_EXPIRED'));
        else reject(new Error(`YouTube upload failed (${xhr.status}).`));
      }
    };

    xhr.send(blob);
  });

  return videoId;
}

export function formatVideoUploadError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (msg === 'AUTH_EXPIRED' || msg === 'DRIVE_AUTH_REQUIRED') {
    return 'Google session expired or Drive permission missing. Tap Connect YouTube & Drive again.';
  }
  if (msg === 'QUOTA_EXCEEDED') {
    return 'Daily YouTube API upload limit reached (6 videos/day). Progress is saved — resume tomorrow.';
  }
  if (msg === 'UPLOAD_LIMIT_EXCEEDED') {
    return 'Your YouTube channel hit its daily upload cap. Verify your channel by phone in YouTube Studio or continue tomorrow.';
  }
  if (msg === 'YOUTUBE_API_DISABLED') {
    return 'Enable "YouTube Data API v3" in Google Cloud Console for your Firebase project (family-dashboard-a11bb) and try again.';
  }
  if (msg === 'ABORTED') {
    return 'Upload stopped.';
  }
  return msg || 'Upload failed. Please try again.';
}
