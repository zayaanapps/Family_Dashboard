import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Presentation,
  RefreshCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  canPreviewInline,
  DEFAULT_DRIVE_FOLDER_ID,
  downloadDriveFile,
  DriveApiError,
  fetchDriveFileBlob,
  formatFileSize,
  getFolderName,
  listFolderContents,
  type DriveFileCategory,
  type DriveFileItem,
} from '../services/driveService';
import {
  clearAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
  type GoogleAccountProfile,
} from '../services/googleAuth';
import {GoogleSignInButton} from './GoogleSignInButton';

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
  mime: string;
  loading: boolean;
  error: string | null;
}

const VIEW_MODE_KEY = 'family_drive_view_mode';

function loadViewMode(): ViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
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
        tileClass: 'bg-[#fdf3e3] text-[#b46a14]',
        surfaceClass: 'bg-[#fdf6ea]',
        label: 'Folder',
      };
    case 'pdf':
      return {
        Icon: FileText,
        badge: 'PDF',
        tileClass: 'bg-[#fcecef] text-[#be2c4a]',
        surfaceClass: 'bg-[#fdf2f4]',
        label: 'PDF',
      };
    case 'image':
      return {
        Icon: FileImage,
        badge: 'IMG',
        tileClass: 'bg-[#eaf5ec] text-[#287a46]',
        surfaceClass: 'bg-[#f1f9f3]',
        label: 'Image',
      };
    case 'video':
      return {
        Icon: FileVideo,
        badge: 'VID',
        tileClass: 'bg-[#e8f1fb] text-[#2060a8]',
        surfaceClass: 'bg-[#f0f6fd]',
        label: 'Video',
      };
    case 'audio':
      return {
        Icon: FileAudio,
        badge: 'AUD',
        tileClass: 'bg-[#e6f5f3] text-[#0f766e]',
        surfaceClass: 'bg-[#eef8f6]',
        label: 'Audio',
      };
    case 'sheet':
      return {
        Icon: FileSpreadsheet,
        badge: 'XLS',
        tileClass: 'bg-[#e8f5ec] text-[#1f6e43]',
        surfaceClass: 'bg-[#f0f8f3]',
        label: 'Sheet',
      };
    case 'slide':
      return {
        Icon: Presentation,
        badge: 'PPT',
        tileClass: 'bg-[#fef2e6] text-[#c05e12]',
        surfaceClass: 'bg-[#fef7ef]',
        label: 'Slides',
      };
    case 'doc':
      return {
        Icon: FileText,
        badge: 'DOC',
        tileClass: 'bg-[#eaf0fb] text-[#2a54a6]',
        surfaceClass: 'bg-[#f2f6fd]',
        label: 'Document',
      };
    default:
      return {
        Icon: File,
        badge: 'FILE',
        tileClass: 'bg-[#eef1f2] text-[#4c5b63]',
        surfaceClass: 'bg-[#f4f6f7]',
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
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        className={
          variant === 'grid'
            ? 'h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]'
            : 'h-full w-full object-cover'
        }
        onError={() => setFailed(true)}
      />
    );
  }

  if (variant === 'grid') {
    return (
      <span
        className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl shadow-xs ${tileClass}`}
      >
        <Icon className="h-6 w-6" strokeWidth={1.9} />
      </span>
    );
  }

  return <Icon className="h-5 w-5" strokeWidth={1.9} />;
}

export function DriveBrowser() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<GoogleAccountProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [breadcrumbs, setBreadcrumbs] = useState<Crumb[]>([
    {id: DEFAULT_DRIVE_FOLDER_ID, name: 'Family Drive'},
  ]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [viewMode, setViewMode] = useState<ViewMode>(loadViewMode);
  const [sortMode, setSortMode] = useState<SortMode>('name');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [imageZoom, setImageZoom] = useState(1);

  const previewUrlRef = useRef<string | null>(null);
  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  const handleChangeView = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, mode);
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
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setFiles([]);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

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
        if (err instanceof DriveApiError && err.status === 401) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your Google Drive session expired. Please sign in again.');
        } else if (err instanceof DriveApiError && err.status === 403) {
          setLoadError(
            'Access denied. Sign in again and make sure the Google Drive permission box is checked, and that this account can view the folder.',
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
      setToken(result.accessToken);
      setNeedsAuth(false);
      setBreadcrumbs([{id: DEFAULT_DRIVE_FOLDER_ID, name: 'Family Drive'}]);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code: unknown}).code)
          : '';
      const message = err instanceof Error ? err.message : '';
      if (code === 'DEVELOPER_ERROR') {
        setAuthNotice(
          'Add the Android app (com.kuafizamilazayaan.familydashboard) and your APK SHA-1 fingerprint in Firebase Console → family-dashboard-a11bb → Project settings.',
        );
      } else if (code === 'SIGN_IN_CANCELLED') {
        setAuthNotice('Sign-in was cancelled.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthNotice(
          `Add "${window.location.hostname}" under Firebase Console → family-dashboard-a11bb → Authentication → Settings → Authorized domains.`,
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthNotice(
          'Enable Google under Firebase Console → family-dashboard-a11bb → Authentication → Sign-in method.',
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

  const handleSignOut = async () => {
    revokePreviewUrl();
    setPreview(null);
    await googleSignOut();
    setUser(null);
    setToken(null);
    setFiles([]);
    setNeedsAuth(true);
    setBreadcrumbs([{id: DEFAULT_DRIVE_FOLDER_ID, name: 'Family Drive'}]);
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

  const handleDownload = async (file: DriveFileItem) => {
    if (!token || file.category === 'folder') return;
    setDownloadingId(file.id);
    setActionNotice(null);
    try {
      await downloadDriveFile(token, file);
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Session expired. Please sign in again to download files.');
      } else {
        setActionNotice(
          err instanceof Error ? err.message : `Failed to download ${file.name}.`,
        );
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const handleOpenPreview = async (file: DriveFileItem) => {
    if (!token) return;
    if (file.category === 'folder') {
      handleOpenFolder(file);
      return;
    }

    revokePreviewUrl();
    setImageZoom(1);
    setActionNotice(null);

    if (!canPreviewInline(file)) {
      setPreview({file, url: null, mime: file.mimeType, loading: false, error: null});
      return;
    }

    setPreview({file, url: null, mime: file.mimeType, loading: true, error: null});
    try {
      const {blob, previewMime} = await fetchDriveFileBlob(token, file);
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreview({file, url, mime: previewMime, loading: false, error: null});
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
  const currentImageIndex = preview
    ? galleryImages.findIndex((img) => img.id === preview.file.id)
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
      <section className="overflow-hidden rounded-3xl border border-line bg-surface">
        <div className="bg-gradient-to-br from-[#e6f2f0] via-surface to-[#f4f6f6] px-5 py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-white shadow-sm">
            <HardDrive className="h-7 w-7" strokeWidth={1.8} />
          </div>
          <h2 className="mt-4 text-lg font-semibold tracking-tight text-ink">
            Family Drive Vault
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
            Sign in with Google to browse folders, preview PDFs and photos right inside the app,
            and download files with read-only access.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-[11px] font-medium text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-[#be2c4a]" />
              Inline PDF viewer
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileImage className="h-3.5 w-3.5 text-[#287a46]" />
              Photo gallery
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5 text-accent" />
              Direct downloads
            </span>
          </div>

          <div className="mt-5 flex justify-center">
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

        <div className="border-t border-line-subtle bg-surface px-4 py-3 text-center">
          <a
            href={`https://drive.google.com/drive/folders/${DEFAULT_DRIVE_FOLDER_ID}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
          >
            <span>Open folder directly in Google Drive</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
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
    {id: 'all', label: 'All', count: counts.all, icon: HardDrive},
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

  return (
    <div className="space-y-3">
      {/* Rich compact Drive header */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-start justify-between gap-3 px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
              aria-hidden="true"
            >
              <HardDrive className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink">
                {currentFolder.name}
              </h2>
              <p className="truncate text-[11px] text-ink-soft tabular-nums">
                {summaryParts.length > 0 ? summaryParts.join(' · ') : `${files.length} items`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => handleChangeView(viewMode === 'grid' ? 'list' : 'grid')}
              aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
              title={viewMode === 'grid' ? 'List view' : 'Grid view'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              {viewMode === 'grid' ? (
                <List className="h-4 w-4" />
              ) : (
                <LayoutGrid className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => token && void fetchFolder(token, currentFolder.id)}
              disabled={isLoading}
              aria-label="Refresh folder"
              title="Refresh"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              aria-label="Sign out of Google Drive"
              title="Sign out"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Breadcrumbs + signed-in account strip */}
        <div className="flex items-center justify-between gap-2 border-t border-line-subtle bg-canvas/50 px-3.5 py-2">
          <nav
            aria-label="Folder path"
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-xs"
          >
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={crumb.id} className="flex shrink-0 items-center gap-1">
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-ink-soft" />}
                  <button
                    type="button"
                    onClick={() => handleJumpCrumb(idx)}
                    disabled={isLast}
                    className={`inline-flex max-w-[150px] items-center gap-1 truncate rounded px-1 py-0.5 whitespace-nowrap ${
                      isLast
                        ? 'font-semibold text-ink cursor-default'
                        : 'text-ink-muted hover:text-accent cursor-pointer'
                    }`}
                  >
                    {idx === 0 && <Folder className="h-3 w-3 shrink-0 text-[#b46a14]" />}
                    <span className="truncate">{crumb.name}</span>
                  </button>
                </div>
              );
            })}
          </nav>
          {user?.email && (
            <a
              href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open in Drive (${user.email})`}
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-accent hover:underline whitespace-nowrap"
            >
              <span className="hidden sm:inline max-w-[150px] truncate">{user.email}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </section>

      {/* Search + Sort bar */}
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2 rounded-2xl border border-line bg-surface px-3">
          <Search className="h-4 w-4 shrink-0 text-ink-soft" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search PDFs, photos, folders…"
            aria-label="Search Drive files"
            className="min-h-[42px] flex-1 bg-transparent text-sm text-ink placeholder:text-ink-soft focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-soft hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={cycleSort}
          title="Change sort order"
          className="inline-flex h-[44px] shrink-0 items-center gap-1.5 rounded-2xl border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
        >
          <ArrowUpDown className="h-3.5 w-3.5 text-ink-muted" />
          <span className="whitespace-nowrap">{sortLabel}</span>
        </button>
      </div>

      {/* Icon-paired filter strip */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {filterTabs.map(({id, label, count, icon: Icon}) => {
          const isActive = filter === id;
          if (id !== 'all' && count === 0 && !isActive) return null;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                isActive
                  ? 'border-accent bg-accent text-white shadow-xs'
                  : 'border-line bg-surface text-ink-muted hover:border-accent/40 hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
              <span className={isActive ? 'text-white/80' : 'text-ink-soft'}>{count}</span>
            </button>
          );
        })}
      </div>

      {actionNotice && (
        <div
          role="alert"
          className="rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-3 py-2 text-xs text-[#9b3d2b]"
        >
          {actionNotice}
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
        <section className="rounded-2xl border border-line bg-surface px-4 py-7 text-center">
          <p className="mx-auto max-w-sm text-xs text-[#9b3d2b]">{loadError}</p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => token && void fetchFolder(token, currentFolder.id)}
              className="min-h-[40px] rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              Retry
            </button>
            <a
              href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink hover:bg-surface-muted"
            >
              <span>Open in Drive</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="min-h-[40px] rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
            >
              Switch account
            </button>
          </div>
        </section>
      ) : filteredFiles.length === 0 ? (
        <section className="rounded-2xl border border-line bg-surface px-4 py-10 text-center">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-muted text-ink-soft">
            <FolderOpen className="h-6 w-6" strokeWidth={1.7} />
          </span>
          <p className="mt-3 text-xs text-ink-muted">
            {files.length === 0
              ? 'No files found in this folder for the signed-in account.'
              : 'No files match your search or filter.'}
          </p>
          {files.length === 0 && (
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <a
                href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover"
              >
                <span>Open folder in Drive</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="min-h-[40px] rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Switch account
              </button>
            </div>
          )}
        </section>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {filteredFiles.map((file) => {
            const {Icon, badge, tileClass, surfaceClass, label} = getFileVisual(file.category);
            const sizeStr = formatFileSize(file.size);
            const dateStr = file.modifiedTime
              ? new Date(file.modifiedTime).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                })
              : '';
            const isDownloading = downloadingId === file.id;

            return (
              <div
                key={file.id}
                className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-accent/40"
              >
                <button
                  type="button"
                  onClick={() => void handleOpenPreview(file)}
                  className="flex flex-1 flex-col text-left cursor-pointer"
                >
                  <div
                    className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden ${surfaceClass}`}
                  >
                    <DriveThumbnail
                      src={file.category === 'image' ? file.thumbnailLink : undefined}
                      alt={file.name}
                      Icon={Icon}
                      tileClass={tileClass}
                      variant="grid"
                    />
                    <span
                      className={`absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wide shadow-xs ${tileClass}`}
                    >
                      {badge}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-2.5">
                    <p className="line-clamp-2 text-xs font-semibold leading-snug text-ink">
                      {file.name}
                    </p>
                    <p className="mt-1.5 truncate text-[10px] text-ink-soft tabular-nums">
                      {file.category === 'folder' ? 'Open folder' : sizeStr || label}
                      {dateStr && (
                        <>
                          <span className="mx-1" aria-hidden="true">·</span>
                          {dateStr}
                        </>
                      )}
                    </p>
                  </div>
                </button>

                {file.category !== 'folder' && (
                  <button
                    type="button"
                    onClick={() => void handleDownload(file)}
                    disabled={isDownloading}
                    aria-label={`Download ${file.name}`}
                    title="Download"
                    className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface/90 text-accent shadow-sm backdrop-blur-xs transition-colors hover:bg-accent hover:text-white cursor-pointer disabled:opacity-60"
                  >
                    {isDownloading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <ul className="divide-y divide-line-subtle">
            {filteredFiles.map((file) => {
              const {Icon, tileClass, label} = getFileVisual(file.category);
              const sizeStr = formatFileSize(file.size);
              const dateStr = file.modifiedTime
                ? new Date(file.modifiedTime).toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : '';
              const isDownloading = downloadingId === file.id;

              return (
                <li
                  key={file.id}
                  className="flex min-h-[64px] items-center gap-3 px-3 py-2.5 transition-colors hover:bg-canvas/60"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenPreview(file)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl ${tileClass}`}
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
                      <span className="block truncate text-[13px] font-semibold text-ink">
                        {file.name}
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
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleOpenPreview(file)}
                        aria-label={`Preview ${file.name}`}
                        title="View"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownload(file)}
                        disabled={isDownloading}
                        aria-label={`Download ${file.name}`}
                        title="Download"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent transition-colors hover:bg-accent/15 cursor-pointer disabled:opacity-60"
                      >
                        {isDownloading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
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

      {/* Full-screen Android-friendly inline file & PDF viewer */}
      {preview && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-surface sm:bg-black/70 sm:p-4 sm:items-center sm:justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={preview.file.name}
          onClick={handleClosePreview}
        >
          <div
            className="flex h-full w-full flex-col overflow-hidden bg-surface sm:h-[90dvh] sm:max-w-4xl sm:rounded-2xl sm:border sm:border-line sm:shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Viewer top bar */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-2.5 py-2 pt-safe">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClosePreview}
                  aria-label="Close viewer"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-ink">
                    {preview.file.name}
                  </h3>
                  <p className="truncate text-[11px] text-ink-soft tabular-nums">
                    {getFileVisual(preview.file.category).label}
                    {formatFileSize(preview.file.size) &&
                      ` · ${formatFileSize(preview.file.size)}`}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {preview.url && preview.mime.startsWith('image/') && (
                  <>
                    <button
                      type="button"
                      onClick={() => setImageZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))}
                      disabled={imageZoom <= 1}
                      aria-label="Zoom out image"
                      className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageZoom((z) => Math.min(2.5, +(z + 0.5).toFixed(1)))}
                      disabled={imageZoom >= 2.5}
                      aria-label="Zoom in image"
                      className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownload(preview.file)}
                  disabled={downloadingId === preview.file.id}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer disabled:opacity-60"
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

            {/* Viewer body */}
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#e8eceb]">
              {preview.loading ? (
                <div className="text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
                  <p className="mt-2 text-xs text-ink-muted">Loading file preview…</p>
                </div>
              ) : preview.error ? (
                <div className="max-w-sm px-4 text-center">
                  <p className="text-xs text-[#9b3d2b]">{preview.error}</p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(preview.file)}
                    className="mt-3 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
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
              ) : preview.url && preview.mime.startsWith('image/') ? (
                <div className="flex h-full w-full items-center justify-center overflow-auto p-3">
                  <img
                    src={preview.url}
                    alt={preview.file.name}
                    onClick={() => setImageZoom((z) => (z === 1 ? 1.75 : 1))}
                    style={{transform: `scale(${imageZoom})`}}
                    className="max-h-full max-w-full cursor-zoom-in rounded-lg object-contain transition-transform duration-150"
                  />
                  {galleryImages.length > 1 && currentImageIndex >= 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const prevIdx =
                            (currentImageIndex - 1 + galleryImages.length) %
                            galleryImages.length;
                          void handleOpenPreview(galleryImages[prevIdx]);
                        }}
                        aria-label="Previous image"
                        className="fixed left-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface/90 text-ink shadow-md hover:bg-surface cursor-pointer sm:absolute"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextIdx = (currentImageIndex + 1) % galleryImages.length;
                          void handleOpenPreview(galleryImages[nextIdx]);
                        }}
                        aria-label="Next image"
                        className="fixed right-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface/90 text-ink shadow-md hover:bg-surface cursor-pointer sm:absolute"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-ink/80 px-3 py-1 text-[11px] font-medium text-white tabular-nums sm:absolute sm:bottom-4">
                        {currentImageIndex + 1} / {galleryImages.length}
                      </div>
                    </>
                  )}
                </div>
              ) : preview.url && preview.mime.startsWith('video/') ? (
                <div className="flex h-full w-full items-center justify-center bg-black p-2">
                  <video src={preview.url} controls className="max-h-full max-w-full rounded-lg" />
                </div>
              ) : preview.url && preview.mime.startsWith('audio/') ? (
                <div className="w-full max-w-md px-5 py-8 text-center">
                  <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                    <FileAudio className="h-7 w-7" />
                  </span>
                  <p className="mt-3 truncate text-sm font-semibold text-ink">
                    {preview.file.name}
                  </p>
                  <audio src={preview.url} controls className="mt-4 w-full" />
                </div>
              ) : (
                <div className="max-w-sm px-4 text-center">
                  <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-surface text-ink-soft shadow-xs">
                    <File className="h-7 w-7" />
                  </span>
                  <p className="mt-3 text-xs text-ink-muted">
                    Inline preview isn’t available for this file type. Tap Download or open it in
                    Google Drive.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(preview.file)}
                    className="mt-3 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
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
    </div>
  );
}
