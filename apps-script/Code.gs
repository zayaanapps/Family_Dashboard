/**
 * Zayaan's Dashboard — Google Drive & Google Sheets Sync Bridge (Google Apps Script)
 *
 * Features:
 *   1. Drive read bridge (list, meta, thumb, file) scoped strictly to ROOT_FOLDER_ID.
 *   2. Direct phone-to-Drive upload scoped strictly to ROOT_FOLDER_ID.
 *   3. Auto-created Google Sheet ("Zayaan Family Dashboard Data") syncing:
 *      - Tasks, Events, Shopping, Announcements (Family Notes), Members, Activity
 *      - Milestones (vaccines, growth, medical, milestones, firsts)
 *      - AllowedUsers (approved family email access list)
 *      - Settings (familyName, sheetVersion, lastUpdatedAt)
 *
 * One-time note after scopes change:
 *   Open https://script.google.com -> open your project -> Run `setupSheet` once
 *   to approve the new Sheets & Drive write permission.
 */

var ROOT_FOLDER_ID = '1dY90BSO3f6pma6mN6-wQGjymOJieJU0m';
var PHOTOS_VAULT_FOLDER_ID = '1b0YVcE5bQavEC6AoaEx0YX4ic6q9NirT';
var OWNER_EMAIL = 'zayaanapps@gmail.com';
var SYNC_SHEET_NAME = 'Family_Dashboard';
var SYNC_SHEET_PROP = 'SYNC_SHEET_ID';
var MAX_DIRECT_FILE_BYTES = 28 * 1024 * 1024; // ~28 MB safe download limit
var MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // ~15 MB safe POST upload limit

var SHEET_SCHEMAS = {
  Tasks: ['id', 'title', 'assigneeId', 'dueLabel', 'completed', 'updatedAt', 'updatedBy'],
  Events: ['id', 'title', 'dateIso', 'dayLabel', 'timeLabel', 'location', 'category', 'dayOffset', 'updatedAt', 'updatedBy'],
  Shopping: ['id', 'label', 'qty', 'checked', 'addedById', 'updatedAt', 'updatedBy'],
  Announcements: ['id', 'title', 'body', 'authorId', 'timeLabel', 'pinned', 'archived', 'color', 'labelsJson', 'checklistJson', 'updatedAt', 'updatedBy'],
  Members: ['id', 'name', 'role', 'initials', 'avatarBg', 'avatarText', 'note', 'updatedAt'],
  Activity: ['id', 'memberId', 'action', 'target', 'timeLabel', 'module', 'updatedAt'],
  Milestones: ['id', 'category', 'title', 'dateIso', 'value', 'notes', 'reminderEnabled', 'completed', 'updatedAt', 'updatedBy'],
  AllowedUsers: ['email', 'name', 'role', 'addedAt'],
  GoogleAccounts: [
    'id',
    'email',
    'displayName',
    'photoUrl',
    'label',
    'purpose',
    'backupMethod',
    'customFieldsJson',
    'tagsJson',
    'lastActiveDateIso',
    'storageUsedGb',
    'storageLimitGb',
    'storageDriveGb',
    'storageTrashGb',
    'storagePhotosMailGb',
    'storageGmailGb',
    'storagePhotosGb',
    'storageSheetsGb',
    'storageDocsGb',
    'storageSlidesGb',
    'storageMediaGb',
    'storageOtherGb',
    'storageOtherItemsJson',
    'storageCheckedAt',
    'storageCheckedIso',
    'liveFeedUrl',
    'notes',
    'inactivationEmailTracked',
    'inactivationAlertDetected',
    'inactivationAlertSubject',
    'inactivationAlertDateIso',
    'inactivationAlertSnippet',
    'inactivationAlertCheckedIso',
    'inactivationAlertDismissedAt',
    'recentActivityJson',
    'recentActivityCheckedIso',
    'updatedAt',
  ],
  UserWorkspaces: [
    'email',
    'profileJson',
    'googleAccountsJson',
    'settingsJson',
    'sessionJson',
    'stateJson',
    'updatedAt',
  ],
  Settings: ['key', 'value', 'updatedAt'],
};

/**
 * Helper you can run once in the Apps Script editor to create & verify the Sheet
 * and approve the updated Sheets/Drive permissions.
 */
function setupSheet() {
  var ss = getOrCreateSyncSpreadsheet();
  return ss.getUrl();
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var action = String(params.action || 'ping').toLowerCase();

  try {
    if (action === 'ping') {
      var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
      var pingPayload = {
        ok: true,
        rootFolderId: ROOT_FOLDER_ID,
        rootFolderName: root.getName(),
        supportsSync: true,
        supportsUpload: true,
      };
      try {
        var existingId = PropertiesService.getScriptProperties().getProperty(SYNC_SHEET_PROP);
        if (existingId) {
          pingPayload.sheetId = existingId;
          pingPayload.sheetUrl = 'https://docs.google.com/spreadsheets/d/' + existingId + '/edit';
        }
      } catch (ignore) {}
      return jsonOut(pingPayload);
    }

    if (action === 'sync_get') {
      var syncEmail = normalizeEmail(params.email);
      if (!syncEmail) {
        return jsonOut({ok: false, code: 'AUTH_REQUIRED', error: 'Sign in with Google first.'});
      }
      if (!isEmailAllowed(syncEmail)) {
        return jsonOut({
          ok: false,
          code: 'NOT_ALLOWED',
          error: 'This Google account (' + syncEmail + ') is not on the approved family list yet.',
        });
      }
      return jsonOut(handleSyncGet(syncEmail));
    }

    if (action === 'list') {
      var folderId = String(params.folderId || ROOT_FOLDER_ID).trim();
      return jsonOut(handleListFolder(folderId));
    }

    if (action === 'private_list') {
      var privEmail = normalizeEmail(params.email);
      if (!isOwnerEmail(privEmail)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Private photos are only viewable by ' + OWNER_EMAIL + '.',
        });
      }
      return jsonOut(handleListPrivatePhotos());
    }

    if (action === 'google_accounts_get') {
      var gaGetEmail = normalizeEmail(params.email);
      if (!isOwnerEmail(gaGetEmail)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Google account tracker is only viewable by ' + OWNER_EMAIL + '.',
        });
      }
      return jsonOut(handleGetGoogleAccounts());
    }

    if (action === 'owner_drive_quota') {
      var quotaEmail = normalizeEmail(params.email);
      if (!isOwnerEmail(quotaEmail)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can read live owner Drive quota.',
        });
      }
      return jsonOut(handleGetOwnerLiveQuota());
    }

    if (action === 'inactivity_mail_alerts') {
      var mailEmail = normalizeEmail(params.email);
      if (!isOwnerEmail(mailEmail)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can check inactivation mail alerts.',
        });
      }
      return jsonOut(handleGetInactivityMailAlerts(String(params.force || '') === '1'));
    }

    if (action === 'user_workspace_get') {
      var wsEmail = normalizeEmail(params.email);
      if (!wsEmail || wsEmail.indexOf('@') === -1) {
        return jsonOut({ok: false, code: 'AUTH_REQUIRED', error: 'Sign in with Google first.'});
      }
      return jsonOut(handleGetUserWorkspace(wsEmail));
    }

    if (action === 'meta') {
      var metaId = String(params.folderId || ROOT_FOLDER_ID).trim();
      if (!isFolderInsideRoot(metaId)) {
        return jsonOut({ok: false, error: 'Folder is outside the shared root folder.'});
      }
      var targetFolder = DriveApp.getFolderById(metaId);
      return jsonOut({
        ok: true,
        id: targetFolder.getId(),
        name: targetFolder.getName(),
      });
    }

    if (action === 'thumb') {
      var thumbId = String(params.id || '').trim();
      var thumbEmail = normalizeEmail(params.email);
      var size = parseInt(String(params.sz || '360'), 10) || 360;
      size = Math.max(120, Math.min(800, size));
      return jsonOut(handleGetThumb(thumbId, size, thumbEmail));
    }

    if (action === 'file') {
      var fileId = String(params.id || '').trim();
      var fileEmail = normalizeEmail(params.email);
      return jsonOut(handleGetFile(fileId, fileEmail));
    }

    return jsonOut({ok: false, error: 'Unknown action.'});
  } catch (err) {
    return jsonOut({
      ok: false,
      error: err && err.message ? String(err.message) : 'Apps Script request failed.',
    });
  }
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var body = JSON.parse(raw);
    var action = String(body.action || '').toLowerCase();
    var email = normalizeEmail(body.email);

    if (!email || email.indexOf('@') === -1) {
      return jsonOut({ok: false, code: 'AUTH_REQUIRED', error: 'Sign in with Google first.'});
    }

    if (action === 'user_workspace_get') {
      return jsonOut(handleGetUserWorkspace(email));
    }

    if (action === 'user_workspace_save') {
      return jsonOut(handleSaveUserWorkspace(email, body));
    }

    var isZayaanGalleryUpload =
      action === 'upload' &&
      (String(body.uploadScope || '').toLowerCase() === 'zayaan_gallery' ||
        Boolean(body.organizeByDate));

    var isPhotosVaultAction = action === 'vault_trash' || action === 'vault_restore';

    if (!isZayaanGalleryUpload && !isPhotosVaultAction && !isEmailAllowed(email)) {
      return jsonOut({
        ok: false,
        code: 'NOT_ALLOWED',
        error: 'This Google account (' + email + ') is not on the approved family list yet.',
      });
    }

    if (action === 'sync_save') {
      return jsonOut(handleSyncSave(email, body));
    }

    if (action === 'vault_trash') {
      var trashId = String(body.fileId || '').trim();
      return jsonOut(handleVaultTrash(trashId));
    }

    if (action === 'vault_restore') {
      var restoreId = String(body.fileId || '').trim();
      return jsonOut(handleVaultRestore(restoreId));
    }

    if (action === 'upload') {
      return jsonOut(handleUploadFile(email, body, isZayaanGalleryUpload));
    }

    if (action === 'access_add') {
      if (!isOwnerEmail(email)) {
        return jsonOut({ok: false, code: 'FORBIDDEN', error: 'Only the owner can manage family access.'});
      }
      return jsonOut(handleAddAllowedUser(body.targetEmail, body.name, body.role));
    }

    if (action === 'access_remove') {
      if (!isOwnerEmail(email)) {
        return jsonOut({ok: false, code: 'FORBIDDEN', error: 'Only the owner can manage family access.'});
      }
      return jsonOut(handleRemoveAllowedUser(body.targetEmail));
    }

    if (action === 'organize_existing_photos') {
      if (!isOwnerEmail(email)) {
        return jsonOut({ok: false, code: 'FORBIDDEN', error: 'Only the owner can organize existing photos.'});
      }
      return jsonOut(handleOrganizeExistingPhotos(body));
    }

    if (action === 'fix_photo_date') {
      if (!isOwnerEmail(email)) {
        return jsonOut({ok: false, code: 'FORBIDDEN', error: 'Only the owner can change photo dates.'});
      }
      return jsonOut(handleFixPhotoDate(body));
    }

    if (action === 'clean_empty_folders') {
      if (!isOwnerEmail(email)) {
        return jsonOut({ok: false, code: 'FORBIDDEN', error: 'Only the owner can clean empty folders.'});
      }
      return jsonOut(handleCleanEmptyPictureFolders(body));
    }

    if (action === 'move_to_private') {
      if (!isOwnerEmail(email)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can move photos to Private.',
        });
      }
      return jsonOut(handleMoveToPrivate(body));
    }

    if (action === 'move_from_private') {
      if (!isOwnerEmail(email)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can restore private photos.',
        });
      }
      return jsonOut(handleMoveFromPrivate(body));
    }

    if (action === 'google_accounts_get') {
      if (!isOwnerEmail(email)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can view saved Google accounts.',
        });
      }
      return jsonOut(handleGetGoogleAccounts());
    }

    if (action === 'google_accounts_save') {
      if (!isOwnerEmail(email)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can save Google accounts.',
        });
      }
      return jsonOut(handleSaveGoogleAccounts(body.accounts));
    }

    if (action === 'owner_drive_quota') {
      if (!isOwnerEmail(email)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can read live owner Drive quota.',
        });
      }
      return jsonOut(handleGetOwnerLiveQuota());
    }

    if (action === 'inactivity_mail_alerts') {
      if (!isOwnerEmail(email)) {
        return jsonOut({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only ' + OWNER_EMAIL + ' can check inactivation mail alerts.',
        });
      }
      return jsonOut(handleGetInactivityMailAlerts(body && (body.force === true || String(body.force || '') === '1')));
    }

    return jsonOut({ok: false, error: 'Unknown POST action.'});
  } catch (err) {
    return jsonOut({
      ok: false,
      error: err && err.message ? String(err.message) : 'Apps Script POST failed.',
    });
  }
}

function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isOwnerEmail(email) {
  return normalizeEmail(email) === normalizeEmail(OWNER_EMAIL);
}

function isEmailAllowedSafe(email) {
  try {
    return isEmailAllowed(email);
  } catch (e) {
    // If Sheets permission has not been authorized yet, allow only owner & avoid blocking Drive read.
    return isOwnerEmail(email);
  }
}

function isEmailAllowed(email) {
  var clean = normalizeEmail(email);
  if (!clean) return false;
  if (isOwnerEmail(clean)) return true;

  var ss = getOrCreateSyncSpreadsheet();
  var sheet = ensureSheetTab(ss, 'AllowedUsers');
  var rows = readObjects(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (normalizeEmail(rows[i].email) === clean) {
      return true;
    }
  }
  return false;
}

function getOrCreateSyncSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var savedId = props.getProperty(SYNC_SHEET_PROP);
  var ss = null;

  if (savedId) {
    try {
      ss = SpreadsheetApp.openById(savedId);
    } catch (e) {
      ss = null;
    }
  }

  if (!ss) {
    // Look for an existing spreadsheet with the same name inside ROOT_FOLDER_ID first.
    try {
      var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
      var matches = root.getFilesByName(SYNC_SHEET_NAME);
      while (matches.hasNext()) {
        var f = matches.next();
        if (f.getMimeType() === 'application/vnd.google-apps.spreadsheet') {
          ss = SpreadsheetApp.openById(f.getId());
          break;
        }
      }
    } catch (e) {}
  }

  if (!ss) {
    ss = SpreadsheetApp.create(SYNC_SHEET_NAME);
    try {
      var file = DriveApp.getFileById(ss.getId());
      var rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
      file.moveTo(rootFolder);
    } catch (e) {
      // Keep in My Drive if moving fails.
    }
  }

  props.setProperty(SYNC_SHEET_PROP, ss.getId());

  // Ensure all required tabs & headers exist.
  var tabNames = Object.keys(SHEET_SCHEMAS);
  for (var i = 0; i < tabNames.length; i++) {
    ensureSheetTab(ss, tabNames[i]);
  }

  // Always seed the owner in AllowedUsers so the list is immediately visible in the Sheet.
  var allowedSheet = ss.getSheetByName('AllowedUsers');
  var allowedRows = readObjects(allowedSheet);
  var hasOwner = false;
  for (var j = 0; j < allowedRows.length; j++) {
    if (normalizeEmail(allowedRows[j].email) === normalizeEmail(OWNER_EMAIL)) {
      hasOwner = true;
      break;
    }
  }
  if (!hasOwner) {
    allowedSheet.appendRow([normalizeEmail(OWNER_EMAIL), 'Owner', 'admin', new Date().toISOString()]);
  }

  // Remove default empty "Sheet1" if other tabs exist.
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    try {
      ss.deleteSheet(defaultSheet);
    } catch (e) {}
  }

  return ss;
}

function ensureSheetTab(ss, name) {
  var headers = SHEET_SCHEMAS[name];
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0 && headers && headers.length > 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readObjects(sheet) {
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol <= 0) return [];
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var obj = {};
    var hasAny = false;
    for (var c = 0; c < headers.length; c++) {
      var key = String(headers[c] || '').trim();
      if (!key) continue;
      var val = row[c];
      if (val !== '' && val !== null && val !== undefined) {
        hasAny = true;
      }
      obj[key] = val;
    }
    if (hasAny) {
      out.push(obj);
    }
  }
  return out;
}

function writeObjects(sheet, headers, items) {
  var rows = [headers];
  for (var i = 0; i < items.length; i++) {
    var item = items[i] || {};
    var row = [];
    for (var c = 0; c < headers.length; c++) {
      var key = headers[c];
      var val = item[key];
      if (val === undefined || val === null) {
        row.push('');
      } else if (typeof val === 'boolean') {
        row.push(val);
      } else {
        row.push(val);
      }
    }
    rows.push(row);
  }
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, headers.length).setValues(rows);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  sheet.setFrozenRows(1);
}

function toBool(v) {
  if (v === true || v === 1) return true;
  if (typeof v === 'string') {
    var lower = v.trim().toLowerCase();
    return lower === 'true' || lower === 'yes' || lower === '1';
  }
  return false;
}

