import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  fetchAppsScriptThumbnailUrl,
  getCachedAppsScriptThumbnailUrl,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  type DriveFileItem,
} from '../services/driveService';
import {
  fetchBackgroundSyncStatus,
  getNativeDevicePhotosPlugin,
  HIGH_MATCH_THRESHOLD,
  loadDevicePhotoSyncSettings,
  markMediaIdsProcessed,
  saveDevicePhotoSyncSettings,
  scanForNewDevicePhotos,
  syncBackgroundJobConfig,
  syncReferencePhotosFromLibrary,
  uploadDevicePhotoCandidate,
  type BackgroundSyncStatus,
  type DevicePhotoCandidate,
  type DevicePhotoSyncSettings,
} from '../services/devicePhotoSyncService';
import {syncUserWorkspacePatch} from '../services/userWorkspaceSyncService';
import {isNativeAndroidApk} from '../utils/platform';

interface DevicePhotoSyncPanelProps {
  libraryPhotos: DriveFileItem[];
  token: string | null;
  folderId: string;
  userEmail?: string | null;
  onPhotosUploaded: (uploaded: DriveFileItem[]) => void;
  onClose: () => void;
}

function LibraryThumb({
  file,
  selected,
  onToggle,
}: {
  file: DriveFileItem;
  selected: boolean;
  onToggle: () => void;
}) {
  const isScript = isAppsScriptThumbLink(file.thumbnailLink);
  const [src, setSrc] = useState<string | null>(() =>
    isScript
      ? getCachedAppsScriptThumbnailUrl(file.thumbnailLink, 160)
      : getSharpThumbnailUrl(file.thumbnailLink, 160) || file.thumbnailLink || null,
  );

  useEffect(() => {
    let active = true;
    if (!isScript || !file.thumbnailLink) return;
    const cached = getCachedAppsScriptThumbnailUrl(file.thumbnailLink, 160);
    if (cached) {
      setSrc(cached);
      return;
    }
    void fetchAppsScriptThumbnailUrl(file.thumbnailLink, 160).then((url) => {
      if (active && url) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [isScript, file.thumbnailLink]);

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      className={`relative aspect-square overflow-hidden rounded-xl border transition-all cursor-pointer ${
        selected
          ? 'border-2 border-accent ring-2 ring-accent/25'
          : 'border-line opacity-80 hover:opacity-100'
      }`}
    >
      {src ? (
        <img
          src={src}
          alt={file.name}
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-surface-muted text-[10px] text-ink-soft">
          Photo
        </div>
      )}
      {selected && (
        <span className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow-xs">
          <Check className="h-3 w-3" strokeWidth={2.5} />
        </span>
      )}
    </button>
  );
}

export function DevicePhotoSyncPanel({
  libraryPhotos,
  token,
  folderId,
  userEmail,
  onPhotosUploaded,
  onClose,
}: DevicePhotoSyncPanelProps) {
  const isApk = isNativeAndroidApk();
  const [settings, setSettings] = useState<DevicePhotoSyncSettings>(() =>
    loadDevicePhotoSyncSettings(userEmail),
  );
  useEffect(() => {
    setSettings(loadDevicePhotoSyncSettings(userEmail));
  }, [userEmail]);
  const [photoPermGranted, setPhotoPermGranted] = useState<boolean>(!isApk);
  const [showRefPicker, setShowRefPicker] = useState(false);
  const [isBuildingRefs, setIsBuildingRefs] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [candidates, setCandidates] = useState<DevicePhotoCandidate[]>([]);
  const [selectedMediaIds, setSelectedMediaIds] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{type: 'ok' | 'warn' | 'error'; text: string} | null>(
    null,
  );
  const [bgStatus, setBgStatus] = useState<BackgroundSyncStatus | null>(null);
  const autoSeededRef = useRef(false);

  // Seed default reference IDs from the user's existing Zayaan Gallery library if none chosen yet.
  useEffect(() => {
    if (libraryPhotos.length === 0) return;
    if (settings.referencePhotoIds.length > 0) return;
    if (autoSeededRef.current) return;
    autoSeededRef.current = true;

    const initialIds = libraryPhotos.slice(0, 5).map((p) => p.id);
    const next = {...settings, referencePhotoIds: initialIds};
    setSettings(next);
    saveDevicePhotoSyncSettings(next, userEmail);
    syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
  }, [libraryPhotos, settings, userEmail]);

  const checkNativeStatus = useCallback(async () => {
    const plugin = getNativeDevicePhotosPlugin();
    if (!isApk || !plugin) return;
    try {
      const [perm, refs, bg] = await Promise.all([
        plugin.getPhotoPermissionStatus(),
        plugin.getReferenceStatus(),
        fetchBackgroundSyncStatus(),
      ]);
      setPhotoPermGranted(Boolean(perm?.granted));
      if (bg) setBgStatus(bg);
      if (typeof refs?.referenceCount === 'number') {
        setSettings((prev) => {
          if (prev.referenceReadyCount === refs.referenceCount) return prev;
          const next = {...prev, referenceReadyCount: refs.referenceCount!};
          saveDevicePhotoSyncSettings(next, userEmail);
          return next;
        });
      }
      const synced = await syncBackgroundJobConfig(userEmail, folderId);
      if (synced) setBgStatus(synced);
    } catch {
      // Ignore native bridge probe failure.
    }
  }, [isApk, userEmail, folderId]);

  useEffect(() => {
    void checkNativeStatus();
  }, [checkNativeStatus]);

  const handleRequestPhotoPermission = async () => {
    const plugin = getNativeDevicePhotosPlugin();
    if (!plugin) return;
    setNotice(null);
    try {
      const res = await plugin.requestPhotoPermission();
      const granted = Boolean(res?.granted);
      setPhotoPermGranted(granted);
      if (!granted && typeof plugin.openAppSettings === 'function') {
        await plugin.openAppSettings();
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to request photo permission.',
      });
    }
  };

  const handleBuildReferences = async (overrideIds?: string[]) => {
    const ids = (overrideIds ?? settings.referencePhotoIds).slice(0, 6);
    if (ids.length === 0) {
      setNotice({
        type: 'warn',
        text: 'Select 1 to 6 clear photos of Zayaan from your existing library first.',
      });
      return;
    }
    setIsBuildingRefs(true);
    setNotice(null);
    try {
      const res = await syncReferencePhotosFromLibrary(
        libraryPhotos,
        ids,
        token,
        userEmail,
        folderId,
      );
      setSettings(res.settings);
      setShowRefPicker(false);
      void syncBackgroundJobConfig(userEmail, folderId).then((st) => {
        if (st) setBgStatus(st);
      });
      setNotice({
        type: res.savedCount > 0 ? 'ok' : 'warn',
        text:
          res.savedCount > 0
            ? `Saved ${res.savedCount} Zayaan face signature${res.savedCount === 1 ? '' : 's'} from your library.`
            : 'No clear faces were detected in those photos. Try selecting close-up front photos of Zayaan.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not prepare Zayaan reference photos.',
      });
    } finally {
      setIsBuildingRefs(false);
    }
  };

  const handleToggleRefPhoto = (id: string) => {
    setSettings((prev) => {
      const exists = prev.referencePhotoIds.includes(id);
      const nextIds = exists
        ? prev.referencePhotoIds.filter((x) => x !== id)
        : prev.referencePhotoIds.length < 6
          ? [...prev.referencePhotoIds, id]
          : prev.referencePhotoIds;
      const next = {...prev, referencePhotoIds: nextIds};
      saveDevicePhotoSyncSettings(next, userEmail);
      syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
      return next;
    });
  };

  const handleScanDevice = async () => {
    if (!isApk) {
      setNotice({
        type: 'warn',
        text: 'Automatic device photo scanning runs inside the installed Android APK. Here you can pick and save Zayaan reference photos from your existing library.',
      });
      return;
    }
    setIsScanning(true);
    setNotice(null);
    try {
      if (settings.referenceReadyCount === 0 && settings.referencePhotoIds.length > 0) {
        const refRes = await syncReferencePhotosFromLibrary(
          libraryPhotos,
          settings.referencePhotoIds,
          token,
        );
        setSettings(refRes.settings);
      }

      const scan = await scanForNewDevicePhotos({lookbackDaysIfFirst: 7, limit: 24});
      if (!scan.permissionGranted) {
        setPhotoPermGranted(false);
        setNotice({
          type: 'warn',
          text: 'Allow Device Photos permission first so the app can check new camera pictures.',
        });
        return;
      }

      setCandidates(scan.photos);
      const preselect = new Set(
        scan.photos
          .filter((p) => p.hasFace && (p.matchLevel === 'high' || p.matchLevel === 'possible'))
          .map((p) => p.mediaId),
      );
      setSelectedMediaIds(preselect);

      if (scan.photos.length === 0) {
        const updated = {
          ...loadDevicePhotoSyncSettings(),
          lastCheckedTimestampMs: scan.latestTimestampMs,
        };
        saveDevicePhotoSyncSettings(updated, userEmail);
        syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
        setSettings(updated);
        setNotice({type: 'ok', text: 'No new camera photos found on this phone.'});
        return;
      }

      const highMatches = scan.photos.filter(
        (p) => p.hasFace && p.matchScore >= HIGH_MATCH_THRESHOLD,
      );

      if (
        settings.autoUploadHighMatch &&
        highMatches.length > 0 &&
        (!settings.wifiOnly || scan.isWifi)
      ) {
        await uploadCandidateList(highMatches);
        return;
      }

      const faceCount = scan.photos.filter((p) => p.hasFace).length;
      setNotice({
        type: 'ok',
        text: `Checked ${scan.photos.length} new photo${scan.photos.length === 1 ? '' : 's'} — ${highMatches.length} high match${highMatches.length === 1 ? '' : 'es'}, ${faceCount} with faces.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not scan device photos.',
      });
    } finally {
      setIsScanning(false);
    }
  };

  const uploadCandidateList = async (items: DevicePhotoCandidate[]) => {
    if (items.length === 0) return;
    setIsUploading(true);
    setNotice(null);

    const uploadedItems: DriveFileItem[] = [];
    const uploadedMediaIds: string[] = [];
    let skippedDuplicates = 0;
    let firstError: string | null = null;

    for (const candidate of items) {
      try {
        const res = await uploadDevicePhotoCandidate({
          candidate,
          email: userEmail,
          folderId,
        });
        uploadedMediaIds.push(candidate.mediaId);
        if (res.duplicate) {
          skippedDuplicates++;
        } else {
          uploadedItems.push({
            ...res.file,
            folderPath: res.folderPath,
            imageMediaMetadata: res.capturedTimeIso
              ? {time: res.capturedTimeIso}
              : res.file.imageMediaMetadata,
            category: 'image',
          });
        }
      } catch (err) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : `Failed to upload ${candidate.fileName}.`;
        }
      }
    }

    if (uploadedItems.length > 0) {
      onPhotosUploaded(uploadedItems);
    }

    if (uploadedMediaIds.length > 0) {
      const doneSet = new Set(uploadedMediaIds);
      setCandidates((prev) => prev.filter((c) => !doneSet.has(c.mediaId)));
      setSelectedMediaIds((prev) => {
        const next = new Set(prev);
        for (const id of uploadedMediaIds) next.delete(id);
        return next;
      });
      setSettings(loadDevicePhotoSyncSettings());
    }

    setIsUploading(false);

    if (firstError && uploadedItems.length === 0 && skippedDuplicates === 0) {
      setNotice({type: 'error', text: firstError});
    } else {
      const dupText =
        skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicate skipped)` : '';
      setNotice({
        type: 'ok',
        text: `Uploaded ${uploadedItems.length} Zayaan photo${uploadedItems.length === 1 ? '' : 's'} to Gallery${dupText}.`,
      });
    }
  };

  const handleUploadSelected = async () => {
    const picked = candidates.filter((c) => selectedMediaIds.has(c.mediaId));
    await uploadCandidateList(picked);
  };

  const handleSkipRemaining = () => {
    if (candidates.length === 0) return;
    const ids = candidates.map((c) => c.mediaId);
    const maxTs = candidates.reduce((m, c) => Math.max(m, c.dateAddedMs || 0), 0);
    const next = markMediaIdsProcessed(ids);
    if (maxTs > next.lastCheckedTimestampMs) {
      next.lastCheckedTimestampMs = maxTs;
      saveDevicePhotoSyncSettings(next, userEmail);
      syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
    }
    setSettings(next);
    setCandidates([]);
    setSelectedMediaIds(new Set());
    setNotice({type: 'ok', text: 'Marked remaining photos as checked.'});
  };

  const toggleSetting = (
    key:
      | 'autoCheckOnOpen'
      | 'autoUploadHighMatch'
      | 'backgroundSyncEnabled'
      | 'wifiOnly'
      | 'onlyCameraFolders',
  ) => {
    setSettings((prev) => {
      const next = {...prev, [key]: !prev[key]};
      saveDevicePhotoSyncSettings(next, userEmail);
      syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
      return next;
    });
    window.setTimeout(() => {
      void syncBackgroundJobConfig(userEmail, folderId).then((st) => {
        if (st) setBgStatus(st);
      });
    }, 0);
  };

  const handleIntervalChange = (hours: 2 | 6 | 12 | 24) => {
    setSettings((prev) => {
      const next = {...prev, backgroundIntervalHours: hours};
      saveDevicePhotoSyncSettings(next, userEmail);
      syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
      return next;
    });
    window.setTimeout(() => {
      void syncBackgroundJobConfig(userEmail, folderId).then((st) => {
        if (st) setBgStatus(st);
      });
    }, 0);
  };

  const pickerPhotos = useMemo(() => libraryPhotos.slice(0, 40), [libraryPhotos]);
  const selectedRefFiles = useMemo(() => {
    const idSet = new Set(settings.referencePhotoIds);
    return libraryPhotos.filter((p) => idSet.has(p.id)).slice(0, 6);
  }, [libraryPhotos, settings.referencePhotoIds]);

  return (
    <section className="space-y-3 rounded-2xl border border-[#b7dccb] bg-surface p-3.5 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <ScanFace className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-ink">Auto-Detect Zayaan Phone Photos</h3>
            <p className="text-[11px] text-ink-muted">
              Free on-device ML Kit face check using reference photos from your existing library
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close device photo sync panel"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Step 1: Zayaan Reference Photos from Existing Library */}
      <div className="rounded-xl border border-line bg-canvas/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-ink">
              Reference Photos (from Zayaan Library)
            </p>
            <p className="text-[10px] text-ink-muted">
              {settings.referenceReadyCount > 0
                ? `${settings.referenceReadyCount} face signature${settings.referenceReadyCount === 1 ? '' : 's'} saved offline on device`
                : `${settings.referencePhotoIds.length} selected — save faces to start matching`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRefPicker((v) => !v)}
            className="h-7 shrink-0 rounded-lg border border-line bg-surface px-2.5 text-[11px] font-semibold text-accent hover:bg-surface-muted cursor-pointer"
          >
            {showRefPicker ? 'Hide Library' : 'Choose Photos'}
          </button>
        </div>

        {selectedRefFiles.length > 0 && (
          <div className="grid grid-cols-6 gap-1.5">
            {selectedRefFiles.map((file) => (
              <LibraryThumb
                key={file.id}
                file={file}
                selected
                onToggle={() => handleToggleRefPhoto(file.id)}
              />
            ))}
          </div>
        )}

        {showRefPicker && (
          <div className="space-y-2 border-t border-line-subtle pt-2">
            <p className="text-[10px] text-ink-muted">
              Tap 1–6 clear front-facing photos of Zayaan from your existing Gallery:
            </p>
            <div className="grid max-h-48 grid-cols-5 gap-1.5 overflow-y-auto pr-0.5">
              {pickerPhotos.map((file) => (
                <LibraryThumb
                  key={file.id}
                  file={file}
                  selected={settings.referencePhotoIds.includes(file.id)}
                  onToggle={() => handleToggleRefPhoto(file.id)}
                />
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={isBuildingRefs || settings.referencePhotoIds.length === 0}
          onClick={() => void handleBuildReferences()}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-accent/35 bg-accent-soft px-3 text-[11px] font-semibold text-accent hover:bg-accent/15 disabled:opacity-50 cursor-pointer"
        >
          {isBuildingRefs ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Reading Zayaan faces from library…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {settings.referenceReadyCount > 0
                  ? 'Update Zayaan Reference Faces'
                  : 'Save Zayaan Reference Faces'}
              </span>
            </>
          )}
        </button>
      </div>

      {/* Step 2: Settings & Scan Controls */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => toggleSetting('autoCheckOnOpen')}
          className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left cursor-pointer ${
            settings.autoCheckOnOpen
              ? 'border-accent/40 bg-accent-soft/70 text-ink'
              : 'border-line bg-canvas/50 text-ink-muted'
          }`}
        >
          <span className="truncate font-medium">Auto-check on open</span>
          <span className="ml-1 font-bold text-accent">
            {settings.autoCheckOnOpen ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleSetting('autoUploadHighMatch')}
          className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left cursor-pointer ${
            settings.autoUploadHighMatch
              ? 'border-accent/40 bg-accent-soft/70 text-ink'
              : 'border-line bg-canvas/50 text-ink-muted'
          }`}
        >
          <span className="truncate font-medium">Auto-upload Zayaan</span>
          <span className="ml-1 font-bold text-accent">
            {settings.autoUploadHighMatch ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleSetting('wifiOnly')}
          className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left cursor-pointer ${
            settings.wifiOnly
              ? 'border-accent/40 bg-accent-soft/70 text-ink'
              : 'border-line bg-canvas/50 text-ink-muted'
          }`}
        >
          <span className="inline-flex items-center gap-1 truncate font-medium">
            <Wifi className="h-3 w-3 text-accent" />
            Wi-Fi only
          </span>
          <span className="ml-1 font-bold text-accent">{settings.wifiOnly ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          onClick={() => toggleSetting('onlyCameraFolders')}
          className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left cursor-pointer ${
            settings.onlyCameraFolders
              ? 'border-accent/40 bg-accent-soft/70 text-ink'
              : 'border-line bg-canvas/50 text-ink-muted'
          }`}
        >
          <span className="truncate font-medium">Skip screenshots</span>
          <span className="ml-1 font-bold text-accent">
            {settings.onlyCameraFolders ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      {/* Phase 3: Periodic Background Sync */}
      <div className="rounded-xl border border-line bg-canvas/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink">
              <Clock className="h-3.5 w-3.5 text-accent" />
              <span>Background Auto-Check</span>
            </p>
            <p className="text-[10px] text-ink-muted">
              {bgStatus?.lastStatus
                ? `${bgStatus.lastStatus}${
                    bgStatus.lastRunAtMs > 0
                      ? ` · ${new Date(bgStatus.lastRunAtMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''
                  }`
                : settings.backgroundSyncEnabled
                  ? 'Runs periodically in background & notifies on new Zayaan photos'
                  : 'Background schedule paused'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggleSetting('backgroundSyncEnabled')}
            className={`h-7 shrink-0 rounded-lg border px-2.5 text-[11px] font-bold cursor-pointer ${
              settings.backgroundSyncEnabled
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-line bg-surface text-ink-muted'
            }`}
          >
            {settings.backgroundSyncEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {settings.backgroundSyncEnabled && (
          <div className="flex items-center justify-between gap-2 border-t border-line-subtle pt-2">
            <label
              htmlFor="bg-sync-interval"
              className="text-[11px] font-medium text-ink-muted"
            >
              Check frequency
            </label>
            <select
              id="bg-sync-interval"
              value={settings.backgroundIntervalHours}
              onChange={(e) =>
                handleIntervalChange(Number(e.target.value) as 2 | 6 | 12 | 24)
              }
              className="h-7 rounded-lg border border-line bg-surface px-2 text-[11px] font-medium text-ink focus:border-accent focus:outline-none cursor-pointer"
            >
              <option value={2}>Every 2 hours</option>
              <option value={6}>Every 6 hours</option>
              <option value={12}>Every 12 hours</option>
              <option value={24}>Daily (24 hours)</option>
            </select>
          </div>
        )}
      </div>

      {isApk && !photoPermGranted ? (
        <button
          type="button"
          onClick={() => void handleRequestPhotoPermission()}
          className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Allow Device Photos Permission</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={isScanning || isUploading}
          onClick={() => void handleScanDevice()}
          className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white shadow-[0_4px_12px_-5px_rgba(0,122,85,0.45)] hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
        >
          {isScanning ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Scanning new phone photos…</span>
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" />
              <span>Check New Device Photos</span>
            </>
          )}
        </button>
      )}

      {/* Candidate Review Queue */}
      {candidates.length > 0 && (
        <div className="space-y-2 rounded-xl border border-line bg-canvas/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink">
              New Phone Photos ({candidates.length})
            </span>
            <button
              type="button"
              disabled={isUploading}
              onClick={handleSkipRemaining}
              className="text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
            >
              Skip all
            </button>
          </div>

          <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto pr-0.5">
            {candidates.map((cand) => {
              const checked = selectedMediaIds.has(cand.mediaId);
              const badgeLabel =
                cand.matchLevel === 'high'
                  ? `Zayaan ${cand.matchScore}%`
                  : cand.matchLevel === 'possible'
                    ? `Face ${cand.matchScore}%`
                    : cand.hasFace
                      ? 'Other face'
                      : 'No face';
              const badgeColor =
                cand.matchLevel === 'high'
                  ? 'bg-[#007a55] text-white'
                  : cand.matchLevel === 'possible'
                    ? 'bg-[#b46a14] text-white'
                    : 'bg-black/60 text-white';

              return (
                <button
                  key={cand.mediaId}
                  type="button"
                  onClick={() => {
                    setSelectedMediaIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(cand.mediaId)) next.delete(cand.mediaId);
                      else next.add(cand.mediaId);
                      return next;
                    });
                  }}
                  className={`relative aspect-square overflow-hidden rounded-xl border transition-all cursor-pointer ${
                    checked
                      ? 'border-2 border-accent ring-2 ring-accent/25'
                      : 'border-line opacity-80'
                  }`}
                >
                  {cand.thumbDataUrl ? (
                    <img
                      src={cand.thumbDataUrl}
                      alt={cand.fileName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-surface-muted text-[10px] text-ink-soft">
                      {cand.fileName}
                    </div>
                  )}
                  <span
                    className={`absolute left-1 top-1 rounded-md px-1.5 py-0.5 text-[9px] font-semibold ${badgeColor}`}
                  >
                    {badgeLabel}
                  </span>
                  {checked && (
                    <span className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow-xs">
                      <Check className="h-3 w-3" strokeWidth={2.5} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isUploading || selectedMediaIds.size === 0}
            onClick={() => void handleUploadSelected()}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50 cursor-pointer"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Uploading to Zayaan Gallery…</span>
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Selected ({selectedMediaIds.size})</span>
              </>
            )}
          </button>
        </div>
      )}

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl border px-2.5 py-2 text-[11px] leading-snug ${
            notice.type === 'error'
              ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
              : notice.type === 'warn'
                ? 'border-[#e8d1a8] bg-[#fdf6e7] text-[#7a4b1c]'
                : 'border-accent/30 bg-accent-soft text-accent'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
    </section>
  );
}
