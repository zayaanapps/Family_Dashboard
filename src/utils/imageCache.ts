import type {DriveFileItem} from '../services/driveService';

const DB_NAME = 'family_dashboard_image_cache_v1';
const DB_VERSION = 1;
const THUMB_STORE = 'thumbnails';
const META_STORE = 'gallery_meta';
const HOME_CACHE_NAME = 'family-dashboard-home-v1';

/** Keep the first 50 gallery pictures cached persistently on device. */
export const MAX_CACHED_GALLERY_PHOTOS = 50;

interface CachedThumbRecord {
  key: string;
  fileId: string;
  bucketSize: number;
  blob: Blob;
  savedAt: number;
}

export interface CachedGalleryMeta {
  folderId: string;
  folderName: string;
  photos: DriveFileItem[];
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let pinnedPhotoIds = new Set<string>();

function isIdbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (!isIdbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(THUMB_STORE)) {
          const store = db.createObjectStore(THUMB_STORE, {keyPath: 'key'});
          store.createIndex('byFileId', 'fileId', {unique: false});
          store.createIndex('bySavedAt', 'savedAt', {unique: false});
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, {keyPath: 'folderId'});
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function makeThumbKey(fileId: string, bucketSize: number): string {
  return `${fileId}:${bucketSize}`;
}

/**
 * Marks the first N photo IDs in the gallery so their thumbnails stay pinned
 * and are not evicted by older/deeper pages.
 */
export function setPinnedGalleryPhotoIds(ids: string[]): void {
  pinnedPhotoIds = new Set(ids.slice(0, MAX_CACHED_GALLERY_PHOTOS));
}

export function isPinnedGalleryPhoto(fileId: string): boolean {
  return pinnedPhotoIds.has(fileId);
}

/**
 * Reads a cached thumbnail blob from IndexedDB.
 * If the exact requested bucket misses, falls back to any larger cached bucket
 * for the same photo ID so switching grid sizes does not re-download.
 */
export async function getCachedThumbnailBlob(
  fileId: string,
  bucketSize: number,
): Promise<Blob | null> {
  if (!fileId) return null;
  const db = await openCacheDb();
  if (!db) return null;

  return new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(THUMB_STORE, 'readonly');
      const store = tx.objectStore(THUMB_STORE);
      const exactReq = store.get(makeThumbKey(fileId, bucketSize));

      exactReq.onsuccess = () => {
        const hit = exactReq.result as CachedThumbRecord | undefined;
        if (hit?.blob && hit.blob.size > 0) {
          resolve(hit.blob);
          return;
        }

        // Reuse a larger (or any existing) cached thumbnail for this photo if present.
        const idx = store.index('byFileId');
        const allReq = idx.getAll(fileId);
        allReq.onsuccess = () => {
          const candidates = ((allReq.result as CachedThumbRecord[]) ?? []).filter(
            (item) => item?.blob && item.blob.size > 0,
          );
          if (candidates.length === 0) {
            resolve(null);
            return;
          }
          const larger = candidates
            .filter((item) => item.bucketSize >= bucketSize)
            .sort((a, b) => a.bucketSize - b.bucketSize)[0];
          const best =
            larger ?? candidates.sort((a, b) => b.bucketSize - a.bucketSize)[0];
          resolve(best?.blob ?? null);
        };
        allReq.onerror = () => resolve(null);
      };

      exactReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

let pruneScheduled = false;

async function pruneThumbnailCache(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(THUMB_STORE, 'readwrite');
      const store = tx.objectStore(THUMB_STORE);
      const req = store.getAll();

      req.onsuccess = () => {
        const records = (req.result as CachedThumbRecord[]) ?? [];
        const byFileId = new Map<string, {newest: number; keys: string[]; pinned: boolean}>();

        for (const rec of records) {
          const entry = byFileId.get(rec.fileId);
          if (!entry) {
            byFileId.set(rec.fileId, {
              newest: rec.savedAt || 0,
              keys: [rec.key],
              pinned: pinnedPhotoIds.has(rec.fileId),
            });
          } else {
            entry.newest = Math.max(entry.newest, rec.savedAt || 0);
            entry.keys.push(rec.key);
          }
        }

        if (byFileId.size <= MAX_CACHED_GALLERY_PHOTOS) {
          resolve();
          return;
        }

        // Keep all pinned photos first, then newest unpinned, up to the 50-photo cap.
        const sorted = Array.from(byFileId.entries()).sort((a, b) => {
          if (a[1].pinned !== b[1].pinned) return a[1].pinned ? -1 : 1;
          return b[1].newest - a[1].newest;
        });

        const toRemove = sorted.slice(MAX_CACHED_GALLERY_PHOTOS);
        for (const [, info] of toRemove) {
          for (const key of info.keys) {
            store.delete(key);
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function schedulePrune(): void {
  if (pruneScheduled) return;
  pruneScheduled = true;
  window.setTimeout(() => {
    pruneScheduled = false;
    void pruneThumbnailCache();
  }, 400);
}

/**
 * Persists a thumbnail blob to IndexedDB.
 * When the first-50 pinned list is populated, skips caching photos outside that set
 * so storage stays focused strictly on the first 50 pictures.
 */
export async function saveCachedThumbnailBlob(
  fileId: string,
  bucketSize: number,
  blob: Blob,
): Promise<void> {
  if (!fileId || !blob || blob.size === 0) return;
  if (pinnedPhotoIds.size > 0 && !pinnedPhotoIds.has(fileId)) {
    return;
  }

  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(THUMB_STORE, 'readwrite');
      const store = tx.objectStore(THUMB_STORE);
      const record: CachedThumbRecord = {
        key: makeThumbKey(fileId, bucketSize),
        fileId,
        bucketSize,
        blob,
        savedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  schedulePrune();
}

export async function deleteCachedThumbnail(fileId: string): Promise<void> {
  if (!fileId) return;
  pinnedPhotoIds.delete(fileId);
  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(THUMB_STORE, 'readwrite');
      const store = tx.objectStore(THUMB_STORE);
      const idx = store.index('byFileId');
      const req = idx.getAllKeys(fileId);
      req.onsuccess = () => {
        const keys = (req.result as IDBValidKey[]) ?? [];
        for (const key of keys) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedGalleryMeta(
  folderId: string,
): Promise<CachedGalleryMeta | null> {
  if (!folderId) return null;
  const db = await openCacheDb();
  if (!db) return null;

  return new Promise<CachedGalleryMeta | null>((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readonly');
      const store = tx.objectStore(META_STORE);
      const req = store.get(folderId);
      req.onsuccess = () => {
        const result = req.result as CachedGalleryMeta | undefined;
        if (result && Array.isArray(result.photos) && result.photos.length > 0) {
          resolve(result);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedGalleryMeta(meta: CachedGalleryMeta): Promise<void> {
  if (!meta.folderId || !Array.isArray(meta.photos)) return;
  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readwrite');
      const store = tx.objectStore(META_STORE);
      store.put(meta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearPersistentGalleryCache(): Promise<void> {
  pinnedPhotoIds.clear();
  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([THUMB_STORE, META_STORE], 'readwrite');
      tx.objectStore(THUMB_STORE).clear();
      tx.objectStore(META_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Temporary real-time testing mode: skip CacheStorage persistence for the homepage portrait
 * so asset changes take effect immediately without stale cache hits.
 */
export async function warmHomePhotoCache(_photoUrl: string): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(HOME_CACHE_NAME);
  } catch {
    // Ignore CacheStorage errors (e.g. private browsing).
  }
}
