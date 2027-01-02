import type {DriveFileItem} from './driveService';
import type {
  AccountActivityEntry,
  AllowedUser,
  FamilyState,
  InactivationMailWarning,
  ManagedGoogleAccount,
} from '../types';
import {getAppsScriptDriveUrl} from '../utils/appsScriptConfig';

export const MAX_UPLOAD_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface SyncFetchResult {
  ok: true;
  sheetId: string;
  sheetUrl: string;
  isOwner: boolean;
  familyName: string;
  lastUpdatedAt: string;
  tasks: FamilyState['tasks'];
  events: FamilyState['events'];
  shopping: FamilyState['shopping'];
  announcements: FamilyState['announcements'];
  members: FamilyState['members'];
  activity: FamilyState['activity'];
  milestones: FamilyState['milestones'];
  allowedUsers: AllowedUser[];
  googleAccounts?: ManagedGoogleAccount[];
}

export interface UploadResult {
  ok: true;
  duplicate?: boolean;
  uploadedBy: string;
  tempFolderUsed?: boolean;
  dateSource?: string;
  capturedTimeIso?: string;
  folderId: string;
  folderPath: string;
  file: Omit<DriveFileItem, 'category'>;
}

export class SheetSyncError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'SheetSyncError';
    this.code = code;
  }
}

function getBaseUrl(): string {
  const url = getAppsScriptDriveUrl();
  if (!url) {
    throw new SheetSyncError('Apps Script URL is not configured yet.', 'NO_URL');
  }
  return url;
}

function parseJsonResponse<T extends {ok?: boolean; error?: string; code?: string}>(
  data: T,
  fallback: string,
): T {
  if (!data?.ok) {
    throw new SheetSyncError(data?.error || fallback, data?.code);
  }
  return data;
}

async function postAppsScript<T extends {ok?: boolean; error?: string; code?: string}>(
  payload: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(getBaseUrl(), {
    method: 'POST',
    // Use text/plain so browsers & Android WebView skip CORS preflight OPTIONS checks.
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new SheetSyncError(`Apps Script request failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as T;
  return parseJsonResponse(data, 'Apps Script returned an error.');
}

export async function fetchSyncedSheetData(email: string): Promise<SyncFetchResult> {
  const url = new URL(getBaseUrl());
  url.searchParams.set('action', 'sync_get');
  url.searchParams.set('email', email);
  url.searchParams.set('t', String(Date.now()));

  const res = await fetch(url.toString(), {method: 'GET', cache: 'no-store'});
  if (!res.ok) {
    throw new SheetSyncError(`Unable to load Google Sheet (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as SyncFetchResult & {
    ok: boolean;
    error?: string;
    code?: string;
  };
  return parseJsonResponse(data, 'Unable to read Google Sheet.');
}

export async function saveSyncedSheetData(
  email: string,
  state: FamilyState,
): Promise<{sheetId: string; sheetUrl: string; lastUpdatedAt: string}> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    sheetId: string;
    sheetUrl: string;
    lastUpdatedAt: string;
  }>({
    action: 'sync_save',
    email,
    familyName: state.familyName,
    tasks: state.tasks,
    events: state.events,
    shopping: state.shopping,
    announcements: state.announcements,
    members: state.members,
    activity: state.activity,
    milestones: state.milestones,
  });

  return {
    sheetId: data.sheetId,
    sheetUrl: data.sheetUrl,
    lastUpdatedAt: data.lastUpdatedAt,
  };
}

export async function addAllowedFamilyUser(
  ownerEmail: string,
  targetEmail: string,
  name?: string,
  role = 'member',
): Promise<AllowedUser[]> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    allowedUsers: AllowedUser[];
  }>({
    action: 'access_add',
    email: ownerEmail,
    targetEmail,
    name: name || '',
    role,
  });
  return data.allowedUsers ?? [];
}

export async function removeAllowedFamilyUser(
  ownerEmail: string,
  targetEmail: string,
): Promise<AllowedUser[]> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    allowedUsers: AllowedUser[];
  }>({
    action: 'access_remove',
    email: ownerEmail,
    targetEmail,
  });
  return data.allowedUsers ?? [];
}

export async function fetchOwnerGoogleAccounts(ownerEmail: string): Promise<{
  accounts: ManagedGoogleAccount[];
  sheetUrl: string;
}> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    accounts?: ManagedGoogleAccount[];
    sheetUrl?: string;
  }>({
    action: 'google_accounts_get',
    email: ownerEmail,
  });
  return {
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    sheetUrl: data.sheetUrl || '',
  };
}