function safeDateIso(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    try {
      var d = new Date(v);
      var y = d.getFullYear();
      var m = ('0' + (d.getMonth() + 1)).slice(-2);
      var day = ('0' + d.getDate()).slice(-2);
      return y + '-' + m + '-' + day;
    } catch (e) {
      return '';
    }
  }
  return String(v).trim();
}

function handleSyncGet(email) {
  var ss = getOrCreateSyncSpreadsheet();
  var tasks = readObjects(ss.getSheetByName('Tasks')).map(function (r) {
    return {
      id: String(r.id || ''),
      title: String(r.title || ''),
      assigneeId: String(r.assigneeId || ''),
      dueLabel: String(r.dueLabel || 'Today'),
      completed: toBool(r.completed),
    };
  }).filter(function (x) { return x.id && x.title; });

  var events = readObjects(ss.getSheetByName('Events')).map(function (r) {
    return {
      id: String(r.id || ''),
      title: String(r.title || ''),
      dateIso: safeDateIso(r.dateIso) || undefined,
      dayLabel: String(r.dayLabel || 'Today'),
      timeLabel: String(r.timeLabel || 'All day'),
      location: String(r.location || 'Home'),
      category: String(r.category || 'Family'),
      dayOffset: Number(r.dayOffset) || 0,
    };
  }).filter(function (x) { return x.id && x.title; });

  var shopping = readObjects(ss.getSheetByName('Shopping')).map(function (r) {
    return {
      id: String(r.id || ''),
      label: String(r.label || ''),
      qty: String(r.qty || '1'),
      checked: toBool(r.checked),
      addedById: String(r.addedById || ''),
    };
  }).filter(function (x) { return x.id && x.label; });

  var announcements = readObjects(ss.getSheetByName('Announcements')).map(function (r) {
    var labels = [];
    var checklist = [];
    try {
      if (r.labelsJson) {
        var parsedLabels = JSON.parse(String(r.labelsJson));
        if (Array.isArray(parsedLabels)) labels = parsedLabels;
      }
    } catch (e) {}
    try {
      if (r.checklistJson) {
        var parsedChecklist = JSON.parse(String(r.checklistJson));
        if (Array.isArray(parsedChecklist)) checklist = parsedChecklist;
      }
    } catch (e) {}
    return {
      id: String(r.id || ''),
      title: String(r.title || ''),
      body: String(r.body || ''),
      authorId: String(r.authorId || ''),
      timeLabel: String(r.timeLabel || ''),
      pinned: toBool(r.pinned),
      archived: toBool(r.archived),
      color: String(r.color || 'default'),
      labels: labels.length > 0 ? labels : undefined,
      checklist: checklist.length > 0 ? checklist : undefined,
    };
  }).filter(function (x) { return x.id && (x.title || x.body || (x.checklist && x.checklist.length > 0)); });

  var members = readObjects(ss.getSheetByName('Members')).map(function (r) {
    return {
      id: String(r.id || ''),
      name: String(r.name || ''),
      role: String(r.role || ''),
      initials: String(r.initials || ''),
      avatarBg: String(r.avatarBg || ''),
      avatarText: String(r.avatarText || ''),
      note: String(r.note || ''),
    };
  }).filter(function (x) { return x.id && x.name; });

  var activity = readObjects(ss.getSheetByName('Activity')).map(function (r) {
    return {
      id: String(r.id || ''),
      memberId: String(r.memberId || ''),
      action: String(r.action || ''),
      target: String(r.target || ''),
      timeLabel: String(r.timeLabel || ''),
      module: String(r.module || 'tasks'),
    };
  }).filter(function (x) { return x.id; });

  var milestones = readObjects(ss.getSheetByName('Milestones')).map(function (r) {
    return {
      id: String(r.id || ''),
      category: String(r.category || 'milestone'),
      title: String(r.title || ''),
      dateIso: safeDateIso(r.dateIso) || '',
      value: String(r.value || ''),
      notes: String(r.notes || ''),
      reminderEnabled: toBool(r.reminderEnabled),
      completed: toBool(r.completed),
    };
  }).filter(function (x) { return x.id && x.title; });

  var allowedUsers = readObjects(ss.getSheetByName('AllowedUsers')).map(function (r) {
    return {
      email: normalizeEmail(r.email),
      name: String(r.name || ''),
      role: String(r.role || 'member'),
      addedAt: String(r.addedAt || ''),
    };
  }).filter(function (x) { return x.email; });

  var settingsRows = readObjects(ss.getSheetByName('Settings'));
  var settings = {};
  for (var i = 0; i < settingsRows.length; i++) {
    var k = String(settingsRows[i].key || '').trim();
    if (k) settings[k] = String(settingsRows[i].value || '');
  }

  var googleAccounts = isOwnerEmail(email) ? readGoogleAccountsFromSheet(ss) : [];

  return {
    ok: true,
    sheetId: ss.getId(),
    sheetUrl: ss.getUrl(),
    isOwner: isOwnerEmail(email),
    familyName: settings.familyName || "Zayaan's Dashboard",
    lastUpdatedAt: settings.lastUpdatedAt || '',
    tasks: tasks,
    events: events,
    shopping: shopping,
    announcements: announcements,
    members: members,
    activity: activity,
    milestones: milestones,
    allowedUsers: isOwnerEmail(email) ? allowedUsers : [],
    googleAccounts: googleAccounts,
  };
}

function handleSyncSave(email, body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getOrCreateSyncSpreadsheet();
    var nowIso = new Date().toISOString();

    if (Array.isArray(body.tasks)) {
      writeObjects(
        ensureSheetTab(ss, 'Tasks'),
        SHEET_SCHEMAS.Tasks,
        body.tasks.map(function (t) {
          return {
            id: String(t.id || ''),
            title: String(t.title || ''),
            assigneeId: String(t.assigneeId || ''),
            dueLabel: String(t.dueLabel || 'Today'),
            completed: Boolean(t.completed),
            updatedAt: nowIso,
            updatedBy: email,
          };
        }),
      );
    }

    if (Array.isArray(body.events)) {
      writeObjects(
        ensureSheetTab(ss, 'Events'),
        SHEET_SCHEMAS.Events,
        body.events.map(function (ev) {
          return {
            id: String(ev.id || ''),
            title: String(ev.title || ''),
            dateIso: String(ev.dateIso || ''),
            dayLabel: String(ev.dayLabel || 'Today'),
            timeLabel: String(ev.timeLabel || 'All day'),
            location: String(ev.location || 'Home'),
            category: String(ev.category || 'Family'),
            dayOffset: Number(ev.dayOffset) || 0,
            updatedAt: nowIso,
            updatedBy: email,
          };
        }),
      );
    }

    if (Array.isArray(body.shopping)) {
      writeObjects(
        ensureSheetTab(ss, 'Shopping'),
        SHEET_SCHEMAS.Shopping,
        body.shopping.map(function (s) {
          return {
            id: String(s.id || ''),
            label: String(s.label || ''),
            qty: String(s.qty || '1'),
            checked: Boolean(s.checked),
            addedById: String(s.addedById || ''),
            updatedAt: nowIso,
            updatedBy: email,
          };
        }),
      );
    }

    if (Array.isArray(body.announcements)) {
      writeObjects(
        ensureSheetTab(ss, 'Announcements'),
        SHEET_SCHEMAS.Announcements,
        body.announcements.map(function (a) {
          return {
            id: String(a.id || ''),
            title: String(a.title || ''),
            body: String(a.body || ''),
            authorId: String(a.authorId || ''),
            timeLabel: String(a.timeLabel || ''),
            pinned: Boolean(a.pinned),
            archived: Boolean(a.archived),
            color: String(a.color || 'default'),
            labelsJson: Array.isArray(a.labels) && a.labels.length > 0 ? JSON.stringify(a.labels) : '',
            checklistJson: Array.isArray(a.checklist) && a.checklist.length > 0 ? JSON.stringify(a.checklist) : '',
            updatedAt: nowIso,
            updatedBy: email,
          };
        }),
      );
    }

    if (Array.isArray(body.members)) {
      writeObjects(
        ensureSheetTab(ss, 'Members'),
        SHEET_SCHEMAS.Members,
        body.members.map(function (m) {
          return {
            id: String(m.id || ''),
            name: String(m.name || ''),
            role: String(m.role || ''),
            initials: String(m.initials || ''),
            avatarBg: String(m.avatarBg || ''),
            avatarText: String(m.avatarText || ''),
            note: String(m.note || ''),
            updatedAt: nowIso,
          };
        }),
      );
    }

    if (Array.isArray(body.activity)) {
      writeObjects(
        ensureSheetTab(ss, 'Activity'),
        SHEET_SCHEMAS.Activity,
        body.activity.slice(0, 30).map(function (ac) {
          return {
            id: String(ac.id || ''),
            memberId: String(ac.memberId || ''),
            action: String(ac.action || ''),
            target: String(ac.target || ''),
            timeLabel: String(ac.timeLabel || ''),
            module: String(ac.module || 'tasks'),
            updatedAt: nowIso,
          };
        }),
      );
    }

    if (Array.isArray(body.milestones)) {
      writeObjects(
        ensureSheetTab(ss, 'Milestones'),
        SHEET_SCHEMAS.Milestones,
        body.milestones.map(function (ms) {
          return {
            id: String(ms.id || ''),
            category: String(ms.category || 'milestone'),
            title: String(ms.title || ''),
            dateIso: String(ms.dateIso || ''),
            value: String(ms.value || ''),
            notes: String(ms.notes || ''),
            reminderEnabled: Boolean(ms.reminderEnabled),
            completed: Boolean(ms.completed),
            updatedAt: nowIso,
            updatedBy: email,
          };
        }),
      );
    }

    var settingsSheet = ensureSheetTab(ss, 'Settings');
    var familyName = body.familyName ? String(body.familyName) : "Zayaan's Dashboard";
    writeObjects(settingsSheet, SHEET_SCHEMAS.Settings, [
      {key: 'familyName', value: familyName, updatedAt: nowIso},
      {key: 'lastUpdatedAt', value: nowIso, updatedAt: nowIso},
      {key: 'lastUpdatedBy', value: email, updatedAt: nowIso},
    ]);

    return {
      ok: true,
      sheetId: ss.getId(),
      sheetUrl: ss.getUrl(),
      lastUpdatedAt: nowIso,
    };
  } finally {
    lock.releaseLock();
  }
}

function parseOptionalGb(raw) {
  if (raw === '' || raw === null || typeof raw === 'undefined') return null;
  var num = Number(raw);
  return isFinite(num) && num >= 0 ? num : null;
}

function readGoogleAccountsFromSheet(ss) {
  var sheet = ss.getSheetByName('GoogleAccounts');
  if (!sheet) return [];
  return readObjects(sheet).map(function (r) {
    var tags = [];
    try {
      if (r.tagsJson) {
        var parsedTags = JSON.parse(String(r.tagsJson));
        if (Array.isArray(parsedTags)) tags = parsedTags;
      }
    } catch (e) {}
    var otherItems = [];
    try {
      if (r.storageOtherItemsJson) {
        var parsedItems = JSON.parse(String(r.storageOtherItemsJson));
        if (Array.isArray(parsedItems)) otherItems = parsedItems;
      }
    } catch (e2) {}
    var customFields = [];
    try {
      if (r.customFieldsJson) {
        var parsedFields = JSON.parse(String(r.customFieldsJson));
        if (Array.isArray(parsedFields)) customFields = parsedFields;
      }
    } catch (e3) {}
    var recentActivity = [];
    try {
      if (r.recentActivityJson) {
        var parsedAct = JSON.parse(String(r.recentActivityJson));
        if (Array.isArray(parsedAct)) recentActivity = parsedAct;
      }
    } catch (e4) {}
    var usedGb = parseOptionalGb(r.storageUsedGb);
    var limitGbRaw = parseOptionalGb(r.storageLimitGb);
    var driveGb = parseOptionalGb(r.storageDriveGb);
    var trashGb = parseOptionalGb(r.storageTrashGb);
    return {
      id: String(r.id || ''),
      email: normalizeEmail(r.email),
      displayName: String(r.displayName || ''),
      photoUrl: String(r.photoUrl || ''),
      label: String(r.label || ''),
      purpose: String(r.purpose || ''),
      backupMethod: String(r.backupMethod || ''),
      customFields: customFields,
      tags: tags,
      lastActiveDateIso: safeDateIso(r.lastActiveDateIso) || '',
      storageUsedGb: usedGb,
      storageLimitGb: limitGbRaw && limitGbRaw > 0 ? limitGbRaw : 15,
      storageDriveGb: driveGb,
      storageTrashGb: trashGb,
      storagePhotosMailGb: parseOptionalGb(r.storagePhotosMailGb),
      storageGmailGb: parseOptionalGb(r.storageGmailGb),
      storagePhotosGb: parseOptionalGb(r.storagePhotosGb),
      storageSheetsGb: parseOptionalGb(r.storageSheetsGb),
      storageDocsGb: parseOptionalGb(r.storageDocsGb),
      storageSlidesGb: parseOptionalGb(r.storageSlidesGb),
      storageMediaGb: parseOptionalGb(r.storageMediaGb),
      storageOtherGb: parseOptionalGb(r.storageOtherGb),
      storageOtherItems: otherItems,
      storageCheckedAt: String(r.storageCheckedAt || '') || null,
      storageCheckedIso: String(r.storageCheckedIso || '') || null,
      liveFeedUrl: String(r.liveFeedUrl || ''),
      notes: String(r.notes || ''),
      inactivationEmailTracked:
        r.inactivationEmailTracked === false || String(r.inactivationEmailTracked).toLowerCase() === 'false'
          ? false
          : true,
      inactivationAlertDetected:
        r.inactivationAlertDetected === true || String(r.inactivationAlertDetected).toLowerCase() === 'true',
      inactivationAlertSubject: String(r.inactivationAlertSubject || ''),
      inactivationAlertDateIso: String(r.inactivationAlertDateIso || ''),
      inactivationAlertSnippet: String(r.inactivationAlertSnippet || ''),
      inactivationAlertCheckedIso: String(r.inactivationAlertCheckedIso || '') || null,
      inactivationAlertDismissedAt: String(r.inactivationAlertDismissedAt || '') || null,
      recentActivity: recentActivity,
      recentActivityCheckedIso: String(r.recentActivityCheckedIso || '') || null,
      updatedAt: String(r.updatedAt || ''),
    };
  }).filter(function (x) { return x.email; });
}

function handleGetGoogleAccounts() {
  var ss = getOrCreateSyncSpreadsheet();
  var accounts = readGoogleAccountsFromSheet(ss);
  return {
    ok: true,
    sheetId: ss.getId(),
    sheetUrl: ss.getUrl(),
    accounts: accounts,
  };
}

function listGmailIdsQuery_(headers, queryStr, maxPages) {
  var ids = [];
  var pageToken = '';
  var complete = true;
  var pages = maxPages || 7;
  for (var page = 0; page < pages; page++) {
    var listUrl =
      'https://www.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=500' +
      (queryStr ? '&q=' + encodeURIComponent(queryStr) : '') +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    var listRes = UrlFetchApp.fetch(listUrl, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    if (listRes.getResponseCode() < 200 || listRes.getResponseCode() >= 300) {
      complete = false;
      break;
    }
    var listData = JSON.parse(listRes.getContentText() || '{}');
    var msgs = Array.isArray(listData.messages) ? listData.messages : [];
    for (var i = 0; i < msgs.length; i++) {
      if (msgs[i] && msgs[i].id) ids.push(msgs[i].id);
    }
    pageToken = listData.nextPageToken ? String(listData.nextPageToken) : '';
    if (!pageToken) break;
  }
  return {ids: ids, complete: complete && !pageToken};
}

function sumGmailIdsViaBatch_(headers, ids) {
  if (!ids || ids.length === 0) return {ok: true, bytes: 0, count: 0};
  var totalBytes = 0;
  var counted = 0;
  var chunkSize = 40; // 40 * 5 units = 200 units <= 250/sec Gmail per-user limit
  for (var start = 0; start < ids.length; start += chunkSize) {
    var slice = ids.slice(start, start + chunkSize);
    var boundary = 'zb_' + start + '_' + Date.now();
    var parts = [];
    for (var j = 0; j < slice.length; j++) {
      parts.push(
        '--' +
          boundary +
          '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nGET /gmail/v1/users/me/messages/' +
          encodeURIComponent(slice[j]) +
          '?format=minimal&fields=sizeEstimate\r\n',
      );
    }
    var payload = parts.join('\r\n') + '\r\n--' + boundary + '--\r\n';
    var res = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      res = UrlFetchApp.fetch('https://www.googleapis.com/batch/gmail/v1', {
        method: 'post',
        contentType: 'multipart/mixed; boundary=' + boundary,
        headers: headers,
        payload: payload,
        muteHttpExceptions: true,
      });
      var code = res.getResponseCode();
      var body = res.getContentText() || '';
      if (code === 429 || (code >= 200 && code < 300 && /HTTP\/1\.[01]\s+429/i.test(body))) {
        Utilities.sleep(1000);
        continue;
      }
      break;
    }
    if (!res || res.getResponseCode() < 200 || res.getResponseCode() >= 300) {
      return {ok: false, bytes: 0, count: 0};
    }
    var text = res.getContentText() || '';
    var rx = /"sizeEstimate"\s*:\s*(\d+)/g;
    var m;
    while ((m = rx.exec(text)) !== null) {
      var sz = Number(m[1]);
      if (isFinite(sz) && sz >= 0) {
        totalBytes += sz;
        counted += 1;
      }
    }
    if (start + chunkSize < ids.length) {
      Utilities.sleep(220);
    }
  }
  return {ok: counted > 0 || ids.length === 0, bytes: totalBytes, count: counted};
}

