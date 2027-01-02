import {
  DEFAULT_DRIVE_FOLDER_ID,
  fetchAppsScriptThumbnailUrl,
  fetchDriveFileBlob,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  loadSavedZayaanFolder,
  type DriveFileItem,
} from './driveService';
import {
  uploadFileToDrive,
  type UploadResult,
} from './sheetSyncService';
import {getActiveAppsScriptEmail, getAppsScriptDriveUrl} from '../utils/appsScriptConfig';
import {isNativeAndroidApk} from '../utils/platform';
import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';

export interface DevicePhotoCandidate {
  mediaId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dateAddedMs: number;
  dateTakenMs: number;
  dateIso: string;
  folderPath: string;
  width: number;
  height: number;
  hasFace: boolean;
  faceCount: number;
  matchScore: number;
  matchLevel: 'high' | 'possible' | 'low' | 'none';
  thumbDataUrl: string;
}

export interface BackgroundSyncStatus {
  enabled: boolean;
  scheduled: boolean;
  intervalHours: number;
  lastRunAtMs: number;
  lastUploadedCount: number;
  lastMatchedCount: number;
  lastStatus: string;
}

export interface DevicePhotoSyncSettings {
  autoCheckOnOpen: boolean;
  autoUploadHighMatch: boolean;
  backgroundSyncEnabled: boolean;
  backgroundIntervalHours: 2 | 6 | 12 | 24;
  wifiOnly: boolean;
  onlyCameraFolders: boolean;
  referencePhotoIds: string[];
  referenceReadyCount: number;
  lastCheckedTimestampMs: number;
  processedMediaIds: string[];
}

interface NativeDevicePhotosPlugin {
  getPhotoPermissionStatus(): Promise<{granted?: boolean; sdkInt?: number}>;
  requestPhotoPermission(): Promise<{granted?: boolean; sdkInt?: number}>;
  openAppSettings?(): Promise<void>;
  getReferenceStatus(): Promise<{referenceCount?: number; referenceIds?: string[]}>;
  setReferencePhotos(options: {
    photosJson: string;
  }): Promise<{referenceCount?: number; referenceIds?: string[]}>;
  configureBackgroundSync?(options: {
    enabled: boolean;
    autoUpload: boolean;
    wifiOnly: boolean;
    onlyCameraFolders: boolean;
    intervalHours: number;
    appsScriptUrl: string;
    userEmail: string;
    folderId: string;
  }): Promise<BackgroundSyncStatus>;
  getBackgroundSyncStatus?(): Promise<BackgroundSyncStatus>;
  markProcessedIds?(options: {mediaIdsJson: string}): Promise<void>;
  scanNewDevicePhotos(options: {
    sinceTimestampMs?: number;
    limit?: number;
    excludeIdsJson?: string;
    onlyCameraFolders?: boolean;
  }): Promise<{
    photos?: DevicePhotoCandidate[];
    scannedCount?: number;
    latestTimestampMs?: number;
    isWifi?: boolean;
  }>;
  readDevicePhotoForUpload(options: {mediaId: string}): Promise<{
    mediaId: string;
    fileName: string;
    mimeType: string;
    base64: string;
    dateIso: string;
    timeIso: string;
  }>;
}

const STORAGE_KEY = 'family_device_photo_sync_v1';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PROCESSED_IDS = 500;
export const HIGH_MATCH_THRESHOLD = 74;

export function getNativeDevicePhotosPlugin(): NativeDevicePhotosPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeDevicePhotos?: NativeDevicePhotosPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeDevicePhotos;
  if (
    win.Capacitor?.isNativePlatform?.() &&
    plugin &&
    typeof plugin.scanNewDevicePhotos === 'function'
  ) {
    return plugin;
  }
  return null;
}

export function createDefaultDevicePhotoSyncSettings(): DevicePhotoSyncSettings {
  return {
    autoCheckOnOpen: true,
    autoUploadHighMatch: false,
    backgroundSyncEnabled: true,
    backgroundIntervalHours: 6,
    wifiOnly: true,
    onlyCameraFolders: true,
    referencePhotoIds: [],
    referenceReadyCount: 0,
    lastCheckedTimestampMs: 0,
    processedMediaIds: [],
  };
}

function normalizeIntervalHours(val: unknown): 2 | 6 | 12 | 24 {
  return val === 2 || val === 6 || val === 12 || val === 24 ? val : 6;
}