export async function saveOwnerGoogleAccounts(
  ownerEmail: string,
  accounts: ManagedGoogleAccount[],
): Promise<{
  accounts: ManagedGoogleAccount[];
  sheetUrl: string;
  savedAt: string;
}> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    accounts?: ManagedGoogleAccount[];
    sheetUrl?: string;
    savedAt?: string;
  }>({
    action: 'google_accounts_save',
    email: ownerEmail,
    accounts,
  });
  return {
    accounts: Array.isArray(data.accounts) ? data.accounts : accounts,
    sheetUrl: data.sheetUrl || '',
    savedAt: data.savedAt || new Date().toISOString(),
  };
}

export interface OwnerLiveDriveQuota {
  email: string;
  displayName: string;
  photoUrl: string;
  usedGb: number;
  limitGb: number;
  driveGb: number;
  trashGb: number;
  photosMailGb: number;
  gmailGb?: number | null;
  photosGb?: number | null;
  sheetsGb: number;
  docsGb: number;
  slidesGb?: number | null;
  mediaGb: number;
  otherGb: number;
  otherItems?: Array<{name: string; gb: number; count?: number}>;
  inactivityWarnings?: InactivationMailWarning[];
  inactivityMailCheckedIso?: string | null;
  inactivityMailAuthorized?: boolean;
  inactivityMailError?: string;
  recentActivity?: AccountActivityEntry[];
  recentActivityCheckedIso?: string | null;
  checkedAt: string;
  checkedIso: string;
}

export async function fetchOwnerLiveDriveQuota(
  ownerEmail: string,
): Promise<OwnerLiveDriveQuota> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    quota?: OwnerLiveDriveQuota;
  }>({
    action: 'owner_drive_quota',
    email: ownerEmail,
  });
  if (!data.quota) {
    throw new SheetSyncError('Owner live quota payload was empty.');
  }
  return data.quota;
}

export async function fetchOwnerInactivityMailAlerts(
  ownerEmail: string,
  options?: {force?: boolean},
): Promise<{
  warnings: InactivationMailWarning[];
  checkedIso: string | null;
  mailAuthorized: boolean;
  error?: string;
}> {
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    warnings?: InactivationMailWarning[];
    checkedIso?: string | null;
    mailAuthorized?: boolean;
  }>({
    action: 'inactivity_mail_alerts',
    email: ownerEmail,
    ...(options?.force ? {force: '1'} : {}),
  });
  return {
    warnings: Array.isArray(data.warnings) ? data.warnings : [],
    checkedIso: data.checkedIso || null,
    mailAuthorized: data.mailAuthorized !== false,
    error: data.error || undefined,
  };
}

export interface RemoteUserWorkspacePayload {
  email: string;
  profile?: Record<string, unknown> | null;
  googleAccounts?: ManagedGoogleAccount[] | null;
  settings?: Record<string, unknown> | null;
  session?: Record<string, unknown> | null;
  state?: Partial<FamilyState> | null;
  updatedAt?: string;
}

export async function fetchUserWorkspaceFromSheet(
  userEmail: string,
): Promise<RemoteUserWorkspacePayload | null> {
  const clean = userEmail.trim().toLowerCase();
  if (!clean) return null;
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    workspace?: RemoteUserWorkspacePayload | null;
  }>({
    action: 'user_workspace_get',
    email: clean,
  });
  return data.workspace ?? null;
}

export async function saveUserWorkspaceToSheet(
  userEmail: string,
  payload: Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>>,
): Promise<{savedAt: string}> {
  const clean = userEmail.trim().toLowerCase();
  if (!clean) {
    throw new SheetSyncError('Sign in with Google first.');
  }
  const data = await postAppsScript<{
    ok: boolean;
    error?: string;
    code?: string;
    savedAt?: string;
  }>({
    action: 'user_workspace_save',
    email: clean,
    ...payload,
  });
  return {savedAt: data.savedAt || new Date().toISOString()};
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatPhotoFolderPreview(dateIso?: string): string {
  const m = String(dateIso || '')
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})/);
  const now = new Date();
  const year = m ? Number(m[1]) : now.getFullYear();
  const monthIdx = m ? Number(m[2]) - 1 : now.getMonth();
  const day = m ? Number(m[3]) : now.getDate();
  const yyyy = String(year);
  const yy = yyyy.slice(-2);
  const mmm = SHORT_MONTHS[monthIdx] || 'Jan';
  const dd = String(day).padStart(2, '0');
  return `Picture › ${yyyy} › ${mmm}-${yy} › ${dd}-${mmm}-${yy}`;
}

