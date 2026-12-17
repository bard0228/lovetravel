const SHEET_ID = "1Y6CyKLqJg2iR_YJa4WmaF6m3f771bmFuASqxVCXQxIw";
const ROOT_DRIVE_FOLDER_ID = "1lrsvdUMecQYx_OPLjM_lXmFg6DPR8bBo";

function verifyToken_(providedToken) {
  const expected = PropertiesService.getScriptProperties().getProperty("SYNC_TOKEN");
  if (!expected) return true;
  return String(providedToken || "") === String(expected);
}

function unauthorizedResponse_() {
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "unauthorized" }))
    .setMimeType(ContentService.MimeType.JSON);
}

function extractDriveFileId_(url) {
  if (!url) return null;
  const m = String(url).match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([a-zA-Z0-9_-]{25,})/);
  return m ? m[1] : null;
}

function sanitizeSheetCell_(val) {
  if (val === undefined || val === null) return "";
  if (typeof val === "number" || typeof val === "boolean") return val;
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s) && isNaN(Number(s))) {
    return "'" + s;
  }
  return s;
}

function getOrCreateSubFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function uploadDataUrlToDrive_(tripMap, tripId, img) {
  try {
    if (!img || !img.dataUrl || !String(img.dataUrl).startsWith("data:")) return null;
    const match = String(img.dataUrl).match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    const mimeType = match[1] || "image/jpeg";
    const bytes = Utilities.base64Decode(match[2]);
    const ext = mimeType.indexOf("png") >= 0 ? "png" : "jpg";
    const fileName = (img.name && String(img.name).trim()) || ((img.id || ("photo_" + Date.now())) + "." + ext);

    const rootFolder = DriveApp.getFolderById(ROOT_DRIVE_FOLDER_ID);
    const trip = tripMap[tripId];
    let tripFolder = null;
    if (trip && trip.driveFolderId) {
      try { tripFolder = DriveApp.getFolderById(trip.driveFolderId); } catch (_) {}
    }
    if (!tripFolder) {
      const folderName = trip ? ((trip.startDate || "").slice(0, 7) + "_" + (trip.name || tripId)) : ("trip_" + (tripId || "default"));
      tripFolder = getOrCreateSubFolder_(rootFolder, folderName);
    }
    const photosFolder = getOrCreateSubFolder_(tripFolder, "photos");
    const blob = Utilities.newBlob(bytes, mimeType, fileName);
    const file = photosFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return "https://drive.google.com/file/d/" + file.getId() + "/view";
  } catch (_) {
    return null;
  }
}

function doGet(e) {
  const token = e && e.parameter ? e.parameter.token : "";
  if (!verifyToken_(token)) return unauthorizedResponse_();

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const trips = readSheetObjects_(ss.getSheetByName("Trips"));
  const expenses = readSheetObjects_(ss.getSheetByName("Expenses")).map((row) => {
    let images = [];
    try { images = JSON.parse(row.imagesJson || "[]"); } catch (_) {}
    return {
      id: row.id,
      tripId: row.tripId,
      date: row.date,
      time: row.time || undefined,
      category: row.category || "其他",
      title: row.title,
      merchant: row.merchant || undefined,
      originalAmount: Number(row.originalAmount) || 0,
      originalCurrency: row.originalCurrency || "JPY",
      exchangeRate: Number(row.exchangeRate) || 1,
      amountTwd: Number(row.amountTwd) || 0,
      paymentMethod: row.paymentMethod || "信用卡",
      coordinates: row.coordinates || undefined,
      notes: row.notes || undefined,
      images,
      createdAt: Number(row.createdAt) || 0,
    };
  });
  return ContentService.createTextOutput(JSON.stringify({ trips, expenses }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  if (!verifyToken_(body.token)) return unauthorizedResponse_();

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const tripMap = {};
  if (Array.isArray(body.trips)) {
    body.trips.forEach((t) => { if (t && t.id) tripMap[t.id] = t; });
    writeSheetObjects_(ss.getSheetByName("Trips"),
      ["id","name","destination","defaultCurrency","budgetTwd","startDate","endDate","driveFolderId","updatedAt"],
      body.trips
    );
  }
  if (Array.isArray(body.expenses)) {
    const oldRows = readSheetObjects_(ss.getSheetByName("Expenses"));
    const oldDriveFileIds = new Set();
    oldRows.forEach((row) => {
      try {
        const imgs = JSON.parse(row.imagesJson || "[]");
        imgs.forEach((img) => {
          const fid = extractDriveFileId_(img.driveUrl);
          if (fid) oldDriveFileIds.add(fid);
        });
      } catch (_) {}
    });

    const currentDriveFileIds = new Set();
    const rows = body.expenses.map((x) => {
      const processedImages = (x.images || []).map((img) => {
        let driveUrl = img.driveUrl;
        if (!driveUrl && img.dataUrl) {
          driveUrl = uploadDataUrlToDrive_(tripMap, x.tripId, img) || undefined;
        }
        const fid = extractDriveFileId_(driveUrl);
        if (fid) currentDriveFileIds.add(fid);
        return { id: img.id, typeHint: img.typeHint, name: img.name, driveUrl };
      });
      return {
        ...x,
        imagesJson: JSON.stringify(processedImages)
      };
    });

    oldDriveFileIds.forEach((fileId) => {
      if (!currentDriveFileIds.has(fileId)) {
        try {
          DriveApp.getFileById(fileId).setTrashed(true);
        } catch (_) {}
      }
    });

    writeSheetObjects_(ss.getSheetByName("Expenses"),
      ["id","tripId","date","time","category","title","merchant","originalAmount","originalCurrency","exchangeRate","amountTwd","paymentMethod","coordinates","notes","imagesJson","createdAt"],
      rows
    );
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function readSheetObjects_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = r[i]; });
    return obj;
  });
}

function writeSheetObjects_(sheet, headers, items) {
  sheet.clearContents();
  const rows = [headers].concat(
    items.map((item) => headers.map((h) => sanitizeSheetCell_(item[h])))
  );
  sheet.getRange(1, 1, rows.length, headers.length).setValues(rows);
}
