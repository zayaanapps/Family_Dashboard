export const DEFAULT_DRIVE_FOLDER_ID = '1dY90BSO3f6pma6mN6-wQGjymOJieJU0m';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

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

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
  category: DriveFileCategory;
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
): Promise<DriveFileItem[]> {
  const escapedId = folderId.replace(/'/g, "\\'");
  const q = `'${escapedId}' in parents and trashed = false`;
  const allFiles: DriveFileItem[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q,
      pageSize: '100',
      orderBy: 'folder,name',
      corpora: 'allDrives',
      fields:
        'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink,thumbnailLink,shortcutDetails)',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`${DRIVE_API_BASE}/files?${params}`, {
      headers: {Authorization: `Bearer ${token}`},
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
        modifiedTime?: string;
        webViewLink?: string;
        iconLink?: string;
        thumbnailLink?: string;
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

export async function fetchDriveFileBlob(
  token: string,
  file: DriveFileItem,
): Promise<{blob: Blob; downloadName: string; previewMime: string}> {
  const exportConfig = getExportConfig(file.mimeType);
  const url = exportConfig
    ? `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(exportConfig.mime)}`
    : `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`;

  const res = await fetch(url, {
    headers: {Authorization: `Bearer ${token}`},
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

export async function downloadDriveFile(token: string, file: DriveFileItem): Promise<void> {
  const {blob, downloadName} = await fetchDriveFileBlob(token, file);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = downloadName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
