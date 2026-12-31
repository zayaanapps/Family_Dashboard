import {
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
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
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
} from '../services/googleAuth';
import {GoogleSignInButton} from './GoogleSignInButton';

type FilterType = 'all' | 'image' | 'pdf' | 'doc' | 'folder';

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

function getFileIcon(category: DriveFileCategory) {
  switch (category) {
    case 'folder':
      return {Icon: Folder, className: 'bg-[#f4ece3] text-[#8a5724]'};
    case 'image':
      return {Icon: FileImage, className: 'bg-[#e8f1e6] text-[#3f6a36]'};
    case 'pdf':
      return {Icon: FileText, className: 'bg-[#f3e8ee] text-[#7c3d5b]'};
    case 'video':
      return {Icon: FileVideo, className: 'bg-[#e9eef6] text-[#2f5282]'};
    case 'audio':
      return {Icon: FileAudio, className: 'bg-[#e6f2f0] text-[#0f766e]'};
    case 'sheet':
      return {Icon: FileSpreadsheet, className: 'bg-[#e8f1e6] text-[#2e6b46]'};
    case 'doc':
    case 'slide':
      return {Icon: FileText, className: 'bg-[#e9eef6] text-[#2f5282]'};
    default:
      return {Icon: File, className: 'bg-[#eef0f2] text-[#45545c]'};
  }
}

