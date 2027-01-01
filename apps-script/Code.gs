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
var OWNER_EMAIL = 'zayaanapps@gmail.com';
var SYNC_SHEET_NAME = 'Family_Dashboard';
var SYNC_SHEET_PROP = 'SYNC_SHEET_ID';
var MAX_DIRECT_FILE_BYTES = 28 * 1024 * 1024; // ~28 MB safe download limit
var MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // ~15 MB safe POST upload limit

var SHEET_SCHEMAS = {
  Tasks: ['id', 'title', 'assigneeId', 'dueLabel', 'completed', 'updatedAt', 'updatedBy'],
  Events: ['id', 'title', 'dateIso', 'dayLabel', 'timeLabel', 'location', 'category', 'dayOffset', 'updatedAt', 'updatedBy'],
  Shopping: ['id', 'label', 'qty', 'checked', 'addedById', 'updatedAt', 'updatedBy'],
  Announcements: ['id', 'title', 'body', 'authorId', 'timeLabel', 'updatedAt', 'updatedBy'],
  Members: ['id', 'name', 'role', 'initials', 'avatarBg', 'avatarText', 'note', 'updatedAt'],
  Activity: ['id', 'memberId', 'action', 'target', 'timeLabel', 'module', 'updatedAt'],
  Milestones: ['id', 'category', 'title', 'dateIso', 'value', 'notes', 'reminderEnabled', 'completed', 'updatedAt', 'updatedBy'],
  AllowedUsers: ['email', 'name', 'role', 'addedAt'],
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
      var size = parseInt(String(params.sz || '360'), 10) || 360;
      size = Math.max(120, Math.min(800, size));
      return jsonOut(handleGetThumb(thumbId, size));
    }

    if (action === 'file') {
      var fileId = String(params.id || '').trim();
      return jsonOut(handleGetFile(fileId));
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

    var isZayaanGalleryUpload =
      action === 'upload' &&
      (String(body.uploadScope || '').toLowerCase() === 'zayaan_gallery' ||
        Boolean(body.organizeByDate));

    if (!isZayaanGalleryUpload && !isEmailAllowed(email)) {
      return jsonOut({
        ok: false,
        code: 'NOT_ALLOWED',
        error: 'This Google account (' + email + ') is not on the approved family list yet.',
      });
    }

    if (action === 'sync_save') {
      return jsonOut(handleSyncSave(email, body));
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
    return {
      id: String(r.id || ''),
      title: String(r.title || ''),
      body: String(r.body || ''),
      authorId: String(r.authorId || ''),
      timeLabel: String(r.timeLabel || ''),
    };
  }).filter(function (x) { return x.id && (x.title || x.body); });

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

function resolveZayaanPictureFolder(preferredFolderId) {
  var zayaanFolder = findZayaanRootFolder(preferredFolderId);
  var baseName = String(zayaanFolder.getName() || '').trim().toLowerCase();
  if (baseName === 'picture' || baseName === 'pictures') {
    return zayaanFolder;
  }
  return getOrCreateChildFolder(zayaanFolder, 'Picture', ['picture', 'pictures']);
}

function parseDateParts(rawDate) {
  var raw = String(rawDate || '').trim();
  var m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10) - 1;
    var d = parseInt(m[3], 10);
    if (y >= 1995 && y <= 2099 && mo >= 0 && mo <= 11 && d >= 1 && d <= 31) {
      return {year: y, monthIdx: mo, day: d};
    }
  }
  var now = new Date();
  return {
    year: now.getFullYear(),
    monthIdx: now.getMonth(),
    day: now.getDate(),
  };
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

  var folder;
  var folderPath;

  if (isZayaanGalleryUpload) {
    var pictureFolder = resolveZayaanPictureFolder(folderId);
    var parts = parseDateParts(body.photoDateIso);
    var yyyy = String(parts.year);
    var yy = yyyy.slice(-2);
    var mmm = SHORT_MONTH_NAMES[parts.monthIdx] || 'Jan';
    var mmmYy = mmm + '-' + yy;
    var ddMmmYy = pad2(parts.day) + '-' + mmm + '-' + yy;

    var yearFolder = getOrCreateChildFolder(pictureFolder, yyyy);
    var monthFolder = getOrCreateChildFolder(yearFolder, mmmYy);
    folder = getOrCreateChildFolder(monthFolder, ddMmmYy);
    folderPath = 'Picture › ' + yyyy + ' › ' + mmmYy + ' › ' + ddMmmYy;
  } else {
    folder = DriveApp.getFolderById(folderId);
    folderPath = folder.getName();
  }

  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var created = folder.createFile(blob);
  try {
    var takenNote = body.capturedTimeIso ? 'Taken: ' + String(body.capturedTimeIso) + ' · ' : '';
    created.setDescription(takenNote + 'Uploaded via Zayaan App by ' + email);
  } catch (ignore) {}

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
  if (entry.mimeType.indexOf('image/') === 0) {
    entry.thumbnailLink = 'apps-script://thumb/' + created.getId();
  }

  return {
    ok: true,
    uploadedBy: email,
    folderId: folder.getId(),
    folderPath: folderPath,
    file: entry,
  };
}

function isFolderInsideRoot(folderId) {
  if (!folderId) return false;
  if (folderId === ROOT_FOLDER_ID) return true;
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
    if (parent.getId() === ROOT_FOLDER_ID || hasAncestorRoot(parent, 0, {})) {
      return true;
    }
  }
  return false;
}

function hasAncestorRoot(folder, depth, visited) {
  if (!folder || depth > 14) return false;
  var id = folder.getId();
  if (id === ROOT_FOLDER_ID) return true;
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

function handleGetThumb(fileId, size) {
  if (!fileId) {
    return {ok: false, error: 'Missing file ID.'};
  }
  var file = DriveApp.getFileById(fileId);
  if (!isFileInsideRoot(file)) {
    return {ok: false, error: 'Access outside the shared folder is blocked.'};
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

function handleGetFile(fileId) {
  if (!fileId) {
    return {ok: false, error: 'Missing file ID.'};
  }
  var file = DriveApp.getFileById(fileId);
  if (!isFileInsideRoot(file)) {
    return {ok: false, error: 'Access outside the shared folder is blocked.'};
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