export function loadDevicePhotoSyncSettings(userEmail?: string | null): DevicePhotoSyncSettings {
  const defaults = createDefaultDevicePhotoSyncSettings();
  try {
    const raw = readUserScopedItem(STORAGE_KEY, STORAGE_KEY, userEmail);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DevicePhotoSyncSettings>;
    return {
      autoCheckOnOpen:
        typeof parsed.autoCheckOnOpen === 'boolean'
          ? parsed.autoCheckOnOpen
          : defaults.autoCheckOnOpen,
      autoUploadHighMatch:
        typeof parsed.autoUploadHighMatch === 'boolean'
          ? parsed.autoUploadHighMatch
          : defaults.autoUploadHighMatch,
      backgroundSyncEnabled:
        typeof parsed.backgroundSyncEnabled === 'boolean'
          ? parsed.backgroundSyncEnabled
          : defaults.backgroundSyncEnabled,
      backgroundIntervalHours: normalizeIntervalHours(parsed.backgroundIntervalHours),
      wifiOnly:
        typeof parsed.wifiOnly === 'boolean' ? parsed.wifiOnly : defaults.wifiOnly,
      onlyCameraFolders:
        typeof parsed.onlyCameraFolders === 'boolean'
          ? parsed.onlyCameraFolders
          : defaults.onlyCameraFolders,
      referencePhotoIds: Array.isArray(parsed.referencePhotoIds)
        ? parsed.referencePhotoIds.filter((x): x is string => typeof x === 'string').slice(0, 6)
        : [],
      referenceReadyCount:
        typeof parsed.referenceReadyCount === 'number' &&
        Number.isFinite(parsed.referenceReadyCount)
          ? Math.max(0, Math.trunc(parsed.referenceReadyCount))
          : 0,
      lastCheckedTimestampMs:
        typeof parsed.lastCheckedTimestampMs === 'number' &&
        Number.isFinite(parsed.lastCheckedTimestampMs)
          ? Math.max(0, parsed.lastCheckedTimestampMs)
          : 0,
      processedMediaIds: Array.isArray(parsed.processedMediaIds)
        ? parsed.processedMediaIds
            .filter((x): x is string => typeof x === 'string')
            .slice(-MAX_PROCESSED_IDS)
        : [],
    };
  } catch {
    return defaults;
  }
}

export function saveDevicePhotoSyncSettings(
  settings: DevicePhotoSyncSettings,
  userEmail?: string | null,
): void {
  try {
    const trimmed: DevicePhotoSyncSettings = {
      ...settings,
      referencePhotoIds: settings.referencePhotoIds.slice(0, 6),
      processedMediaIds: settings.processedMediaIds.slice(-MAX_PROCESSED_IDS),
    };
    writeUserScopedItem(STORAGE_KEY, JSON.stringify(trimmed), userEmail);
  } catch {
    // Ignore storage quota errors.
  }
}

export async function syncBackgroundJobConfig(
  email?: string | null,
  folderId?: string,
): Promise<BackgroundSyncStatus | null> {
  const plugin = getNativeDevicePhotosPlugin();
  if (!isNativeAndroidApk() || !plugin || typeof plugin.configureBackgroundSync !== 'function') {
    return null;
  }
  const settings = loadDevicePhotoSyncSettings();
  try {
    if (
      settings.processedMediaIds.length > 0 &&
      typeof plugin.markProcessedIds === 'function'
    ) {
      await plugin.markProcessedIds({
        mediaIdsJson: JSON.stringify(settings.processedMediaIds),
      });
    }
    return await plugin.configureBackgroundSync({
      enabled: settings.backgroundSyncEnabled && settings.referenceReadyCount > 0,
      autoUpload: settings.autoUploadHighMatch,
      wifiOnly: settings.wifiOnly,
      onlyCameraFolders: settings.onlyCameraFolders,
      intervalHours: settings.backgroundIntervalHours,
      appsScriptUrl: getAppsScriptDriveUrl(),
      userEmail: (email || getActiveAppsScriptEmail() || '').trim(),
      folderId: folderId || loadSavedZayaanFolder()?.id || DEFAULT_DRIVE_FOLDER_ID,
    });
  } catch {
    return null;
  }
}

export async function fetchBackgroundSyncStatus(): Promise<BackgroundSyncStatus | null> {
  const plugin = getNativeDevicePhotosPlugin();
  if (!isNativeAndroidApk() || !plugin || typeof plugin.getBackgroundSyncStatus !== 'function') {
    return null;
  }
  try {
    return await plugin.getBackgroundSyncStatus();
  } catch {
    return null;
  }
}