function measureExactGmailBytes_(headers) {
  try {
    if (false) {
      GmailApp.getInboxThreads(0, 1);
    }
    var profRes = UrlFetchApp.fetch(
      'https://www.googleapis.com/gmail/v1/users/me/profile',
      {method: 'get', headers: headers, muteHttpExceptions: true},
    );
    if (profRes.getResponseCode() < 200 || profRes.getResponseCode() >= 300) {
      return null;
    }
    var prof = JSON.parse(profRes.getContentText() || '{}');
    var messagesTotal = Number(prof.messagesTotal || 0);
    var historyId = String(prof.historyId || '');
    if (messagesTotal === 0) {
      return 0;
    }

    var cache = CacheService.getScriptCache();
    var props = PropertiesService.getScriptProperties();
    var cacheKey = 'gmail_exact_bytes_v2';
    var propKey = 'GMAIL_EXACT_V2';
    var nowMs = Date.now();
    try {
      var cachedRaw = cache.get(cacheKey) || props.getProperty(propKey);
      if (cachedRaw) {
        var cached = JSON.parse(cachedRaw);
        if (cached && typeof cached.gmailBytes === 'number') {
          var sameState = cached.historyId === historyId && cached.messagesTotal === messagesTotal;
          var recentLarge =
            messagesTotal > 3000 && cached.ts && nowMs - Number(cached.ts) < 15 * 60 * 1000;
          if (sameState || recentLarge) {
            return cached.gmailBytes;
          }
        }
      }
    } catch (ignoreCacheErr) {}

    var totalBytes = null;
    if (isFinite(messagesTotal) && messagesTotal <= 3000) {
      var exactList = listGmailIdsQuery_(headers, '', 7);
      if (exactList.complete && exactList.ids.length > 0) {
        var batchRes = sumGmailIdsViaBatch_(headers, exactList.ids);
        if (batchRes.ok) {
          totalBytes = batchRes.bytes;
        }
      }
    } else if (isFinite(messagesTotal) && messagesTotal > 3000) {
      // For >3,000 messages: exact batch sum of all messages >=100KB + sampled average of <100KB messages
      var largeList = listGmailIdsQuery_(headers, 'larger:100K', 5);
      var largeSum = sumGmailIdsViaBatch_(headers, largeList.ids);
      var avgSmall = 22000;
      try {
        var smRes = UrlFetchApp.fetch(
          'https://www.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=40&q=' +
            encodeURIComponent('smaller:100K'),
          {method: 'get', headers: headers, muteHttpExceptions: true},
        );
        if (smRes.getResponseCode() >= 200 && smRes.getResponseCode() < 300) {
          var smData = JSON.parse(smRes.getContentText() || '{}');
          var smIds = (smData.messages || []).map(function (x) { return x.id; }).filter(Boolean);
          if (smIds.length > 0) {
            var smBatch = sumGmailIdsViaBatch_(headers, smIds);
            if (smBatch.ok && smBatch.count > 0) {
              avgSmall = smBatch.bytes / smBatch.count;
            }
          }
        }
      } catch (ignoreSampleErr) {}
      if (largeSum.ok) {
        var remCount = Math.max(0, messagesTotal - largeList.ids.length);
        totalBytes = Math.round(largeSum.bytes + remCount * avgSmall);
      }
    }

    if (totalBytes === null) {
      return null;
    }

    var recordStr = JSON.stringify({
      historyId: historyId,
      messagesTotal: messagesTotal,
      gmailBytes: totalBytes,
      ts: nowMs,
    });
    try {
      cache.put(cacheKey, recordStr, 21600);
      props.setProperty(propKey, recordStr);
    } catch (ignorePutErr) {}

    return totalBytes;
  } catch (gmailErr) {
    return null;
  }
}

var INACTIVITY_MAIL_SYNC_MS = 7 * 24 * 60 * 60 * 1000; // Sync inactivation mail once every 7 days

function scanInactivityWarningEmails_(headers, inboxEmail, forceScan) {
  var nowMs = Date.now();
  var nowIso = new Date(nowMs).toISOString();
  try {
    if (false) {
      GmailApp.getInboxThreads(0, 1);
    }
    var cache = CacheService.getScriptCache();
    var props = PropertiesService.getScriptProperties();
    var cacheKey = 'inact_mail_scan_v2';
    var propKey = 'INACT_MAIL_V2';

    // Return persistent 7-day cached result unless manually forced or 7 days have elapsed
    if (!forceScan) {
      try {
        var cachedRaw = cache.get(cacheKey) || props.getProperty(propKey);
        if (cachedRaw) {
          var cached = JSON.parse(cachedRaw);
          if (
            cached &&
            Array.isArray(cached.warnings) &&
            cached.checkedIso &&
            cached.ts &&
            nowMs - Number(cached.ts) < INACTIVITY_MAIL_SYNC_MS
          ) {
            return {
              mailAuthorized: true,
              warnings: cached.warnings,
              checkedIso: String(cached.checkedIso),
            };
          }
        }
      } catch (ignoreCacheErr) {}
    }

    var resolvedInbox = normalizeEmail(inboxEmail || OWNER_EMAIL);
    try {
      var profRes = UrlFetchApp.fetch(
        'https://www.googleapis.com/gmail/v1/users/me/profile',
        {method: 'get', headers: headers, muteHttpExceptions: true},
      );
      if (profRes.getResponseCode() < 200 || profRes.getResponseCode() >= 300) {
        var profErrMsg = '';
        try {
          var profErrJson = JSON.parse(profRes.getContentText() || '{}');
          profErrMsg = (profErrJson.error && profErrJson.error.message) || '';
        } catch (ePe) {}
        return {
          mailAuthorized: false,
          warnings: [],
          checkedIso: null,
          error:
            'Gmail profile HTTP ' +
            profRes.getResponseCode() +
            (profErrMsg ? ': ' + profErrMsg : ''),
        };
      }
      var prof = JSON.parse(profRes.getContentText() || '{}');
      resolvedInbox = normalizeEmail(inboxEmail || prof.emailAddress || OWNER_EMAIL);
    } catch (profErr) {
      return {
        mailAuthorized: false,
        warnings: [],
        checkedIso: null,
        error: String(profErr && profErr.message ? profErr.message : profErr),
      };
    }

    var qStr =
      '(from:accounts.google.com OR "Inactive Google Account" OR "account will be deleted") ("inactive" OR "inactivity" OR "deleted")';
    var searchRes = UrlFetchApp.fetch(
      'https://www.googleapis.com/gmail/v1/users/me/messages?maxResults=10&q=' +
        encodeURIComponent(qStr),
      {method: 'get', headers: headers, muteHttpExceptions: true},
    );
    if (searchRes.getResponseCode() < 200 || searchRes.getResponseCode() >= 300) {
      var sErrMsg = '';
      try {
        var sErrJson = JSON.parse(searchRes.getContentText() || '{}');
        sErrMsg = (sErrJson.error && sErrJson.error.message) || '';
      } catch (eSe) {}
      return {
        mailAuthorized: false,
        warnings: [],
        checkedIso: null,
        error:
          'Gmail search HTTP ' +
          searchRes.getResponseCode() +
          (sErrMsg ? ': ' + sErrMsg : ''),
      };
    }
    var searchData = JSON.parse(searchRes.getContentText() || '{}');
    var msgs = Array.isArray(searchData.messages) ? searchData.messages : [];
    var warnings = [];

    if (msgs.length > 0) {
      var reqs = [];
      for (var i = 0; i < msgs.length; i++) {
        if (!msgs[i] || !msgs[i].id) continue;
        reqs.push({
          url:
            'https://www.googleapis.com/gmail/v1/users/me/messages/' +
            encodeURIComponent(msgs[i].id) +
            '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date',
          method: 'get',
          headers: headers,
          muteHttpExceptions: true,
        });
      }
      if (reqs.length > 0) {
        var responses = UrlFetchApp.fetchAll(reqs);
        for (var j = 0; j < responses.length; j++) {
          if (responses[j].getResponseCode() < 200 || responses[j].getResponseCode() >= 300) {
            continue;
          }
          var md = JSON.parse(responses[j].getContentText() || '{}');
          var hdrs = (md.payload && md.payload.headers) || [];
          var subj = '';
          var frm = '';
          var dtStr = '';
          for (var h = 0; h < hdrs.length; h++) {
            var hn = String(hdrs[h].name || '').toLowerCase();
            if (hn === 'subject') subj = String(hdrs[h].value || '');
            else if (hn === 'from') frm = String(hdrs[h].value || '');
            else if (hn === 'date') dtStr = String(hdrs[h].value || '');
          }
          var snip = String(md.snippet || '');
          var emlMatch = (subj + ' ' + snip).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
          var mentioned = emlMatch ? normalizeEmail(emlMatch[0]) : resolvedInbox;
          var dIso = '';
          try {
            if (md.internalDate) dIso = new Date(Number(md.internalDate)).toISOString().slice(0, 10);
          } catch (e1) {}
          if (!dIso && dtStr) {
            try {
              dIso = new Date(dtStr).toISOString().slice(0, 10);
            } catch (e2) {}
          }
          warnings.push({
            id: String(md.id || ''),
            accountEmail: mentioned,
            subject: subj,
            from: frm,
            dateIso: dIso,
            snippet: snip,
            sourceInbox: resolvedInbox,
          });
        }
      }
    }

    var recordStr = JSON.stringify({
      warnings: warnings,
      checkedIso: nowIso,
      ts: nowMs,
    });
    try {
      cache.put(cacheKey, recordStr, 21600);
      props.setProperty(propKey, recordStr);
    } catch (ignorePutErr) {}

    return {mailAuthorized: true, warnings: warnings, checkedIso: nowIso};
  } catch (err) {
    return {
      mailAuthorized: false,
      warnings: [],
      checkedIso: null,
      error: String(err && err.message ? err.message : err),
    };
  }
}

function handleGetInactivityMailAlerts(forceScan) {
  var token = ScriptApp.getOAuthToken();
  var headers = {Authorization: 'Bearer ' + token};
  var res = scanInactivityWarningEmails_(headers, OWNER_EMAIL, Boolean(forceScan));
  return {
    ok: true,
    mailAuthorized: res.mailAuthorized,
    warnings: res.warnings,
    checkedIso: res.checkedIso,
    error: res.error || '',
  };
}

function readLatestGmailActivity_(headers, queryStr, sourceType, fallbackTitle, maxResults) {
  try {
    var searchRes = UrlFetchApp.fetch(
      'https://www.googleapis.com/gmail/v1/users/me/messages?maxResults=' +
        (maxResults || 1) +
        '&q=' +
        encodeURIComponent(queryStr),
      {method: 'get', headers: headers, muteHttpExceptions: true},
    );
    if (searchRes.getResponseCode() < 200 || searchRes.getResponseCode() >= 300) return [];
    var searchData = JSON.parse(searchRes.getContentText() || '{}');
    var list = Array.isArray(searchData.messages) ? searchData.messages : [];
    if (list.length === 0) return [];
    var reqs = [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || !list[i].id) continue;
      reqs.push({
        url:
          'https://www.googleapis.com/gmail/v1/users/me/messages/' +
          encodeURIComponent(list[i].id) +
          '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date',
        method: 'get',
        headers: headers,
        muteHttpExceptions: true,
      });
    }
    if (reqs.length === 0) return [];
    var rps = UrlFetchApp.fetchAll(reqs);
    var out = [];
    for (var j = 0; j < rps.length; j++) {
      if (rps[j].getResponseCode() < 200 || rps[j].getResponseCode() >= 300) continue;
      var md = JSON.parse(rps[j].getContentText() || '{}');
      var hdrs = (md.payload && md.payload.headers) || [];
      var subj = '';
      var frm = '';
      var to = '';
      for (var h = 0; h < hdrs.length; h++) {
        var hn = String(hdrs[h].name || '').toLowerCase();
        if (hn === 'subject') subj = String(hdrs[h].value || '');
        else if (hn === 'from') frm = String(hdrs[h].value || '');
        else if (hn === 'to') to = String(hdrs[h].value || '');
      }
      var tsIso = '';
      try {
        if (md.internalDate) tsIso = new Date(Number(md.internalDate)).toISOString();
      } catch (ignoreDt) {}
      if (!tsIso) continue;
      var detail =
        sourceType === 'gmail_sent'
          ? 'Sent' + (to ? ' to ' + to.replace(/<[^>]+>/g, '').trim().slice(0, 28) : '')
          : sourceType === 'security_mail'
            ? 'Google Security Email'
            : 'Inbox' + (frm ? ' · ' + frm.replace(/<[^>]+>/g, '').trim().slice(0, 28) : '');
      out.push({
        id: String(md.id || ''),
        source: sourceType,
        title: subj || fallbackTitle,
        detail: detail,
        timestampIso: tsIso,
      });
    }
    return out;
  } catch (err) {
    return [];
  }
}

function collectRecentGmailActivity_(headers) {
  try {
    if (false) {
      GmailApp.getInboxThreads(0, 1);
    }
    var profRes = UrlFetchApp.fetch(
      'https://www.googleapis.com/gmail/v1/users/me/profile',
      {method: 'get', headers: headers, muteHttpExceptions: true},
    );
    if (profRes.getResponseCode() < 200 || profRes.getResponseCode() >= 300) return [];
    var prof = JSON.parse(profRes.getContentText() || '{}');
    var messagesTotal = Number(prof.messagesTotal || 0);
    var historyId = String(prof.historyId || '');
    var cache = CacheService.getScriptCache();
    var cacheKey = 'owner_recent_act_v1';
    try {
      var cachedRaw = cache.get(cacheKey);
      if (cachedRaw) {
        var cached = JSON.parse(cachedRaw);
        if (
          cached &&
          cached.historyId === historyId &&
          cached.messagesTotal === messagesTotal &&
          Array.isArray(cached.items)
        ) {
          return cached.items;
        }
      }
    } catch (ignoreCacheErr) {}

    var items = []
      .concat(readLatestGmailActivity_(headers, 'in:sent', 'gmail_sent', 'Sent email', 1))
      .concat(readLatestGmailActivity_(headers, 'in:inbox', 'gmail_received', 'Received email', 1))
      .concat(
        readLatestGmailActivity_(
          headers,
          'from:no-reply@accounts.google.com ("security alert" OR "new sign-in" OR "signed in")',
          'security_mail',
          'Google security alert',
          2,
        ),
      );

    try {
      cache.put(
        cacheKey,
        JSON.stringify({historyId: historyId, messagesTotal: messagesTotal, items: items}),
        21600,
      );
    } catch (ignorePutErr) {}
    return items;
  } catch (err) {
    return [];
  }
}

