import {
  AlertCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Files,
  Folder,
  FolderOpen,
  Images,
  LayoutGrid,
  List,
  Loader2,
  Presentation,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  APPS_SCRIPT_TOKEN,
  canPreviewInline,
  DEFAULT_DRIVE_FOLDER_ID,
  downloadDriveFile,
  DriveApiError,
  fetchAppsScriptThumbnailUrl,
  fetchDriveFileBlob,
  formatFileSize,
  getFolderName,
  getSharpThumbnailUrl,
  isAppsScriptThumbLink,
  isAppsScriptToken,
  listFolderContents,
  type DriveFileCategory,
  type DriveFileItem,
} from '../services/driveService';
import {
  clearAccessToken,
  googleSignIn,
  initGoogleAuth,
  type GoogleAccountProfile,
} from '../services/googleAuth';
import {
  movePhotoToPrivate,
  OWNER_EMAIL,
  uploadFileToDrive,
} from '../services/sheetSyncService';
import {getActiveAppsScriptEmail, getAppsScriptDriveUrl} from '../utils/appsScriptConfig';
import {useBackHandler} from '../utils/backNavigation';
import {
  isFilePrintable,
  printDriveItem,
  saveBlobToDevice,
  shareFileBlob,
} from '../utils/fileActions';
import {deleteCachedThumbnail} from '../utils/imageCache';
import {isNativeAndroidApk} from '../utils/platform';
import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';
import {syncUserWorkspacePatch} from '../services/userWorkspaceSyncService';
import {GoogleSignInButton} from './GoogleSignInButton';
import {OriginalImageModal} from './OriginalImageModal';

const PdfViewer = lazy(() =>
  import('./PdfViewer').then((mod) => ({default: mod.PdfViewer})),
);

type FilterType = 'all' | 'folder' | 'pdf' | 'image' | 'doc' | 'media';
type ViewMode = 'grid' | 'list';
type SortMode = 'name' | 'date' | 'size';

interface Crumb {
  id: string;
  name: string;
}

interface PreviewState {
  file: DriveFileItem;
  url: string | null;
  blob: Blob | null;
  downloadName: string | null;
  mime: string;
  loading: boolean;
  error: string | null;
}

interface ActionNoticeState {
  type: 'info' | 'error';
  text: string;
}

const VIEW_MODE_KEY = 'family_drive_view_mode';

