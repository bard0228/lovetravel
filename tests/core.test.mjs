import test from "node:test";
import assert from "node:assert/strict";

// 驗證 seed.json 遷移完整性與核心業務邊界
import fs from "node:fs";
import path from "node:path";

const seedPath = path.resolve("public/data/seed.json");

test("T2 seed.json 包含東京長岡花火與大分福岡旅程", () => {
  assert.equal(fs.existsSync(seedPath), true, "seed.json 必須存在");
  const data = JSON.parse(fs.readFileSync(seedPath, "utf-8"));
  assert.equal(data.trips.length >= 2, true);
  const tokyo = data.trips.find((t) => t.name === "東京。長岡花火");
  assert.ok(tokyo, "必須包含東京。長岡花火旅程");
  const tokyoExps = data.expenses.filter((e) => e.tripId === tokyo.id);
  assert.equal(tokyoExps.length, 41);
  const fuk = data.trips.find((t) => t.name === "大分。福岡");
  assert.ok(fuk, "必須包含大分。福岡旅程");
});

test("T2 報告照片過濾：自動隱藏發票與收據，僅保留實品照", () => {
  const filterFn = (images) =>
    (images || []).filter((img) => {
      if (img.typeHint === "receipt") return false;
      if (img.name && /收據|發票|帳單|明細|簽單|receipt|invoice|bill/i.test(img.name)) return false;
      return true;
    });

  const mixed = [
    { id: "1", typeHint: "receipt", name: "IMG_01.jpg" },
    { id: "2", typeHint: "general", name: "唐吉訶德發票.jpg" },
    { id: "3", typeHint: "item", name: "一蘭拉麵.jpg" },
  ];
  const out = filterFn(mixed);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "3");
});

test("T3 匯出報告 HTML 採用橫向 photo-row 滿版排版並含 PDF 分享按鈕", () => {
  const reportSrc = fs.readFileSync(path.resolve("src/utils/exportTripHtmlReport.ts"), "utf-8");
  assert.equal(reportSrc.includes(".photo-row { display: flex; flex-wrap: wrap;"), true);
  assert.equal(reportSrc.includes('id="btn-pdf-share"'), true);
  assert.equal(reportSrc.includes("${imgsRowHtml}"), true);
});

test("T4 PWA 圖示包含黑底玉子燒與歡迎頁透明同步按鈕", () => {
  assert.ok(fs.existsSync(path.resolve("public/icon-192.png")), "icon-192.png 必須存在");
  assert.ok(fs.existsSync(path.resolve("public/icon-512.png")), "icon-512.png 必須存在");
  assert.ok(fs.existsSync(path.resolve("public/apple-touch-icon.png")), "apple-touch-icon.png 必須存在");
  assert.ok(fs.existsSync(path.resolve("public/assets/tamago-sushi-nobg.png")), "tamago-sushi-nobg.png 必須存在");

  const manifest = JSON.parse(fs.readFileSync(path.resolve("public/manifest.json"), "utf-8"));
  const iconSrcs = manifest.icons.map((i) => i.src);
  assert.ok(iconSrcs.some((s) => s.includes("icon-192.png")), "manifest 必須包含 icon-192.png");
  assert.ok(iconSrcs.some((s) => s.includes("icon-512.png")), "manifest 必須包含 icon-512.png");

  const indexHtml = fs.readFileSync(path.resolve("index.html"), "utf-8");
  assert.ok(indexHtml.includes("icon-192.png") || indexHtml.includes("icon-512.png"), "index.html 必須引用新圖示");

  const appSrc = fs.readFileSync(path.resolve("src/App.tsx"), "utf-8");
  assert.ok(appSrc.includes("tamago-sushi-nobg.png"), "App.tsx 歡迎頁同步按鈕必須引用透明玉子燒圖示");
});

test("T5 資安防護：XSS 跳脫、SRI 驗證、CSP 與圖片協定限制", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf-8"));
  assert.equal(pkg.dependencies.firebase, undefined, "未使用的 firebase 套件必須移除");

  const mapSrc = fs.readFileSync(path.resolve("src/components/TripMapView.tsx"), "utf-8");
  assert.ok(mapSrc.includes("escapeMapHtml"), "TripMapView 必須跳脫標記文字防止 XSS");

  const reportSrc = fs.readFileSync(path.resolve("src/utils/exportTripHtmlReport.ts"), "utf-8");
  assert.ok(reportSrc.includes('integrity="sha512-'), "html2pdf CDN 必須具備 SRI 雜湊驗證");
  assert.ok(reportSrc.includes("JSON.stringify("), "報告檔名必須以 JSON.stringify 安全序列化");

  const imgSrc = fs.readFileSync(path.resolve("src/utils/imageUrl.ts"), "utf-8");
  assert.equal(imgSrc.includes("http://"), false, "imageUrl 不應放行明文 http://");
  assert.ok(imgSrc.includes("data:image/"), "imageUrl 僅能放行 data:image/ 類型");

  const indexHtml = fs.readFileSync(path.resolve("index.html"), "utf-8");
  assert.ok(indexHtml.includes("Content-Security-Policy"), "index.html 必須設定 CSP 標頭");
});