function handleGetOwnerLiveQuota() {
  var token = ScriptApp.getOAuthToken();
  var headers = {Authorization: 'Bearer ' + token};
  var bytesPerGb = 1024 * 1024 * 1024;

  var aboutRes = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/about?fields=' +
      encodeURIComponent('storageQuota,user(emailAddress,displayName,photoLink)'),
    {method: 'get', headers: headers, muteHttpExceptions: true},
  );
  if (aboutRes.getResponseCode() < 200 || aboutRes.getResponseCode() >= 300) {
    return {
      ok: false,
      error: 'Could not read owner Drive quota (HTTP ' + aboutRes.getResponseCode() + ').',
    };
  }
  var aboutData = JSON.parse(aboutRes.getContentText() || '{}');
  var quota = aboutData.storageQuota || {};
  var user = aboutData.user || {};

  var usageBytes = Number(quota.usage || 0);
  var limitBytes = Number(quota.limit || 15 * bytesPerGb);
  var driveBytes = Number(quota.usageInDrive || 0);
  var trashBytes = Number(quota.usageInDriveTrash || 0);
  var photosMailBytes = Math.max(0, usageBytes - driveBytes);
  var exactGmailBytes = measureExactGmailBytes_(headers);
  var ownerResolvedEmail = normalizeEmail(user.emailAddress || OWNER_EMAIL);
  var inactivityMail = scanInactivityWarningEmails_(headers, ownerResolvedEmail);
  var gmailRecentActivity = collectRecentGmailActivity_(headers);

  var sheetsBytes = 0;
  var docsBytes = 0;
  var slidesBytes = 0;
  var mediaBytes = 0;
  var otherTotalBytes = 0;
  var otherBuckets = {};
  var recentDriveCandidates = [];

  function addBucket_(label, bytes) {
    if (!bytes || bytes <= 0) return;
    if (!otherBuckets[label]) {
      otherBuckets[label] = {bytes: 0, count: 0};
    }
    otherBuckets[label].bytes += bytes;
    otherBuckets[label].count += 1;
  }

  try {
    var pageToken = '';
    for (var page = 0; page < 5; page++) {
      var listUrl =
        'https://www.googleapis.com/drive/v3/files?q=' +
        encodeURIComponent('trashed = false') +
        '&fields=' +
        encodeURIComponent('nextPageToken,files(id,name,mimeType,quotaBytesUsed,size,modifiedTime)') +
        '&pageSize=1000' +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      var filesRes = UrlFetchApp.fetch(listUrl, {
        method: 'get',
        headers: headers,
        muteHttpExceptions: true,
      });
      if (filesRes.getResponseCode() < 200 || filesRes.getResponseCode() >= 300) break;
      var filesData = JSON.parse(filesRes.getContentText() || '{}');
      var files = Array.isArray(filesData.files) ? filesData.files : [];
      for (var i = 0; i < files.length; i++) {
        var f = files[i] || {};
        var mimeRaw = String(f.mimeType || '').toLowerCase();
        var fileNameRaw = String(f.name || '').trim();
        if (fileNameRaw && f.modifiedTime && mimeRaw !== 'application/vnd.google-apps.folder') {
          var modMs = Date.parse(f.modifiedTime);
          if (isFinite(modMs)) {
            recentDriveCandidates.push({
              id: String(f.id || fileNameRaw),
              name: fileNameRaw,
              mime: mimeRaw,
              modifiedTime: String(f.modifiedTime),
              ms: modMs,
            });
          }
        }
        var qBytes = Number(f.quotaBytesUsed);
        var sBytes = Number(f.size);
        var b = isFinite(qBytes) && qBytes > 0 ? qBytes : isFinite(sBytes) && sBytes > 0 ? sBytes : 0;
        if (b <= 0) continue;
        var mime = mimeRaw;
        var fName = fileNameRaw;
        var lowerName = fName.toLowerCase();
        if (
          mime.indexOf('spreadsheet') !== -1 ||
          mime === 'application/vnd.ms-excel' ||
          mime === 'text/csv' ||
          /\.(xlsx|xls|csv)$/i.test(lowerName)
        ) {
          sheetsBytes += b;
        } else if (
          mime === 'application/vnd.google-apps.document' ||
          mime.indexOf('wordprocessingml') !== -1 ||
          mime === 'application/msword' ||
          /\.(docx|doc)$/i.test(lowerName)
        ) {
          docsBytes += b;
        } else if (
          mime === 'application/vnd.google-apps.presentation' ||
          mime.indexOf('presentationml') !== -1 ||
          mime === 'application/vnd.ms-powerpoint' ||
          /\.(pptx|ppt)$/i.test(lowerName)
        ) {
          slidesBytes += b;
        } else if (mime.indexOf('image/') === 0 || mime.indexOf('video/') === 0) {
          mediaBytes += b;
          otherTotalBytes += b;
          addBucket_(mime.indexOf('video/') === 0 ? 'Drive Videos' : 'Drive Photos', b);
        } else {
          otherTotalBytes += b;
          if (mime === 'application/pdf' || /\.pdf$/i.test(lowerName)) {
            addBucket_('PDFs', b);
          } else if (
            mime === 'application/vnd.google-apps.form' ||
            mime === 'application/vnd.google-apps.drawing' ||
            mime === 'application/vnd.google-apps.site' ||
            mime === 'application/vnd.google-apps.script' ||
            mime === 'application/vnd.google-apps.jam'
          ) {
            addBucket_('Forms & Drawings', b);
          } else if (
            mime.indexOf('zip') !== -1 ||
            mime.indexOf('compressed') !== -1 ||
            mime.indexOf('archive') !== -1 ||
            mime.indexOf('tar') !== -1 ||
            /\.(zip|rar|7z|tar|gz)$/i.test(lowerName)
          ) {
            addBucket_('Archives (ZIP)', b);
          } else if (mime.indexOf('audio/') === 0) {
            addBucket_('Audio', b);
          } else if (/\.apk$/i.test(lowerName)) {
            addBucket_('Android APKs', b);
          } else if (b >= 5 * 1024 * 1024 && fName) {
            addBucket_(fName.length > 26 ? fName.slice(0, 25) + '…' : fName, b);
          } else {
            addBucket_('Other Files', b);
          }
        }
      }
      pageToken = filesData.nextPageToken ? String(filesData.nextPageToken) : '';
      if (!pageToken) break;
    }
  } catch (ignoreFilesErr) {}

  if (trashBytes > 0) {
    addBucket_('Drive Trash', trashBytes);
  }

  var otherItems = Object.keys(otherBuckets)
    .map(function (k) {
      return {
        name: k,
        gb: otherBuckets[k].bytes / bytesPerGb,
        count: otherBuckets[k].count,
      };
    })
    .filter(function (x) { return x.gb > 0; })
    .sort(function (a, b) { return b.gb - a.gb; })
    .slice(0, 8);

  recentDriveCandidates.sort(function (a, b) { return b.ms - a.ms; });
  var recentActivity = recentDriveCandidates
    .slice(0, 4)
    .map(function (d) {
      var det =
        d.mime.indexOf('spreadsheet') !== -1
          ? 'Google Sheets · Updated'
          : d.mime === 'application/vnd.google-apps.document'
            ? 'Google Docs · Updated'
            : d.mime === 'application/vnd.google-apps.presentation'
              ? 'Google Slides · Updated'
              : 'Drive · Edited/Added';
      return {
        id: d.id,
        source: 'drive',
        title: d.name,
        detail: det,
        timestampIso: d.modifiedTime,
      };
    })
    .concat(gmailRecentActivity);
  recentActivity.sort(function (a, b) {
    return (Date.parse(b.timestampIso) || 0) - (Date.parse(a.timestampIso) || 0);
  });
  recentActivity = recentActivity.slice(0, 8);

  var now = new Date();
  var nowIso = now.toISOString();
  var todayDate = nowIso.slice(0, 10);
  var ownerEmail = normalizeEmail(user.emailAddress || OWNER_EMAIL);

  var liveQuota = {
    email: ownerEmail,
    displayName: String(user.displayName || ''),
    photoUrl: String(user.photoLink || ''),
    usedGb: Math.max(0, usageBytes / bytesPerGb),
    limitGb: limitBytes > 0 ? limitBytes / bytesPerGb : 15,
    driveGb: Math.max(0, driveBytes / bytesPerGb),
    trashGb: Math.max(0, trashBytes / bytesPerGb),
    photosMailGb: Math.max(0, photosMailBytes / bytesPerGb),
    gmailGb: exactGmailBytes !== null ? Math.max(0, exactGmailBytes / bytesPerGb) : null,
    photosGb:
      exactGmailBytes !== null
        ? Math.max(0, photosMailBytes - exactGmailBytes) / bytesPerGb
        : null,
    sheetsGb: Math.max(0, sheetsBytes / bytesPerGb),
    docsGb: Math.max(0, docsBytes / bytesPerGb),
    slidesGb: Math.max(0, slidesBytes / bytesPerGb),
    mediaGb: Math.max(0, mediaBytes / bytesPerGb),
    otherGb: Math.max(0, otherTotalBytes / bytesPerGb),
    otherItems: otherItems,
    inactivityWarnings: inactivityMail.warnings,
    inactivityMailCheckedIso: inactivityMail.checkedIso,
    inactivityMailAuthorized: inactivityMail.mailAuthorized,
    inactivityMailError: inactivityMail.error || '',
    recentActivity: recentActivity,
    recentActivityCheckedIso: nowIso,
    checkedAt: todayDate,
    checkedIso: nowIso,
  };

  return {
    ok: true,
    quota: liveQuota,
  };
}

function handleSaveGoogleAccounts(rawAccounts) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getOrCreateSyncSpreadsheet();
    var sheet = ensureSheetTab(ss, 'GoogleAccounts');
    var nowIso = new Date().toISOString();
    var list = Array.isArray(rawAccounts) ? rawAccounts : [];
    var rows = list
      .filter(function (a) { return a && normalizeEmail(a.email); })
      .map(function (a) {
        var tags = Array.isArray(a.tags) ? a.tags : [];
        var otherItems = Array.isArray(a.storageOtherItems) ? a.storageOtherItems : [];
        var customFields = Array.isArray(a.customFields) ? a.customFields : [];
        return {
          id: String(a.id || ''),
          email: normalizeEmail(a.email),
          displayName: String(a.displayName || ''),
          photoUrl: String(a.photoUrl || ''),
          label: String(a.label || ''),
          purpose: String(a.purpose || ''),
          backupMethod: String(a.backupMethod || ''),
          customFieldsJson: customFields.length > 0 ? JSON.stringify(customFields) : '',
          tagsJson: tags.length > 0 ? JSON.stringify(tags) : '',
          lastActiveDateIso: String(a.lastActiveDateIso || ''),
          storageUsedGb: a.storageUsedGb !== null && typeof a.storageUsedGb === 'number' && isFinite(a.storageUsedGb) ? a.storageUsedGb : '',
          storageLimitGb: typeof a.storageLimitGb === 'number' && isFinite(a.storageLimitGb) && a.storageLimitGb > 0 ? a.storageLimitGb : 15,
          storageDriveGb: a.storageDriveGb !== null && typeof a.storageDriveGb === 'number' && isFinite(a.storageDriveGb) ? a.storageDriveGb : '',
          storageTrashGb: a.storageTrashGb !== null && typeof a.storageTrashGb === 'number' && isFinite(a.storageTrashGb) ? a.storageTrashGb : '',
          storagePhotosMailGb: a.storagePhotosMailGb !== null && typeof a.storagePhotosMailGb === 'number' && isFinite(a.storagePhotosMailGb) ? a.storagePhotosMailGb : '',
          storageGmailGb: a.storageGmailGb !== null && typeof a.storageGmailGb === 'number' && isFinite(a.storageGmailGb) ? a.storageGmailGb : '',
          storagePhotosGb: a.storagePhotosGb !== null && typeof a.storagePhotosGb === 'number' && isFinite(a.storagePhotosGb) ? a.storagePhotosGb : '',
          storageSheetsGb: a.storageSheetsGb !== null && typeof a.storageSheetsGb === 'number' && isFinite(a.storageSheetsGb) ? a.storageSheetsGb : '',
          storageDocsGb: a.storageDocsGb !== null && typeof a.storageDocsGb === 'number' && isFinite(a.storageDocsGb) ? a.storageDocsGb : '',
          storageSlidesGb: a.storageSlidesGb !== null && typeof a.storageSlidesGb === 'number' && isFinite(a.storageSlidesGb) ? a.storageSlidesGb : '',
          storageMediaGb: a.storageMediaGb !== null && typeof a.storageMediaGb === 'number' && isFinite(a.storageMediaGb) ? a.storageMediaGb : '',
          storageOtherGb: a.storageOtherGb !== null && typeof a.storageOtherGb === 'number' && isFinite(a.storageOtherGb) ? a.storageOtherGb : '',
          storageOtherItemsJson: otherItems.length > 0 ? JSON.stringify(otherItems) : '',
          storageCheckedAt: String(a.storageCheckedAt || ''),
          storageCheckedIso: String(a.storageCheckedIso || ''),
          liveFeedUrl: String(a.liveFeedUrl || ''),
          notes: String(a.notes || ''),
          inactivationEmailTracked: a.inactivationEmailTracked === false ? false : true,
          inactivationAlertDetected: Boolean(a.inactivationAlertDetected),
          inactivationAlertSubject: String(a.inactivationAlertSubject || ''),
          inactivationAlertDateIso: String(a.inactivationAlertDateIso || ''),
          inactivationAlertSnippet: String(a.inactivationAlertSnippet || ''),
          inactivationAlertCheckedIso: String(a.inactivationAlertCheckedIso || ''),
          inactivationAlertDismissedAt: String(a.inactivationAlertDismissedAt || ''),
          recentActivityJson:
            Array.isArray(a.recentActivity) && a.recentActivity.length > 0
              ? JSON.stringify(a.recentActivity)
              : '',
          recentActivityCheckedIso: String(a.recentActivityCheckedIso || ''),
          updatedAt: String(a.updatedAt || nowIso),
        };
      });

    writeObjects(sheet, SHEET_SCHEMAS.GoogleAccounts, rows);
    return {
      ok: true,
      sheetId: ss.getId(),
      sheetUrl: ss.getUrl(),
      accounts: readGoogleAccountsFromSheet(ss),
      savedAt: nowIso,
    };
  } finally {
    lock.releaseLock();
  }
}

function parseJsonObjectSafe_(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch (e) {
    return null;
  }
}

function handleGetUserWorkspace(email) {
  var target = normalizeEmail(email);
  var ss = getOrCreateSyncSpreadsheet();
  var sheet = ensureSheetTab(ss, 'UserWorkspaces');
  var rows = readObjects(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (normalizeEmail(rows[i].email) === target) {
      return {
        ok: true,
        email: target,
        sheetUrl: ss.getUrl(),
        workspace: {
          email: target,
          profile: parseJsonObjectSafe_(rows[i].profileJson),
          googleAccounts: parseJsonObjectSafe_(rows[i].googleAccountsJson),
          settings: parseJsonObjectSafe_(rows[i].settingsJson),
          session: parseJsonObjectSafe_(rows[i].sessionJson),
          state: parseJsonObjectSafe_(rows[i].stateJson),
          updatedAt: String(rows[i].updatedAt || ''),
        },
      };
    }
  }
  return {
    ok: true,
    email: target,
    sheetUrl: ss.getUrl(),
    workspace: null,
  };
}

function handleSaveUserWorkspace(email, body) {
  var target = normalizeEmail(email);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getOrCreateSyncSpreadsheet();
    var sheet = ensureSheetTab(ss, 'UserWorkspaces');
    var rows = readObjects(sheet);
    var nowIso = new Date().toISOString();

    var existingRow = null;
    var nextRows = [];
    for (var i = 0; i < rows.length; i++) {
      if (normalizeEmail(rows[i].email) === target) {
        existingRow = rows[i];
      } else {
        nextRows.push(rows[i]);
      }
    }

    var mergedRow = {
      email: target,
      profileJson:
        body.profile !== undefined
          ? JSON.stringify(body.profile)
          : String((existingRow && existingRow.profileJson) || ''),
      googleAccountsJson:
        body.googleAccounts !== undefined
          ? JSON.stringify(body.googleAccounts)
          : String((existingRow && existingRow.googleAccountsJson) || ''),
      settingsJson:
        body.settings !== undefined
          ? JSON.stringify(body.settings)
          : String((existingRow && existingRow.settingsJson) || ''),
      sessionJson:
        body.session !== undefined
          ? JSON.stringify(body.session)
          : String((existingRow && existingRow.sessionJson) || ''),
      stateJson:
        body.state !== undefined
          ? JSON.stringify(body.state)
          : String((existingRow && existingRow.stateJson) || ''),
      updatedAt: nowIso,
    };

    nextRows.push(mergedRow);
    writeObjects(sheet, SHEET_SCHEMAS.UserWorkspaces, nextRows);

    return {
      ok: true,
      email: target,
      sheetUrl: ss.getUrl(),
      savedAt: nowIso,
    };
  } finally {
    lock.releaseLock();
  }
}

function handleAddAllowedUser(rawEmail, rawName, rawRole) {
  var target = normalizeEmail(rawEmail);
  if (!target || target.indexOf('@') === -1) {
    return {ok: false, error: 'Enter a valid Google email address.'};
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getOrCreateSyncSpreadsheet();
    var sheet = ensureSheetTab(ss, 'AllowedUsers');
    var rows = readObjects(sheet);
    var updated = false;
    var list = rows.map(function (r) {
      var em = normalizeEmail(r.email);
      if (em === target) {
        updated = true;
        return {
          email: em,
          name: String(rawName || r.name || ''),
          role: isOwnerEmail(em) ? 'admin' : String(rawRole || r.role || 'member'),
          addedAt: String(r.addedAt || new Date().toISOString()),
        };
      }
      return {
        email: em,
        name: String(r.name || ''),
        role: isOwnerEmail(em) ? 'admin' : String(r.role || 'member'),
        addedAt: String(r.addedAt || ''),
      };
    });

    if (!updated) {
      list.push({
        email: target,
        name: String(rawName || target.split('@')[0]),
        role: isOwnerEmail(target) ? 'admin' : String(rawRole || 'member'),
        addedAt: new Date().toISOString(),
      });
    }

    writeObjects(sheet, SHEET_SCHEMAS.AllowedUsers, list);
    return {ok: true, allowedUsers: list};
  } finally {
    lock.releaseLock();
  }
}

