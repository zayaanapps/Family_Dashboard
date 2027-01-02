import {doc, getDoc, serverTimestamp, setDoc} from 'firebase/firestore';
import type {FamilyState, ManagedGoogleAccount} from '../types';
import {isNativeAndroidApk} from '../utils/platform';
import {
  getSavedUserSessionRecord,
  readUserScopedItem,
  recordUserSessionRecord,
  writeUserScopedItem,
  type SavedUserSessionRecord,
} from '../utils/userStorage';
import {
  loadAdhanSettings,
  saveAdhanSettings,
  type AdhanAlarmSettings,
} from './adhanAlarmService';
import {
  loadDevicePhotoSyncSettings,
  saveDevicePhotoSyncSettings,
  type DevicePhotoSyncSettings,
} from './devicePhotoSyncService';
import {
  loadSavedZayaanFolder,
  saveZayaanFolder,
} from './driveService';
import {
  getFirebaseAuth,
  getFirebaseDb,
  loadLocalUserProfile,
  normalizeEmailDocId,
  sanitizeProfile,
  saveLocalUserProfile,
  type UserProfileDetails,
} from './firebaseProfileService';
import {
  loadManagedAccounts,
  mergeManagedAccounts,
  normalizeManagedAccount,
  saveManagedAccounts,
} from './googleAccountManagerService';
import {
  fetchUserWorkspaceFromSheet,
  saveUserWorkspaceToSheet,
  type RemoteUserWorkspacePayload,
} from './sheetSyncService';
import {
  loadVideoArchive,
  mergeVideoArchiveItems,
  normalizeVideoArchiveItem,
  saveVideoArchive,
  videoArchiveSignature,
  type VideoArchiveData,
  type VideoArchiveItem,
} from './videoArchiveService';

const WORKSPACE_COLLECTION = 'userWorkspaces';
const WORKSPACE_SYNCED_AT_KEY = 'zayaan_workspace_synced_at_v1';
const DRIVE_VIEW_MODE_KEY = 'family_drive_view_mode';
const TASKS_CUSTOM_LISTS_KEY = 'family_google_tasks_lists_v1';
const FAMILY_STATE_STORAGE_KEY = 'family_life_dashboard_v3';

export interface UserWorkspaceSettingsSnapshot {
  adhanSettings?: AdhanAlarmSettings;
  devicePhotoSyncSettings?: DevicePhotoSyncSettings;
  zayaanFolder?: {id: string; name: string} | null;
  driveViewMode?: 'grid' | 'list';
  googleTasksCustomLists?: string[];
  videoArchive?: VideoArchiveData;
  updatedAtIso?: string;
}

function loadDriveViewMode(email: string): 'grid' | 'list' {
  const raw = readUserScopedItem(DRIVE_VIEW_MODE_KEY, DRIVE_VIEW_MODE_KEY, email);
  return raw === 'list' ? 'list' : 'grid';
}

function loadTasksCustomLists(email: string): string[] {
  try {
    const raw = readUserScopedItem(TASKS_CUSTOM_LISTS_KEY, TASKS_CUSTOM_LISTS_KEY, email);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x !== 'My Tasks')
      : [];
  } catch {
    return [];
  }
}