export function DriveBrowser() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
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
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  const previewUrlRef = useRef<string | null>(null);
  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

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
      if (code === 'auth/unauthorized-domain') {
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
        setAuthNotice('Sign-in was cancelled or blocked. Allow pop-ups and try again.');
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

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((file) => {
      if (q && !file.name.toLowerCase().includes(q)) return false;
      if (filter === 'all') return true;
      if (filter === 'doc') {
        return file.category === 'doc' || file.category === 'sheet' || file.category === 'slide';
      }
      return file.category === filter;
    });
  }, [files, search, filter]);

  const counts = useMemo(
    () => ({
      all: files.length,
      image: files.filter((f) => f.category === 'image').length,
      pdf: files.filter((f) => f.category === 'pdf').length,
      doc: files.filter((f) => f.category === 'doc' || f.category === 'sheet' || f.category === 'slide').length,
      folder: files.filter((f) => f.category === 'folder').length,
    }),
    [files],
  );

  if (isCheckingAuth) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6 text-center">
        <Loader2 className="mx-auto h-5 w-5 animate-spin text-accent" />
        <p className="mt-2 text-xs text-ink-muted">Checking Google Drive connection…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <section className="rounded-2xl border border-line bg-surface px-5 py-7 text-center">
        <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <HardDrive className="h-6 w-6" strokeWidth={1.8} />
        </span>
        <h2 className="mt-3 text-base font-semibold text-ink">Connect Google Drive</h2>
        <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
          Sign in with Google to view, preview PDFs and images, and download files from your
          shared family folder with read-only access.
        </p>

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

        <div className="mt-5 border-t border-line-subtle pt-3.5">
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

  const filterTabs: Array<{id: FilterType; label: string; count: number}> = [
    {id: 'all', label: 'All', count: counts.all},
    {id: 'image', label: 'Images', count: counts.image},
    {id: 'pdf', label: 'PDFs', count: counts.pdf},
    {id: 'doc', label: 'Docs', count: counts.doc},
    {id: 'folder', label: 'Folders', count: counts.folder},
  ];

  return (
    <div className="space-y-3">
      {/* Account & Folder Breadcrumbs */}
      <section className="rounded-2xl border border-line bg-surface px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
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
                    className={`max-w-[160px] truncate rounded px-1 py-0.5 whitespace-nowrap ${
                      isLast
                        ? 'font-semibold text-ink cursor-default'
                        : 'text-ink-muted hover:text-accent cursor-pointer'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </div>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1">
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
        {user?.email && (
          <p className="mt-1 truncate border-t border-line-subtle pt-1.5 text-[11px] text-ink-soft">
            {user.email}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <a
              href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              Open in Drive
            </a>
          </p>
        )}
      </section>

      {/* Search & Filters */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3">
          <Search className="h-4 w-4 shrink-0 text-ink-soft" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search files in this folder…"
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

        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl bg-surface-muted p-1">
          {filterTabs.map((tab) => {
            const isActive = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  isActive ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>
      </div>

      {actionNotice && (
        <div
          role="alert"
          className="rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-3 py-2 text-xs text-[#9b3d2b]"
        >
          {actionNotice}
        </div>
      )}

      {/* File List */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        {isLoading ? (
          <div className="divide-y divide-line-subtle">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3 px-3.5 py-3 animate-pulse">
                <div className="h-9 w-9 shrink-0 rounded-xl bg-surface-muted" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-3/5 rounded bg-surface-muted" />
                  <div className="h-2.5 w-2/5 rounded bg-surface-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="px-4 py-6 text-center">
            <p className="text-xs text-[#9b3d2b]">{loadError}</p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => token && void fetchFolder(token, currentFolder.id)}
                className="min-h-[38px] rounded-xl bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="min-h-[38px] rounded-xl border border-line bg-canvas px-3.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Switch account
              </button>
            </div>
          </div>
        ) : filteredFiles.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <FolderOpen className="mx-auto h-6 w-6 text-ink-soft" strokeWidth={1.7} />
            <p className="mt-2 text-xs text-ink-muted">
              {files.length === 0
                ? 'No files found in this folder for the signed-in account.'
                : 'No files match your search or filter.'}
            </p>
            {files.length === 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <a
                  href={`https://drive.google.com/drive/folders/${currentFolder.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover"
                >
                  <span>Open folder in Drive</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="min-h-[38px] rounded-xl border border-line bg-canvas px-3.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Switch account
                </button>
              </div>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {filteredFiles.map((file) => {
              const {Icon, className} = getFileIcon(file.category);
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
                  className="flex min-h-[58px] items-center gap-2.5 px-3 py-2 transition-colors hover:bg-canvas/60"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenPreview(file)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${className}`}
                      aria-hidden="true"
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">
                        {file.name}
                      </span>
                      <span className="block truncate text-[11px] text-ink-soft tabular-nums">
                        {file.category === 'folder' ? 'Folder' : sizeStr || file.category.toUpperCase()}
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
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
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
        )}
      </section>

      {/* In-app authenticated file preview modal */}
      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={preview.file.name}
          onClick={handleClosePreview}
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-3.5 py-2.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-ink">{preview.file.name}</h3>
                <p className="truncate text-[11px] text-ink-soft tabular-nums">
                  {formatFileSize(preview.file.size) || preview.mime}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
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
                <button
                  type="button"
                  onClick={handleClosePreview}
                  aria-label="Close preview"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-canvas p-3">
              {preview.loading ? (
                <div className="text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent" />
                  <p className="mt-2 text-xs text-ink-muted">Loading file preview…</p>
                </div>
              ) : preview.error ? (
                <div className="max-w-sm text-center">
                  <p className="text-xs text-[#9b3d2b]">{preview.error}</p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(preview.file)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download instead</span>
                  </button>
                </div>
              ) : preview.url && preview.mime.startsWith('image/') ? (
                <img
                  src={preview.url}
                  alt={preview.file.name}
                  className="max-h-[74dvh] max-w-full rounded-lg object-contain"
                />
              ) : preview.url && preview.mime === 'application/pdf' ? (
                <iframe
                  src={preview.url}
                  title={preview.file.name}
                  className="h-[72dvh] w-full rounded-lg border border-line bg-white"
                />
              ) : preview.url && preview.mime.startsWith('video/') ? (
                <video
                  src={preview.url}
                  controls
                  className="max-h-[72dvh] max-w-full rounded-lg bg-black"
                />
              ) : preview.url && preview.mime.startsWith('audio/') ? (
                <audio src={preview.url} controls className="w-full max-w-md" />
              ) : (
                <div className="max-w-sm text-center">
                  <File className="mx-auto h-8 w-8 text-ink-soft" />
                  <p className="mt-2 text-xs text-ink-muted">
                    Inline preview isn’t available for this file type. Use Download or open it in
                    Google Drive.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(preview.file)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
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