function handleRemoveAllowedUser(rawEmail) {
  var target = normalizeEmail(rawEmail);
  if (!target) {
    return {ok: false, error: 'Missing email address.'};
  }
  if (isOwnerEmail(target)) {
    return {ok: false, error: 'The owner account cannot be removed.'};
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getOrCreateSyncSpreadsheet();
    var sheet = ensureSheetTab(ss, 'AllowedUsers');
    var rows = readObjects(sheet).filter(function (r) {
      return normalizeEmail(r.email) !== target;
    }).map(function (r) {
      return {
        email: normalizeEmail(r.email),
        name: String(r.name || ''),
        role: String(r.role || 'member'),
        addedAt: String(r.addedAt || ''),
      };
    });
    writeObjects(sheet, SHEET_SCHEMAS.AllowedUsers, rows);
    return {ok: true, allowedUsers: rows};
  } finally {
    lock.releaseLock();
  }
}

var SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function getOrCreateChildFolder(parent, name, aliases) {
  var candidates = [];
  if (aliases && aliases.length) {
    for (var a = 0; a < aliases.length; a++) {
      candidates.push(String(aliases[a] || '').trim().toLowerCase());
    }
  }
  var safeName = String(name || '').trim();
  candidates.push(safeName.toLowerCase());

  var iter = parent.getFolders();
  while (iter.hasNext()) {
    var existing = iter.next();
    var existingLower = String(existing.getName() || '').trim().toLowerCase();
    for (var c = 0; c < candidates.length; c++) {
      if (existingLower === candidates[c]) {
        return existing;
      }
    }
  }
  return parent.createFolder(safeName);
}

function findZayaanRootFolder(preferredFolderId) {
  if (preferredFolderId && isFolderInsideRoot(preferredFolderId)) {
    try {
      var candidate = DriveApp.getFolderById(preferredFolderId);
      var cName = String(candidate.getName() || '').toLowerCase();
      if (cName.indexOf('zayaan') !== -1 || cName.indexOf('habib') !== -1) {
        return candidate;
      }
    } catch (e) {}
  }

  var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  var rootName = String(root.getName() || '').toLowerCase();
  if (rootName.indexOf('zayaan') !== -1) {
    return root;
  }

  var bestFolder = null;
  var bestScore = -1;
  var topIter = root.getFolders();
  while (topIter.hasNext()) {
    var f1 = topIter.next();
    var n1 = String(f1.getName() || '').toLowerCase();
    var s1 = n1.indexOf('habib') !== -1 && n1.indexOf('zayaan') !== -1 ? 100 : n1.indexOf('zayaan') !== -1 ? 80 : 0;
    if (s1 > bestScore) {
      bestScore = s1;
      bestFolder = f1;
    }
    var subIter = f1.getFolders();
    while (subIter.hasNext()) {
      var f2 = subIter.next();
      var n2 = String(f2.getName() || '').toLowerCase();
      var s2 = n2.indexOf('habib') !== -1 && n2.indexOf('zayaan') !== -1 ? 100 : n2.indexOf('zayaan') !== -1 ? 80 : 0;
      if (s2 > bestScore) {
        bestScore = s2;
        bestFolder = f2;
      }
    }
  }

  return bestFolder || root;
}

function resolveZayaanFolders(preferredFolderId) {
  var zayaanFolder = findZayaanRootFolder(preferredFolderId);
  var baseName = String(zayaanFolder.getName() || '').trim().toLowerCase();
  var pictureFolder;
  var parentForTemp = zayaanFolder;

  if (baseName === 'picture' || baseName === 'pictures') {
    pictureFolder = zayaanFolder;
    var pIter = zayaanFolder.getParents();
    if (pIter.hasNext()) {
      parentForTemp = pIter.next();
    }
  } else {
    pictureFolder = getOrCreateChildFolder(zayaanFolder, 'Picture', ['picture', 'pictures']);
  }

  var tempFolder = getOrCreateChildFolder(parentForTemp, 'Temp', ['temp', '_temp']);
  return {
    zayaanFolder: parentForTemp,
    pictureFolder: pictureFolder,
    tempFolder: tempFolder,
  };
}

function gasU8(bytes, idx) {
  return bytes[idx] & 0xff;
}

function gasU16(bytes, idx, littleEndian) {
  return littleEndian
    ? gasU8(bytes, idx) | (gasU8(bytes, idx + 1) << 8)
    : (gasU8(bytes, idx) << 8) | gasU8(bytes, idx + 1);
}

function gasU32(bytes, idx, littleEndian) {
  if (littleEndian) {
    return (
      (gasU8(bytes, idx) |
        (gasU8(bytes, idx + 1) << 8) |
        (gasU8(bytes, idx + 2) << 16) |
        (gasU8(bytes, idx + 3) << 24)) >>>
      0
    );
  }
  return (
    ((gasU8(bytes, idx) << 24) |
      (gasU8(bytes, idx + 1) << 16) |
      (gasU8(bytes, idx + 2) << 8) |
      gasU8(bytes, idx + 3)) >>>
    0
  );
}