function loadScopedFamilyState(email: string): Partial<FamilyState> | null {
  try {
    const raw = readUserScopedItem(FAMILY_STATE_STORAGE_KEY, FAMILY_STATE_STORAGE_KEY, email);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FamilyState>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function hasPersonalStateData(s?: Partial<FamilyState> | null): boolean {
  if (!s) return false;
  return Boolean(
    (Array.isArray(s.tasks) && s.tasks.length > 0) ||
      (Array.isArray(s.events) && s.events.length > 0) ||
      (Array.isArray(s.shopping) && s.shopping.length > 0) ||
      (Array.isArray(s.announcements) && s.announcements.length > 0) ||
      (Array.isArray(s.milestones) && s.milestones.length > 0) ||
      (Array.isArray(s.members) && s.members.some((m) => Boolean(m.note))),
  );
}

function hasProfileData(p?: Partial<UserProfileDetails> | null): boolean {
  if (!p) return false;
  return Boolean(
    p.fullName?.trim() ||
      p.phone?.trim() ||
      p.address?.trim() ||
      p.dateOfBirth?.trim() ||
      p.bloodGroup?.trim() ||
      p.emergencyContact?.trim() ||
      p.occupation?.trim() ||
      p.notes?.trim(),
  );
}

function accountsSignature(accounts: ManagedGoogleAccount[]): string {
  return JSON.stringify(
    accounts.map((a) => [
      a.email,
      a.label || '',
      a.purpose || '',
      a.backupMethod || '',
      a.liveFeedUrl || '',
      a.notes || '',
      a.tags || [],
      a.customFields || [],
      a.lastActiveDateIso || '',
      a.inactivationEmailTracked !== false,
      Boolean(a.inactivationAlertDetected),
      a.inactivationAlertDismissedAt || '',
      a.storageUsedGb ?? null,
      a.storageLimitGb ?? 15,
      a.storageDriveGb ?? null,
      a.storageGmailGb ?? null,
      a.storagePhotosGb ?? null,
      a.storageCheckedIso || '',
      a.updatedAt || '',
    ]),
  );
}

export function collectLocalUserSettings(email: string): UserWorkspaceSettingsSnapshot {
  const clean = email.trim().toLowerCase();
  return {
    adhanSettings: loadAdhanSettings(clean),
    devicePhotoSyncSettings: loadDevicePhotoSyncSettings(clean),
    zayaanFolder: loadSavedZayaanFolder(clean),
    driveViewMode: loadDriveViewMode(clean),
    googleTasksCustomLists: loadTasksCustomLists(clean),
    videoArchive: loadVideoArchive(clean),
    updatedAtIso: new Date().toISOString(),
  };
}

function resolveFirestoreWorkspaceIds(email: string): string[] {
  const auth = getFirebaseAuth();
  const emailDoc = normalizeEmailDocId(email);
  const uid = auth.currentUser?.uid;
  if (uid && uid !== emailDoc) {
    return [uid, emailDoc];
  }
  return [emailDoc];
}

async function fetchUserWorkspaceFromFirestore(
  email: string,
): Promise<RemoteUserWorkspacePayload | null> {
  const db = getFirebaseDb();
  const ids = resolveFirestoreWorkspaceIds(email);
  for (const docId of ids) {
    try {
      const snap = await getDoc(doc(db, WORKSPACE_COLLECTION, docId));
      if (snap.exists()) {
        const data = snap.data() as RemoteUserWorkspacePayload;
        return {
          ...data,
          email: data.email || email,
        };
      }
    } catch {
      // Ignore permission/offline errors; email mirror or Apps Script may still succeed.
    }
  }
  return null;
}

async function saveUserWorkspaceToFirestore(
  email: string,
  payload: Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>>,
): Promise<void> {
  const db = getFirebaseDb();
  const auth = getFirebaseAuth();
  const ids = resolveFirestoreWorkspaceIds(email);
  const nowIso = new Date().toISOString();
  const docBody: Record<string, unknown> = {
    email,
    ownerUid: auth.currentUser?.uid || null,
    updatedAt: nowIso,
    serverUpdatedAt: serverTimestamp(),
  };
  if (payload.profile !== undefined) docBody.profile = payload.profile;
  if (payload.googleAccounts !== undefined) docBody.googleAccounts = payload.googleAccounts;
  if (payload.settings !== undefined) docBody.settings = payload.settings;
  if (payload.session !== undefined) docBody.session = payload.session;
  if (payload.state !== undefined) docBody.state = payload.state;

  const results = await Promise.allSettled(
    ids.map((docId) => setDoc(doc(db, WORKSPACE_COLLECTION, docId), docBody, {merge: true})),
  );
  const anySucceeded = results.some((r) => r.status === 'fulfilled');
  if (!anySucceeded) {
    const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    throw firstErr?.reason || new Error('Firestore workspace write failed.');
  }
}

function mergeRemoteWorkspaces(
  email: string,
  sheetWs: RemoteUserWorkspacePayload | null,
  firestoreWs: RemoteUserWorkspacePayload | null,
): RemoteUserWorkspacePayload | null {
  if (!sheetWs && !firestoreWs) return null;
  if (!sheetWs) return firestoreWs;
  if (!firestoreWs) return sheetWs;

  const tSheet = Date.parse(sheetWs.updatedAt || '') || 0;
  const tFire = Date.parse(firestoreWs.updatedAt || '') || 0;
  const primary = tSheet >= tFire ? sheetWs : firestoreWs;
  const secondary = tSheet >= tFire ? firestoreWs : sheetWs;

  const primaryAccounts = Array.isArray(primary.googleAccounts)
    ? primary.googleAccounts
        .map((a) => normalizeManagedAccount(a))
        .filter((a): a is ManagedGoogleAccount => a !== null)
    : [];
  const secondaryAccounts = Array.isArray(secondary.googleAccounts)
    ? secondary.googleAccounts
        .map((a) => normalizeManagedAccount(a))
        .filter((a): a is ManagedGoogleAccount => a !== null)
    : [];

  return {
    email,
    profile: hasProfileData(primary.profile as Partial<UserProfileDetails> | undefined)
      ? primary.profile
      : secondary.profile || primary.profile || null,
    googleAccounts: mergeManagedAccounts(primaryAccounts, secondaryAccounts),
    settings: primary.settings || secondary.settings || null,
    session: primary.session || secondary.session || null,
    state: hasPersonalStateData(primary.state) ? primary.state : secondary.state || primary.state || null,
    updatedAt: primary.updatedAt || secondary.updatedAt || '',
  };
}

function applyRemoteSettings(
  email: string,
  remoteSettings: UserWorkspaceSettingsSnapshot | null | undefined,
  remoteUpdatedIso: string,
): boolean {
  if (!remoteSettings || typeof remoteSettings !== 'object') return false;
  const localSyncedIso = readUserScopedItem(WORKSPACE_SYNCED_AT_KEY, undefined, email) || '';
  const remoteMs = Date.parse(remoteSettings.updatedAtIso || remoteUpdatedIso || '') || 0;
  const localMs = Date.parse(localSyncedIso) || 0;
  const remoteIsNewer = remoteMs > localMs || !localSyncedIso;
  let updated = false;

  if (remoteSettings.adhanSettings && remoteIsNewer) {
    saveAdhanSettings(remoteSettings.adhanSettings, email);
    updated = true;
  }
  if (remoteSettings.devicePhotoSyncSettings && remoteIsNewer) {
    saveDevicePhotoSyncSettings(remoteSettings.devicePhotoSyncSettings, email);
    updated = true;
  }
  if (remoteSettings.zayaanFolder && remoteSettings.zayaanFolder.id) {
    const localFolder = loadSavedZayaanFolder(email);
    if (!localFolder || remoteIsNewer) {
      saveZayaanFolder(remoteSettings.zayaanFolder, email);
      updated = true;
    }
  }
  if (remoteSettings.driveViewMode === 'grid' || remoteSettings.driveViewMode === 'list') {
    const localMode = readUserScopedItem(DRIVE_VIEW_MODE_KEY, DRIVE_VIEW_MODE_KEY, email);
    if (!localMode || remoteIsNewer) {
      writeUserScopedItem(DRIVE_VIEW_MODE_KEY, remoteSettings.driveViewMode, email);
      updated = true;
    }
  }
  if (Array.isArray(remoteSettings.googleTasksCustomLists)) {
    const localLists = loadTasksCustomLists(email);
    const combined = Array.from(
      new Set(
        [...localLists, ...remoteSettings.googleTasksCustomLists].filter(
          (x): x is string => typeof x === 'string' && x.trim().length > 0 && x !== 'My Tasks',
        ),
      ),
    );
    if (combined.length !== localLists.length) {
      writeUserScopedItem(TASKS_CUSTOM_LISTS_KEY, JSON.stringify(combined), email);
      updated = true;
    }
  }
  if (remoteSettings.videoArchive && typeof remoteSettings.videoArchive === 'object') {
    const localArchive = loadVideoArchive(email);
    const remoteItems = Array.isArray(remoteSettings.videoArchive.items)
      ? remoteSettings.videoArchive.items
          .map((it) => normalizeVideoArchiveItem(it))
          .filter((it): it is VideoArchiveItem => it !== null)
      : [];
    const mergedItems = mergeVideoArchiveItems(localArchive.items, remoteItems);
    const remotePlaylist =
      typeof remoteSettings.videoArchive.playlistUrl === 'string'
        ? remoteSettings.videoArchive.playlistUrl.trim()
        : '';
    const mergedPlaylist = remoteIsNewer
      ? remotePlaylist || localArchive.playlistUrl
      : localArchive.playlistUrl || remotePlaylist;
    const sameDay = remoteSettings.videoArchive.dailyUploadDate === localArchive.dailyUploadDate;
    const mergedCount = sameDay
      ? Math.max(localArchive.dailyUploadCount, Number(remoteSettings.videoArchive.dailyUploadCount) || 0)
      : localArchive.dailyUploadCount;

    const mergedArchive: VideoArchiveData = {
      items: mergedItems,
      playlistUrl: mergedPlaylist,
      dailyUploadDate: localArchive.dailyUploadDate,
      dailyUploadCount: mergedCount,
      updatedAtIso:
        remoteSettings.videoArchive.updatedAtIso || localArchive.updatedAtIso || new Date().toISOString(),
    };
    if (videoArchiveSignature(mergedArchive) !== videoArchiveSignature(localArchive)) {
      saveVideoArchive(mergedArchive, email);
      updated = true;
    }
  }

  return updated;
}

export async function hydrateUserWorkspace(user: {
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
}): Promise<{restoredAnything: boolean}> {
  const cleanEmail = user.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {restoredAnything: false};
  }

  const sessionRecord =
    recordUserSessionRecord({
      email: cleanEmail,
      displayName: user.displayName,
      photoURL: user.photoURL,
      platform: isNativeAndroidApk() ? 'apk' : 'web',
    }) || getSavedUserSessionRecord(cleanEmail);

  const [sheetResult, firestoreResult] = await Promise.allSettled([
    fetchUserWorkspaceFromSheet(cleanEmail),
    fetchUserWorkspaceFromFirestore(cleanEmail),
  ]);

  const sheetWs = sheetResult.status === 'fulfilled' ? sheetResult.value : null;
  const firestoreWs = firestoreResult.status === 'fulfilled' ? firestoreResult.value : null;
  const remote = mergeRemoteWorkspaces(cleanEmail, sheetWs, firestoreWs);

  let restoredAnything = false;
  let shouldPushLocalBack = false;

  const localProfile = loadLocalUserProfile(cleanEmail);
  const localAccounts = loadManagedAccounts(cleanEmail);
  const localSettings = collectLocalUserSettings(cleanEmail);
  const localState = loadScopedFamilyState(cleanEmail);

  if (remote) {
    // 1. Profile details
    if (remote.profile && typeof remote.profile === 'object') {
      const remoteProfile = sanitizeProfile(remote.profile as Partial<UserProfileDetails>);
      const remoteTime = Date.parse(remoteProfile.updatedAtIso || remote.updatedAt || '') || 0;
      const localTime = Date.parse(localProfile.updatedAtIso || '') || 0;
      if (hasProfileData(remoteProfile) && (!hasProfileData(localProfile) || remoteTime > localTime)) {
        saveLocalUserProfile(
          {
            ...remoteProfile,
            fullName: remoteProfile.fullName || user.displayName || '',
            email: remoteProfile.email || cleanEmail,
          },
          cleanEmail,
        );
        restoredAnything = true;
      } else if (hasProfileData(localProfile) && localTime > remoteTime) {
        shouldPushLocalBack = true;
      }
    } else if (hasProfileData(localProfile)) {
      shouldPushLocalBack = true;
    }

    // 2. Google Account Vault & Quota Tracker
    const remoteAccounts = Array.isArray(remote.googleAccounts)
      ? remote.googleAccounts
          .map((a) => normalizeManagedAccount(a))
          .filter((a): a is ManagedGoogleAccount => a !== null)
      : [];
    const mergedAccounts = mergeManagedAccounts(localAccounts, remoteAccounts);
    if (mergedAccounts.length > 0) {
      const mergedSig = accountsSignature(mergedAccounts);
      const localSig = accountsSignature(localAccounts);
      const remoteSig = accountsSignature(remoteAccounts);
      if (mergedSig !== localSig) {
        saveManagedAccounts(mergedAccounts, cleanEmail);
        restoredAnything = true;
      }
      if (mergedSig !== remoteSig) {
        shouldPushLocalBack = true;
      }
    }

    // 3. Per-user App Settings
    if (
      applyRemoteSettings(
        cleanEmail,
        remote.settings as UserWorkspaceSettingsSnapshot | null | undefined,
        remote.updatedAt || '',
      )
    ) {
      restoredAnything = true;
    }

    // 4. Personal Dashboard State Backup (restores when device cache is empty)
    if (hasPersonalStateData(remote.state) && !hasPersonalStateData(localState)) {
      writeUserScopedItem(FAMILY_STATE_STORAGE_KEY, JSON.stringify(remote.state), cleanEmail);
      restoredAnything = true;
    } else if (hasPersonalStateData(localState) && !hasPersonalStateData(remote.state)) {
      shouldPushLocalBack = true;
    }

    if (remote.updatedAt) {
      writeUserScopedItem(WORKSPACE_SYNCED_AT_KEY, remote.updatedAt, cleanEmail);
    }
  } else {
    // Seed initial remote workspace for this user so their session & device data exist in cloud
    shouldPushLocalBack = true;
  }

  if (shouldPushLocalBack || !remote?.session) {
    const finalProfile = loadLocalUserProfile(cleanEmail);
    const finalAccounts = loadManagedAccounts(cleanEmail);
    const payload: Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>> = {
      profile: hasProfileData(finalProfile) ? (finalProfile as unknown as Record<string, unknown>) : undefined,
      googleAccounts: finalAccounts.length > 0 ? finalAccounts : undefined,
      settings: localSettings as unknown as Record<string, unknown>,
      session: sessionRecord as unknown as Record<string, unknown>,
      state: hasPersonalStateData(localState) ? localState : undefined,
    };
    void pushWorkspaceImmediate(cleanEmail, payload);
  }

  return {restoredAnything};
}

const pendingPatchesByEmail = new Map<
  string,
  Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>>
>();
const patchTimersByEmail = new Map<string, number>();

export interface WorkspacePushResult {
  firestoreOk: boolean;
  sheetOk: boolean;
  savedAt: string | null;
}

async function pushWorkspaceImmediate(
  email: string,
  payload: Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>>,
): Promise<WorkspacePushResult> {
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) {
    return {firestoreOk: false, sheetOk: false, savedAt: null};
  }
  const nowIso = new Date().toISOString();

  const [firestoreRes, sheetRes] = await Promise.allSettled([
    saveUserWorkspaceToFirestore(clean, payload),
    saveUserWorkspaceToSheet(clean, payload),
  ]);

  const firestoreOk = firestoreRes.status === 'fulfilled';
  const sheetOk = sheetRes.status === 'fulfilled';

  if (firestoreOk || sheetOk) {
    writeUserScopedItem(WORKSPACE_SYNCED_AT_KEY, nowIso, clean);
    return {firestoreOk, sheetOk, savedAt: nowIso};
  }

  console.warn(
    '[WorkspaceSync] Both Firestore and Apps Script writes failed:',
    firestoreRes.status === 'rejected' ? firestoreRes.reason : null,
    sheetRes.status === 'rejected' ? sheetRes.reason : null,
  );
  return {firestoreOk: false, sheetOk: false, savedAt: null};
}

