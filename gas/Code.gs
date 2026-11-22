const SHEET_ID = "1Y6CyKLqJg2iR_YJa4WmaF6m3f771bmFuASqxVCXQxIw";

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
  if (Array.isArray(body.trips)) {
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
      (x.images || []).forEach((img) => {
        const fid = extractDriveFileId_(img.driveUrl);
        if (fid) currentDriveFileIds.add(fid);
      });
      return {
        ...x,
        imagesJson: JSON.stringify((x.images || []).map((img) => ({ id: img.id, typeHint: img.typeHint, name: img.name, driveUrl: img.driveUrl })))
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
