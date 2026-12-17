# LoveTravel（旅記）專案交接與開發手冊 (`handoff.md`)

> 最後更新：2026-12-17（台灣時間 Asia/Taipei）  
> 適用對象：接手維護或擴充本專案的開發者與 AI 助理

---

## 1. 專案總覽與關鍵資源 ID
- **GitHub 倉庫**：`bard0228/lovetravel`（分支 `main` 推送後自動部署至 GitHub Pages）
- **Web PWA 網址**：`https://bard0228.github.io/lovetravel/`
- **Google Drive 根資料夾「玉子燒握壽司」**：`1lrsvdUMecQYx_OPLjM_lXmFg6DPR8bBo`
- **Google 試算表「旅記共用資料庫」**：`1Y6CyKLqJg2iR_YJa4WmaF6m3f771bmFuASqxVCXQxIw`（工作表：`Trips`、`Expenses`）
- **Android 簽章金鑰**：`android_debug.keystore`（Drive ID：`1sT5aDzab8MWRSto4IrgnXBI-_gkRtK87`，編譯前下載至 `~/.android/debug.keystore`，`storePassword`/`keyPassword` 均為 `android`，`keyAlias` 為 `androiddebugkey`）
- **目標裝置與設計風格**：Pixel 10 Pro（邏輯寬度 `412px`）、`liquid-glass-ui`（低飽和莫蘭迪淺底 `#eef2f7`、鼠尾草綠 `#5b8270`、零噪音介面、無裝置原生選單）

---

## 2. 系統架構（Web PWA + 輕量 Android 伴侶 APK）

### A. Web PWA（React 19 + Vite + Tailwind CSS v4 + Leaflet）
- `src/App.tsx`：主流程控制器。支援 `?mode=quickadd` 透明毛玻璃快記模式（跳過遠端 seed/GAS 拉取，直接讀本機 `IndexedDB` 秒開）、凍結頂部導覽列（`sticky`）、背景 AI 分析佇列與失敗草稿重試。
- `src/components/ExpenseFormModal.tsx`：新增/編輯消費表單。
  - 新增模式頂部提供「手動 / 自動」切換（`QuickAdd` 預設「自動」、主 App「+記一筆」預設「手動」），兩者固定等高無割裂感。
  - 自動模式支援「相簿選擇」「開啟相機」多圖上傳、縮圖預覽/補件/刪除、「視為單筆消費彙總」開關與「儲存紀錄」送出按鈕。
  - 手動與自動模式皆具備「歸戶旅程」手風琴選單；鎖定當下即時匯率並顯示。
- `src/components/SyncSettingsModal.tsx`：設定中心（固定等高分頁：`AI 辨識設定` / `雲端同步與備份`）。
  - API 金鑰僅存於手機本機 `localStorage`（`lovetravel_ai_config_v1`），絕不上傳雲端。
  - 支援 Gemini（自訂模型名 + `Fast / Balance / Hard` `thinkingConfig` + 自動偵測 `AQ.` Vertex AI Express 與 `AIza` AI Studio 端點）與 OpenRouter（自動路由 Free Vision 模型清單）。
  - 「連線測試」按鈕具 `連線中...` 禁用狀態；GAS 同步金鑰附顯示/隱藏眼睛按鈕，同步後跳出成功/失敗通知。
- `src/components/TripMapView.tsx`：足跡地圖（Leaflet + OSM）。
  - 正圓形編號 marker（數字居中不凸出）＋ 圓形正上方氣泡對話框顯示品項。
  - 依日期分組與分色，**同天**相鄰點以小腳印 SVG 連結，**跨天不連線但編號接續**。
  - 「xx / xx 筆」左方鉛筆按鈕可開啟順序調整視窗（上排日期、下方 2 條橫線把手長按拖曳＋互相推擠動畫，持久化於 `lovetravel_map_order_v1`）。
  - 點擊地圖任一點自動平滑捲動至底部卡片（高於底部 Dock）。
- `src/components/GlassSelect.tsx` / `GlassDatePicker.tsx`：自訂手風琴下拉選單與畫面置中日曆視窗（全面取代裝置原生 `<select>` / `<input type="date">`）。
- `src/components/MiniCalculator.tsx`：純手寫安全四則運算解析器（不依賴 `eval`/`Function`）。
- `src/utils/exif.ts`：純前端 JPEG EXIF GPS 解析器（壓縮前提取 → 無則抓手機 GPS → 仍無交由 AI 依收據地址推估）。
- `src/services/aiService.ts`：雙引擎 AI 呼叫、連線測試、逐項/單筆拆帳組裝。

### B. 輕量 Android 伴侶 APK（`android/`，純 Java，無肥大依賴）
- `MainActivity.java`：桌面主入口（圖示為去背小飛機＋錢袋搭配低飽和霧藍底 `#8BA5BE`），與 `QuickAddActivity` 共用同一份 WebView `localStorage` / `IndexedDB`。
- `QuickAddTileService.java`：通知下拉選單 Quick Settings Tile（純白 SVG 錢袋 `ic_money_bag.xml`），點擊後收合狀態列並開啟 `QuickAddActivity`。
- `QuickAddActivity.java`：透明毛玻璃背景（Android 12+ `FLAG_BLUR_BEHIND` + `blurBehindRadius=60`），啟用 `WebSettings.LOAD_CACHE_ELSE_NETWORK` 加速秒開 `?mode=quickadd`。
- `BaseWebActivity.java`：共用 WebView 設定、相簿多選與相機拍照、`shouldOverrideUrlLoading` 將所有非本 App 網域之外部連結（如 Google Maps 座標）交由裝置原生 App 開啟。
- `WebAppBridge.java`：`@JavascriptInterface` 橋接 `isCompanionApp`、`closeQuickAdd`、`startBackgroundAnalysis`、`consumePendingResults`、`showNotification`、`exportHtmlReport`（寫入 Downloads 並開啟）、`testAiConnection`（原生 `HttpURLConnection` 繞開 WebView CORS）。
- `AiAnalysisService.java`：Foreground Service 保活背景執行 Gemini / OpenRouter 視覺分析、寫入 `PendingStore` 並發送 Android 系統通知摘要。

### C. Google Apps Script（`gas/Code.gs`）
- 雙向同步 `Trips` / `Expenses` 工作表，並自動將手機新拍的 `dataUrl` base64 照片上傳至 Google Drive `玉子燒握壽司/<旅程>/photos/` 寫回 `driveUrl`；刪除消費時自動將廢棄 Drive 照片移至垃圾桶。

---

## 3. 建置與驗證指令
```bash
# 1. Web PWA 建置與單元回歸測試
npm install
npm run build
node tests/verify_ai_logic.mjs

# 2. Android 伴侶 APK 編譯（需先將共用金鑰放至 ~/.android/debug.keystore）
cd android
ANDROID_HOME=/opt/android-sdk gradle assembleDebug --no-daemon
# 產出位置：android/app/build/outputs/apk/debug/app-debug.apk
```