export function syncUserWorkspacePatch(
  email: string | null | undefined,
  patch: Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>> & {
    includeLocalSettings?: boolean;
    immediate?: boolean;
  },
): void {
  const clean = (email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return;

  const existing = pendingPatchesByEmail.get(clean) || {};
  const merged: Partial<Omit<RemoteUserWorkspacePayload, 'email' | 'updatedAt'>> = {
    ...existing,
  };
  if (patch.profile !== undefined) merged.profile = patch.profile;
  if (patch.googleAccounts !== undefined) merged.googleAccounts = patch.googleAccounts;
  if (patch.settings !== undefined) merged.settings = patch.settings;
  if (patch.includeLocalSettings) {
    merged.settings = collectLocalUserSettings(clean) as unknown as Record<string, unknown>;
  }
  if (patch.session !== undefined) {
    merged.session = patch.session;
  } else {
    const sess: SavedUserSessionRecord | null = getSavedUserSessionRecord(clean);
    if (sess) {
      merged.session = sess as unknown as Record<string, unknown>;
    }
  }
  if (patch.state !== undefined) merged.state = patch.state;

  pendingPatchesByEmail.set(clean, merged);

  const prevTimer = patchTimersByEmail.get(clean);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
    patchTimersByEmail.delete(clean);
  }

  if (patch.immediate) {
    const toSend = pendingPatchesByEmail.get(clean);
    pendingPatchesByEmail.delete(clean);
    if (toSend) {
      void pushWorkspaceImmediate(clean, toSend);
    }
    return;
  }

  const timerId = window.setTimeout(() => {
    patchTimersByEmail.delete(clean);
    const toSend = pendingPatchesByEmail.get(clean);
    pendingPatchesByEmail.delete(clean);
    if (toSend) {
      void pushWorkspaceImmediate(clean, toSend);
    }
  }, 650);
  patchTimersByEmail.set(clean, timerId);
}
