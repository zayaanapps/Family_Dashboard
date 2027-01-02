import {getApp, getApps, initializeApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import {familyFirebaseConfig} from '../config/firebase';
import {
  getActiveAppsScriptEmail,
  getAppsScriptDriveUrl,
} from '../utils/appsScriptConfig';
import {
  getCachedThumbnailBlob,
  saveCachedThumbnailBlob,
} from '../utils/imageCache';
import {
  readUserScopedItem,
  removeUserScopedItem,
  writeUserScopedItem,
} from '../utils/userStorage';

export const DEFAULT_DRIVE_FOLDER_ID = '1dY90BSO3f6pma6mN6-wQGjymOJieJU0m';
export const APPS_SCRIPT_TOKEN = '__apps_script__';

export function isAppsScriptToken(token: string | null | undefined): boolean {
  return token === APPS_SCRIPT_TOKEN;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const ZAYAAN_FOLDER_STORAGE_KEY = 'zayaan_gallery_folder_v1';

export type DriveFileCategory =
  | 'folder'
  | 'image'
  | 'pdf'
  | 'video'
  | 'audio'
  | 'doc'
  | 'sheet'
  | 'slide'
  | 'other';

export interface DriveImageMetadata {
  width?: number;
  height?: number;
  time?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
  folderPath?: string;
  imageMediaMetadata?: DriveImageMetadata;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
  category: DriveFileCategory;
}

export interface FolderChoice {
  id: string;
  name: string;
  path: string;
  score: number;
}

export interface CrawlProgress {
  foldersScanned: number;
  photosFound: number;
  currentFolder: string;
}

export class DriveApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function getFileCategory(mimeType: string): DriveFileCategory {
  if (mimeType === FOLDER_MIME) return 'folder';
  if (mimeType === 'application/pdf') return 'pdf';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (
    mimeType === 'application/vnd.google-apps.document' ||
    mimeType.includes('wordprocessingml') ||
    mimeType === 'application/msword' ||
    mimeType === 'text/plain'
  ) {
    return 'doc';
  }
  if (
    mimeType === 'application/vnd.google-apps.spreadsheet' ||
    mimeType.includes('spreadsheetml') ||
    mimeType === 'application/vnd.ms-excel' ||
    mimeType === 'text/csv'
  ) {
    return 'sheet';
  }
  if (
    mimeType === 'application/vnd.google-apps.presentation' ||
    mimeType.includes('presentationml') ||
    mimeType === 'application/vnd.ms-powerpoint'
  ) {
    return 'slide';
  }
  return 'other';
}

export function formatFileSize(bytes?: string): string {
  if (!bytes) return '';
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const scaled = value / 1024 ** idx;
  return `${scaled >= 10 || idx === 0 ? Math.round(scaled) : scaled.toFixed(1)} ${units[idx]}`;
}

export function getSharpThumbnailUrl(thumbnailLink?: string, size = 480): string | undefined {
  if (!thumbnailLink || thumbnailLink.startsWith('apps-script://')) return undefined;
  if (thumbnailLink.includes('googleusercontent.com')) {
    if (/=s\d+(-[a-z0-9-]+)?$/i.test(thumbnailLink)) {
      return thumbnailLink.replace(/=s\d+(-[a-z0-9-]+)?$/i, `=s${size}`);
    }
    if (/=w\d+(-h\d+)?(-[a-z0-9-]+)?$/i.test(thumbnailLink)) {
      return thumbnailLink.replace(/=w\d+(-h\d+)?(-[a-z0-9-]+)?$/i, `=s${size}`);
    }
  }
  return thumbnailLink;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], {type: mimeType || 'application/octet-stream'});
}

async function callAppsScript<T extends {ok?: boolean; error?: string}>(
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  const baseUrl = getAppsScriptDriveUrl();
  if (!baseUrl) {
    throw new DriveApiError('Free access Apps Script URL is not configured yet.', 401);
  }

  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const activeEmail = getActiveAppsScriptEmail();
  if (activeEmail && !url.searchParams.has('email')) {
    url.searchParams.set('email', activeEmail);
  }

  const res = await fetch(url.toString(), {method: 'GET', signal});
  if (!res.ok) {
    throw new DriveApiError(`Apps Script request failed (${res.status}).`, res.status);
  }
  const data = (await res.json()) as T;
  if (!data?.ok) {
    throw new DriveApiError(data?.error || 'Apps Script returned an error.', 403);
  }
  return data;
}

