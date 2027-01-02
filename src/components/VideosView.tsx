import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderSearch,
  Link2,
  ListVideo,
  Loader2,
  Pencil,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  clearMemoryYouTubeSession,
  connectYouTubeAndDrive,
  downloadDriveVideoBlob,
  exportVideosIndexCsv,
  extractDateIsoFromText,
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  formatFolderLabel,
  formatStorageGb,
  formatVideoTitleFromCsv,
  formatVideoUploadError,
  generateVideoItemId,
  getMemoryYouTubeSession,
  getYearAndMonthGroup,
  getYouTubeEmbedUrl,
  getYouTubePlaylistEmbedUrl,
  getYouTubeThumbUrl,
  loadVideoArchive,
  mergeVideoArchiveItems,
  parseVideosIndexCsv,
  saveVideoArchive,
  scanDriveVideosToYouTubeFolder,
  uploadBlobToYouTubeResumable,
  YOUTUBE_DAILY_UPLOAD_CAP,
  type VideoArchiveData,
  type VideoArchiveItem,
  type YouTubeSession,
} from '../services/videoArchiveService';
import {BottomSheet} from './BottomSheet';

interface VideosViewProps {
  userEmail?: string | null;
  workspaceVersion?: number;
  onBack: () => void;
  onArchiveChanged?: (next: VideoArchiveData, meta?: {immediate?: boolean}) => void;
}