export function markMediaIdsProcessed(mediaIds: string[]): DevicePhotoSyncSettings {
  const current = loadDevicePhotoSyncSettings();
  const seen = new Set(current.processedMediaIds);
  for (const id of mediaIds) {
    if (id) seen.add(id);
  }
  const next: DevicePhotoSyncSettings = {
    ...current,
    processedMediaIds: Array.from(seen).slice(-MAX_PROCESSED_IDS),
  };
  saveDevicePhotoSyncSettings(next);
  const plugin = getNativeDevicePhotosPlugin();
  if (plugin && typeof plugin.markProcessedIds === 'function' && mediaIds.length > 0) {
    void plugin.markProcessedIds({mediaIdsJson: JSON.stringify(mediaIds)}).catch(() => {});
  }
  return next;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image data.'));
    reader.readAsDataURL(blob);
  });
}

function base64ToFile(base64: string, fileName: string, mimeType: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, {type: mimeType || 'image/jpeg'});
}

async function loadLibraryPhotoAsDataUrl(
  photo: DriveFileItem,
  token: string | null,
): Promise<string | null> {
  try {
    if (photo.thumbnailLink && isAppsScriptThumbLink(photo.thumbnailLink)) {
      const objUrl = await fetchAppsScriptThumbnailUrl(photo.thumbnailLink, 520);
      if (objUrl) {
        const res = await fetch(objUrl);
        const blob = await res.blob();
        return await blobToDataUrl(blob);
      }
    }

    const sharpUrl = getSharpThumbnailUrl(photo.thumbnailLink, 520) || photo.thumbnailLink;
    if (sharpUrl && !isAppsScriptThumbLink(sharpUrl)) {
      try {
        const res = await fetch(sharpUrl, {referrerPolicy: 'no-referrer'});
        if (res.ok) {
          const blob = await res.blob();
          return await blobToDataUrl(blob);
        }
      } catch {
        // Fallback to direct Drive fetch below.
      }
    }

    if (token) {
      const {blob} = await fetchDriveFileBlob(token, photo);
      return await blobToDataUrl(blob);
    }
  } catch {
    // Ignore failed reference candidate.
  }
  return null;
}

/**
 * Uses the user's selected photos from their existing Zayaan Gallery library
 * to build on-device ML Kit face matching signatures.
 */
export async function syncReferencePhotosFromLibrary(
  libraryPhotos: DriveFileItem[],
  selectedIds: string[],
  token: string | null,
  userEmail?: string | null,
  folderId?: string,
): Promise<{
  savedCount: number;
  savedIds: string[];
  settings: DevicePhotoSyncSettings;
}> {
  const idSet = new Set(selectedIds.slice(0, 6));
  const chosen = libraryPhotos.filter((p) => idSet.has(p.id));
  const payloads: Array<{id: string; dataUrl: string}> = [];

  for (const photo of chosen) {
    const dataUrl = await loadLibraryPhotoAsDataUrl(photo, token);
    if (dataUrl) {
      payloads.push({id: photo.id, dataUrl});
    }
  }

  const plugin = getNativeDevicePhotosPlugin();
  let savedCount = payloads.length;
  let savedIds = payloads.map((p) => p.id);

  if (plugin) {
    const res = await plugin.setReferencePhotos({
      photosJson: JSON.stringify(payloads),
    });
    savedCount = typeof res?.referenceCount === 'number' ? res.referenceCount : savedCount;
    if (Array.isArray(res?.referenceIds)) {
      savedIds = res.referenceIds;
    }
  }

  const current = loadDevicePhotoSyncSettings();
  const next: DevicePhotoSyncSettings = {
    ...current,
    referencePhotoIds: selectedIds.slice(0, 6),
    referenceReadyCount: savedCount,
  };
  saveDevicePhotoSyncSettings(next);
  void syncBackgroundJobConfig(userEmail, folderId);

  return {savedCount, savedIds, settings: next};
}

export async function scanForNewDevicePhotos(options?: {
  lookbackDaysIfFirst?: number;
  limit?: number;
}): Promise<{
  supported: boolean;
  permissionGranted: boolean;
  isWifi: boolean;
  photos: DevicePhotoCandidate[];
  latestTimestampMs: number;
}> {
  const plugin = getNativeDevicePhotosPlugin();
  if (!isNativeAndroidApk() || !plugin) {
    return {
      supported: false,
      permissionGranted: false,
      isWifi: true,
      photos: [],
      latestTimestampMs: Date.now(),
    };
  }

  const perm = await plugin.getPhotoPermissionStatus();
  if (!perm?.granted) {
    return {
      supported: true,
      permissionGranted: false,
      isWifi: true,
      photos: [],
      latestTimestampMs: Date.now(),
    };
  }

  const settings = loadDevicePhotoSyncSettings();
  const lookbackMs = (options?.lookbackDaysIfFirst ?? 7) * 24 * 60 * 60 * 1000;
  const sinceMs =
    settings.lastCheckedTimestampMs > 0
      ? settings.lastCheckedTimestampMs
      : Date.now() - Math.max(SEVEN_DAYS_MS, lookbackMs);

  const res = await plugin.scanNewDevicePhotos({
    sinceTimestampMs: sinceMs,
    limit: options?.limit ?? 24,
    excludeIdsJson: JSON.stringify(settings.processedMediaIds),
    onlyCameraFolders: settings.onlyCameraFolders,
  });

  const photos = Array.isArray(res?.photos) ? res.photos : [];
  const latestTimestampMs =
    typeof res?.latestTimestampMs === 'number' && res.latestTimestampMs > sinceMs
      ? res.latestTimestampMs
      : Date.now();

  return {
    supported: true,
    permissionGranted: true,
    isWifi: res?.isWifi !== false,
    photos,
    latestTimestampMs,
  };
}