function loadViewMode(userEmail?: string | null): ViewMode {
  try {
    const raw = readUserScopedItem(VIEW_MODE_KEY, VIEW_MODE_KEY, userEmail);
    return raw === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function getFileVisual(category: DriveFileCategory) {
  switch (category) {
    case 'folder':
      return {
        Icon: Folder,
        badge: 'DIR',
        tileClass: 'bg-[#fdf1dc] text-[#9f5b0d] border-[#cfa96e]',
        surfaceClass: 'bg-gradient-to-br from-[#fff9ec] to-[#f7e5c4]',
        label: 'Folder',
      };
    case 'pdf':
      return {
        Icon: FileText,
        badge: 'PDF',
        tileClass: 'bg-[#fcecef] text-[#be2c4a] border-[#f2c8d1]',
        surfaceClass: 'bg-gradient-to-br from-[#fff7f8] to-[#fbe7eb]',
        label: 'PDF',
      };
    case 'image':
      return {
        Icon: FileImage,
        badge: 'IMG',
        tileClass: 'bg-[#eaf5ec] text-[#287a46] border-[#c4e3cb]',
        surfaceClass: 'bg-gradient-to-br from-[#f6fcf7] to-[#e6f5ea]',
        label: 'Image',
      };
    case 'video':
      return {
        Icon: FileVideo,
        badge: 'VID',
        tileClass: 'bg-[#e8f1fb] text-[#2060a8] border-[#c5dbf3]',
        surfaceClass: 'bg-gradient-to-br from-[#f4f9ff] to-[#e4effc]',
        label: 'Video',
      };
    case 'audio':
      return {
        Icon: FileAudio,
        badge: 'AUD',
        tileClass: 'bg-[#e6f5f3] text-[#0f766e] border-[#bde2dd]',
        surfaceClass: 'bg-gradient-to-br from-[#f3fbfa] to-[#e1f4f1]',
        label: 'Audio',
      };
    case 'sheet':
      return {
        Icon: FileSpreadsheet,
        badge: 'XLS',
        tileClass: 'bg-[#e8f5ec] text-[#1f6e43] border-[#c2e2cc]',
        surfaceClass: 'bg-gradient-to-br from-[#f4fbf6] to-[#e3f3e8]',
        label: 'Sheet',
      };
    case 'slide':
      return {
        Icon: Presentation,
        badge: 'PPT',
        tileClass: 'bg-[#fef2e6] text-[#c05e12] border-[#f4d4b8]',
        surfaceClass: 'bg-gradient-to-br from-[#fff9f2] to-[#fdecd9]',
        label: 'Slides',
      };
    case 'doc':
      return {
        Icon: FileText,
        badge: 'DOC',
        tileClass: 'bg-[#eaf0fb] text-[#2a54a6] border-[#c7d6f3]',
        surfaceClass: 'bg-gradient-to-br from-[#f5f8ff] to-[#e5edfc]',
        label: 'Document',
      };
    default:
      return {
        Icon: File,
        badge: 'FILE',
        tileClass: 'bg-[#eef1f2] text-[#4c5b63] border-[#d7dde0]',
        surfaceClass: 'bg-gradient-to-br from-[#f8f9fa] to-[#ebeff0]',
        label: 'File',
      };
  }
}

interface DriveThumbnailProps {
  src?: string;
  alt: string;
  Icon: typeof File;
  tileClass: string;
  variant: 'grid' | 'list';
}

function DriveThumbnail({src, alt, Icon, tileClass, variant}: DriveThumbnailProps) {
  const [thumbMode, setThumbMode] = useState<'sharp' | 'raw' | 'failed'>('sharp');
  const [scriptThumbUrl, setScriptThumbUrl] = useState<string | null>(null);
  const isScriptThumb = isAppsScriptThumbLink(src);
  const sharpSrc = getSharpThumbnailUrl(src, 480);
  const activeSrc = isScriptThumb
    ? scriptThumbUrl || undefined
    : thumbMode === 'sharp'
      ? sharpSrc || src
      : thumbMode === 'raw'
        ? src
        : undefined;

  useEffect(() => {
    let active = true;
    if (!isScriptThumb || !src) {
      setScriptThumbUrl(null);
      return;
    }
    void fetchAppsScriptThumbnailUrl(src, variant === 'grid' ? 360 : 160).then((url) => {
      if (active) {
        setScriptThumbUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [isScriptThumb, src, variant]);

  if (activeSrc) {
    return (
      <img
        src={activeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        className={
          variant === 'grid'
            ? 'h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]'
            : 'h-full w-full object-cover'
        }
        onError={() => {
          if (thumbMode === 'sharp' && src && src !== sharpSrc && !isScriptThumb) {
            setThumbMode('raw');
          } else {
            setThumbMode('failed');
          }
        }}
      />
    );
  }

  if (variant === 'grid') {
    return (
      <span
        className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border shadow-xs transition-transform duration-150 group-hover:scale-105 ${tileClass}`}
      >
        <Icon className="h-5 w-5" strokeWidth={1.9} />
      </span>
    );
  }

  return <Icon className="h-4 w-4" strokeWidth={1.9} />;
}

interface DriveBrowserProps {
  onOpenZayaanGallery?: () => void;
  userEmail?: string | null;
}

export function DriveBrowser({
  onOpenZayaanGallery,
  userEmail,
}: DriveBrowserProps = {}) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<GoogleAccountProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [breadcrumbs, setBreadcrumbs] = useState<Crumb[]>([
    {id: DEFAULT_DRIVE_FOLDER_ID, name: 'Documents'},
  ]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode(userEmail));
  const [sortMode, setSortMode] = useState<SortMode>('name');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [actionNotice, setActionNotice] = useState<ActionNoticeState | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [imagePreviewFile, setImagePreviewFile] = useState<DriveFileItem | null>(null);

  const previewUrlRef = useRef<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const currentFolder = breadcrumbs[breadcrumbs.length - 1];
  const effectiveEmail = (userEmail || user?.email || getActiveAppsScriptEmail() || '')
    .trim()
    .toLowerCase();
  const isOwner = effectiveEmail === OWNER_EMAIL.toLowerCase();

  const handleMoveImageToPrivate = async (file: DriveFileItem): Promise<string> => {
    if (!isOwner) {
      throw new Error(`Only ${OWNER_EMAIL} can move items to Private.`);
    }
    const res = await movePhotoToPrivate({
      email: effectiveEmail,
      fileId: file.id,
      folderId: currentFolder?.id || DEFAULT_DRIVE_FOLDER_ID,
    });
    void deleteCachedThumbnail(file.id);
    setFiles((prev) => prev.filter((item) => item.id !== file.id));
    setImagePreviewFile(null);
    setActionNotice({
      type: 'info',
      text: `Moved "${res.fileName}" to Private (${OWNER_EMAIL} only).`,
    });
    return `Moved to Private (${OWNER_EMAIL} only).`;
  };

  useEffect(() => {
    setViewMode(loadViewMode(userEmail));
  }, [userEmail]);

  const handleChangeView = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      writeUserScopedItem(VIEW_MODE_KEY, mode, userEmail);
      syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
    } catch {
      // Ignore.
    }
  };

  const cycleSort = () => {
    setSortMode((prev) =>
      prev === 'name' ? 'date' : prev === 'date' ? 'size' : 'name',
    );
  };

  const sortLabel =
    sortMode === 'name' ? 'Name' : sortMode === 'date' ? 'Newest' : 'Size';

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, [revokePreviewUrl]);

  useBackHandler(breadcrumbs.length > 1, () => {
    setSearch('');
    setFilter('all');
    setBreadcrumbs((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    return true;
  });

  useBackHandler(Boolean(preview), () => {
    revokePreviewUrl();
    setPreview(null);
    return true;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && preview) {
        revokePreviewUrl();
        setPreview(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preview, revokePreviewUrl]);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        if (getAppsScriptDriveUrl()) {
          setToken(APPS_SCRIPT_TOKEN);
          setNeedsAuth(false);
        } else if (accessToken) {
          setToken(accessToken);
          setNeedsAuth(false);
        } else {
          setToken(null);
          setFiles([]);
          setNeedsAuth(true);
        }
        setIsCheckingAuth(false);
      },
      () => {
        revokePreviewUrl();
        setPreview(null);
        setImagePreviewFile(null);
        setUser(null);
        setToken(null);
        setFiles([]);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, [revokePreviewUrl]);

  const fetchFolder = useCallback(
    async (activeToken: string, folderId: string, resolveRootName = false) => {
      setIsLoading(true);
      setLoadError(null);
      setActionNotice(null);
      try {
        const items = await listFolderContents(activeToken, folderId);
        let folderAccessDenied = false;

        if (resolveRootName || items.length === 0) {
          try {
            const name = await getFolderName(activeToken, folderId);
            if (resolveRootName) {
              setBreadcrumbs((prev) =>
                prev.length > 0 && prev[0].id === folderId
                  ? [{id: folderId, name}, ...prev.slice(1)]
                  : prev,
              );
            }
          } catch (metaErr) {
            if (
              metaErr instanceof DriveApiError &&
              (metaErr.status === 403 || metaErr.status === 404) &&
              items.length === 0
            ) {
              folderAccessDenied = true;
            }
          }
        }

        setFiles(items);
        if (folderAccessDenied) {
          setLoadError(
            `This account doesn't have access to folder ${folderId} yet. Share the folder with this email (Viewer) or switch to the owner account.`,
          );
        }
      } catch (err) {
        if (err instanceof DriveApiError && err.status === 401 && !isAppsScriptToken(activeToken)) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your Google Drive session expired. Please sign in again.');
        } else if (err instanceof DriveApiError && err.status === 403) {
          setLoadError(
            isAppsScriptToken(activeToken)
              ? err.message
              : 'Access denied. Sign in again and make sure the Google Drive permission box is checked, and that this account can view the folder.',
          );
        } else {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load files from Google Drive.',
          );
        }
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!token || needsAuth) return;
    void fetchFolder(token, currentFolder.id, breadcrumbs.length === 1);
  }, [token, needsAuth, currentFolder.id, fetchFolder, breadcrumbs.length]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setLoadError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      const nextToken = getAppsScriptDriveUrl() ? APPS_SCRIPT_TOKEN : result.accessToken;
      setToken(nextToken);
      setNeedsAuth(!nextToken);
      setBreadcrumbs([{id: DEFAULT_DRIVE_FOLDER_ID, name: 'Documents'}]);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code: unknown}).code)
          : '';
      const message = err instanceof Error ? err.message : '';
      if (isNativeAndroidApk() && code === 'DEVELOPER_ERROR') {
        setAuthNotice(
          'Add the Android app (com.zayaanapps.familydashboard) and your APK SHA-1 fingerprint in Firebase Console → Project settings.',
        );
      } else if (code === 'SIGN_IN_CANCELLED') {
        setAuthNotice('Sign-in was cancelled.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthNotice(
          `Add "${window.location.hostname}" under Firebase Console → Authentication → Settings → Authorized domains.`,
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthNotice(
          'Enable Google under Firebase Console → Authentication → Sign-in method.',
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice('Pop-up was blocked. Allow pop-ups for this site and try again.');
      } else {
        setAuthNotice(message || 'Sign-in was cancelled or blocked. Please try again.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleOpenFolder = (folder: DriveFileItem) => {
    setSearch('');
    setFilter('all');
    setBreadcrumbs((prev) => [...prev, {id: folder.id, name: folder.name}]);
  };

  const handleJumpCrumb = (index: number) => {
    setSearch('');
    setFilter('all');
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const handleDownload = async (
    file: DriveFileItem,
    cached?: {blob?: Blob | null; downloadName?: string | null; previewMime?: string},
  ) => {
    if (!token || file.category === 'folder') return;
    setDownloadingId(file.id);
    setActionNotice(null);
    try {
      const res = cached?.blob
        ? await saveBlobToDevice(
            cached.blob,
            cached.downloadName || file.name,
            cached.previewMime,
          )
        : await downloadDriveFile(token, file);
      if (res.savedTo) {
        setActionNotice({
          type: 'info',
          text: `Saved "${res.fileName}" to ${res.savedTo}.`,
        });
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Session expired. Please sign in again to download files.');
      } else {
        setActionNotice({
          type: 'error',
          text: err instanceof Error ? err.message : `Failed to download ${file.name}.`,
        });
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const handlePrint = async (
    file: DriveFileItem,
    cached?: {blob?: Blob | null; previewMime?: string; url?: string | null},
  ) => {
    if (!token || file.category === 'folder') return;
    setPrintingId(file.id);
    setActionNotice(null);
    try {
      await printDriveItem(token, file, cached);
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Session expired. Please sign in again to print files.');
      } else {
        setActionNotice({
          type: 'error',
          text: err instanceof Error ? err.message : `Unable to print ${file.name}.`,
        });
      }
    } finally {
      setPrintingId(null);
    }
  };

  const handleShare = async (
    file: DriveFileItem,
    cached?: {blob?: Blob | null; downloadName?: string | null; previewMime?: string},
  ) => {
    if (!token || file.category === 'folder') return;
    setSharingId(file.id);
    setActionNotice(null);
    try {
      let blob = cached?.blob || null;
      let downloadName = cached?.downloadName || file.name;
      let previewMime = cached?.previewMime || file.mimeType;

      if (!blob) {
        const fetched = await fetchDriveFileBlob(token, file);
        blob = fetched.blob;
        downloadName = fetched.downloadName;
        previewMime = fetched.previewMime;
      }

      const result = await shareFileBlob({
        blob,
        fileName: downloadName,
        mimeType: previewMime,
        title: file.name,
        webViewLink: file.webViewLink,
      });

      if (result.message) {
        setActionNotice({type: 'info', text: result.message});
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Session expired. Please sign in again to share files.');
      } else {
        setActionNotice({
          type: 'error',
          text: err instanceof Error ? err.message : `Unable to share ${file.name}.`,
        });
      }
    } finally {
      setSharingId(null);
    }
  };

  const handleOpenPreview = async (file: DriveFileItem) => {
    if (!token) return;
    if (file.category === 'folder') {
      handleOpenFolder(file);
      return;
    }

    revokePreviewUrl();
    setActionNotice(null);

    if (file.category === 'image') {
      setPreview(null);
      setImagePreviewFile(file);
      return;
    }

    if (!canPreviewInline(file)) {
      setPreview({
        file,
        url: null,
        blob: null,
        downloadName: null,
        mime: file.mimeType,
        loading: false,
        error: null,
      });
      return;
    }

    setPreview({
      file,
      url: null,
      blob: null,
      downloadName: null,
      mime: file.mimeType,
      loading: true,
      error: null,
    });
    try {
      const {blob, downloadName, previewMime} = await fetchDriveFileBlob(token, file);
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreview({
        file,
        url,
        blob,
        downloadName,
        mime: previewMime,
        loading: false,
        error: null,
      });
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        setPreview(null);
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Session expired. Please sign in again to view files.');
      } else {
        setPreview({
          file,
          url: null,
          blob: null,
          downloadName: null,
          mime: file.mimeType,
          loading: false,
          error: err instanceof Error ? err.message : 'Unable to load preview.',
        });
      }
    }
  };

  const handleClosePreview = () => {
    revokePreviewUrl();
    setPreview(null);
  };

  const counts = useMemo(
    () => ({
      all: files.length,
      folder: files.filter((f) => f.category === 'folder').length,
      pdf: files.filter((f) => f.category === 'pdf').length,
      image: files.filter((f) => f.category === 'image').length,
      doc: files.filter(
        (f) => f.category === 'doc' || f.category === 'sheet' || f.category === 'slide',
      ).length,
      media: files.filter((f) => f.category === 'video' || f.category === 'audio').length,
    }),
    [files],
  );

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = files.filter((file) => {
      if (q && !file.name.toLowerCase().includes(q)) return false;
      if (filter === 'all') return true;
      if (filter === 'doc') {
        return file.category === 'doc' || file.category === 'sheet' || file.category === 'slide';
      }
      if (filter === 'media') {
        return file.category === 'video' || file.category === 'audio';
      }
      return file.category === filter;
    });

    return [...list].sort((a, b) => {
      if (a.category === 'folder' && b.category !== 'folder') return -1;
      if (b.category === 'folder' && a.category !== 'folder') return 1;
      if (sortMode === 'date') {
        const da = a.modifiedTime ? Date.parse(a.modifiedTime) : 0;
        const db = b.modifiedTime ? Date.parse(b.modifiedTime) : 0;
        return db - da;
      }
      if (sortMode === 'size') {
        return (Number(b.size) || 0) - (Number(a.size) || 0);
      }
      return a.name.localeCompare(b.name);
    });
  }, [files, search, filter, sortMode]);

  const galleryImages = useMemo(
    () => filteredFiles.filter((f) => f.category === 'image'),
    [filteredFiles],
  );
  const currentImageIndex = imagePreviewFile
    ? galleryImages.findIndex((img) => img.id === imagePreviewFile.id)
    : -1;

  if (isCheckingAuth) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-8 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
        <p className="mt-2.5 text-xs text-ink-muted">Checking Google Drive connection…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-2xs">
        <div className="bg-gradient-to-br from-[#e6f3f1] via-surface to-[#fcf6eb] px-5 py-7 text-center">
          <div className="relative mx-auto flex h-14 w-24 items-center justify-center">
            <span
              className="absolute left-1 inline-flex h-9 w-9 -rotate-12 items-center justify-center rounded-xl border border-[#ebd5b3] bg-[#fdf3e3] text-[#b46a14] shadow-2xs"
              aria-hidden="true"
            >
              <Folder className="h-4 w-4" strokeWidth={1.9} />
            </span>
            <span
              className="absolute right-1 inline-flex h-9 w-9 rotate-12 items-center justify-center rounded-xl border border-[#f2c8d1] bg-[#fcecef] text-[#be2c4a] shadow-2xs"
              aria-hidden="true"
            >
              <FileText className="h-4 w-4" strokeWidth={1.9} />
            </span>
            <span className="relative z-10 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-accent/25 border-b-2 border-b-accent/35 bg-gradient-to-b from-[#f1faf8] to-[#dfefec] text-accent shadow-sm">
              <Files className="h-6 w-6" strokeWidth={1.9} />
            </span>
          </div>

          <h2 className="mt-3 font-display text-base font-bold tracking-tight text-ink">
            Documents
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-ink-muted">
            Sign in with Google to view PDFs, records, photos, and shared files in one place.
          </p>

          <div className="mt-3.5 inline-flex flex-wrap items-center justify-center gap-2 rounded-xl border border-line bg-surface/85 px-3 py-1.5 text-[11px] font-medium text-ink-muted shadow-2xs">
            <span className="inline-flex items-center gap-1">
              <FileText className="h-3.5 w-3.5 text-[#be2c4a]" />
              PDFs
            </span>
            <span className="text-line" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <FileImage className="h-3.5 w-3.5 text-[#287a46]" />
              Images
            </span>
            <span className="text-line" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Download className="h-3.5 w-3.5 text-accent" />
              Downloads
            </span>
          </div>

          <div className="mt-4 flex justify-center">
            <GoogleSignInButton
              onClick={() => void handleLogin()}
              disabled={isLoggingIn}
              label={isLoggingIn ? 'Connecting…' : 'Sign in with Google'}
            />
          </div>

          {authNotice && (
            <p className="mx-auto mt-3 max-w-sm text-xs text-[#9b3d2b]" role="alert">
              {authNotice}
            </p>
          )}
        </div>
      </section>
    );
  }

  const filterTabs: Array<{
    id: FilterType;
    label: string;
    count: number;
    icon: typeof Folder;
  }> = [
    {id: 'all', label: 'All', count: counts.all, icon: Files},
    {id: 'folder', label: 'Folders', count: counts.folder, icon: Folder},
    {id: 'pdf', label: 'PDFs', count: counts.pdf, icon: FileText},
    {id: 'image', label: 'Images', count: counts.image, icon: FileImage},
    {id: 'doc', label: 'Docs', count: counts.doc, icon: FileSpreadsheet},
    {id: 'media', label: 'Media', count: counts.media, icon: FileVideo},
  ];

  const summaryParts = [
    counts.folder > 0 ? `${counts.folder} folder${counts.folder === 1 ? '' : 's'}` : null,
    counts.pdf > 0 ? `${counts.pdf} PDF${counts.pdf === 1 ? '' : 's'}` : null,
    counts.image > 0 ? `${counts.image} photo${counts.image === 1 ? '' : 's'}` : null,
    counts.doc > 0 ? `${counts.doc} doc${counts.doc === 1 ? '' : 's'}` : null,
    counts.media > 0 ? `${counts.media} media` : null,
  ].filter(Boolean);

  const folderItems =
    filter === 'all' ? filteredFiles.filter((f) => f.category === 'folder') : [];
  const fileItems =
    folderItems.length > 0
      ? filteredFiles.filter((f) => f.category !== 'folder')
      : filteredFiles;
  const showSplitFolders = folderItems.length > 0 && fileItems.length > 0;
  const gridItemsToRender = showSplitFolders ? fileItems : filteredFiles;

  return (
    <div className="space-y-2.5">
      {/* Compact minimal iconed bordered Documents header & controls */}
      <section className="overflow-hidden rounded-2xl border border-[#c4d0ce] bg-surface shadow-2xs">
        <div className="flex items-center justify-between gap-2 bg-gradient-to-br from-[#e7f4f2] via-surface to-[#fcf7ee] px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/35 border-b-2 border-b-accent/45 bg-gradient-to-b from-[#f1faf8] to-[#dfefec] text-accent shadow-2xs"
              aria-hidden="true"
            >
              <Files className="h-[18px] w-[18px]" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-bold tracking-tight text-ink">
                {currentFolder.name}
              </h2>
              <p className="truncate text-[11px] text-ink-muted tabular-nums">
                {summaryParts.length > 0 ? summaryParts.join(' · ') : `${files.length} items`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {currentFolder?.id && (
              <>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                    const picked = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (picked.length === 0 || isUploading) return;
                    const activeEmail = (
                      userEmail ||
                      user?.email ||
                      getActiveAppsScriptEmail() ||
                      ''
                    ).trim();
                    if (!activeEmail) {
                      setActionNotice({
                        type: 'error',
                        text: 'Please sign in with Google to upload files.',
                      });
                      return;
                    }
                    setIsUploading(true);
                    let uploaded = 0;
                    let firstError: string | null = null;
                    for (let i = 0; i < picked.length; i++) {
                      setActionNotice({
                        type: 'info',
                        text: `Uploading ${i + 1} of ${picked.length}: ${picked[i].name}…`,
                      });
                      try {
                        await uploadFileToDrive({
                          email: activeEmail,
                          folderId: currentFolder.id,
                          file: picked[i],
                          uploadScope: 'documents',
                        });
                        uploaded++;
                      } catch (err) {
                        if (!firstError) {
                          firstError =
                            err instanceof Error
                              ? err.message
                              : `Could not upload ${picked[i].name}.`;
                        }
                      }
                    }
                    setIsUploading(false);
                    if (uploaded > 0 && token) {
                      await fetchFolder(token, currentFolder.id);
                    }
                    if (firstError && uploaded === 0) {
                      setActionNotice({type: 'error', text: firstError});
                    } else if (firstError) {
                      setActionNotice({
                        type: 'error',
                        text: `Uploaded ${uploaded} of ${picked.length}. ${firstError}`,
                      });
                    } else {
                      setActionNotice({
                        type: 'info',
                        text: `Uploaded ${uploaded} file${uploaded === 1 ? '' : 's'} to ${currentFolder.name}.`,
                      });
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  disabled={isUploading}
                  aria-label="Upload files to current folder"
                  title={`Upload to ${currentFolder.name}`}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-accent/45 border-b-2 border-b-accent/60 bg-accent-soft px-2 text-[11px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white cursor-pointer disabled:opacity-55"
                >
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Upload</span>
                </button>
              </>
            )}
            {onOpenZayaanGallery && (
              <button
                type="button"
                onClick={onOpenZayaanGallery}
                aria-label="Open Zayaan Photo Gallery"
                title="Zayaan Gallery"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#cfa96e] border-b-2 border-b-[#b88f50] bg-gradient-to-b from-[#fffdf8] to-[#f9efe0] px-2 text-[11px] font-semibold text-[#6f4e22] transition-colors hover:border-[#b46a14] cursor-pointer"
              >
                <Images className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Gallery</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleChangeView(viewMode === 'grid' ? 'list' : 'grid')}
              aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
              title={viewMode === 'grid' ? 'List view' : 'Grid view'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] border-b-2 border-b-[#aabbb8] bg-surface text-ink-muted transition-colors hover:border-accent/50 hover:text-ink cursor-pointer"
            >
              {viewMode === 'grid' ? (
                <List className="h-3.5 w-3.5" />
              ) : (
                <LayoutGrid className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => token && void fetchFolder(token, currentFolder.id)}
              disabled={isLoading}
              aria-label="Refresh documents"
              title="Refresh"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] border-b-2 border-b-[#aabbb8] bg-surface text-ink-muted transition-colors hover:border-accent/50 hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Subfolder breadcrumbs only when navigated deeper */}
        {breadcrumbs.length > 1 && (
          <div className="flex items-center justify-between gap-2 border-t border-[#d7e0de] bg-canvas/55 px-3 py-1.5">
            <nav
              aria-label="Folder path"
              className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-[11px]"
            >
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <div key={crumb.id} className="flex shrink-0 items-center gap-1">
                    {idx > 0 && <ChevronRight className="h-3 w-3 text-ink-soft" />}
                    <button
                      type="button"
                      onClick={() => handleJumpCrumb(idx)}
                      disabled={isLast}
                      className={`inline-flex max-w-[145px] items-center gap-1 truncate rounded-md border px-1.5 py-0.5 whitespace-nowrap transition-colors ${
                        isLast
                          ? 'border-accent/35 bg-accent-soft/70 font-semibold text-ink cursor-default'
                          : 'border-[#c4d0ce] bg-surface text-ink-muted hover:border-accent/45 hover:text-accent cursor-pointer'
                      }`}
                    >
                      {idx === 0 ? (
                        <Files className="h-3 w-3 shrink-0 text-accent" />
                      ) : (
                        <Folder className="h-3 w-3 shrink-0 text-[#b46a14]" />
                      )}
                      <span className="truncate">{crumb.name}</span>
                    </button>
                  </div>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={() => handleJumpCrumb(breadcrumbs.length - 2)}
              aria-label="Go up one folder"
              className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded-md border border-[#c4d0ce] bg-surface px-1.5 text-[11px] font-medium text-ink-muted hover:border-accent/45 hover:text-ink cursor-pointer"
            >
              <ChevronLeft className="h-3 w-3" />
              <span>Up</span>
            </button>
          </div>
        )}

        {/* Integrated compact Search + Sort */}
        <div className="flex items-center gap-1.5 border-t border-[#d7e0de] px-2.5 py-2">
          <div className="flex h-9 flex-1 items-center gap-1.5 rounded-xl border border-[#c4d0ce] bg-canvas/70 px-2.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search documents, PDFs, folders…"
              aria-label="Search documents"
              className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-soft focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={cycleSort}
            title="Change sort order"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-[#c4d0ce] bg-canvas/70 px-2.5 text-[11px] font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-ink-muted" />
            <span className="whitespace-nowrap">{sortLabel}</span>
          </button>
        </div>

        {/* Compact iconed bordered type strip */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-[#d7e0de] bg-canvas/40 px-2.5 py-1.5">
          {filterTabs.map(({id, label, count, icon: Icon}) => {
            const isActive = filter === id;
            if (id !== 'all' && count === 0 && !isActive) return null;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  isActive
                    ? 'border-accent bg-accent text-white'
                    : 'border-[#c4d0ce] bg-surface text-ink-muted hover:border-accent/50 hover:text-ink'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{label}</span>
                <span className={isActive ? 'text-white/80' : 'text-ink-soft'}>{count}</span>
              </button>
            );
          })}
        </div>
      </section>

      {actionNotice && (
        <div
          role={actionNotice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            actionNotice.type === 'error'
              ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
              : 'border-accent/30 bg-accent-soft text-accent'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="min-w-0">{actionNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            aria-label="Dismiss message"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main file content (Grid or List) */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-line bg-surface p-2.5 animate-pulse"
            >
              <div className="aspect-[4/3] w-full rounded-xl bg-surface-muted" />
              <div className="mt-2.5 h-3 w-4/5 rounded bg-surface-muted" />
              <div className="mt-1.5 h-2.5 w-1/2 rounded bg-surface-muted" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-7 text-center shadow-2xs">
          <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]">
            <AlertCircle className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <p className="mx-auto mt-2.5 max-w-sm text-xs text-[#9b3d2b]">{loadError}</p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => token && void fetchFolder(token, currentFolder.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
            <a
              href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-medium text-ink hover:bg-surface-muted"
            >
              <span>Open in Drive</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void handleLogin()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" />
              <span>Switch account</span>
            </button>
          </div>
        </section>
      ) : filteredFiles.length === 0 ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-9 text-center shadow-2xs">
          <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-canvas text-ink-soft">
            <FolderOpen className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <p className="mt-2.5 text-xs text-ink-muted">
            {files.length === 0
              ? 'No files found in this folder for the signed-in account.'
              : 'No files match your search or filter.'}
          </p>
          {files.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilter('all');
              }}
              className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 text-accent" />
              <span>Show all files</span>
            </button>
          ) : (
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <a
                href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover"
              >
                <span>Open folder in Drive</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => void handleLogin()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" />
                <span>Switch account</span>
              </button>
            </div>
          )}
        </section>
      ) : viewMode === 'grid' ? (
        <div className="space-y-2.5">
          {showSplitFolders && (
            <section className="overflow-hidden rounded-2xl border border-[#c9b28b] bg-surface shadow-2xs">
              <div className="flex items-center justify-between border-b border-[#e5d5b9] bg-[#fcf7ee] px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#874f0e]">
                  <Folder className="h-3.5 w-3.5 text-[#b46a14]" strokeWidth={2.2} />
                  <span>Folders</span>
                </span>
                <span className="rounded-md border border-[#d6be96] bg-surface px-1.5 py-px text-[10px] font-semibold text-[#874f0e] tabular-nums">
                  {folderItems.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3">
                {folderItems.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => handleOpenFolder(folder)}
                    className="group flex min-h-[48px] items-center gap-2 rounded-xl border border-[#cfa96e] border-b-[3px] border-b-[#b88f50] bg-gradient-to-b from-[#fffdf9] to-[#fcedd2] px-2.5 py-1.5 text-left shadow-2xs transition-all duration-100 hover:-translate-y-0.5 hover:border-[#b46a14] active:translate-y-[1px] cursor-pointer"
                  >
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#d6b178] bg-[#fbe7c2] text-[#9f5b0d]">
                      <Folder className="h-3.5 w-3.5" strokeWidth={2.1} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">
                      {folder.name}
                    </span>
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#dec498] bg-surface/80 text-[#9f5b0d]">
                      <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="overflow-hidden rounded-2xl border border-[#c4d0ce] bg-surface shadow-2xs">
            {showSplitFolders && (
              <div className="flex items-center justify-between border-b border-[#d7e0de] bg-canvas/55 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted">
                  <Files className="h-3.5 w-3.5 text-accent" strokeWidth={2.1} />
                  <span>Files</span>
                </span>
                <span className="rounded-md border border-[#c4d0ce] bg-surface px-1.5 py-px text-[10px] font-semibold text-ink-muted tabular-nums">
                  {fileItems.length}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3 lg:grid-cols-4">
              {gridItemsToRender.map((file) => {
                const {Icon, badge, tileClass, surfaceClass, label} = getFileVisual(file.category);
                const sizeStr = formatFileSize(file.size);
                const dateStr = file.modifiedTime
                  ? new Date(file.modifiedTime).toLocaleDateString(undefined, {
                      day: 'numeric',
                      month: 'short',
                    })
                  : '';
                const isDownloading = downloadingId === file.id;
                const isPrinting = printingId === file.id;
                const isSharing = sharingId === file.id;
                const canPrint = isFilePrintable(file.category, file.mimeType);
                const isFolder = file.category === 'folder';

                return (
                  <div
                    key={file.id}
                    className={`group relative flex flex-col overflow-hidden rounded-xl border p-1.5 shadow-[0_2px_6px_-2px_rgba(18,24,24,0.06)] transition-all duration-100 hover:-translate-y-0.5 ${
                      isFolder
                        ? 'border-[#cfa96e] border-b-[3px] border-b-[#b88f50] bg-gradient-to-b from-[#fffdf9] to-[#fcedd2] hover:border-[#b46a14]'
                        : 'border-[#c4d0ce] border-b-[3px] border-b-[#aabbb8] bg-gradient-to-b from-surface to-[#f5f8f7] hover:border-accent/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenPreview(file)}
                      className="flex flex-1 flex-col text-left cursor-pointer"
                    >
                      <div
                        className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border ${
                          isFolder ? 'border-[#dec396]' : 'border-[#d3dddb]'
                        } ${surfaceClass}`}
                      >
                        <DriveThumbnail
                          src={file.category === 'image' ? file.thumbnailLink : undefined}
                          alt={file.name}
                          Icon={Icon}
                          tileClass={tileClass}
                          variant="grid"
                        />

                        {file.category !== 'image' && (
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute right-0 top-0 h-4 w-4 rounded-bl-md border-b border-l bg-surface/90 ${
                              isFolder ? 'border-[#dec396]' : 'border-[#cfd9d7]'
                            }`}
                          />
                        )}

                        <span
                          className={`absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-bold tracking-wide shadow-2xs ${tileClass}`}
                        >
                          <Icon className="h-2.5 w-2.5" strokeWidth={2.2} />
                          <span>{badge}</span>
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center gap-1.5 px-1 pb-0.5">
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-1 text-xs font-semibold leading-snug text-ink">
                            {file.name}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-ink-soft tabular-nums">
                            {isFolder ? 'Open folder' : sizeStr || label}
                            {dateStr && (
                              <>
                                <span className="mx-1" aria-hidden="true">·</span>
                                {dateStr}
                              </>
                            )}
                          </p>
                        </div>
                        {isFolder && (
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#dec498] bg-surface/80 text-[#9f5b0d]">
                            <ChevronRight className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </button>

                    {!isFolder && (
                      <div className="mt-1.5 flex items-center gap-1 border-t border-[#d9e2e0] pt-1.5">
                        <button
                          type="button"
                          onClick={() => void handlePrint(file)}
                          disabled={!canPrint || isPrinting}
                          aria-label={`Print ${file.name}`}
                          title={canPrint ? 'Print' : 'Printing not supported for this file'}
                          className="inline-flex h-7 flex-1 items-center justify-center rounded-lg border border-[#c4d0ce] bg-surface text-ink-muted shadow-2xs transition-colors hover:border-accent/50 hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isPrinting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Printer className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleShare(file)}
                          disabled={isSharing}
                          aria-label={`Share ${file.name}`}
                          title="Share"
                          className="inline-flex h-7 flex-1 items-center justify-center rounded-lg border border-[#c4d0ce] bg-surface text-ink-muted shadow-2xs transition-colors hover:border-accent/50 hover:text-ink cursor-pointer disabled:opacity-60"
                        >
                          {isSharing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Share2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownload(file)}
                          disabled={isDownloading}
                          aria-label={`Download ${file.name}`}
                          title="Download"
                          className="inline-flex h-7 flex-1 items-center justify-center rounded-lg border border-accent/35 bg-accent-soft text-accent shadow-2xs transition-colors hover:border-accent hover:bg-accent hover:text-white cursor-pointer disabled:opacity-60"
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-[#c4d0ce] bg-surface shadow-2xs">
          <ul className="divide-y divide-[#d7e0de]">
            {filteredFiles.map((file) => {
              const {Icon, badge, tileClass, label} = getFileVisual(file.category);
              const sizeStr = formatFileSize(file.size);
              const dateStr = file.modifiedTime
                ? new Date(file.modifiedTime).toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : '';
              const isDownloading = downloadingId === file.id;
              const isPrinting = printingId === file.id;
              const isSharing = sharingId === file.id;
              const canPrint = isFilePrintable(file.category, file.mimeType);

              return (
                <li
                  key={file.id}
                  className="flex min-h-[56px] items-center gap-2.5 px-3 py-2 transition-colors hover:bg-canvas/60"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenPreview(file)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${tileClass}`}
                    >
                      <DriveThumbnail
                        src={file.category === 'image' ? file.thumbnailLink : undefined}
                        alt=""
                        Icon={Icon}
                        tileClass={tileClass}
                        variant="list"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-ink">
                          {file.name}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-1 py-px text-[9px] font-bold tracking-wide ${tileClass}`}
                        >
                          {badge}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-ink-soft tabular-nums">
                        {label}
                        {sizeStr && (
                          <>
                            <span className="mx-1" aria-hidden="true">·</span>
                            {sizeStr}
                          </>
                        )}
                        {dateStr && (
                          <>
                            <span className="mx-1" aria-hidden="true">·</span>
                            {dateStr}
                          </>
                        )}
                      </span>
                    </span>
                  </button>

                  {file.category === 'folder' ? (
                    <button
                      type="button"
                      onClick={() => handleOpenFolder(file)}
                      aria-label={`Open folder ${file.name}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#cfa96e] bg-[#fdf3e1] text-[#9f5b0d] hover:border-[#b46a14] cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handlePrint(file)}
                        disabled={!canPrint || isPrinting}
                        aria-label={`Print ${file.name}`}
                        title={canPrint ? 'Print' : 'Printing not supported for this file'}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted transition-colors hover:border-accent/50 hover:bg-surface-muted hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isPrinting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Printer className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShare(file)}
                        disabled={isSharing}
                        aria-label={`Share ${file.name}`}
                        title="Share"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#c4d0ce] bg-canvas text-ink-muted transition-colors hover:border-accent/50 hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-60"
                      >
                        {isSharing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Share2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownload(file)}
                        disabled={isDownloading}
                        aria-label={`Download ${file.name}`}
                        title="Download"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-accent/35 bg-accent-soft text-accent transition-colors hover:bg-accent hover:text-white cursor-pointer disabled:opacity-60"
                      >
                        {isDownloading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Android-friendly inline file & PDF viewer positioned cleanly below the app Header */}
      {preview && (
        <div
          className="fixed inset-x-0 bottom-0 top-[calc(3rem+1px+env(safe-area-inset-top,0px))] z-20 flex flex-col bg-surface sm:bg-black/55 sm:p-4 sm:items-center sm:justify-center lg:left-56"
          role="dialog"
          aria-modal="true"
          aria-label={preview.file.name}
          onClick={handleClosePreview}
        >
          <div
            className="flex h-full w-full min-h-0 flex-col overflow-hidden bg-surface sm:max-h-[780px] sm:max-w-4xl sm:rounded-2xl sm:border sm:border-line sm:shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Viewer top bar */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-2.5 py-2">
              {(() => {
                const {Icon: PreviewIcon, tileClass: previewTileClass, label: previewLabel} =
                  getFileVisual(preview.file.category);
                return (
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClosePreview}
                      aria-label="Close viewer"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${previewTileClass}`}
                      aria-hidden="true"
                    >
                      <PreviewIcon className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-ink">
                        {preview.file.name}
                      </h3>
                      <p className="truncate text-[11px] text-ink-soft tabular-nums">
                        {previewLabel}
                        {formatFileSize(preview.file.size) &&
                          ` · ${formatFileSize(preview.file.size)}`}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    void handlePrint(preview.file, {
                      blob: preview.blob,
                      previewMime: preview.mime,
                      url: preview.url,
                    })
                  }
                  disabled={
                    preview.loading ||
                    printingId === preview.file.id ||
                    !isFilePrintable(preview.file.category, preview.mime)
                  }
                  aria-label="Print file"
                  title={
                    isFilePrintable(preview.file.category, preview.mime)
                      ? 'Print'
                      : 'Printing not supported for this file'
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#c4d0ce] bg-canvas px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent/50 hover:bg-surface-muted cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {printingId === preview.file.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Print</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleShare(preview.file, {
                      blob: preview.blob,
                      downloadName: preview.downloadName,
                      previewMime: preview.mime,
                    })
                  }
                  disabled={preview.loading || sharingId === preview.file.id}
                  aria-label="Share file"
                  title="Share"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#c4d0ce] bg-canvas px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent/50 hover:bg-surface-muted cursor-pointer disabled:opacity-60"
                >
                  {sharingId === preview.file.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Share</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownload(preview.file, {
                      blob: preview.blob,
                      downloadName: preview.downloadName,
                      previewMime: preview.mime,
                    })
                  }
                  disabled={downloadingId === preview.file.id}
                  aria-label="Download file"
                  title="Download"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-accent bg-accent px-2.5 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer disabled:opacity-60 sm:px-3"
                >
                  {downloadingId === preview.file.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Download</span>
                </button>
                {preview.file.webViewLink && (
                  <a
                    href={preview.file.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open in Google Drive"
                    title="Open in Drive"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted hover:text-ink"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>

            {actionNotice && (
              <div
                role={actionNotice.type === 'error' ? 'alert' : 'status'}
                className={`flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-xs ${
                  actionNotice.type === 'error'
                    ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                    : 'border-accent/25 bg-accent-soft text-accent'
                }`}
              >
                <span className="min-w-0 truncate">{actionNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  aria-label="Dismiss message"
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-black/5 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Viewer body */}
            <div
              className={`relative flex min-h-0 flex-1 bg-[#e8eceb] ${
                preview.url && preview.mime === 'application/pdf'
                  ? 'flex-col overflow-hidden'
                  : 'items-center justify-center overflow-auto overscroll-contain'
              }`}
            >
              {preview.loading ? (
                <div className="text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
                  <p className="mt-2 text-xs text-ink-muted">Loading file preview…</p>
                </div>
              ) : preview.error ? (
                <div className="max-w-sm rounded-2xl border border-line bg-surface px-5 py-5 text-center shadow-sm">
                  <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]">
                    <AlertCircle className="h-5 w-5" />
                  </span>
                  <p className="mt-2.5 text-xs text-[#9b3d2b]">{preview.error}</p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(preview.file)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-accent bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download instead</span>
                  </button>
                </div>
              ) : preview.url && preview.mime === 'application/pdf' ? (
                <Suspense
                  fallback={
                    <div className="text-center">
                      <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
                      <p className="mt-2 text-xs text-ink-muted">Opening PDF viewer…</p>
                    </div>
                  }
                >
                  <PdfViewer blobUrl={preview.url} fileName={preview.file.name} />
                </Suspense>
              ) : preview.url && preview.mime.startsWith('video/') ? (
                <div className="flex h-full w-full items-center justify-center bg-black p-2">
                  <video src={preview.url} controls className="max-h-full max-w-full rounded-lg" />
                </div>
              ) : preview.url && preview.mime.startsWith('audio/') ? (
                <div className="w-full max-w-md rounded-2xl border border-line bg-surface px-5 py-6 text-center shadow-sm">
                  <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-accent/25 bg-accent-soft text-accent">
                    <FileAudio className="h-7 w-7" />
                  </span>
                  <p className="mt-3 truncate text-sm font-semibold text-ink">
                    {preview.file.name}
                  </p>
                  <audio src={preview.url} controls className="mt-4 w-full" />
                </div>
              ) : (
                <div className="max-w-sm rounded-2xl border border-line bg-surface px-5 py-6 text-center shadow-sm">
                  <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-canvas text-ink-soft shadow-2xs">
                    <File className="h-7 w-7" />
                  </span>
                  <p className="mt-3 text-xs text-ink-muted">
                    Inline preview isn’t available for this file type. Tap Download or open it in
                    Google Drive.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(preview.file)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-accent bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download file</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Original-Quality Image Lightbox */}
      {token && imagePreviewFile && (
        <OriginalImageModal
          token={token}
          file={imagePreviewFile}
          canMoveToPrivate={isOwner && isAppsScriptToken(token)}
          onMoveToPrivate={handleMoveImageToPrivate}
          index={currentImageIndex >= 0 ? currentImageIndex : undefined}
          total={galleryImages.length > 1 ? galleryImages.length : undefined}
          onPrev={
            galleryImages.length > 1 && currentImageIndex >= 0
              ? () => {
                  const prevIdx =
                    (currentImageIndex - 1 + galleryImages.length) % galleryImages.length;
                  setImagePreviewFile(galleryImages[prevIdx]);
                }
              : undefined
          }
          onNext={
            galleryImages.length > 1 && currentImageIndex >= 0
              ? () => {
                  const nextIdx = (currentImageIndex + 1) % galleryImages.length;
                  setImagePreviewFile(galleryImages[nextIdx]);
                }
              : undefined
          }
          onClose={() => setImagePreviewFile(null)}
          onSessionExpired={() => {
            setImagePreviewFile(null);
            clearAccessToken();
            setToken(null);
            setNeedsAuth(true);
            setAuthNotice('Session expired. Please sign in again to view original photos.');
          }}
        />
      )}
    </div>
  );
}