const MAX_CONCURRENT_SCRIPT_THUMBS = 4;
let activeScriptThumbRequests = 0;
const thumbQueue: Array<() => void> = [];
const scriptThumbUrlCache = new Map<string, string>();
const scriptThumbPending = new Map<string, Promise<string | null>>();

function acquireThumbSlot(): Promise<void> {
  if (activeScriptThumbRequests < MAX_CONCURRENT_SCRIPT_THUMBS) {
    activeScriptThumbRequests += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    thumbQueue.push(() => {
      activeScriptThumbRequests += 1;
      resolve();
    });
  });
}

function releaseThumbSlot(): void {
  activeScriptThumbRequests = Math.max(0, activeScriptThumbRequests - 1);
  const next = thumbQueue.shift();
  if (next) next();
}

export function isAppsScriptThumbLink(src?: string): boolean {
  return Boolean(src && src.startsWith('apps-script://thumb/'));
}

export function clearAppsScriptThumbCache(): void {
  for (const url of scriptThumbUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke errors.
    }
  }
  scriptThumbUrlCache.clear();
  scriptThumbPending.clear();
}

function resolveThumbBucketSize(size: number): number {
  return size <= 160 ? 160 : size <= 200 ? 200 : size <= 360 ? 360 : 520;
}

export function getCachedAppsScriptThumbnailUrl(
  thumbLink?: string,
  size = 200,
): string | null {
  if (!thumbLink || !isAppsScriptThumbLink(thumbLink)) return null;
  const fileId = thumbLink.slice('apps-script://thumb/'.length).trim();
  if (!fileId) return null;
  const bucketSize = resolveThumbBucketSize(size);
  return scriptThumbUrlCache.get(`${fileId}:${bucketSize}`) ?? null;
}

export async function fetchAppsScriptThumbnailUrl(
  thumbLink: string,
  size = 200,
): Promise<string | null> {
  if (!isAppsScriptThumbLink(thumbLink)) return null;
  const fileId = thumbLink.slice('apps-script://thumb/'.length).trim();
  if (!fileId) return null;

  const bucketSize = resolveThumbBucketSize(size);
  const cacheKey = `${fileId}:${bucketSize}`;
  const cached = scriptThumbUrlCache.get(cacheKey);
  if (cached) return cached;

  const inflight = scriptThumbPending.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    // 1. Check persistent IndexedDB cache first (survives APK restarts).
    const cachedBlob = await getCachedThumbnailBlob(fileId, bucketSize);
    if (cachedBlob) {
      const objectUrl = URL.createObjectURL(cachedBlob);
      scriptThumbUrlCache.set(cacheKey, objectUrl);
      return objectUrl;
    }

    // 2. Otherwise fetch from Apps Script and persist (capped to first 50 pinned photos).
    await acquireThumbSlot();
    try {
      const data = await callAppsScript<{
        ok?: boolean;
        error?: string;
        mimeType?: string;
        base64?: string;
      }>({
        action: 'thumb',
        id: fileId,
        sz: String(bucketSize),
      });
      if (!data.base64) return null;
      const blob = base64ToBlob(data.base64, data.mimeType || 'image/jpeg');
      const objectUrl = URL.createObjectURL(blob);
      scriptThumbUrlCache.set(cacheKey, objectUrl);
      void saveCachedThumbnailBlob(fileId, bucketSize, blob);
      return objectUrl;
    } catch {
      return null;
    } finally {
      releaseThumbSlot();
      scriptThumbPending.delete(cacheKey);
    }
  })();

  scriptThumbPending.set(cacheKey, task);
  return task;
}

function getExportConfig(mimeType: string): {mime: string; ext: string} | null {
  switch (mimeType) {
    case 'application/vnd.google-apps.document':
      return {mime: 'application/pdf', ext: '.pdf'};
    case 'application/vnd.google-apps.spreadsheet':
      return {
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ext: '.xlsx',
      };
    case 'application/vnd.google-apps.presentation':
      return {mime: 'application/pdf', ext: '.pdf'};
    case 'application/vnd.google-apps.drawing':
      return {mime: 'image/png', ext: '.png'};
    default:
      return null;
  }
}

