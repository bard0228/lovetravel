import assert from "node:assert/strict";
import { build } from "esbuild";
import path from "node:path";
import { pathToFileURL } from "node:url";

// 動態編譯 TS 模組供 Node 直接驗證（零額外測試框架依賴）
async function loadTsModule(relPath) {
  const outfile = `/tmp/lovetravel_test_${path.basename(relPath, ".ts")}.mjs`;
  await build({
    entryPoints: [path.resolve(relPath)],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
  });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

// 合成一份含標準 Little-Endian EXIF GPS IFD 的 JPEG（35°40'52.45"N, 139°46'1.65"E）
function createSyntheticJpegWithGps() {
  const buf = new ArrayBuffer(256);
  const view = new DataView(buf);
  let p = 0;
  // SOI
  view.setUint16(p, 0xffd8, false); p += 2;
  // APP1 marker + length
  view.setUint16(p, 0xffe1, false); p += 2;
  view.setUint16(p, 200, false); p += 2;
  // "Exif\0\0"
  view.setUint32(p, 0x45786966, false); p += 4;
  view.setUint16(p, 0x0000, false); p += 2;

  const tiff = p;
  // "II" little endian + 42 + offset to IFD0 (8)
  view.setUint16(tiff, 0x4949, false);
  view.setUint16(tiff + 2, 42, true);
  view.setUint32(tiff + 4, 8, true);

  // IFD0 at tiff + 8: 1 entry (GPSInfoIFDPointer = 0x8825) -> offset 26
  const ifd0 = tiff + 8;
  view.setUint16(ifd0, 1, true);
  view.setUint16(ifd0 + 2, 0x8825, true);
  view.setUint16(ifd0 + 4, 4, true);
  view.setUint32(ifd0 + 6, 1, true);
  view.setUint32(ifd0 + 10, 26, true);
  view.setUint32(ifd0 + 14, 0, true);

  // GPS IFD at tiff + 26: 4 entries
  const gps = tiff + 26;
  view.setUint16(gps, 4, true);
  const latValOff = 80;
  const lngValOff = 104;

  // Entry 0: GPSLatitudeRef = 'N'
  view.setUint16(gps + 2, 0x0001, true);
  view.setUint16(gps + 4, 2, true);
  view.setUint32(gps + 6, 2, true);
  view.setUint8(gps + 10, "N".charCodeAt(0));

  // Entry 1: GPSLatitude -> latValOff
  view.setUint16(gps + 14, 0x0002, true);
  view.setUint16(gps + 16, 5, true);
  view.setUint32(gps + 18, 3, true);
  view.setUint32(gps + 22, latValOff, true);

  // Entry 2: GPSLongitudeRef = 'E'
  view.setUint16(gps + 26, 0x0003, true);
  view.setUint16(gps + 28, 2, true);
  view.setUint32(gps + 30, 2, true);
  view.setUint8(gps + 34, "E".charCodeAt(0));

  // Entry 3: GPSLongitude -> lngValOff
  view.setUint16(gps + 38, 0x0004, true);
  view.setUint16(gps + 40, 5, true);
  view.setUint32(gps + 42, 3, true);
  view.setUint32(gps + 46, lngValOff, true);

  // Write DMS rationals: 35, 40, 5245/100
  view.setUint32(tiff + latValOff, 35, true); view.setUint32(tiff + latValOff + 4, 1, true);
  view.setUint32(tiff + latValOff + 8, 40, true); view.setUint32(tiff + latValOff + 12, 1, true);
  view.setUint32(tiff + latValOff + 16, 5245, true); view.setUint32(tiff + latValOff + 20, 100, true);

  // Write DMS rationals: 139, 46, 165/100
  view.setUint32(tiff + lngValOff, 139, true); view.setUint32(tiff + lngValOff + 4, 1, true);
  view.setUint32(tiff + lngValOff + 8, 46, true); view.setUint32(tiff + lngValOff + 12, 1, true);
  view.setUint32(tiff + lngValOff + 16, 165, true); view.setUint32(tiff + lngValOff + 20, 100, true);

  return buf;
}

const exif = await loadTsModule("src/utils/exif.ts");
const ai = await loadTsModule("src/services/aiService.ts");

// 1. EXIF GPS 提取驗證
const gps = exif.extractExifGpsFromBuffer(createSyntheticJpegWithGps());
assert.equal(gps, "35.681236, 139.767125", "EXIF GPS 解析應精準提取東京車站座標");
assert.equal(exif.extractExifGpsFromBuffer(new ArrayBuffer(16)), null, "非 JPEG 應安全回傳 null");

// 2. Gemini 思考檔位驗證
assert.equal(ai.getThinkingBudgetForMode("fast"), 0);
assert.equal(ai.getThinkingBudgetForMode("balance"), 2048);
assert.equal(ai.getThinkingBudgetForMode("hard"), 8192);

// 3. AI JSON 解析與逐項 / 單筆拆帳驗證
const mockRaw = "```json\n" + JSON.stringify({
  items: [
    { title: "生茶", category: "吃喝", originalAmount: 150, originalCurrency: "JPY", merchant: "羅森", matchedImageIndices: [1] },
    { title: "炸雞君", category: "吃喝", originalAmount: 240, originalCurrency: "JPY", merchant: "羅森", matchedImageIndices: [] },
  ],
  imageTypes: ["receipt", "item"],
  inferredCoordinates: "35.6812, 139.7671",
  summary: "已自動記帳 2 筆・合計 JPY 390（羅森）",
}) + "\n```";

const parsed = ai.parseAiExpenseResponse(mockRaw, "JPY", 2);
assert.equal(parsed.items.length, 2);
assert.deepEqual(parsed.imageTypes, ["receipt", "item"]);

const dummyImages = [
  { id: "img_0", dataUrl: "data:image/jpeg;base64,AAA" },
  { id: "img_1", dataUrl: "data:image/jpeg;base64,BBB" },
];

// 3a. 預設逐項拆帳：收據照只掛第 1 筆，不重複複製到第 2 筆
const itemized = ai.buildExpensesFromAiResult({
  result: parsed,
  tripId: "trip_1",
  images: dummyImages,
  rates: { JPY: 0.21 },
  resolvedCoordinates: undefined,
  singleMode: false,
  nowMs: 1700000000000,
});
assert.equal(itemized.length, 2);
assert.equal(itemized[0].images.length, 2, "收據與配對實物照掛在第 1 筆");
assert.equal(itemized[1].images.length, 0, "第 2 筆不重複掛載照片");
assert.equal(itemized[0].coordinates, "35.6812, 139.7671", "無 EXIF/手機 GPS 時應採用 AI 推估座標");

// 3b. 單筆消費彙總開關：合併為 1 筆且附全部照片
const single = ai.buildExpensesFromAiResult({
  result: parsed,
  tripId: "trip_1",
  images: dummyImages,
  rates: { JPY: 0.21 },
  resolvedCoordinates: "35.681236, 139.767125",
  singleMode: true,
  nowMs: 1700000000000,
});
assert.equal(single.length, 1);
assert.equal(single[0].originalAmount, 390);
assert.equal(single[0].images.length, 2);
assert.equal(single[0].coordinates, "35.681236, 139.767125", "有 EXIF/手機 GPS 時優先覆蓋 AI 推估");

console.log("PASS verify_ai_logic: EXIF GPS + Gemini Thinking + Itemized/Single Mode all verified.");