export const OWNER_EMAIL = 'zayaanapps@gmail.com';

export interface OrganizePhotosSample {
  name: string;
  fromPath: string;
  toPath: string;
  sourceLabel: string;
}

export interface OrganizePhotosResult {
  ok: true;
  dryRun: boolean;
  totalImages: number;
  alreadyOrganized: number;
  wouldMove: number;
  movedCount: number;
  remaining: number;
  done: boolean;
  emptyFoldersCount?: number;
  cleanedFoldersCount?: number;
  samples: OrganizePhotosSample[];
}

export async function organizeExistingPhotos(options: {
  email: string;
  folderId: string;
  dryRun: boolean;
  batchLimit?: number;
}): Promise<OrganizePhotosResult> {
  return postAppsScript<OrganizePhotosResult>({
    action: 'organize_existing_photos',
    email: options.email,
    folderId: options.folderId,
    dryRun: options.dryRun,
    batchLimit: options.batchLimit ?? 25,
  });
}

export interface CleanEmptyFoldersResult {
  ok: true;
  removedCount: number;
  removedNames: string[];
}

export async function cleanEmptyPictureFolders(options: {
  email: string;
  folderId: string;
}): Promise<CleanEmptyFoldersResult> {
  return postAppsScript<CleanEmptyFoldersResult>({
    action: 'clean_empty_folders',
    email: options.email,
    folderId: options.folderId,
  });
}

export interface FixPhotoDateResult {
  ok: true;
  fileId: string;
  fileName: string;
  folderId: string;
  folderPath: string;
  capturedTimeIso: string;
  cleanedFolders: string[];
}

export async function fixPhotoDateAndFolder(options: {
  email: string;
  fileId: string;
  folderId: string;
  targetDateIso: string;
}): Promise<FixPhotoDateResult> {
  return postAppsScript<FixPhotoDateResult>({
    action: 'fix_photo_date',
    email: options.email,
    fileId: options.fileId,
    folderId: options.folderId,
    targetDateIso: options.targetDateIso,
  });
}

export interface MovePrivateResult {
  ok: true;
  fileId: string;
  fileName: string;
  folderPath: string;
}

export async function movePhotoToPrivate(options: {
  email: string;
  fileId: string;
  folderId?: string;
}): Promise<MovePrivateResult> {
  return postAppsScript<MovePrivateResult>({
    action: 'move_to_private',
    email: options.email,
    fileId: options.fileId,
    folderId: options.folderId || '',
  });
}

export interface RestorePrivateResult {
  ok: true;
  fileId: string;
  fileName: string;
  folderId: string;
  folderPath: string;
  capturedTimeIso?: string;
}

export async function restorePhotoFromPrivate(options: {
  email: string;
  fileId: string;
  folderId?: string;
}): Promise<RestorePrivateResult> {
  return postAppsScript<RestorePrivateResult>({
    action: 'move_from_private',
    email: options.email,
    fileId: options.fileId,
    folderId: options.folderId || '',
  });
}

export async function uploadFileToDrive(options: {
  email: string;
  folderId: string;
  file: File;
  uploadScope?: 'zayaan_gallery' | 'documents';
  organizeByDate?: boolean;
  photoDateIso?: string;
  capturedTimeIso?: string;
  userOverrideDate?: boolean;
}): Promise<UploadResult> {
  if (options.file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new SheetSyncError('Please pick a file smaller than 15 MB for direct upload.');
  }

  const base64 = await fileToBase64(options.file);
  return postAppsScript<UploadResult>({
    action: 'upload',
    email: options.email,
    folderId: options.folderId,
    fileName: options.file.name,
    mimeType: options.file.type || 'application/octet-stream',
    base64,
    uploadScope: options.uploadScope || (options.organizeByDate ? 'zayaan_gallery' : 'documents'),
    organizeByDate: Boolean(options.organizeByDate),
    photoDateIso: options.photoDateIso || '',
    capturedTimeIso: options.capturedTimeIso || '',
    userOverrideDate: Boolean(options.userOverrideDate),
  });
}