function gasReadAscii(bytes, offset, length) {
  var max = Math.min(bytes.length, offset + length);
  var out = '';
  for (var i = offset; i < max; i++) {
    var code = gasU8(bytes, i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function gasReadScanText(bytes, offset, length) {
  var max = Math.min(bytes.length, offset + length);
  var out = '';
  for (var i = offset; i < max; i++) {
    var code = gasU8(bytes, i);
    out += code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
  }
  return out;
}

function buildDateResult(y, moZero, d, hh, mm, ss, sourceLabel) {
  if (y < 1995 || y > 2099 || moZero < 0 || moZero > 11 || d < 1 || d > 31) {
    return null;
  }
  var hour = typeof hh === 'number' && hh >= 0 && hh <= 23 ? hh : 12;
  var min = typeof mm === 'number' && mm >= 0 && mm <= 59 ? mm : 0;
  var sec = typeof ss === 'number' && ss >= 0 && ss <= 59 ? ss : 0;
  var dateIso = String(y) + '-' + pad2(moZero + 1) + '-' + pad2(d);
  var timeIso = dateIso + 'T' + pad2(hour) + ':' + pad2(min) + ':' + pad2(sec);
  return {
    year: y,
    monthIdx: moZero,
    day: d,
    dateIso: dateIso,
    timeIso: timeIso,
    sourceLabel: sourceLabel,
  };
}

function parseExifDateText(raw, sourceLabel) {
  var cleaned = String(raw || '').trim();
  if (!cleaned) return null;

  var tzIso = cleaned.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/i,
  );
  if (tzIso) {
    var msPart = tzIso[7] ? '.' + tzIso[7].slice(0, 3) : '';
    var tzRaw = tzIso[8].toUpperCase();
    var tzNorm = tzRaw === 'Z' || tzRaw.indexOf(':') !== -1 ? tzRaw : tzRaw.slice(0, 3) + ':' + tzRaw.slice(3);
    var normIso = tzIso[1] + '-' + tzIso[2] + '-' + tzIso[3] + 'T' + tzIso[4] + ':' + tzIso[5] + ':' + (tzIso[6] || '00') + msPart + tzNorm;
    var parsedTz = new Date(normIso);
    if (!isNaN(parsedTz.getTime())) {
      var resTz = buildDateResult(
        parsedTz.getFullYear(),
        parsedTz.getMonth(),
        parsedTz.getDate(),
        parsedTz.getHours(),
        parsedTz.getMinutes(),
        parsedTz.getSeconds(),
        sourceLabel,
      );
      if (resTz) return resTz;
    }
  }

  var m = cleaned.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:[\sT](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return buildDateResult(
    parseInt(m[1], 10),
    parseInt(m[2], 10) - 1,
    parseInt(m[3], 10),
    m[4] ? parseInt(m[4], 10) : 12,
    m[5] ? parseInt(m[5], 10) : 0,
    m[6] ? parseInt(m[6], 10) : 0,
    sourceLabel,
  );
}

function extractXmpOrC2paDateFromTextGas(text, sourceLabel) {
  if (!text) return null;
  var patterns = [
    /(?:exif:DateTimeOriginal|xmp:CreateDate|xap:CreateDate|photoshop:DateCreated|tiff:DateTime|DateTimeOriginal|CreateDate|DateCreated|Creation Time|date:create)\s*(?:=|"|>|:|\s)\s*["']?(\d{4}[:-]\d{2}[:-]\d{2}(?:[\sT]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?)/i,
    /when[^0-9]{1,12}(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/i,
  ];
  for (var i = 0; i < patterns.length; i++) {
    var m = text.match(patterns[i]);
    if (m && m[1]) {
      var parsed = parseExifDateText(m[1], sourceLabel || 'Image metadata date');
      if (parsed) return parsed;
    }
  }
  return null;
}

function gasReadIfdTags(bytes, tiffStart, ifdOffset, littleEndian) {
  var absOffset = tiffStart + ifdOffset;
  if (absOffset < 0 || absOffset + 2 > bytes.length) return {};

  var entryCount = gasU16(bytes, absOffset, littleEndian);
  var result = {};

  for (var i = 0; i < entryCount; i++) {
    var entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > bytes.length) break;

    var tag = gasU16(bytes, entryOffset, littleEndian);
    var type = gasU16(bytes, entryOffset + 2, littleEndian);
    var count = gasU32(bytes, entryOffset + 4, littleEndian);

    if (tag === 0x8769 && (type === 4 || type === 9)) {
      result.exifIfdPointer = gasU32(bytes, entryOffset + 8, littleEndian);
      continue;
    }

    if (
      (tag === 0x9003 || tag === 0x9004 || tag === 0x0132) &&
      type === 2 &&
      count > 0 &&
      count <= 64
    ) {
      var valueOffset =
        count <= 4 ? entryOffset + 8 : tiffStart + gasU32(bytes, entryOffset + 8, littleEndian);
      if (valueOffset >= 0 && valueOffset < bytes.length) {
        var text = gasReadAscii(bytes, valueOffset, count);
        if (tag === 0x9003) result.dateTimeOriginal = text;
        else if (tag === 0x9004) result.dateTimeDigitized = text;
        else if (tag === 0x0132) result.dateTime = text;
      }
    }
  }
  return result;
}

function gasParseTiffExif(bytes, tiffStart) {
  if (tiffStart + 8 > bytes.length) return null;
  var endianMark = gasU16(bytes, tiffStart, false);
  var littleEndian;
  if (endianMark === 0x4949) littleEndian = true;
  else if (endianMark === 0x4d4d) littleEndian = false;
  else return null;

  if (gasU16(bytes, tiffStart + 2, littleEndian) !== 0x002a) return null;
  var firstIfdOffset = gasU32(bytes, tiffStart + 4, littleEndian);
  var ifd0 = gasReadIfdTags(bytes, tiffStart, firstIfdOffset, littleEndian);
  var exifSub = {};
  if (typeof ifd0.exifIfdPointer === 'number' && ifd0.exifIfdPointer > 0) {
    exifSub = gasReadIfdTags(bytes, tiffStart, ifd0.exifIfdPointer, littleEndian);
  }

  var candidates = [
    exifSub.dateTimeOriginal,
    exifSub.dateTimeDigitized,
    ifd0.dateTimeOriginal,
    ifd0.dateTime,
  ];
  for (var i = 0; i < candidates.length; i++) {
    if (!candidates[i]) continue;
    var parsed = parseExifDateText(candidates[i], 'EXIF date');
    if (parsed) return parsed;
  }
  return null;
}

function extractExifDateFromGasBytes(bytes) {
  if (!bytes || bytes.length < 12) return null;
  var limit = Math.min(bytes.length, 524288);

  // JPEG APP1 Exif / XMP
  if (gasU16(bytes, 0, false) === 0xffd8) {
    var offset = 2;
    var fallbackXmpJpg = null;
    while (offset + 4 <= limit) {
      var marker = gasU16(bytes, offset, false);
      offset += 2;
      if (marker === 0xffda || marker === 0xffd9) break;
      if ((marker & 0xff00) !== 0xff00) break;
      var segLen = gasU16(bytes, offset, false);
      if (segLen < 2) break;
      if (marker === 0xffe1 && offset + 8 <= limit) {
        if (gasReadAscii(bytes, offset + 2, 4) === 'Exif') {
          var parsedJpg = gasParseTiffExif(bytes, offset + 8);
          if (parsedJpg) return parsedJpg;
        } else if (
          !fallbackXmpJpg &&
          gasReadAscii(bytes, offset + 2, 29).indexOf('http://ns.adobe.com/xap/1.0/') === 0
        ) {
          var xmpJpg = gasReadScanText(bytes, offset + 2, Math.max(0, segLen - 2));
          fallbackXmpJpg = extractXmpOrC2paDateFromTextGas(xmpJpg, 'XMP date');
        }
      }
      offset += segLen;
    }
    return fallbackXmpJpg;
  }

  // PNG eXIf / caBX (C2PA) / iTXt / tEXt chunks
  if (gasU32(bytes, 0, false) === 0x89504e47) {
    var pngOffset = 8;
    var fallbackPngMeta = null;
    while (pngOffset + 12 <= limit) {
      var chunkLen = gasU32(bytes, pngOffset, false);
      var chunkType = gasReadAscii(bytes, pngOffset + 4, 4);
      if (chunkType === 'eXIf') {
        var parsedPng = gasParseTiffExif(bytes, pngOffset + 8);
        if (parsedPng) return parsedPng;
      } else if (
        !fallbackPngMeta &&
        (chunkType === 'caBX' || chunkType === 'iTXt' || chunkType === 'tEXt')
      ) {
        var pngText = gasReadScanText(bytes, pngOffset + 8, Math.min(chunkLen, 65536));
        fallbackPngMeta = extractXmpOrC2paDateFromTextGas(
          pngText,
          chunkType === 'caBX' ? 'C2PA image date' : 'PNG metadata date',
        );
      }
      if (chunkType === 'IEND') break;
      pngOffset += 12 + chunkLen;
    }
    return fallbackPngMeta;
  }

  // WebP EXIF / XMP chunk
  if (gasReadAscii(bytes, 0, 4) === 'RIFF' && gasReadAscii(bytes, 8, 4) === 'WEBP') {
    var webpOffset = 12;
    var fallbackWebpXmp = null;
    while (webpOffset + 8 <= limit) {
      var chunkId = gasReadAscii(bytes, webpOffset, 4);
      var webpLen = gasU32(bytes, webpOffset + 4, true);
      if (chunkId === 'EXIF') {
        var tiffStart =
          gasReadAscii(bytes, webpOffset + 8, 4) === 'Exif' ? webpOffset + 14 : webpOffset + 8;
        var parsedWebp = gasParseTiffExif(bytes, tiffStart);
        if (parsedWebp) return parsedWebp;
      } else if (!fallbackWebpXmp && chunkId === 'XMP ') {
        var webpText = gasReadScanText(bytes, webpOffset + 8, Math.min(webpLen, 65536));
        fallbackWebpXmp = extractXmpOrC2paDateFromTextGas(webpText, 'XMP date');
      }
      webpOffset += 8 + webpLen + (webpLen % 2);
    }
    return fallbackWebpXmp;
  }
  return null;
}

function fetchDriveImageMetaDate(fileId) {
  try {
    var url =
      'https://www.googleapis.com/drive/v3/files/' +
      encodeURIComponent(fileId) +
      '?fields=imageMediaMetadata(time)&supportsAllDrives=true';
    var res = UrlFetchApp.fetch(url, {
      headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) return null;
    var data = JSON.parse(res.getContentText() || '{}');
    var rawTime = data && data.imageMediaMetadata && data.imageMediaMetadata.time;
    if (!rawTime) return null;
    return parseExifDateText(rawTime, 'Drive image metadata');
  } catch (e) {
    return null;
  }
}

var GAS_MONTH_MAP = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function parseDateFromFileNameGas(fileName) {
  var text = String(fileName || '').trim();
  if (!text) return null;

  // YYYYMMDD / YYYY-MM-DD / IMG_YYYYMMDD_HHMMSS
  var ymd = text.match(
    /(?:^|[^\d])(20\d{2}|199\d)[-_.\/]?(0[1-9]|1[0-2])[-_.\/]?(0[1-9]|[12]\d|3[01])(?:[T _\-]?([01]\d|2[0-3])[:.\-]?([0-5]\d)[:.\-]?([0-5]\d))?(?!\d)/,
  );
  if (ymd) {
    var parsedYmd = buildDateResult(
      parseInt(ymd[1], 10),
      parseInt(ymd[2], 10) - 1,
      parseInt(ymd[3], 10),
      ymd[4] ? parseInt(ymd[4], 10) : 12,
      ymd[5] ? parseInt(ymd[5], 10) : 0,
      ymd[6] ? parseInt(ymd[6], 10) : 0,
      'Filename date',
    );
    if (parsedYmd) return parsedYmd;
  }

  // DD-MMM-YY / DD MMM YYYY
  var dmyNamed = text.match(
    /(?:^|[^\w])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[\s\-_,]*([a-zA-Z]{3,9})[\s\-_,]+(20\d{2}|\d{2})(?!\d)/i,
  );
  if (dmyNamed) {
    var mIdx = GAS_MONTH_MAP[dmyNamed[2].toLowerCase()];
    if (typeof mIdx === 'number') {
      var rawYr = parseInt(dmyNamed[3], 10);
      var fullYr = rawYr < 100 ? 2000 + rawYr : rawYr;
      var parsedNamed = buildDateResult(
        fullYr,
        mIdx,
        parseInt(dmyNamed[1], 10),
        12,
        0,
        0,
        'Filename date',
      );
      if (parsedNamed) return parsedNamed;
    }
  }

  // DD-MM-YYYY or DD-MM-YY
  var dmy = text.match(
    /(?:^|[^\d])(0?[1-9]|[12]\d|3[01])[-_.\/](0?[1-9]|1[0-2])[-_.\/](20\d{2}|\d{2})(?!\d)/,
  );
  if (dmy) {
    var rawYr2 = parseInt(dmy[3], 10);
    var fullYr2 = rawYr2 < 100 ? 2000 + rawYr2 : rawYr2;
    var parsedDmy = buildDateResult(
      fullYr2,
      parseInt(dmy[2], 10) - 1,
      parseInt(dmy[1], 10),
      12,
      0,
      0,
      'Filename date',
    );
    if (parsedDmy) return parsedDmy;
  }

  // 13-digit Unix millisecond timestamp (e.g. FB_IMG_1731400000000.jpg or 1731400000000.jpg)
  var epochMs = text.match(/(?:^|[^\d])(1[4-9]\d{11}|2[0-4]\d{11})(?!\d)/);
  if (epochMs) {
    var dMs = new Date(parseInt(epochMs[1], 10));
    if (!isNaN(dMs.getTime())) {
      var parsedMs = buildDateResult(
        dMs.getFullYear(),
        dMs.getMonth(),
        dMs.getDate(),
        dMs.getHours(),
        dMs.getMinutes(),
        dMs.getSeconds(),
        'Filename timestamp',
      );
      if (parsedMs) return parsedMs;
    }
  }

  // 10-digit Unix second timestamp (e.g. 1731400000.jpg)
  var epochSec = text.match(/(?:^|[^\d])(1[4-9]\d{8})(?!\d)/);
  if (epochSec) {
    var dSec = new Date(parseInt(epochSec[1], 10) * 1000);
    if (!isNaN(dSec.getTime())) {
      var parsedSec = buildDateResult(
        dSec.getFullYear(),
        dSec.getMonth(),
        dSec.getDate(),
        dSec.getHours(),
        dSec.getMinutes(),
        dSec.getSeconds(),
        'Filename timestamp',
      );
      if (parsedSec) return parsedSec;
    }
  }

  return null;
}

function parseIsoFallbackDate(rawTimeIso, rawDateIso, sourceLabel) {
  var m = String(rawTimeIso || rawDateIso || '')
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    var parsed = buildDateResult(
      parseInt(m[1], 10),
      parseInt(m[2], 10) - 1,
      parseInt(m[3], 10),
      m[4] ? parseInt(m[4], 10) : 12,
      m[5] ? parseInt(m[5], 10) : 0,
      m[6] ? parseInt(m[6], 10) : 0,
      sourceLabel,
    );
    if (parsed) return parsed;
  }
  return null;
}

function resolvePhotoDateFromTempFile(createdFile, bytes, body) {
  // If user explicitly picked a custom date override, honor it.
  if (body && body.userOverrideDate) {
    var custom = parseIsoFallbackDate(body.capturedTimeIso, body.photoDateIso, 'Custom date');
    if (custom) return custom;
  }

  // 1. Google Drive server-side imageMediaMetadata from the uploaded file in Temp
  var driveMeta = fetchDriveImageMetaDate(createdFile.getId());
  if (driveMeta) return driveMeta;

  // 2. EXIF metadata directly from the uploaded image bytes in Temp
  var exifBytes = extractExifDateFromGasBytes(bytes);
  if (exifBytes) return exifBytes;

  // 3. Date encoded in filename
  var fromName = parseDateFromFileNameGas(createdFile.getName());
  if (fromName) return fromName;

  // 4. Client fallback (file timestamp)
  var clientFallback = parseIsoFallbackDate(
    body && body.capturedTimeIso,
    body && body.photoDateIso,
    'File date',
  );
  if (clientFallback) return clientFallback;

  // 5. Fallback to today only if no image date/time exists anywhere
  var now = new Date();
  return buildDateResult(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    'Upload date fallback',
  );
}

function movePhotoFromTempToPicture(createdFile, pictureFolder, resolvedDate) {
  var yyyy = String(resolvedDate.year);
  var yy = yyyy.slice(-2);
  var mmm = SHORT_MONTH_NAMES[resolvedDate.monthIdx] || 'Jan';
  var mmmYy = mmm + '-' + yy;
  var ddMmmYy = pad2(resolvedDate.day) + '-' + mmm + '-' + yy;

  var yearFolder = getOrCreateChildFolder(pictureFolder, yyyy);
  var monthFolder = getOrCreateChildFolder(yearFolder, mmmYy);
  var destFolder = getOrCreateChildFolder(monthFolder, ddMmmYy);

  createdFile.moveTo(destFolder);
  var picLabel = pictureFolder ? pictureFolder.getName() || 'Picture' : 'Picture';

  return {
    destFolder: destFolder,
    folderPath: picLabel + ' › ' + yyyy + ' › ' + mmmYy + ' › ' + ddMmmYy,
  };
}

/**
 * Optional helper: sorts any photos manually placed inside Habibullah Zayaan > Temp
 * into Picture > YYYY > MMM-YY > DD-MMM-YY using each photo's image data.
 */
function processTempUploads() {
  var folders = resolveZayaanTempAndPictureIfPresent();
  var iter = folders.tempFolder.getFiles();
  var moved = 0;
  while (iter.hasNext()) {
    var file = iter.next();
    var mime = String(file.getMimeType() || '').toLowerCase();
    var name = file.getName();
    if (mime.indexOf('image/') !== 0 && !/\.(jpe?g|png|webp|heic|heif|gif)$/i.test(name)) {
      continue;
    }
    var bytes = [];
    try {
      bytes = file.getBlob().getBytes();
    } catch (e) {}
    var resolved = resolvePhotoDateFromTempFile(file, bytes, {});
    movePhotoFromTempToPicture(file, folders.pictureFolder, resolved);
    moved++;
  }
  return moved;
}

function resolveZayaanTempAndPictureIfPresent() {
  return resolveZayaanFolders(ROOT_FOLDER_ID);
}

function computeMd5HexGas(bytes) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes);
  var hex = '';
  for (var i = 0; i < digest.length; i++) {
    var b = digest[i];
    if (b < 0) b += 256;
    var s = b.toString(16);
    if (s.length === 1) hex += '0';
    hex += s;
  }
  return hex;
}

function queryDriveFilesV3Gas(q, fields) {
  try {
    var url =
      'https://www.googleapis.com/drive/v3/files?q=' +
      encodeURIComponent(q) +
      '&fields=' +
      encodeURIComponent(fields) +
      '&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true';
    var res = UrlFetchApp.fetch(url, {
      headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) return [];
    var data = JSON.parse(res.getContentText() || '{}');
    return Array.isArray(data.files) ? data.files : [];
  } catch (e) {
    return [];
  }
}

function isFileInsideFolderGas(fileId, targetFolderId, excludedFolderId) {
  try {
    var file = DriveApp.getFileById(fileId);
    var visited = {};
    var queue = [];
    var pIter = file.getParents();
    while (pIter.hasNext()) {
      var p = pIter.next();
      var pid = p.getId();
      if (excludedFolderId && pid === excludedFolderId) return false;
      queue.push(p);
    }
    var depth = 0;
    while (queue.length > 0 && depth < 10) {
      depth++;
      var nextQueue = [];
      for (var i = 0; i < queue.length; i++) {
        var cur = queue[i];
        var cid = cur.getId();
        if (cid === targetFolderId) return true;
        if (visited[cid]) continue;
        visited[cid] = true;
        var gp = cur.getParents();
        while (gp.hasNext()) {
          nextQueue.push(gp.next());
        }
      }
      queue = nextQueue;
    }
  } catch (e) {}
  return false;
}

function findDuplicateZayaanPhotoGas(zFolders, destFolder, destPath, md5Hex, byteSize, fileName, excludeId) {
  var fields =
    'files(id,name,mimeType,size,md5Checksum,parents,createdTime,modifiedTime,webViewLink,imageMediaMetadata(time))';
  var lowerName = String(fileName || '').trim().toLowerCase();

  // 1. Check destination DD-MMM-YY folder (catches exact MD5 OR same name+size even for renamed/older photos)
  var destEscaped = destFolder.getId().replace(/'/g, "\\'");
  var destFiles = queryDriveFilesV3Gas("'" + destEscaped + "' in parents and trashed = false", fields);
  for (var i = 0; i < destFiles.length; i++) {
    var df = destFiles[i];
    if (!df || df.id === excludeId) continue;
    var sameMd5 = md5Hex && df.md5Checksum && String(df.md5Checksum).toLowerCase() === md5Hex;
    var sameNameSize =
      lowerName &&
      String(df.name || '').trim().toLowerCase() === lowerName &&
      Number(df.size) === byteSize;
    if (sameMd5 || sameNameSize) {
      return {file: df, folderId: destFolder.getId(), folderPath: destPath};
    }
  }

  // 2. Check across Zayaan Picture folder using tagged MD5 property (catches renamed duplicates in any date folder)
  var picId = zFolders.pictureFolder.getId();
  var tempId = zFolders.tempFolder.getId();
  if (md5Hex) {
    var propFiles = queryDriveFilesV3Gas(
      "appProperties has { key='zayaanMd5' and value='" + md5Hex + "' } and trashed = false",
      fields,
    );
    for (var j = 0; j < propFiles.length; j++) {
      var pf = propFiles[j];
      if (!pf || pf.id === excludeId) continue;
      if (isFileInsideFolderGas(pf.id, picId, tempId)) {
        var pfParent = Array.isArray(pf.parents) && pf.parents[0] ? pf.parents[0] : picId;
        return {file: pf, folderId: pfParent, folderPath: zFolders.pictureFolder.getName() || 'Pictures'};
      }
    }
  }

  // 3. Check older existing photos anywhere inside Picture with same name + exact MD5
  if (lowerName && md5Hex) {
    var escapedName = String(fileName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    var nameFiles = queryDriveFilesV3Gas(
      "name = '" + escapedName + "' and mimeType contains 'image/' and trashed = false",
      fields,
    );
    for (var k = 0; k < nameFiles.length; k++) {
      var nf = nameFiles[k];
      if (!nf || nf.id === excludeId) continue;
      if (
        nf.md5Checksum &&
        String(nf.md5Checksum).toLowerCase() === md5Hex &&
        isFileInsideFolderGas(nf.id, picId, tempId)
      ) {
        var nfParent = Array.isArray(nf.parents) && nf.parents[0] ? nf.parents[0] : picId;
        return {file: nf, folderId: nfParent, folderPath: zFolders.pictureFolder.getName() || 'Pictures'};
      }
    }
  }

  return null;
}

function tagZayaanMd5PropertyGas(fileId, md5Hex) {
  if (!fileId || !md5Hex) return;
  try {
    UrlFetchApp.fetch(
      'https://www.googleapis.com/drive/v3/files/' +
        encodeURIComponent(fileId) +
        '?supportsAllDrives=true',
      {
        method: 'patch',
        contentType: 'application/json',
        headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
        payload: JSON.stringify({appProperties: {zayaanMd5: md5Hex}}),
        muteHttpExceptions: true,
      },
    );
  } catch (ignore) {}
}

function handleUploadFile(email, body, isZayaanGalleryUpload) {
  var folderId = String(body.folderId || ROOT_FOLDER_ID).trim();
  if (!isFolderInsideRoot(folderId)) {
    return {ok: false, error: 'Upload outside the shared family folder is blocked.'};
  }

  var fileName = String(body.fileName || '').trim();
  var mimeType = String(body.mimeType || 'application/octet-stream').trim();
  var base64 = String(body.base64 || '');
  if (!fileName || !base64) {
    return {ok: false, error: 'Missing file name or file data.'};
  }

  if (isZayaanGalleryUpload) {
    var isImg =
      mimeType.toLowerCase().indexOf('image/') === 0 ||
      /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(fileName);
    if (!isImg) {
      return {ok: false, error: 'Only image files can be uploaded to Zayaan Gallery.'};
    }
  }

  var bytes = Utilities.base64Decode(base64);
  if (bytes.length > MAX_UPLOAD_BYTES) {
    return {ok: false, error: 'File is larger than 15 MB upload limit.'};
  }

  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var created;
  var folder;
  var folderPath;
  var resolvedDate = null;

  if (isZayaanGalleryUpload) {
    // Step 1: Upload photo into Habibullah Zayaan > Temp folder first
    var zFolders = resolveZayaanFolders(folderId);
    created = zFolders.tempFolder.createFile(blob);

    // Step 2: Inspect image EXIF / Drive imageMediaMetadata / filename from uploaded photo
    resolvedDate = resolvePhotoDateFromTempFile(created, bytes, body);

    // Step 3: Resolve target Pictures > YYYY > MMM-YY > DD-MMM-YY folder & check for duplicates
    var targetResolved = resolveTargetFolderGas(zFolders.pictureFolder, resolvedDate, true, {});
    var md5Hex = computeMd5HexGas(bytes);
    var duplicateMatch = findDuplicateZayaanPhotoGas(
      zFolders,
      targetResolved.folder,
      targetResolved.folderPath,
      md5Hex,
      bytes.length,
      fileName,
      created.getId(),
    );

    if (duplicateMatch) {
      try {
        created.setTrashed(true);
      } catch (ignore) {}

      var dupFile = duplicateMatch.file;
      var dupEntry = {
        id: dupFile.id,
        name: dupFile.name || fileName,
        mimeType: dupFile.mimeType || mimeType,
        size: String(dupFile.size || bytes.length),
        createdTime: dupFile.createdTime || undefined,
        modifiedTime: dupFile.modifiedTime || undefined,
        webViewLink: dupFile.webViewLink || undefined,
        folderPath: duplicateMatch.folderPath,
      };
      if (dupFile.imageMediaMetadata && dupFile.imageMediaMetadata.time) {
        dupEntry.imageMediaMetadata = {time: dupFile.imageMediaMetadata.time};
      }
      if (String(dupEntry.mimeType || '').indexOf('image/') === 0) {
        dupEntry.thumbnailLink = 'apps-script://thumb/' + dupFile.id;
      }

      return {
        ok: true,
        duplicate: true,
        uploadedBy: email,
        tempFolderUsed: true,
        dateSource: resolvedDate ? resolvedDate.sourceLabel : '',
        capturedTimeIso: resolvedDate ? resolvedDate.timeIso : '',
        folderId: duplicateMatch.folderId,
        folderPath: duplicateMatch.folderPath,
        file: dupEntry,
      };
    }

    // Step 4: Not a duplicate — move from Temp into Pictures > YYYY > MMM-YY > DD-MMM-YY
    created.moveTo(targetResolved.folder);
    folder = targetResolved.folder;
    folderPath = targetResolved.folderPath;

    try {
      created.setDescription(
        'Taken: ' +
          resolvedDate.timeIso +
          ' (' +
          resolvedDate.sourceLabel +
          ') · Uploaded via Zayaan App by ' +
          email,
      );
    } catch (ignore) {}
    tagZayaanMd5PropertyGas(created.getId(), md5Hex);
  } else {
    folder = DriveApp.getFolderById(folderId);
    folderPath = folder.getName();
    created = folder.createFile(blob);
    try {
      created.setDescription('Uploaded via Zayaan App by ' + email);
    } catch (ignore) {}
  }

  var entry = {
    id: created.getId(),
    name: created.getName(),
    mimeType: created.getMimeType() || mimeType,
    size: String(created.getSize() || bytes.length),
    createdTime: toIso(created.getDateCreated()),
    modifiedTime: toIso(created.getLastUpdated()),
    webViewLink: created.getUrl(),
    folderPath: folderPath,
  };
  if (resolvedDate) {
    entry.imageMediaMetadata = {time: resolvedDate.timeIso};
  }
  if (entry.mimeType.indexOf('image/') === 0) {
    entry.thumbnailLink = 'apps-script://thumb/' + created.getId();
  }

  return {
    ok: true,
    duplicate: false,
    uploadedBy: email,
    tempFolderUsed: Boolean(isZayaanGalleryUpload),
    dateSource: resolvedDate ? resolvedDate.sourceLabel : '',
    capturedTimeIso: resolvedDate ? resolvedDate.timeIso : '',
    folderId: folder.getId(),
    folderPath: folderPath,
    file: entry,
  };
}

function findChildFolderIfExistsGas(parent, name) {
  var targetLower = String(name || '').trim().toLowerCase();
  var iter = parent.getFolders();
  while (iter.hasNext()) {
    var existing = iter.next();
    if (String(existing.getName() || '').trim().toLowerCase() === targetLower) {
      return existing;
    }
  }
  return null;
}

function parseFolderPathDateGas(pathSegments, fallbackTimeIso) {
  if (!pathSegments || !pathSegments.length) return null;
  for (var i = pathSegments.length - 1; i >= 0; i--) {
    var seg = String(pathSegments[i] || '').trim();
    if (!seg) continue;
    var exact = parseDateFromFileNameGas(seg);
    if (exact) {
      exact.sourceLabel = 'Existing folder date';
      return exact;
    }
    // Support Zayaan age day folders such as "Day 1" (12 Nov 2025), "Day 2" (13 Nov 2025), etc.
    var dayMatch = seg.match(/^day[\s\-_]*([1-9]\d{0,2})$/i);
    if (dayMatch) {
      var dayOffset = parseInt(dayMatch[1], 10) - 1;
      if (dayOffset >= 0 && dayOffset <= 365) {
        var birthBase = new Date(2025, 10, 12, 12, 0, 0);
        birthBase.setDate(birthBase.getDate() + dayOffset);
        return buildDateResult(
          birthBase.getFullYear(),
          birthBase.getMonth(),
          birthBase.getDate(),
          12,
          0,
          0,
          'Zayaan Day ' + dayMatch[1] + ' folder',
        );
      }
    }
  }

  // Look for year + month in folder hierarchy (e.g. "2026 › Jan-26" or "2026 › November")
  var foundYear = null;
  for (var y = pathSegments.length - 1; y >= 0; y--) {
    var ym = String(pathSegments[y] || '').match(/(?:^|[^\d])(20\d{2}|199\d)(?!\d)/);
    if (ym) {
      foundYear = parseInt(ym[1], 10);
      break;
    }
  }
  if (foundYear !== null) {
    for (var m = pathSegments.length - 1; m >= 0; m--) {
      var words = String(pathSegments[m] || '').split(/[^a-zA-Z]+/);
      for (var w = 0; w < words.length; w++) {
        var mIdx = GAS_MONTH_MAP[String(words[w] || '').toLowerCase()];
        if (typeof mIdx === 'number') {
          var fb = parseIsoFallbackDate(fallbackTimeIso, '', 'Drive upload date');
          if (fb && fb.year === foundYear && fb.monthIdx === mIdx) {
            return fb;
          }
          return buildDateResult(foundYear, mIdx, 1, 12, 0, 0, 'Existing folder month');
        }
      }
    }
  }
  return null;
}

function listZayaanImagesRecursivelyFast(zayaanFolder) {
  var oauthToken = ScriptApp.getOAuthToken();
  var queue = [{id: zayaanFolder.getId(), path: zayaanFolder.getName(), segments: []}];
  var seenFolders = {};
  seenFolders[zayaanFolder.getId()] = true;
  var images = [];

  while (queue.length > 0) {
    var current = queue.shift();
    var pageToken = '';
    do {
      var escaped = String(current.id).replace(/'/g, "\\'");
      var q = "'" + escaped + "' in parents and trashed = false";
      var url =
        'https://www.googleapis.com/drive/v3/files' +
        '?q=' +
        encodeURIComponent(q) +
        '&pageSize=200' +
        '&fields=' +
        encodeURIComponent(
          'nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,imageMediaMetadata(time))',
        ) +
        '&supportsAllDrives=true&includeItemsFromAllDrives=true' +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');

      var res = UrlFetchApp.fetch(url, {
        headers: {Authorization: 'Bearer ' + oauthToken},
        muteHttpExceptions: true,
      });
      if (res.getResponseCode() !== 200) break;
      var data = JSON.parse(res.getContentText() || '{}');
      var files = data.files || [];

      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var mime = String(f.mimeType || '').toLowerCase();
        var name = String(f.name || '');
        if (mime === 'application/vnd.google-apps.folder') {
          if (!seenFolders[f.id]) {
            seenFolders[f.id] = true;
            queue.push({
              id: f.id,
              path: current.path + ' › ' + name,
              segments: current.segments.concat([name]),
            });
          }
        } else if (
          mime.indexOf('image/') === 0 ||
          /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(name)
        ) {
          images.push({
            id: f.id,
            name: name,
            mimeType: mime,
            size: parseInt(String(f.size || '0'), 10) || 0,
            createdTime: f.createdTime || '',
            modifiedTime: f.modifiedTime || '',
            imageMetaTime:
              f.imageMediaMetadata && f.imageMediaMetadata.time ? f.imageMediaMetadata.time : '',
            parentId: current.id,
            parentPath: current.path,
            segments: current.segments,
          });
        }
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken);
  }
  return images;
}

function resolveExistingPhotoDate(item, allowBlobRead) {
  // 1. Drive server-side EXIF metadata
  if (item.imageMetaTime) {
    var fromDriveExif = parseExifDateText(item.imageMetaTime, 'EXIF metadata');
    if (fromDriveExif) return fromDriveExif;
  }

  // 2. Date encoded in filename
  var fromName = parseDateFromFileNameGas(item.name);
  if (fromName) return fromName;

  // 3. Binary EXIF from file bytes (for older JPEGs/PNGs where Drive missed imageMediaMetadata)
  if (allowBlobRead && item.size > 0 && item.size <= MAX_UPLOAD_BYTES) {
    try {
      var bytes = DriveApp.getFileById(item.id).getBlob().getBytes();
      var fromBytes = extractExifDateFromGasBytes(bytes);
      if (fromBytes) return fromBytes;
    } catch (e) {}
  }

  // 4. Existing folder path date (e.g. if already in a dated folder like 12-Nov-25)
  var fromFolder = parseFolderPathDateGas(item.segments, item.createdTime || item.modifiedTime);
  if (fromFolder) return fromFolder;

  // 5. Earliest Drive timestamp
  var earliest = item.createdTime || item.modifiedTime;
  if (item.createdTime && item.modifiedTime) {
    earliest = item.createdTime < item.modifiedTime ? item.createdTime : item.modifiedTime;
  }
  var fromDriveTs = parseIsoFallbackDate(earliest, '', 'Drive file date');
  if (fromDriveTs) return fromDriveTs;

  var now = new Date();
  return buildDateResult(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    12,
    0,
    0,
    'Fallback date',
  );
}

function cleanupEmptyAncestorFoldersGas(startFolder, protectedIds) {
  var removed = [];
  var current = startFolder;
  var depth = 0;

  while (current && depth < 4) {
    depth++;
    var currentId = current.getId();
    if (!currentId || protectedIds[currentId] || !isFolderInsideRoot(currentId)) {
      break;
    }
    if (current.getFiles().hasNext() || current.getFolders().hasNext()) {
      break;
    }
    var parentNext = null;
    try {
      var pIter = current.getParents();
      if (pIter.hasNext()) {
        parentNext = pIter.next();
      }
    } catch (e) {}

    try {
      var name = current.getName();
      current.setTrashed(true);
      removed.push(name);
    } catch (e) {
      break;
    }
    current = parentNext;
  }

  return removed;
}

function handleFixPhotoDate(body) {
  var fileId = String((body && body.fileId) || '').trim();
  var targetDateIso = String((body && body.targetDateIso) || '').trim();
  var folderId = String((body && body.folderId) || ROOT_FOLDER_ID).trim();

  if (!fileId) {
    return {ok: false, error: 'Missing fileId.'};
  }
  if (!isFolderInsideRoot(folderId)) {
    return {ok: false, error: 'Folder is outside the shared family folder.'};
  }

  var resolvedDate = parseIsoFallbackDate('', targetDateIso, 'Manual date');
  if (!resolvedDate) {
    return {ok: false, error: 'Invalid target date. Use YYYY-MM-DD.'};
  }

  var file;
  try {
    file = DriveApp.getFileById(fileId);
  } catch (e) {
    return {ok: false, error: 'Photo file could not be found in Drive.'};
  }
  if (!isFileInsideRoot(file)) {
    return {ok: false, error: 'File is outside the shared family folder.'};
  }

  var zFolders = resolveZayaanFolders(folderId);
  var oldParents = [];
  var pIter = file.getParents();
  while (pIter.hasNext()) {
    oldParents.push(pIter.next());
  }

  var moved = movePhotoFromTempToPicture(file, zFolders.pictureFolder, resolvedDate);
  var picName = zFolders.pictureFolder.getName() || 'Picture';
  var exactFolderPath = moved.folderPath.replace(/^Picture\s*›/, picName + ' ›');

  try {
    file.setDescription('Taken: ' + resolvedDate.timeIso + ' (Manual date fixed)');
  } catch (ignore) {}

  var protectedIds = {};
  protectedIds[ROOT_FOLDER_ID] = true;
  protectedIds[zFolders.zayaanFolder.getId()] = true;
  protectedIds[zFolders.pictureFolder.getId()] = true;
  protectedIds[zFolders.tempFolder.getId()] = true;
  protectedIds[moved.destFolder.getId()] = true;

  var cleanedFolders = [];
  for (var i = 0; i < oldParents.length; i++) {
    var removedList = cleanupEmptyAncestorFoldersGas(oldParents[i], protectedIds);
    for (var r = 0; r < removedList.length; r++) {
      cleanedFolders.push(removedList[r]);
    }
  }

  return {
    ok: true,
    fileId: file.getId(),
    fileName: file.getName(),
    folderId: moved.destFolder.getId(),
    folderPath: exactFolderPath,
    capturedTimeIso: resolvedDate.timeIso,
    cleanedFolders: cleanedFolders,
  };
}

function resolveTargetFolderGas(pictureFolder, resolvedDate, createMissing, cache) {
  var yyyy = String(resolvedDate.year);
  var yy = yyyy.slice(-2);
  var mmm = SHORT_MONTH_NAMES[resolvedDate.monthIdx] || 'Jan';
  var mmmYy = mmm + '-' + yy;
  var ddMmmYy = pad2(resolvedDate.day) + '-' + mmm + '-' + yy;
  var key = yyyy + '/' + mmmYy + '/' + ddMmmYy;
  var picLabel = pictureFolder ? pictureFolder.getName() || 'Picture' : 'Picture';

  if (Object.prototype.hasOwnProperty.call(cache, key)) {
    return {folder: cache[key], folderPath: picLabel + ' › ' + yyyy + ' › ' + mmmYy + ' › ' + ddMmmYy};
  }

  var destFolder = null;
  if (createMissing) {
    var yf = getOrCreateChildFolder(pictureFolder, yyyy);
    var mf = getOrCreateChildFolder(yf, mmmYy);
    destFolder = getOrCreateChildFolder(mf, ddMmmYy);
  } else {
    var existingY = findChildFolderIfExistsGas(pictureFolder, yyyy);
    var existingM = existingY ? findChildFolderIfExistsGas(existingY, mmmYy) : null;
    destFolder = existingM ? findChildFolderIfExistsGas(existingM, ddMmmYy) : null;
  }
  cache[key] = destFolder;

  return {
    folder: destFolder,
    folderPath: picLabel + ' › ' + yyyy + ' › ' + mmmYy + ' › ' + ddMmmYy,
  };
}

function walkEmptyFoldersInPictureGas(folder, isRootPicture, trashEmpty, stats) {
  var subIter = folder.getFolders();
  var subs = [];
  while (subIter.hasNext()) {
    subs.push(subIter.next());
  }

  var hasKeptChild = false;
  for (var i = 0; i < subs.length; i++) {
    var childEmpty = walkEmptyFoldersInPictureGas(subs[i], false, trashEmpty, stats);
    if (!childEmpty) {
      hasKeptChild = true;
    }
  }

  var hasFiles = folder.getFiles().hasNext();
  var isEmpty = !hasFiles && !hasKeptChild;

  if (!isRootPicture && isEmpty) {
    stats.count++;
    if (stats.names.length < 15) {
      stats.names.push(folder.getName());
    }
    if (trashEmpty) {
      try {
        folder.setTrashed(true);
        stats.removedCount++;
      } catch (e) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function handleCleanEmptyPictureFolders(body) {
  var folderId = String((body && body.folderId) || ROOT_FOLDER_ID).trim();
  if (!isFolderInsideRoot(folderId)) {
    return {ok: false, error: 'Folder is outside the shared family folder.'};
  }
  var zFolders = resolveZayaanFolders(folderId);
  var stats = {count: 0, removedCount: 0, names: []};
  walkEmptyFoldersInPictureGas(zFolders.pictureFolder, true, true, stats);
  return {
    ok: true,
    removedCount: stats.removedCount,
    removedNames: stats.names,
  };
}

function handleOrganizeExistingPhotos(body) {
  var folderId = String((body && body.folderId) || ROOT_FOLDER_ID).trim();
  if (!isFolderInsideRoot(folderId)) {
    return {ok: false, error: 'Folder is outside the shared family folder.'};
  }

  var dryRun = Boolean(body && body.dryRun);
  var batchLimit = Math.max(1, Math.min(40, parseInt(String((body && body.batchLimit) || 25), 10) || 25));

  var zFolders = resolveZayaanFolders(folderId);
  var allImages = listZayaanImagesRecursivelyFast(zFolders.zayaanFolder);

  var folderCache = {};
  var alreadyOrganized = 0;
  var wouldMove = 0;
  var movedCount = 0;
  var remaining = 0;
  var blobReads = 0;
  var samples = [];
  var touchedOldParentIds = {};

  for (var i = 0; i < allImages.length; i++) {
    var item = allImages[i];
    var canReadBlob = !dryRun ? movedCount < batchLimit : blobReads < 15;
    if (canReadBlob && !item.imageMetaTime) {
      blobReads++;
    }
    var resolvedDate = resolveExistingPhotoDate(item, canReadBlob);
    var target = resolveTargetFolderGas(zFolders.pictureFolder, resolvedDate, !dryRun, folderCache);

    if (target.folder && item.parentId === target.folder.getId()) {
      alreadyOrganized++;
      continue;
    }

    wouldMove++;
    if (samples.length < 12) {
      samples.push({
        name: item.name,
        fromPath: item.parentPath,
        toPath: target.folderPath,
        sourceLabel: resolvedDate.sourceLabel,
      });
    }

    if (!dryRun) {
      if (movedCount < batchLimit) {
        try {
          DriveApp.getFileById(item.id).moveTo(target.folder);
          touchedOldParentIds[item.parentId] = true;
          movedCount++;
        } catch (err) {
          remaining++;
        }
      } else {
        remaining++;
      }
    }
  }

  var cleanedFoldersCount = 0;
  var emptyFoldersCount = 0;
  if (dryRun) {
    var previewStats = {count: 0, removedCount: 0, names: []};
    walkEmptyFoldersInPictureGas(zFolders.pictureFolder, true, false, previewStats);
    emptyFoldersCount = previewStats.count;
  } else {
    var protectedIds = {};
    protectedIds[ROOT_FOLDER_ID] = true;
    protectedIds[zFolders.zayaanFolder.getId()] = true;
    protectedIds[zFolders.pictureFolder.getId()] = true;
    protectedIds[zFolders.tempFolder.getId()] = true;
    for (var oldPid in touchedOldParentIds) {
      if (Object.prototype.hasOwnProperty.call(touchedOldParentIds, oldPid)) {
        try {
          var removedOld = cleanupEmptyAncestorFoldersGas(DriveApp.getFolderById(oldPid), protectedIds);
          cleanedFoldersCount += removedOld.length;
        } catch (e) {}
      }
    }
    if (remaining === 0) {
      var cleanStats = {count: 0, removedCount: 0, names: []};
      walkEmptyFoldersInPictureGas(zFolders.pictureFolder, true, true, cleanStats);
      cleanedFoldersCount += cleanStats.removedCount;
    }
  }

  return {
    ok: true,
    dryRun: dryRun,
    totalImages: allImages.length,
    alreadyOrganized: alreadyOrganized,
    wouldMove: wouldMove,
    movedCount: movedCount,
    remaining: dryRun ? wouldMove : remaining,
    done: dryRun ? wouldMove === 0 : remaining === 0,
    emptyFoldersCount: emptyFoldersCount,
    cleanedFoldersCount: cleanedFoldersCount,
    samples: samples,
  };
}

/**
 * Optional standalone runner in Apps Script editor to rearrange all existing photos in batches.
 */
function rearrangeAllExistingPhotos() {
  var totalMoved = 0;
  var safety = 0;
  while (safety < 40) {
    safety++;
    var res = handleOrganizeExistingPhotos({dryRun: false, batchLimit: 30});
    totalMoved += res.movedCount || 0;
    if (res.done || !res.movedCount) break;
  }
  return {totalMoved: totalMoved};
}

function isAllowedRootId(id) {
  return id === ROOT_FOLDER_ID || id === PHOTOS_VAULT_FOLDER_ID;
}

function isFolderInsideRoot(folderId) {
  if (!folderId) return false;
  if (isAllowedRootId(folderId)) return true;
  try {
    var folder = DriveApp.getFolderById(folderId);
    return hasAncestorRoot(folder, 0, {});
  } catch (e) {
    return false;
  }
}

function isFileInsideRoot(file) {
  if (!file) return false;
  var parents = file.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    if (isAllowedRootId(parent.getId()) || hasAncestorRoot(parent, 0, {})) {
      return true;
    }
  }
  return false;
}

function isFileInsidePhotosVault(file) {
  if (!file) return false;
  var parents = file.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    if (
      parent.getId() === PHOTOS_VAULT_FOLDER_ID ||
      hasSpecificAncestor(parent, PHOTOS_VAULT_FOLDER_ID, 0, {})
    ) {
      return true;
    }
  }
  return false;
}

function isFolderInsidePhotosVault(folderId) {
  if (!folderId) return false;
  if (folderId === PHOTOS_VAULT_FOLDER_ID) return true;
  try {
    var folder = DriveApp.getFolderById(folderId);
    return hasSpecificAncestor(folder, PHOTOS_VAULT_FOLDER_ID, 0, {});
  } catch (e) {
    return false;
  }
}

function getVaultParentFolder(file) {
  var parents = file.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    var pid = parent.getId();
    if (pid === PHOTOS_VAULT_FOLDER_ID || hasSpecificAncestor(parent, PHOTOS_VAULT_FOLDER_ID, 0, {})) {
      return parent;
    }
  }
  return null;
}

function getOrCreateVaultTrashFolder() {
  var vaultRoot = DriveApp.getFolderById(PHOTOS_VAULT_FOLDER_ID);
  var iter = vaultRoot.getFoldersByName('_Trash');
  while (iter.hasNext()) {
    var existing = iter.next();
    if (!existing.isTrashed()) return existing;
  }
  return vaultRoot.createFolder('_Trash');
}

function handleVaultTrash(trashId) {
  if (!trashId) {
    return {ok: false, error: 'Missing fileId.'};
  }
  var trashFile = DriveApp.getFileById(trashId);
  if (!isFileInsidePhotosVault(trashFile)) {
    return {ok: false, error: 'File is outside Photos_Vault.'};
  }

  var parentFolder = getVaultParentFolder(trashFile);
  var parentId = parentFolder ? parentFolder.getId() : PHOTOS_VAULT_FOLDER_ID;
  var props = PropertiesService.getScriptProperties();
  var propKey = 'VAULT_TRASH_ORIG_' + trashId;

  // 1. Direct Drive Trash succeeds when the Apps Script account owns the file.
  try {
    trashFile.setTrashed(true);
    props.setProperty(propKey, JSON.stringify({method: 'trashed', parentId: parentId}));
    return {ok: true, trashed: true, mode: 'trashed', fileId: trashId};
  } catch (trashErr) {
    // Expected when another account owns the file and shared Editor access.
  }

  // 2. Fallback for Editor access: move into hidden Photos_Vault/_Trash folder.
  try {
    var vaultTrashFolder = getOrCreateVaultTrashFolder();
    props.setProperty(propKey, JSON.stringify({method: 'moved', parentId: parentId}));
    trashFile.moveTo(vaultTrashFolder);
    return {ok: true, trashed: true, mode: 'vault_trash_folder', fileId: trashId};
  } catch (moveErr) {
    // Continue to removeFile fallback if cross-owner moveTo is restricted.
  }

  // 3. Final Editor fallback: remove from the subfolder so it is immediately deleted from Photos_Vault.
  if (parentFolder) {
    try {
      props.setProperty(propKey, JSON.stringify({method: 'removed', parentId: parentId}));
      parentFolder.removeFile(trashFile);
      return {ok: true, trashed: true, mode: 'removed_from_folder', fileId: trashId};
    } catch (removeErr) {
      props.deleteProperty(propKey);
    }
  } else {
    props.deleteProperty(propKey);
  }

  return {
    ok: false,
    error:
      'Drive Editor access is required to delete. Share Photos_Vault with ' +
      OWNER_EMAIL +
      ' as Editor in Google Drive, then retry.',
  };
}

function handleVaultRestore(restoreId) {
  if (!restoreId) {
    return {ok: false, error: 'Missing fileId.'};
  }
  var restoreFile = DriveApp.getFileById(restoreId);
  var props = PropertiesService.getScriptProperties();
  var propKey = 'VAULT_TRASH_ORIG_' + restoreId;
  var meta = null;
  try {
    var rawMeta = props.getProperty(propKey);
    if (rawMeta) meta = JSON.parse(rawMeta);
  } catch (ignore) {
    meta = null;
  }

  var hasValidSavedParent = Boolean(
    meta && meta.parentId && isFolderInsidePhotosVault(String(meta.parentId)),
  );
  if (!isFileInsidePhotosVault(restoreFile) && !hasValidSavedParent) {
    return {ok: false, error: 'File is outside Photos_Vault.'};
  }

  if (restoreFile.isTrashed()) {
    restoreFile.setTrashed(false);
  }

  if (hasValidSavedParent && meta.parentId) {
    var destFolder = DriveApp.getFolderById(String(meta.parentId));
    if (meta.method === 'removed') {
      destFolder.addFile(restoreFile);
    } else if (meta.method === 'moved') {
      restoreFile.moveTo(destFolder);
    }
  }

  props.deleteProperty(propKey);
  return {ok: true, restored: true, fileId: restoreId};
}

function hasSpecificAncestor(folder, targetId, depth, visited) {
  if (!folder || depth > 14) return false;
  var id = folder.getId();
  if (id === targetId) return true;
  if (visited[id]) return false;
  visited[id] = true;

  var parents = folder.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    if (hasSpecificAncestor(parent, targetId, depth + 1, visited)) {
      return true;
    }
  }
  return false;
}

function hasAncestorRoot(folder, depth, visited) {
  if (!folder || depth > 14) return false;
  var id = folder.getId();
  if (isAllowedRootId(id)) return true;
  if (visited[id]) return false;
  visited[id] = true;

  var parents = folder.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    if (hasAncestorRoot(parent, depth + 1, visited)) {
      return true;
    }
  }
  return false;
}

function handleListFolder(folderId) {
  if (!isFolderInsideRoot(folderId)) {
    return {ok: false, error: 'Access outside the shared folder is blocked.'};
  }

  var folder = DriveApp.getFolderById(folderId);
  var items = [];

  var subFolders = folder.getFolders();
  while (subFolders.hasNext()) {
    var sub = subFolders.next();
    if (String(sub.getName() || '').trim().toLowerCase() === '_trash') continue;
    items.push({
      id: sub.getId(),
      name: sub.getName(),
      mimeType: 'application/vnd.google-apps.folder',
      createdTime: toIso(sub.getDateCreated()),
      modifiedTime: toIso(sub.getLastUpdated()),
      webViewLink: sub.getUrl(),
    });
  }

  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    var mime = f.getMimeType() || 'application/octet-stream';
    var entry = {
      id: f.getId(),
      name: f.getName(),
      mimeType: mime,
      size: String(f.getSize() || 0),
      createdTime: toIso(f.getDateCreated()),
      modifiedTime: toIso(f.getLastUpdated()),
      webViewLink: f.getUrl(),
    };
    if (mime.indexOf('image/') === 0) {
      entry.thumbnailLink = 'apps-script://thumb/' + f.getId();
    }
    items.push(entry);
  }

  return {
    ok: true,
    folderId: folder.getId(),
    folderName: folder.getName(),
    items: items,
  };
}

var PRIVATE_FOLDER_PROP = 'ZAYAAN_PRIVATE_FOLDER_ID';
var PRIVATE_FOLDER_NAME = 'Zayaan Private';

function getOrCreatePrivateFolderGas(createIfMissing) {
  var props = PropertiesService.getScriptProperties();
  var savedId = props.getProperty(PRIVATE_FOLDER_PROP);
  var folder = null;

  if (savedId) {
    try {
      var candidate = DriveApp.getFolderById(savedId);
      if (candidate && !candidate.isTrashed() && !isFolderInsideRoot(candidate.getId())) {
        folder = candidate;
      }
    } catch (e) {
      folder = null;
    }
  }

  if (!folder) {
    var rootDrive = DriveApp.getRootFolder();
    var iter = rootDrive.getFoldersByName(PRIVATE_FOLDER_NAME);
    while (iter.hasNext()) {
      var existing = iter.next();
      if (!existing.isTrashed() && !isFolderInsideRoot(existing.getId())) {
        folder = existing;
        break;
      }
    }
    if (!folder && createIfMissing) {
      folder = rootDrive.createFolder(PRIVATE_FOLDER_NAME);
    }
    if (folder) {
      try {
        folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      } catch (ignore) {}
      props.setProperty(PRIVATE_FOLDER_PROP, folder.getId());
    }
  }

  return folder;
}

function isFileInPrivateFolderGas(file) {
  if (!file) return false;
  var privFolder = getOrCreatePrivateFolderGas(false);
  if (!privFolder) return false;
  var privId = privFolder.getId();
  var parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === privId) {
      return true;
    }
  }
  return false;
}

function handleListPrivatePhotos() {
  var privFolder = getOrCreatePrivateFolderGas(false);
  if (!privFolder) {
    return {ok: true, folderName: PRIVATE_FOLDER_NAME, items: []};
  }
  var privId = privFolder.getId().replace(/'/g, "\\'");
  var rawFiles = queryDriveFilesV3Gas(
    "'" + privId + "' in parents and trashed = false",
    'files(id,name,mimeType,size,createdTime,modifiedTime,webViewLink,imageMediaMetadata(time,width,height))',
  );
  var items = [];
  for (var i = 0; i < rawFiles.length; i++) {
    var f = rawFiles[i];
    var mime = String(f.mimeType || 'application/octet-stream');
    if (mime === 'application/vnd.google-apps.folder') continue;
    var entry = {
      id: f.id,
      name: f.name || 'Photo',
      mimeType: mime,
      size: String(f.size || 0),
      createdTime: f.createdTime || undefined,
      modifiedTime: f.modifiedTime || undefined,
      webViewLink: f.webViewLink || undefined,
      folderPath: 'Private (Owner Only)',
    };
    if (f.imageMediaMetadata) {
      entry.imageMediaMetadata = f.imageMediaMetadata;
    }
    if (mime.indexOf('image/') === 0) {
      entry.thumbnailLink = 'apps-script://thumb/' + f.id;
    }
    items.push(entry);
  }
  return {
    ok: true,
    folderId: privFolder.getId(),
    folderName: privFolder.getName(),
    items: items,
  };
}

function handleMoveToPrivate(body) {
  var fileId = String((body && body.fileId) || '').trim();
  var folderId = String((body && body.folderId) || ROOT_FOLDER_ID).trim();
  if (!fileId) {
    return {ok: false, error: 'Missing fileId.'};
  }

  var file;
  try {
    file = DriveApp.getFileById(fileId);
  } catch (e) {
    return {ok: false, error: 'Photo file could not be found in Drive.'};
  }

  if (isFileInPrivateFolderGas(file)) {
    return {
      ok: true,
      fileId: file.getId(),
      fileName: file.getName(),
      folderPath: 'Private (Owner Only)',
    };
  }

  if (!isFileInsideRoot(file)) {
    return {ok: false, error: 'File is outside the shared family folder.'};
  }

  var oldParents = [];
  var pIter = file.getParents();
  while (pIter.hasNext()) {
    oldParents.push(pIter.next());
  }

  var privFolder = getOrCreatePrivateFolderGas(true);
  file.moveTo(privFolder);
  try {
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  } catch (ignore) {}

  var protectedIds = {};
  protectedIds[ROOT_FOLDER_ID] = true;
  if (isFolderInsideRoot(folderId)) {
    try {
      var zFolders = resolveZayaanFolders(folderId);
      protectedIds[zFolders.zayaanFolder.getId()] = true;
      protectedIds[zFolders.pictureFolder.getId()] = true;
      protectedIds[zFolders.tempFolder.getId()] = true;
    } catch (ignore) {}
  }

  for (var i = 0; i < oldParents.length; i++) {
    cleanupEmptyAncestorFoldersGas(oldParents[i], protectedIds);
  }

  return {
    ok: true,
    fileId: file.getId(),
    fileName: file.getName(),
    folderPath: 'Private (Owner Only)',
  };
}

function handleMoveFromPrivate(body) {
  var fileId = String((body && body.fileId) || '').trim();
  var folderId = String((body && body.folderId) || ROOT_FOLDER_ID).trim();
  if (!fileId) {
    return {ok: false, error: 'Missing fileId.'};
  }
  if (!isFolderInsideRoot(folderId)) {
    folderId = ROOT_FOLDER_ID;
  }

  var file;
  try {
    file = DriveApp.getFileById(fileId);
  } catch (e) {
    return {ok: false, error: 'Private photo could not be found.'};
  }
  if (!isFileInPrivateFolderGas(file)) {
    return {ok: false, error: 'Photo is not inside Private folder.'};
  }

  var zFolders = resolveZayaanFolders(folderId);
  var bytes = [];
  try {
    if (file.getSize() <= MAX_UPLOAD_BYTES) {
      bytes = file.getBlob().getBytes();
    }
  } catch (e) {}

  var resolvedDate = resolvePhotoDateFromTempFile(file, bytes, {
    capturedTimeIso: toIso(file.getDateCreated()),
  });
  var moved = movePhotoFromTempToPicture(file, zFolders.pictureFolder, resolvedDate);
  var picName = zFolders.pictureFolder.getName() || 'Picture';
  var exactFolderPath = moved.folderPath.replace(/^Picture\s*›/, picName + ' ›');

  return {
    ok: true,
    fileId: file.getId(),
    fileName: file.getName(),
    folderId: moved.destFolder.getId(),
    folderPath: exactFolderPath,
    capturedTimeIso: resolvedDate.timeIso,
  };
}

function handleGetThumb(fileId, size, reqEmail) {
  if (!fileId) {
    return {ok: false, error: 'Missing file ID.'};
  }
  var file = DriveApp.getFileById(fileId);
  var inRoot = isFileInsideRoot(file);
  var inPrivate = !inRoot && isFileInPrivateFolderGas(file);
  if (!inRoot && !(inPrivate && isOwnerEmail(reqEmail))) {
    return {ok: false, code: 'FORBIDDEN', error: 'Access outside the shared folder is blocked.'};
  }

  try {
    var thumbUrl =
      'https://drive.google.com/thumbnail?id=' +
      encodeURIComponent(fileId) +
      '&sz=w' +
      size;
    var res = UrlFetchApp.fetch(thumbUrl, {
      headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) {
      var resBlob = res.getBlob();
      var resType = resBlob.getContentType() || 'image/jpeg';
      if (resType.indexOf('image/') === 0) {
        return {
          ok: true,
          mimeType: resType,
          base64: Utilities.base64Encode(resBlob.getBytes()),
        };
      }
    }
  } catch (e) {
    // Fall back to DriveApp thumbnail below.
  }

  var fallbackBlob = file.getThumbnail();
  if (fallbackBlob) {
    return {
      ok: true,
      mimeType: fallbackBlob.getContentType() || 'image/png',
      base64: Utilities.base64Encode(fallbackBlob.getBytes()),
    };
  }

  return {ok: false, error: 'Thumbnail unavailable.'};
}

function handleGetFile(fileId, reqEmail) {
  if (!fileId) {
    return {ok: false, error: 'Missing file ID.'};
  }
  var file = DriveApp.getFileById(fileId);
  var inRoot = isFileInsideRoot(file);
  var inPrivate = !inRoot && isFileInPrivateFolderGas(file);
  if (!inRoot && !(inPrivate && isOwnerEmail(reqEmail))) {
    return {ok: false, code: 'FORBIDDEN', error: 'Access outside the shared folder is blocked.'};
  }

  var name = file.getName();
  var mime = file.getMimeType() || 'application/octet-stream';
  var exportExt = '';
  var blob;

  if (
    mime === 'application/vnd.google-apps.document' ||
    mime === 'application/vnd.google-apps.spreadsheet' ||
    mime === 'application/vnd.google-apps.presentation'
  ) {
    blob = file.getAs('application/pdf');
    mime = 'application/pdf';
    exportExt = '.pdf';
  } else {
    var rawSize = file.getSize();
    if (rawSize > MAX_DIRECT_FILE_BYTES) {
      return {
        ok: false,
        error:
          'This file is larger than 28 MB. Open it in Google Drive or sign in with Google to download large files.',
      };
    }
    blob = file.getBlob();
    mime = blob.getContentType() || mime;
  }

  var bytes = blob.getBytes();
  if (bytes.length > MAX_DIRECT_FILE_BYTES) {
    return {
      ok: false,
      error: 'Exported file is too large for Apps Script relay.',
    };
  }

  var downloadName =
    exportExt && name.toLowerCase().slice(-exportExt.length) !== exportExt
      ? name + exportExt
      : name;

  return {
    ok: true,
    fileName: downloadName,
    mimeType: mime,
    base64: Utilities.base64Encode(bytes),
  };
}

function toIso(dateValue) {
  if (!dateValue) return undefined;
  try {
    return new Date(dateValue).toISOString();
  } catch (e) {
    return undefined;
  }
}