type ViewMode = 'watch' | 'queue' | 'playlist';
type StatusFilter = 'uploaded' | 'all' | 'pending';
type AddSheetTab = 'link' | 'csv' | 'playlist';

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function VideosView({
  userEmail,
  workspaceVersion = 0,
  onBack,
  onArchiveChanged,
}: VideosViewProps) {
  const [archive, setArchive] = useState<VideoArchiveData>(() => loadVideoArchive(userEmail));
  const archiveRef = useRef(archive);
  archiveRef.current = archive;

  const [mode, setMode] = useState<ViewMode>(() => {
    const initial = loadVideoArchive(userEmail);
    const hasUploaded = initial.items.some((i) => i.youtubeId);
    if (hasUploaded) return 'watch';
    if (initial.playlistUrl) return 'playlist';
    return 'queue';
  });

  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [notice, setNotice] = useState<{tone: 'ok' | 'err' | 'info'; text: string} | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // YouTube & Drive OAuth session (strictly in memory)
  const [ytSession, setYtSession] = useState<YouTubeSession | null>(() => getMemoryYouTubeSession());
  const [isConnecting, setIsConnecting] = useState(false);
  const [isScanningDrive, setIsScanningDrive] = useState(false);
  const [scanStatusText, setScanStatusText] = useState('');

  // Upload queue state
  const [privacyStatus, setPrivacyStatus] = useState<'unlisted' | 'private'>('unlisted');
  const [isUploadingQueue, setIsUploadingQueue] = useState(false);
  const [activeUpload, setActiveUpload] = useState<{
    id: string;
    title: string;
    phase: 'downloading' | 'uploading';
    progress: number;
    doneInBatch: number;
    totalInBatch: number;
  } | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // Player modal
  const [playingId, setPlayingId] = useState<string | null>(null);

  // Add/Edit BottomSheet
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [addTab, setAddTab] = useState<AddSheetTab>('link');
  const [editingItem, setEditingItem] = useState<VideoArchiveItem | null>(null);
  const [linkUrlDraft, setLinkUrlDraft] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [folderDraft, setFolderDraft] = useState('');
  const [dateDraft, setDateDraft] = useState('');
  const [sizeMbDraft, setSizeMbDraft] = useState('');
  const [playlistDraft, setPlaylistDraft] = useState(archive.playlistUrl);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<VideoArchiveItem | null>(null);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const videoFilesInputRef = useRef<HTMLInputElement | null>(null);

  // Reload when user scope or cloud hydration version changes
  useEffect(() => {
    const loaded = loadVideoArchive(userEmail);
    setArchive(loaded);
    archiveRef.current = loaded;
    setPlaylistDraft(loaded.playlistUrl);
  }, [userEmail, workspaceVersion]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  const persist = useCallback(
    (next: VideoArchiveData, immediate = false) => {
      const saved = saveVideoArchive(
        {
          ...next,
          updatedAtIso: new Date().toISOString(),
        },
        userEmail,
      );
      archiveRef.current = saved;
      setArchive(saved);
      onArchiveChanged?.(saved, {immediate});
    },
    [onArchiveChanged, userEmail],
  );

  const stats = useMemo(() => {
    const uploaded = archive.items.filter((i) => Boolean(i.youtubeId));
    const pending = archive.items.filter((i) => !i.youtubeId && i.status !== 'skipped');
    const freedMb = uploaded.reduce((sum, i) => sum + (i.sizeMb || 0), 0);
    const pendingMb = pending.reduce((sum, i) => sum + (i.sizeMb || 0), 0);
    const totalMb = freedMb + pendingMb;
    const pct = totalMb > 0 ? Math.min(100, Math.round((freedMb / totalMb) * 100)) : 0;
    const today = getTodayIso();
    const usedToday = archive.dailyUploadDate === today ? archive.dailyUploadCount : 0;
    return {
      total: archive.items.length,
      uploadedCount: uploaded.length,
      pendingCount: pending.length,
      freedMb,
      pendingMb,
      totalMb,
      pct,
      usedToday,
      remainingToday: Math.max(0, YOUTUBE_DAILY_UPLOAD_CAP - usedToday),
    };
  }, [archive]);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const item of archive.items) {
      years.add(getYearAndMonthGroup(item).year);
    }
    return Array.from(years).sort((a, b) => {
      if (a === 'Other') return 1;
      if (b === 'Other') return -1;
      return b.localeCompare(a);
    });
  }, [archive.items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archive.items.filter((item) => {
      if (statusFilter === 'uploaded' && !item.youtubeId) return false;
      if (statusFilter === 'pending' && (item.youtubeId || item.status === 'skipped')) return false;
      if (yearFilter !== 'all' && getYearAndMonthGroup(item).year !== yearFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.filename} ${item.folder} ${item.dateIso}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [archive.items, search, statusFilter, yearFilter]);

  const groupedItems = useMemo(() => {
    const map = new Map<string, {monthKey: string; monthLabel: string; items: VideoArchiveItem[]}>();
    for (const item of filteredItems) {
      const {monthKey, monthLabel} = getYearAndMonthGroup(item);
      const existing = map.get(monthKey);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(monthKey, {monthKey, monthLabel, items: [item]});
      }
    }
    const groups = Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    for (const g of groups) {
      g.items.sort((a, b) => {
        if (Boolean(a.youtubeId) !== Boolean(b.youtubeId)) {
          return a.youtubeId ? -1 : 1;
        }
        return (b.dateIso || b.filename).localeCompare(a.dateIso || a.filename);
      });
    }
    return groups;
  }, [filteredItems]);

  const pendingSortedLargest = useMemo(() => {
    return archive.items
      .filter((i) => !i.youtubeId && i.status !== 'skipped')
      .sort((a, b) => (b.sizeMb || 0) - (a.sizeMb || 0));
  }, [archive.items]);

  const uploadedList = useMemo(
    () =>
      archive.items
        .filter((i) => Boolean(i.youtubeId))
        .sort((a, b) => (b.dateIso || b.filename).localeCompare(a.dateIso || a.filename)),
    [archive.items],
  );

  const playingIndex = useMemo(
    () => uploadedList.findIndex((i) => i.id === playingId),
    [uploadedList, playingId],
  );
  const playingItem = playingIndex >= 0 ? uploadedList[playingIndex] : null;
  const playlistId = useMemo(
    () => extractYouTubePlaylistId(archive.playlistUrl),
    [archive.playlistUrl],
  );

  const openAddModal = (tab: AddSheetTab = 'link') => {
    setEditingItem(null);
    setAddTab(tab);
    setLinkUrlDraft('');
    setTitleDraft('');
    setFolderDraft('');
    setDateDraft('');
    setSizeMbDraft('');
    setPlaylistDraft(archive.playlistUrl);
    setFormError(null);
    setShowAddSheet(true);
  };

  const openEditModal = (item: VideoArchiveItem) => {
    setEditingItem(item);
    setAddTab('link');
    setLinkUrlDraft(item.youtubeId ? `https://www.youtube.com/watch?v=${item.youtubeId}` : '');
    setTitleDraft(item.title);
    setFolderDraft(item.folder);
    setDateDraft(item.dateIso);
    setSizeMbDraft(item.sizeMb > 0 ? String(item.sizeMb) : '');
    setFormError(null);
    setShowAddSheet(true);
  };

  const handleSaveLink = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const rawUrl = linkUrlDraft.trim();
    const ytId = rawUrl ? extractYouTubeVideoId(rawUrl) : '';
    if (rawUrl && !ytId) {
      setFormError('Paste a valid YouTube video URL (youtube.com/watch?v=..., youtu.be/..., or 11-char ID).');
      return;
    }

    const cleanTitle = titleDraft.trim() || editingItem?.title || '';
    if (!cleanTitle && !ytId) {
      setFormError('Enter a video title or paste a YouTube link.');
      return;
    }

    const sizeNum = Number.parseFloat(sizeMbDraft);
    const sizeMb = Number.isFinite(sizeNum) && sizeNum >= 0 ? Math.round(sizeNum * 100) / 100 : 0;

    const current = archiveRef.current;
    if (editingItem) {
      const nextItems = current.items.map((item) =>
        item.id === editingItem.id
          ? {
              ...item,
              title: cleanTitle || item.title,
              folder: folderDraft.trim(),
              dateIso: dateDraft.trim(),
              sizeMb,
              youtubeId: ytId || '',
              status: ytId ? ('uploaded' as const) : ('pending' as const),
              uploadedAt: ytId ? item.uploadedAt || new Date().toISOString() : undefined,
            }
          : item,
      );
      persist({...current, items: nextItems}, true);
      setNotice({tone: 'ok', text: ytId ? 'Video link saved and synced.' : 'Video details updated.'});
    } else {
      const newItem: VideoArchiveItem = {
        id: generateVideoItemId(),
        title: cleanTitle || 'Family Video',
        filename: `${cleanTitle || ytId || 'video'}.mp4`,
        folder: folderDraft.trim(),
        sizeMb,
        dateIso: dateDraft.trim() || extractDateIsoFromText(cleanTitle, folderDraft),
        youtubeId: ytId || '',
        status: ytId ? 'uploaded' : 'pending',
        uploadedAt: ytId ? new Date().toISOString() : undefined,
      };
      persist({...current, items: [newItem, ...current.items]}, true);
      setNotice({tone: 'ok', text: ytId ? 'Video added to your library.' : 'Pending video added to queue.'});
      if (ytId) setMode('watch');
    }

    setShowAddSheet(false);
    setEditingItem(null);
  };

  const handleSavePlaylist = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = playlistDraft.trim();
    if (trimmed && !extractYouTubePlaylistId(trimmed)) {
      setFormError('Paste a valid YouTube playlist URL (containing ?list=...) or playlist ID.');
      return;
    }
    const current = archiveRef.current;
    persist({...current, playlistUrl: trimmed}, true);
    setNotice({
      tone: 'ok',
      text: trimmed ? 'YouTube playlist saved and synced.' : 'Playlist removed.',
    });
    setShowAddSheet(false);
    if (trimmed) setMode('playlist');
  };

  const handleImportCsvFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseVideosIndexCsv(text);
      if (imported.length === 0) {
        setNotice({
          tone: 'err',
          text: 'No video rows found in that CSV. Make sure it is videos_index.csv.',
        });
        return;
      }
      const current = archiveRef.current;
      const merged = mergeVideoArchiveItems(current.items, imported);
      persist({...current, items: merged}, true);
      setShowAddSheet(false);
      setMode(merged.some((i) => i.youtubeId) ? 'watch' : 'queue');
      setNotice({
        tone: 'ok',
        text: `Imported ${imported.length} video(s) from ${file.name}. Total tracked: ${merged.length}.`,
      });
    } catch {
      setNotice({tone: 'err', text: 'Could not read that CSV file.'});
    }
  };

  const handleExportCsv = () => {
    if (archive.items.length === 0) return;
    const csv = exportVideosIndexCsv(archive.items);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'videos_index.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice({tone: 'ok', text: 'Exported videos_index.csv.'});
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const current = archiveRef.current;
    const nextItems = current.items.filter((i) => i.id !== deleteTarget.id);
    persist({...current, items: nextItems}, true);
    if (playingId === deleteTarget.id) setPlayingId(null);
    setNotice({tone: 'info', text: `Removed "${deleteTarget.title}" from app list.`});
    setDeleteTarget(null);
  };

  const handleCopyLink = async (item: VideoArchiveItem) => {
    if (!item.youtubeId) return;
    const url = `https://www.youtube.com/watch?v=${item.youtubeId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1600);
    } catch {
      setNotice({tone: 'err', text: 'Could not copy link.'});
    }
  };

  const handleConnectGoogle = async () => {
    setIsConnecting(true);
    setNotice(null);
    try {
      const session = await connectYouTubeAndDrive(true);
      setYtSession(session);
      setNotice({
        tone: 'ok',
        text: `Connected ${session.email || 'Google account'} for YouTube uploads & Drive scan.`,
      });
    } catch (err) {
      setNotice({tone: 'err', text: formatVideoUploadError(err)});
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnectGoogle = () => {
    clearMemoryYouTubeSession();
    setYtSession(null);
    setNotice({tone: 'info', text: 'Disconnected YouTube & Drive session.'});
  };

  const handleScanDriveFolder = async () => {
    let session = ytSession;
    if (!session) {
      setIsConnecting(true);
      try {
        session = await connectYouTubeAndDrive(true);
        setYtSession(session);
      } catch (err) {
        setNotice({tone: 'err', text: formatVideoUploadError(err)});
        setIsConnecting(false);
        return;
      }
      setIsConnecting(false);
    }

    setIsScanningDrive(true);
    setScanStatusText('Looking for Videos_To_YouTube folder…');
    setNotice(null);
    try {
      const result = await scanDriveVideosToYouTubeFolder(session.accessToken, (msg) => {
        setScanStatusText(msg);
      });
      if (!result.folderFound) {
        setNotice({
          tone: 'err',
          text: 'Could not find a folder named "Videos_To_YouTube" in this Google Drive account.',
        });
        return;
      }
      const combinedIncoming = mergeVideoArchiveItems(result.csvItems, result.videoFiles);
      const current = archiveRef.current;
      const merged = mergeVideoArchiveItems(current.items, combinedIncoming);
      persist({...current, items: merged}, true);
      setMode('queue');
      setNotice({
        tone: 'ok',
        text: `Synced ${combinedIncoming.length} video(s) from Drive (Videos_To_YouTube). Ready to upload!`,
      });
    } catch (err) {
      const formatted = formatVideoUploadError(err);
      if (err instanceof Error && (err.message === 'AUTH_EXPIRED' || err.message === 'DRIVE_AUTH_REQUIRED')) {
        clearMemoryYouTubeSession();
        setYtSession(null);
      }
      setNotice({tone: 'err', text: formatted});
    } finally {
      setIsScanningDrive(false);
      setScanStatusText('');
    }
  };

  const recordSuccessfulUpload = (
    targetId: string,
    videoId: string,
    fallbackItem?: VideoArchiveItem,
  ) => {
    const current = archiveRef.current;
    const today = getTodayIso();
    const prevCount = current.dailyUploadDate === today ? current.dailyUploadCount : 0;
    const exists = current.items.some((i) => i.id === targetId);
    const nowIso = new Date().toISOString();

    const nextItems = exists
      ? current.items.map((item) =>
          item.id === targetId
            ? {...item, youtubeId: videoId, status: 'uploaded' as const, uploadedAt: nowIso}
            : item,
        )
      : fallbackItem
        ? [
            {...fallbackItem, youtubeId: videoId, status: 'uploaded' as const, uploadedAt: nowIso},
            ...current.items,
          ]
        : current.items;

    persist(
      {
        ...current,
        items: nextItems,
        dailyUploadDate: today,
        dailyUploadCount: prevCount + 1,
      },
      true,
    );
  };

  const handleUploadDriveQueue = async () => {
    let session = ytSession;
    if (!session) {
      setIsConnecting(true);
      try {
        session = await connectYouTubeAndDrive(true);
        setYtSession(session);
      } catch (err) {
        setNotice({tone: 'err', text: formatVideoUploadError(err)});
        setIsConnecting(false);
        return;
      }
      setIsConnecting(false);
    }

    const ready = pendingSortedLargest.filter((i) => Boolean(i.driveFileId));
    if (ready.length === 0) {
      setNotice({
        tone: 'info',
        text: 'Tap "Scan Drive Folder" first to link your Drive videos, or use "Upload Files" below.',
      });
      return;
    }

    const today = getTodayIso();
    const usedToday = archiveRef.current.dailyUploadDate === today ? archiveRef.current.dailyUploadCount : 0;
    const allowedCount = Math.max(0, YOUTUBE_DAILY_UPLOAD_CAP - usedToday);
    if (allowedCount === 0) {
      setNotice({
        tone: 'info',
        text: `Daily safe cap reached (${YOUTUBE_DAILY_UPLOAD_CAP}/${YOUTUBE_DAILY_UPLOAD_CAP}). Continue tomorrow!`,
      });
      return;
    }

    const batch = ready.slice(0, allowedCount);
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setIsUploadingQueue(true);
    setNotice(null);

    let uploadedInBatch = 0;
    try {
      for (let idx = 0; idx < batch.length; idx += 1) {
        if (controller.signal.aborted) break;
        const item = batch[idx];
        setActiveUpload({
          id: item.id,
          title: item.title,
          phase: 'downloading',
          progress: 0,
          doneInBatch: idx,
          totalInBatch: batch.length,
        });

        const blob = await downloadDriveVideoBlob(
          session.accessToken,
          item.driveFileId!,
          (pct) => {
            setActiveUpload((prev) => (prev ? {...prev, phase: 'downloading', progress: pct} : prev));
          },
          controller.signal,
        );

        setActiveUpload((prev) => (prev ? {...prev, phase: 'uploading', progress: 0} : prev));

        const desc = [
          item.folder ? `Folder: ${item.folder}` : '',
          `Original file: ${item.filename}`,
          item.dateIso ? `Date: ${item.dateIso}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const ytId = await uploadBlobToYouTubeResumable({
          accessToken: session.accessToken,
          blob,
          title: item.title,
          description: desc,
          privacyStatus,
          onProgress: (pct) => {
            setActiveUpload((prev) => (prev ? {...prev, phase: 'uploading', progress: pct} : prev));
          },
          signal: controller.signal,
        });

        recordSuccessfulUpload(item.id, ytId);
        uploadedInBatch += 1;
      }

      if (uploadedInBatch > 0) {
        setNotice({
          tone: 'ok',
          text: `Uploaded ${uploadedInBatch} video(s) to YouTube and synced progress!`,
        });
      }
    } catch (err) {
      const formatted = formatVideoUploadError(err);
      if (err instanceof Error && err.message === 'AUTH_EXPIRED') {
        clearMemoryYouTubeSession();
        setYtSession(null);
      }
      setNotice({tone: err instanceof Error && err.message === 'ABORTED' ? 'info' : 'err', text: formatted});
    } finally {
      uploadAbortRef.current = null;
      setIsUploadingQueue(false);
      setActiveUpload(null);
    }
  };

  const handleUploadLocalFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    let session = ytSession;
    if (!session) {
      setIsConnecting(true);
      try {
        session = await connectYouTubeAndDrive(false);
        setYtSession(session);
      } catch (err) {
        setNotice({tone: 'err', text: formatVideoUploadError(err)});
        setIsConnecting(false);
        return;
      }
      setIsConnecting(false);
    }

    const today = getTodayIso();
    const usedToday = archiveRef.current.dailyUploadDate === today ? archiveRef.current.dailyUploadCount : 0;
    const allowedCount = Math.max(0, YOUTUBE_DAILY_UPLOAD_CAP - usedToday);
    if (allowedCount === 0) {
      setNotice({
        tone: 'info',
        text: `Daily safe cap reached (${YOUTUBE_DAILY_UPLOAD_CAP}/${YOUTUBE_DAILY_UPLOAD_CAP}). Continue tomorrow!`,
      });
      return;
    }

    const batch = fileList
      .sort((a, b) => b.size - a.size)
      .slice(0, allowedCount);

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setIsUploadingQueue(true);
    setNotice(null);

    let uploadedInBatch = 0;
    try {
      for (let idx = 0; idx < batch.length; idx += 1) {
        if (controller.signal.aborted) break;
        const file = batch[idx];
        const lowerName = file.name.trim().toLowerCase();
        const match = archiveRef.current.items.find(
          (i) => i.filename.trim().toLowerCase() === lowerName && !i.youtubeId,
        );
        const targetId = match?.id || generateVideoItemId();
        const title = match?.title || formatVideoTitleFromCsv(file.name, '');
        const sizeMb = Math.round((file.size / (1024 * 1024)) * 100) / 100;

        setActiveUpload({
          id: targetId,
          title,
          phase: 'uploading',
          progress: 0,
          doneInBatch: idx,
          totalInBatch: batch.length,
        });

        const ytId = await uploadBlobToYouTubeResumable({
          accessToken: session.accessToken,
          blob: file,
          title,
          description: `Original file: ${file.name}`,
          privacyStatus,
          onProgress: (pct) => {
            setActiveUpload((prev) => (prev ? {...prev, phase: 'uploading', progress: pct} : prev));
          },
          signal: controller.signal,
        });

        recordSuccessfulUpload(
          targetId,
          ytId,
          match
            ? undefined
            : {
                id: targetId,
                title,
                filename: file.name,
                folder: '',
                sizeMb,
                dateIso: extractDateIsoFromText(file.name, ''),
                youtubeId: ytId,
                status: 'uploaded',
              },
        );
        uploadedInBatch += 1;
      }

      if (uploadedInBatch > 0) {
        setNotice({
          tone: 'ok',
          text: `Uploaded ${uploadedInBatch} video(s) to YouTube and synced progress!`,
        });
      }
    } catch (err) {
      const formatted = formatVideoUploadError(err);
      if (err instanceof Error && err.message === 'AUTH_EXPIRED') {
        clearMemoryYouTubeSession();
        setYtSession(null);
      }
      setNotice({tone: err instanceof Error && err.message === 'ABORTED' ? 'info' : 'err', text: formatted});
    } finally {
      uploadAbortRef.current = null;
      setIsUploadingQueue(false);
      setActiveUpload(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-2.5 pb-6">
      {/* Hidden file inputs */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleImportCsvFile}
      />
      <input
        ref={videoFilesInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={handleUploadLocalFiles}
      />

      {/* Compact Header */}
      <section className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3 py-2.5 shadow-[0_3px_12px_-6px_rgba(0,122,85,0.14)]">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted hover:border-accent/40 hover:text-accent cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent">
            <Film className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-sm font-bold tracking-tight text-ink">
              Videos
            </h1>
            <p className="truncate text-[11px] text-ink-soft">
              YouTube archive · Zero Drive space
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAddModal('link')}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-accent px-2.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
          <span>Add</span>
        </button>
      </section>

      {/* Progress / Storage Summary Strip */}
      {stats.total > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-3 space-y-2">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-line-subtle bg-canvas/70 px-2 py-1.5">
              <div className="text-xs font-bold text-ink tabular-nums">
                {stats.uploadedCount} / {stats.total}
              </div>
              <div className="text-[10px] text-ink-soft">On YouTube</div>
            </div>
            <div className="rounded-xl border border-[#b9dfc6] bg-[#eef8f1] px-2 py-1.5">
              <div className="text-xs font-bold text-[#1f6a3c] tabular-nums">
                {formatStorageGb(stats.freedMb)}
              </div>
              <div className="text-[10px] text-[#1f6a3c]/80">Freed</div>
            </div>
            <div className="rounded-xl border border-line-subtle bg-canvas/70 px-2 py-1.5">
              <div className="text-xs font-bold text-ink tabular-nums">
                {formatStorageGb(stats.pendingMb)}
              </div>
              <div className="text-[10px] text-ink-soft">{stats.pendingCount} pending</div>
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
              style={{width: `${stats.pct}%`}}
            />
          </div>
        </section>
      )}

      {/* Notice Banner */}
      {notice && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
            notice.tone === 'err'
              ? 'border-[#e69f98] bg-[#fef2f1] text-[#9b2219]'
              : notice.tone === 'ok'
                ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                : 'border-line bg-surface text-ink-muted'
          }`}
        >
          {notice.tone === 'err' ? (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span className="flex-1">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1">
        {(
          [
            {id: 'watch' as const, label: `Watch (${stats.uploadedCount})`, icon: Play},
            {id: 'queue' as const, label: `Upload (${stats.pendingCount})`, icon: CloudUpload},
            {id: 'playlist' as const, label: 'Playlist', icon: ListVideo},
          ] as const
        ).map(({id, label, icon: Icon}) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* WATCH TAB */}
      {mode === 'watch' && (
        <div className="space-y-2.5">
          {archive.items.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-line bg-surface p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search videos or folder…"
                  className="h-9 w-full rounded-xl border border-line bg-canvas pl-8 pr-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(['all', ...availableYears] as const).map((y) => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => setYearFilter(y)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        yearFilter === y
                          ? 'bg-accent-soft text-accent font-semibold'
                          : 'text-ink-muted hover:bg-surface-muted'
                      }`}
                    >
                      {y === 'all' ? 'All years' : y}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-surface-muted p-0.5">
                  {(
                    [
                      ['uploaded', 'On YouTube'],
                      ['all', 'All'],
                      ['pending', 'Pending'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                        statusFilter === val
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-soft hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {groupedItems.length === 0 ? (
            <section className="rounded-2xl border border-line bg-surface px-4 py-8 text-center space-y-3">
              <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-line bg-accent-soft text-accent">
                <Film className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-ink">
                  {archive.items.length === 0 ? 'No videos yet' : 'No matching videos'}
                </p>
                <p className="mx-auto max-w-xs text-xs text-ink-muted">
                  {archive.items.length === 0
                    ? 'Import videos_index.csv, scan Videos_To_YouTube from Drive, or add YouTube links.'
                    : 'Try clearing the search or switching status filter.'}
                </p>
              </div>
              {archive.items.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setMode('queue')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>Open Upload Queue</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink hover:border-accent/40 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import CSV</span>
                  </button>
                </div>
              )}
            </section>
          ) : (
            groupedItems.map((group) => (
              <section key={group.monthKey} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold tracking-tight text-ink">
                    {group.monthLabel}
                  </h2>
                  <span className="text-[11px] text-ink-soft tabular-nums">
                    {group.items.length} video{group.items.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {group.items.map((item) => {
                    const isUploaded = Boolean(item.youtubeId);
                    if (isUploaded) {
                      return (
                        <article
                          key={item.id}
                          className="overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-accent/40"
                        >
                          <button
                            type="button"
                            onClick={() => setPlayingId(item.id)}
                            className="group relative block aspect-video w-full overflow-hidden bg-[#101815] cursor-pointer"
                          >
                            <img
                              src={getYouTubeThumbUrl(item.youtubeId)}
                              alt={item.title}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/20 transition-colors group-hover:bg-black/30">
                              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-accent shadow-md transition-transform group-hover:scale-105">
                                <Play className="ml-0.5 h-5 w-5 fill-current" />
                              </span>
                            </span>
                            {item.sizeMb > 0 && (
                              <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                                {formatStorageGb(item.sizeMb)}
                              </span>
                            )}
                          </button>
                          <div className="flex items-start justify-between gap-2 p-2.5">
                            <div className="min-w-0 flex-1">
                              <h3 className="truncate text-xs font-semibold text-ink">
                                {item.title}
                              </h3>
                              <p className="mt-0.5 truncate text-[10.5px] text-ink-soft tabular-nums">
                                {item.dateIso || formatFolderLabel(item.folder)}
                                {item.folder && item.dateIso ? ` · ${formatFolderLabel(item.folder)}` : ''}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => handleCopyLink(item)}
                                aria-label="Copy YouTube link"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-accent cursor-pointer"
                              >
                                {copiedId === item.id ? (
                                  <Check className="h-3.5 w-3.5 text-accent" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                aria-label="Edit video"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    }

                    return (
                      <article
                        key={item.id}
                        className="flex items-center justify-between gap-2.5 rounded-2xl border border-dashed border-line bg-surface/80 p-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-xs font-semibold text-ink">
                            {item.title}
                          </h3>
                          <p className="mt-0.5 truncate text-[10.5px] text-ink-soft tabular-nums">
                            {formatStorageGb(item.sizeMb)} · {formatFolderLabel(item.folder)} · Pending
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line bg-canvas px-2 text-[11px] font-semibold text-accent hover:border-accent/40 cursor-pointer"
                        >
                          <Link2 className="h-3 w-3" />
                          <span>Link</span>
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {/* UPLOAD QUEUE TAB */}
      {mode === 'queue' && (
        <div className="space-y-2.5">
          {/* Google YouTube & Drive Connection Card */}
          <section className="rounded-2xl border border-line bg-surface p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-ink">
                  {ytSession ? 'Connected to YouTube' : 'Connect Google for Web Upload'}
                </h2>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {ytSession
                    ? `${ytSession.email || 'Active session'}${ytSession.hasDriveAccess ? ' · YouTube + Drive' : ' · YouTube only'}`
                    : 'Upload directly from Google Drive (Videos_To_YouTube) or device to YouTube.'}
                </p>
              </div>
              {ytSession ? (
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  className="inline-flex h-8 shrink-0 items-center rounded-xl border border-line bg-canvas px-2.5 text-[11px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
                >
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  disabled={isConnecting}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                >
                  {isConnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Connect YouTube &amp; Drive</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-2">
              <div className="flex items-center gap-2 text-[11px] text-ink-muted tabular-nums">
                <span>
                  Today: <strong className="text-ink">{stats.usedToday}/{YOUTUBE_DAILY_UPLOAD_CAP}</strong>
                </span>
                <span>·</span>
                <label className="inline-flex items-center gap-1.5">
                  <span>Visibility:</span>
                  <select
                    value={privacyStatus}
                    onChange={(e) => setPrivacyStatus(e.target.value as 'unlisted' | 'private')}
                    className="rounded-lg border border-line bg-canvas px-1.5 py-0.5 text-[11px] font-semibold text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="unlisted">Unlisted (recommended)</option>
                    <option value="private">Private</option>
                  </select>
                </label>
              </div>
            </div>

            {/* Active Action Buttons */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={handleScanDriveFolder}
                disabled={isScanningDrive || isUploadingQueue}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-[11px] font-semibold text-ink hover:border-accent/40 disabled:opacity-60 cursor-pointer"
              >
                {isScanningDrive ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <FolderSearch className="h-3.5 w-3.5 text-accent" />
                )}
                <span>Scan Drive</span>
              </button>

              <button
                type="button"
                onClick={handleUploadDriveQueue}
                disabled={isUploadingQueue || isScanningDrive}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-accent px-2.5 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>Upload Batch</span>
              </button>

              <button
                type="button"
                onClick={() => videoFilesInputRef.current?.click()}
                disabled={isUploadingQueue}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-[11px] font-semibold text-ink hover:border-accent/40 disabled:opacity-60 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-accent" />
                <span>Upload Files</span>
              </button>

              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-[11px] font-semibold text-ink hover:border-accent/40 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-ink-muted" />
                <span>Import CSV</span>
              </button>
            </div>

            {scanStatusText && (
              <p className="text-[11px] font-medium text-accent">{scanStatusText}</p>
            )}

            {activeUpload && (
              <div className="space-y-1.5 rounded-xl border border-accent/30 bg-accent-soft/50 p-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-ink">
                    [{activeUpload.doneInBatch + 1}/{activeUpload.totalInBatch}] {activeUpload.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => uploadAbortRef.current?.abort()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#c62828] px-2 py-0.5 text-[10px] font-semibold text-white cursor-pointer"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Stop
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-ink-muted tabular-nums">
                  <span>
                    {activeUpload.phase === 'downloading'
                      ? 'Reading from Google Drive…'
                      : 'Uploading to YouTube…'}
                  </span>
                  <span className="font-semibold text-accent">{activeUpload.progress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-150"
                    style={{width: `${activeUpload.progress}%`}}
                  />
                </div>
              </div>
            )}

            <p className="text-[10.5px] leading-relaxed text-ink-soft">
              Keep this tab open during upload. Uploads run largest-first so you reclaim the most Google Drive storage fastest (up to {YOUTUBE_DAILY_UPLOAD_CAP}/day on free YouTube API quota). Enable <strong>YouTube Data API v3</strong> and <strong>Google Drive API</strong> once in Google Cloud for project <strong>family-dashboard-a11bb</strong>.
            </p>
          </section>

          {/* Pending Queue List */}
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line-subtle px-3 py-2">
              <h2 className="text-xs font-bold text-ink">
                Pending Queue ({pendingSortedLargest.length})
              </h2>
              {archive.items.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2 py-1 text-[10.5px] font-semibold text-ink hover:border-accent/40 cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Export CSV</span>
                </button>
              )}
            </div>

            {pendingSortedLargest.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-1">
                <p className="text-xs font-semibold text-ink">
                  {archive.items.length === 0
                    ? 'Queue is empty'
                    : 'All videos are uploaded to YouTube!'}
                </p>
                <p className="text-[11px] text-ink-muted">
                  {archive.items.length === 0
                    ? 'Tap "Scan Drive" to load Videos_To_YouTube or "Import CSV" to load videos_index.csv.'
                    : 'Double-check they play on YouTube, then delete Videos_To_YouTube from Drive and empty Drive Trash.'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {pendingSortedLargest.map((item, idx) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-ink-soft tabular-nums">
                          #{idx + 1}
                        </span>
                        <span className="truncate text-xs font-semibold text-ink">
                          {item.title}
                        </span>
                        {item.driveFileId && (
                          <span className="shrink-0 rounded-md bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-semibold text-accent">
                            Drive ready
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[10.5px] text-ink-soft tabular-nums">
                        {formatStorageGb(item.sizeMb)} · {formatFolderLabel(item.folder)}
                        {item.dateIso ? ` · ${item.dateIso}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-canvas px-2 text-[10.5px] font-semibold text-accent hover:border-accent/40 cursor-pointer"
                      >
                        <Link2 className="h-3 w-3" />
                        <span>Link</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Remove ${item.title}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* PLAYLIST TAB */}
      {mode === 'playlist' && (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line-subtle px-3 py-2">
            <h2 className="text-xs font-bold text-ink">Unlisted YouTube Playlist</h2>
            <button
              type="button"
              onClick={() => openAddModal('playlist')}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-canvas px-2 text-[11px] font-semibold text-accent hover:border-accent/40 cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              <span>{playlistId ? 'Change' : 'Set Playlist'}</span>
            </button>
          </div>
          {playlistId ? (
            <div className="aspect-video w-full bg-[#101815]">
              <iframe
                src={getYouTubePlaylistEmbedUrl(playlistId)}
                title="Family YouTube Playlist"
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="px-4 py-8 text-center space-y-2.5">
              <p className="text-xs font-semibold text-ink">No playlist linked yet</p>
              <p className="mx-auto max-w-xs text-[11px] text-ink-muted">
                Paste an Unlisted YouTube playlist link to watch all your videos in one player with zero Google Drive storage.
              </p>
              <button
                type="button"
                onClick={() => openAddModal('playlist')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Playlist Link</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* INLINE VIDEO PLAYER MODAL */}
      {playingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={playingItem.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs"
          onClick={() => setPlayingId(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-[#0d1411] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <h2 className="truncate text-xs font-semibold">{playingItem.title}</h2>
                <p className="truncate text-[10.5px] text-white/65 tabular-nums">
                  {playingItem.dateIso || formatFolderLabel(playingItem.folder)}
                  {playingItem.sizeMb > 0 ? ` · ${formatStorageGb(playingItem.sizeMb)}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlayingId(null)}
                aria-label="Close player"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="aspect-video w-full bg-black">
              <iframe
                key={playingItem.youtubeId}
                src={getYouTubeEmbedUrl(playingItem.youtubeId, true)}
                title={playingItem.title}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={playingIndex <= 0}
                  onClick={() => setPlayingId(uploadedList[playingIndex - 1]?.id || null)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-medium hover:bg-white/20 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={playingIndex >= uploadedList.length - 1}
                  onClick={() => setPlayingId(uploadedList[playingIndex + 1]?.id || null)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-medium hover:bg-white/20 disabled:opacity-35 cursor-pointer"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <a
                  href={`https://www.youtube.com/watch?v=${playingItem.youtubeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-medium hover:bg-white/20"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  YouTube
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const item = playingItem;
                    setPlayingId(null);
                    setDeleteTarget(item);
                  }}
                  aria-label="Remove video from list"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT BOTTOM SHEET */}
      <BottomSheet
        open={showAddSheet}
        onClose={() => {
          setShowAddSheet(false);
          setEditingItem(null);
        }}
        title={editingItem ? 'Edit Video' : 'Add Videos'}
      >
        <div className="space-y-3">
          {!editingItem && (
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-muted p-1">
              {(
                [
                  ['link', 'YouTube Link'],
                  ['csv', 'Import CSV'],
                  ['playlist', 'Playlist'],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setAddTab(tab);
                    setFormError(null);
                  }}
                  className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                    addTab === tab
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {formError && (
            <p className="rounded-xl border border-[#e69f98] bg-[#fef2f1] px-3 py-2 text-xs text-[#9b2219]">
              {formError}
            </p>
          )}

          {(editingItem || addTab === 'link') && (
            <form onSubmit={handleSaveLink} className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink">
                  YouTube Video URL or ID
                </label>
                <input
                  type="text"
                  value={linkUrlDraft}
                  onChange={(e) => setLinkUrlDraft(e.target.value)}
                  placeholder="https://youtu.be/... or leave blank if pending"
                  className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-ink">Title</label>
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="e.g. 2022-12 - Family Trip"
                  className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-ink-muted">
                    Folder / Album
                  </label>
                  <input
                    type="text"
                    value={folderDraft}
                    onChange={(e) => setFolderDraft(e.target.value)}
                    placeholder="2025/2025-05"
                    className="h-9 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-ink-muted">
                    Size (MB)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={sizeMbDraft}
                    onChange={(e) => setSizeMbDraft(e.target.value)}
                    placeholder="0"
                    className="h-9 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-ink-muted">
                  Date
                </label>
                <input
                  type="date"
                  value={dateDraft}
                  onChange={(e) => setDateDraft(e.target.value)}
                  className="h-9 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                {editingItem && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingItem;
                      setShowAddSheet(false);
                      setEditingItem(null);
                      setDeleteTarget(target);
                    }}
                    className="mr-auto inline-flex h-10 items-center gap-1 rounded-xl border border-[#e69f98] bg-[#fef2f1] px-3 text-xs font-semibold text-[#9b2219] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowAddSheet(false);
                    setEditingItem(null);
                  }}
                  className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-ink-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {!editingItem && addTab === 'csv' && (
            <div className="space-y-3 py-2 text-center">
              <p className="text-xs text-ink-muted">
                Choose the <strong>videos_index.csv</strong> file from your Google Drive folder{' '}
                <strong>Videos_To_YouTube</strong> to load all 63 videos at once.
              </p>
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>Choose videos_index.csv</span>
              </button>
            </div>
          )}

          {!editingItem && addTab === 'playlist' && (
            <form onSubmit={handleSavePlaylist} className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink">
                  YouTube Playlist URL or ID
                </label>
                <input
                  type="text"
                  value={playlistDraft}
                  onChange={(e) => setPlaylistDraft(e.target.value)}
                  placeholder="https://www.youtube.com/playlist?list=PL..."
                  className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-ink-soft">
                  Make sure the YouTube playlist is set to <strong>Unlisted</strong> so it plays inside the app.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddSheet(false)}
                  className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-ink-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
                >
                  Save Playlist
                </button>
              </div>
            </form>
          )}
        </div>
      </BottomSheet>

      {/* CONFIRM DELETE SHEET */}
      <BottomSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remove Video Entry?"
      >
        <div className="space-y-3">
          <p className="text-xs text-ink-muted">
            Remove <strong className="text-ink">{deleteTarget?.title}</strong> from your app list?
            This will <strong>not</strong> delete the video from Google Drive or YouTube.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="h-10 rounded-xl bg-[#c62828] px-4 text-xs font-semibold text-white hover:bg-[#a61f1f] cursor-pointer"
            >
              Remove
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