export async function uploadDevicePhotoCandidate(params: {
  candidate: DevicePhotoCandidate;
  email?: string | null;
  folderId?: string;
}): Promise<UploadResult> {
  const plugin = getNativeDevicePhotosPlugin();
  if (!plugin) {
    throw new Error('Device photo reader is only available in the Android APK.');
  }
  const activeEmail = (params.email || getActiveAppsScriptEmail() || '').trim();
  if (!activeEmail || !getAppsScriptDriveUrl()) {
    throw new Error('Please sign in with Google before uploading to Zayaan Gallery.');
  }

  const folderId =
    params.folderId || loadSavedZayaanFolder()?.id || DEFAULT_DRIVE_FOLDER_ID;

  const payload = await plugin.readDevicePhotoForUpload({
    mediaId: params.candidate.mediaId,
  });

  const file = base64ToFile(
    payload.base64,
    payload.fileName || params.candidate.fileName,
    payload.mimeType || params.candidate.mimeType,
  );

  const result = await uploadFileToDrive({
    email: activeEmail,
    folderId,
    file,
    uploadScope: 'zayaan_gallery',
    organizeByDate: true,
    photoDateIso: payload.dateIso || params.candidate.dateIso,
    capturedTimeIso: payload.timeIso,
    userOverrideDate: false,
  });

  markMediaIdsProcessed([params.candidate.mediaId]);
  return result;
}

interface NativeNotifierBridge {
  sendNotification?(options: {title: string; message: string; id?: number}): Promise<void>;
}

function notifyDeviceSync(title: string, message: string) {
  if (typeof window === 'undefined') return;
  const win = window as unknown as {
    Capacitor?: {
      Plugins?: {
        NativeAppUpdater?: NativeNotifierBridge;
      };
    };
  };
  const bridge = win.Capacitor?.Plugins?.NativeAppUpdater;
  if (bridge && typeof bridge.sendNotification === 'function') {
    void bridge.sendNotification({title, message, id: 7501}).catch(() => {});
  }
}

let startupSyncRan = false;

export async function runStartupAutoDevicePhotoCheck(email?: string | null): Promise<void> {
  if (startupSyncRan || !isNativeAndroidApk()) return;
  startupSyncRan = true;

  await syncBackgroundJobConfig(email);

  const settings = loadDevicePhotoSyncSettings();
  if (!settings.autoCheckOnOpen || settings.referenceReadyCount <= 0) {
    return;
  }

  try {
    const scan = await scanForNewDevicePhotos({lookbackDaysIfFirst: 7, limit: 16});
    if (!scan.supported || !scan.permissionGranted || scan.photos.length === 0) {
      return;
    }

    const highMatches = scan.photos.filter(
      (p) => p.hasFace && p.matchScore >= HIGH_MATCH_THRESHOLD,
    );
    const possibleMatches = scan.photos.filter(
      (p) => p.hasFace && (p.matchLevel === 'high' || p.matchLevel === 'possible'),
    );

    if (
      settings.autoUploadHighMatch &&
      highMatches.length > 0 &&
      (!settings.wifiOnly || scan.isWifi)
    ) {
      let uploaded = 0;
      for (const candidate of highMatches) {
        try {
          const res = await uploadDevicePhotoCandidate({candidate, email});
          if (!res.duplicate) uploaded++;
        } catch {
          // Stop on auth/network error without losing remaining queue.
        }
      }
      if (uploaded > 0) {
        notifyDeviceSync(
          'Zayaan Gallery Updated',
          `Uploaded ${uploaded} new photo${uploaded === 1 ? '' : 's'} of Zayaan from this device.`,
        );
      }
      return;
    }

    if (possibleMatches.length > 0) {
      notifyDeviceSync(
        'New Zayaan Photos Found',
        `Found ${possibleMatches.length} possible photo${possibleMatches.length === 1 ? '' : 's'} of Zayaan on your phone. Open Gallery to upload.`,
      );
    }
  } catch {
    // Keep silent on startup background check failures.
  }
}