export function canPreviewInline(file: DriveFileItem): boolean {
  return (
    file.category === 'image' ||
    file.category === 'pdf' ||
    file.category === 'video' ||
    file.category === 'audio' ||
    file.mimeType === 'application/vnd.google-apps.document' ||
    file.mimeType === 'application/vnd.google-apps.presentation' ||
    file.mimeType === 'application/vnd.google-apps.drawing'
  );
}

async function parseDriveError(res: Response): Promise<DriveApiError> {
  let msg = `Google Drive request failed (${res.status}).`;
  try {
    const body = (await res.json()) as {error?: {message?: string}};
    if (body?.error?.message) {
      msg = body.error.message;
    }
  } catch {
    // Keep fallback status message.
  }
  return new DriveApiError(msg, res.status);
}

export async function getFolderName(token: string, folderId: string): Promise<string> {
  if (isAppsScriptToken(token)) {
    const data = await callAppsScript<{ok?: boolean; error?: string; name?: string}>({
      action: 'meta',
      folderId,
    });
    return data.name || 'Documents';
  }

  const params = new URLSearchParams({
    fields: 'id,name',
    supportsAllDrives: 'true',
  });
  const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(folderId)}?${params}`, {
    headers: {Authorization: `Bearer ${token}`},
  });
  if (!res.ok) {
    throw await parseDriveError(res);
  }
  const data = (await res.json()) as {name?: string};
  return data.name || 'Shared Folder';
}

export async function listFolderContents(
  token: string,
  folderId: string,
  signal?: AbortSignal,
): Promise<DriveFileItem[]> {
  if (isAppsScriptToken(token)) {
    const data = await callAppsScript<{
      ok?: boolean;
      error?: string;
      items?: Array<{
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        createdTime?: string;
        modifiedTime?: string;
        webViewLink?: string;
        thumbnailLink?: string;
      }>;
    }>({action: 'list', folderId}, signal);

    return (data.items ?? []).map((item) => ({
      ...item,
      category: getFileCategory(item.mimeType),
    }));
  }

  const escapedId = folderId.replace(/'/g, "\\'");
  const q = `'${escapedId}' in parents and trashed = false`;
  const allFiles: DriveFileItem[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q,
      pageSize: '200',
      orderBy: 'folder,name',
      corpora: 'allDrives',
      fields:
        'nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,webViewLink,iconLink,thumbnailLink,imageMediaMetadata(width,height,time),shortcutDetails)',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`${DRIVE_API_BASE}/files?${params}`, {
      headers: {Authorization: `Bearer ${token}`},
      signal,
    });
    if (!res.ok) {
      throw await parseDriveError(res);
    }
    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: Array<{
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        createdTime?: string;
        modifiedTime?: string;
        webViewLink?: string;
        iconLink?: string;
        thumbnailLink?: string;
        imageMediaMetadata?: DriveImageMetadata;
        shortcutDetails?: {
          targetId?: string;
          targetMimeType?: string;
        };
      }>;
    };

    for (const file of data.files ?? []) {
      const effectiveMime =
        file.mimeType === 'application/vnd.google-apps.shortcut' &&
        file.shortcutDetails?.targetMimeType
          ? file.shortcutDetails.targetMimeType
          : file.mimeType;
      allFiles.push({
        ...file,
        id:
          file.mimeType === 'application/vnd.google-apps.shortcut' &&
          file.shortcutDetails?.targetId
            ? file.shortcutDetails.targetId
            : file.id,
        mimeType: effectiveMime,
        category: getFileCategory(effectiveMime),
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return allFiles;
}

export async function listPrivatePhotos(
  ownerEmail: string,
  signal?: AbortSignal,
): Promise<DriveFileItem[]> {
  const cleanEmail = ownerEmail.trim().toLowerCase();
  if (!cleanEmail) {
    throw new DriveApiError('Sign in as the owner to view private photos.', 403);
  }
  const data = await callAppsScript<{
    ok?: boolean;
    error?: string;
    items?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      createdTime?: string;
      modifiedTime?: string;
      webViewLink?: string;
      thumbnailLink?: string;
      folderPath?: string;
      imageMediaMetadata?: DriveImageMetadata;
    }>;
  }>({action: 'private_list', email: cleanEmail}, signal);

  return (data.items ?? []).map((item) => ({
    ...item,
    category: getFileCategory(item.mimeType),
  }));
}

export function loadSavedZayaanFolder(userEmail?: string | null): {id: string; name: string} | null {
  try {
    const raw = readUserScopedItem(ZAYAAN_FOLDER_STORAGE_KEY, ZAYAAN_FOLDER_STORAGE_KEY, userEmail);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {id?: unknown; name?: unknown};
    if (typeof parsed.id === 'string' && parsed.id.trim()) {
      return {
        id: parsed.id,
        name: typeof parsed.name === 'string' && parsed.name ? parsed.name : 'Habibullah Zayaan',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveZayaanFolder(folder: {id: string; name: string}, userEmail?: string | null): void {
  try {
    writeUserScopedItem(ZAYAAN_FOLDER_STORAGE_KEY, JSON.stringify(folder), userEmail);
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearSavedZayaanFolder(userEmail?: string | null): void {
  try {
    removeUserScopedItem(ZAYAAN_FOLDER_STORAGE_KEY, userEmail);
  } catch {
    // Ignore.
  }
}

function scoreZayaanFolderName(name: string): number {
  const lower = name.toLowerCase();
  const hasHabib = /habib/.test(lower);
  const hasZayaan = /zayaan|zayan|zaian|jayan/.test(lower);
  if (hasHabib && hasZayaan) return 100;
  if (hasZayaan) return 80;
  if (hasHabib) return 60;
  if (/baby|son|kid|child/.test(lower)) return 30;
  return 0;
}

export async function discoverFolderChoices(
  token: string,
  rootFolderId = DEFAULT_DRIVE_FOLDER_ID,
  signal?: AbortSignal,
): Promise<{bestMatch: FolderChoice | null; folders: FolderChoice[]; rootName: string}> {
  const [rootName, topItems] = await Promise.all([
    getFolderName(token, rootFolderId).catch(() => 'Documents'),
    listFolderContents(token, rootFolderId, signal),
  ]);

  const topFolders = topItems.filter((item) => item.category === 'folder');
  const choices: FolderChoice[] = [
    {
      id: rootFolderId,
      name: rootName,
      path: rootName,
      score: scoreZayaanFolderName(rootName),
    },
  ];

  for (const folder of topFolders) {
    choices.push({
      id: folder.id,
      name: folder.name,
      path: folder.name,
      score: scoreZayaanFolderName(folder.name),
    });
  }

  // Also check 1 level deeper inside top folders in case Zayaan's folder is nested inside a parent folder.
  await Promise.all(
    topFolders.slice(0, 12).map(async (parent) => {
      try {
        const subItems = await listFolderContents(token, parent.id, signal);
        for (const sub of subItems) {
          if (sub.category === 'folder') {
            choices.push({
              id: sub.id,
              name: sub.name,
              path: `${parent.name} › ${sub.name}`,
              score: scoreZayaanFolderName(sub.name),
            });
          }
        }
      } catch {
        // Ignore unreadable subfolder during discovery.
      }
    }),
  );

  const uniqueMap = new Map<string, FolderChoice>();
  for (const c of choices) {
    const existing = uniqueMap.get(c.id);
    if (!existing || c.score > existing.score) {
      uniqueMap.set(c.id, c);
    }
  }

  const deduped = Array.from(uniqueMap.values());
  const bestMatch =
    deduped
      .filter((c) => c.score >= 60)
      .sort((a, b) => b.score - a.score || a.path.length - b.path.length)[0] ?? null;

  return {bestMatch, folders: deduped, rootName};
}

export async function crawlFolderPhotosRecursively(
  token: string,
  rootFolderId: string,
  rootFolderName: string,
  options?: {
    existingPhotoIds?: Set<string>;
    onProgress?: (progress: CrawlProgress) => void;
    onBatch?: (photos: DriveFileItem[]) => void;
    signal?: AbortSignal;
  },
): Promise<{photos: DriveFileItem[]; foldersScanned: number}> {
  const queue: Array<{id: string; path: string}> = [{id: rootFolderId, path: ''}];
  const seenFolders = new Set<string>([rootFolderId]);
  const existingPhotoIds = options?.existingPhotoIds;
  const photos: DriveFileItem[] = [];
  const seenPhotoIds = new Set<string>();
  let foldersScanned = 0;

  const CONCURRENCY = 4;

  const collectFolderItems = (items: DriveFileItem[], parentPath: string) => {
    const childFolders: DriveFileItem[] = [];
    for (const item of items) {
      if (item.category === 'folder') {
        const lowerFolder = item.name.trim().toLowerCase();
        if (lowerFolder === 'temp' || lowerFolder === '_temp' || lowerFolder === '_trash') continue;
        childFolders.push(item);
      } else if (item.category === 'image') {
        if (existingPhotoIds?.has(item.id)) continue;
        if (!seenPhotoIds.has(item.id)) {
          seenPhotoIds.add(item.id);
          photos.push({
            ...item,
            folderPath: parentPath || rootFolderName,
          });
        }
      }
    }

    // Check newest date folders first (e.g. 2027 -> 2026 -> 2025) and descend
    // into the newest year's subfolders before listing every older year.
    childFolders.sort((a, b) =>
      b.name.localeCompare(a.name, undefined, {numeric: true, sensitivity: 'base'}),
    );
    const freshChildren: Array<{id: string; path: string}> = [];
    for (const folder of childFolders) {
      if (!seenFolders.has(folder.id)) {
        seenFolders.add(folder.id);
        const nextPath = parentPath ? `${parentPath} › ${folder.name}` : folder.name;
        freshChildren.push({id: folder.id, path: nextPath});
      }
    }
    if (freshChildren.length > 0) {
      queue.unshift(...freshChildren);
    }
  };

  const worker = async () => {
    while (queue.length > 0) {
      if (options?.signal?.aborted) return;
      const current = queue.shift();
      if (!current) continue;

      const label = current.path || rootFolderName;
      options?.onProgress?.({
        foldersScanned,
        photosFound: photos.length,
        currentFolder: label,
      });

      const prevCount = photos.length;
      const items = await listFolderContents(token, current.id, options?.signal);
      foldersScanned += 1;

      collectFolderItems(items, current.path);

      if (photos.length > prevCount && !options?.signal?.aborted) {
        options?.onBatch?.([...photos]);
      }

      options?.onProgress?.({
        foldersScanned,
        photosFound: photos.length,
        currentFolder: label,
      });
    }
  };

  // Seed initial folder first so queue fills before workers spin up.
  const firstBatch = queue.shift();
  if (firstBatch) {
    const items = await listFolderContents(token, firstBatch.id, options?.signal);
    foldersScanned = 1;
    collectFolderItems(items, '');
    if (photos.length > 0 && !options?.signal?.aborted) {
      options?.onBatch?.([...photos]);
    }
    options?.onProgress?.({
      foldersScanned,
      photosFound: photos.length,
      currentFolder: rootFolderName,
    });
  }

  if (queue.length > 0) {
    await Promise.all(
      Array.from({length: Math.min(CONCURRENCY, queue.length)}, () => worker()),
    );
  }

  return {photos, foldersScanned};
}

export async function fetchDriveFileBlob(
  token: string,
  file: DriveFileItem,
  signal?: AbortSignal,
): Promise<{blob: Blob; downloadName: string; previewMime: string}> {
  if (isAppsScriptToken(token)) {
    const data = await callAppsScript<{
      ok?: boolean;
      error?: string;
      fileName?: string;
      mimeType?: string;
      base64?: string;
    }>({action: 'file', id: file.id}, signal);

    if (!data.base64) {
      throw new DriveApiError('File data was empty.', 500);
    }
    const previewMime = data.mimeType || file.mimeType;
    const blob = base64ToBlob(data.base64, previewMime);
    return {
      blob,
      downloadName: data.fileName || file.name,
      previewMime,
    };
  }

  const exportConfig = getExportConfig(file.mimeType);
  const url = exportConfig
    ? `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(exportConfig.mime)}`
    : `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`;

  const res = await fetch(url, {
    headers: {Authorization: `Bearer ${token}`},
    signal,
  });
  if (!res.ok) {
    throw await parseDriveError(res);
  }
  const rawBlob = await res.blob();
  const previewMime = exportConfig?.mime || rawBlob.type || file.mimeType;
  const blob =
    rawBlob.type === previewMime ? rawBlob : new Blob([rawBlob], {type: previewMime});
  const downloadName =
    exportConfig && !file.name.toLowerCase().endsWith(exportConfig.ext)
      ? `${file.name}${exportConfig.ext}`
      : file.name;

  return {blob, downloadName, previewMime};
}

export async function downloadDriveFile(
  token: string,
  file: DriveFileItem,
): Promise<{fileName: string; savedTo?: string}> {
  const {blob, downloadName, previewMime} = await fetchDriveFileBlob(token, file);
  const {saveBlobToDevice} = await import('../utils/fileActions');
  return saveBlobToDevice(blob, downloadName, previewMime);
}

const DRIVE_VAULT_SCOPE = 'https://www.googleapis.com/auth/drive';

export interface DirectDriveSession {
  accessToken: string;
  email: string | null;
  connectedAt: number;
}

// Strictly in-memory OAuth access token — never persisted to localStorage/sessionStorage.
let memoryDirectDriveSession: DirectDriveSession | null = null;

export function getMemoryDirectDriveSession(): DirectDriveSession | null {
  return memoryDirectDriveSession;
}

export function clearMemoryDirectDriveSession(): void {
  memoryDirectDriveSession = null;
}

export async function connectDirectDriveReadOnly(): Promise<DirectDriveSession> {
  const app = getApps().length > 0 ? getApp() : initializeApp(familyFirebaseConfig);
  const auth = getAuth(app);

  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_VAULT_SCOPE);
  provider.setCustomParameters({prompt: 'select_account'});

  const result = auth.currentUser
    ? await reauthenticateWithPopup(auth.currentUser, provider)
    : await signInWithPopup(auth, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Google Drive access token. Allow pop-ups and try again.');
  }

  const session: DirectDriveSession = {
    accessToken: credential.accessToken,
    email: result.user.email,
    connectedAt: Date.now(),
  };
  memoryDirectDriveSession = session;
  return session;
}

export async function trashDriveFile(token: string, fileId: string): Promise<void> {
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({trashed: true}),
    },
  );
  if (!res.ok) {
    throw await parseDriveError(res);
  }
}

export async function trashVaultFileViaAppsScript(
  fileId: string,
  email: string,
): Promise<void> {
  const baseUrl = getAppsScriptDriveUrl();
  if (!baseUrl) {
    throw new DriveApiError('Apps Script URL is not configured.', 401);
  }
  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({
      action: 'vault_trash',
      email: email.trim().toLowerCase(),
      fileId,
    }),
  });
  if (!res.ok) {
    throw new DriveApiError(`Apps Script request failed (${res.status}).`, res.status);
  }
  const data = (await res.json()) as {ok?: boolean; error?: string};
  if (!data?.ok) {
    throw new DriveApiError(data?.error || 'Could not move file to Trash.', 403);
  }
}

export async function restoreVaultFileViaAppsScript(
  fileId: string,
  email: string,
): Promise<void> {
  const baseUrl = getAppsScriptDriveUrl();
  if (!baseUrl) {
    throw new DriveApiError('Apps Script URL is not configured.', 401);
  }
  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({
      action: 'vault_restore',
      email: email.trim().toLowerCase(),
      fileId,
    }),
  });
  if (!res.ok) {
    throw new DriveApiError(`Apps Script request failed (${res.status}).`, res.status);
  }
  const data = (await res.json()) as {ok?: boolean; error?: string};
  if (!data?.ok) {
    throw new DriveApiError(data?.error || 'Could not restore file from Trash.', 403);
  }
}

export async function findDriveFolderByName(
  token: string,
  folderName: string,
  signal?: AbortSignal,
): Promise<{id: string; name: string} | null> {
  const escaped = folderName.replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `name = '${escaped}' and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: 'files(id,name)',
    pageSize: '10',
    corpora: 'allDrives',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const res = await fetch(`${DRIVE_API_BASE}/files?${params}`, {
    headers: {Authorization: `Bearer ${token}`},
    signal,
  });
  if (!res.ok) {
    throw await parseDriveError(res);
  }
  const data = (await res.json()) as {files?: Array<{id: string; name: string}>};
  const match = data.files?.[0];
  return match ? {id: match.id, name: match.name} : null;
}

export async function listDriveRootFolders(
  token: string,
  signal?: AbortSignal,
): Promise<Array<{id: string; name: string}>> {
  const params = new URLSearchParams({
    q: `'root' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: 'files(id,name)',
    orderBy: 'name',
    pageSize: '100',
  });
  const res = await fetch(`${DRIVE_API_BASE}/files?${params}`, {
    headers: {Authorization: `Bearer ${token}`},
    signal,
  });
  if (!res.ok) {
    throw await parseDriveError(res);
  }
  const data = (await res.json()) as {files?: Array<{id: string; name: string}>};
  return (data.files ?? []).map((f) => ({id: f.id, name: f.name}));
}

