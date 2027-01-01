/**
 * Zayaan's Dashboard — Free Google Drive Read-Only Bridge (Google Apps Script)
 *
 * Deploy as a Web App on https://script.google.com :
 *   1. Open https://script.google.com -> New project -> paste this file into Code.gs.
 *   2. Check ROOT_FOLDER_ID below matches your shared Google Drive folder ID.
 *   3. Click Deploy -> New deployment -> Type: Web app
 *      - Execute as: Me (your Google account)
 *      - Who has access: Anyone
 *   4. Authorize once when Google prompts (one-time setup), then copy the /exec Web App URL.
 *   5. Paste that URL into More -> Free Access (Apps Script) in the app, OR add it as
 *      GitHub repository variable VITE_APPS_SCRIPT_DRIVE_URL so everyone gets free access automatically.
 *
 * Security: Every folder/file request verifies the item is inside ROOT_FOLDER_ID.
 * Files outside that folder can never be read through this script.
 */

var ROOT_FOLDER_ID = '1dY90BSO3f6pma6mN6-wQGjymOJieJU0m';
var MAX_DIRECT_FILE_BYTES = 28 * 1024 * 1024; // ~28 MB safe limit under Apps Script response caps

function doGet(e) {
  var params = (e && e.parameter) || {};
  var action = String(params.action || 'ping').toLowerCase();

  try {
    if (action === 'ping') {
      var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
      return jsonOut({
        ok: true,
        rootFolderId: ROOT_FOLDER_ID,
        rootFolderName: root.getName(),
      });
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

function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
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
