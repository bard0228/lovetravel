import {
  AiEngineConfig,
  AiEngineProvider,
  AiThinkingMode,
  AiThinkingTier,
  CategoryType,
  CompressedImage,
  ExpenseItem,
  PaymentMethod,
} from "../types";
import { SUPPORTED_CURRENCIES } from "../utils/currencies";
import { getTaiwanTimeInfo } from "../utils/taiwanTime";

export const KEY_AI_CONFIG = "lovetravel_ai_config_v1";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export const THINKING_TIERS = ["minimal", "low", "medium", "high", "xhigh"] as const;

export const MODEL_THINKING_TIERS: Record<string, readonly AiThinkingTier[]> = {
  "gemini-helium": ["minimal", "low", "medium", "high", "xhigh"],
  "gemini-3.8-flash": ["low", "medium", "high"],
  "gemini-4-hydrogen": ["low", "medium", "high"],
};

export const UNKNOWN_MODEL_NOTICE = "未收錄此模型檔位表，將以伺服器驗證為準";

export interface ThinkingTierClampResult {
  normalizedModel: string;
  matchedModelPrefix: string | null;
  desiredTier: string;
  effectiveTier: string;
  adjusted: boolean;
  reason: "supported" | "clamped" | "unknown" | "custom";
  message: string;
}

export function normalizeModelName(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeThinkingTier(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isStandardThinkingTier(value: string): value is AiThinkingTier {
  return (THINKING_TIERS as readonly string[]).includes(value);
}

export function mapLegacyThinkingModeToTier(mode: AiThinkingMode): AiThinkingTier {
  switch (mode) {
    case "fast":
      return "minimal";
    case "hard":
      return "high";
    case "balance":
    default:
      return "medium";
  }
}

export function mapThinkingTierToLegacyMode(tier: string): AiThinkingMode {
  const norm = normalizeThinkingTier(tier);
  if (norm === "minimal" || norm === "low") return "fast";
  if (norm === "high" || norm === "xhigh") return "hard";
  return "balance";
}

export function findSupportedTiersForModel(
  model: string
): { prefix: string; tiers: readonly AiThinkingTier[] } | null {
  const normModel = normalizeModelName(model);
  if (!normModel) return null;
  const entries = Object.entries(MODEL_THINKING_TIERS).sort((a, b) => b[0].length - a[0].length);
  for (const [prefix, tiers] of entries) {
    if (normModel.startsWith(prefix)) {
      return { prefix, tiers };
    }
  }
  return null;
}

export function clampThinkingTierForModel(
  model: string,
  desiredTier: string
): ThinkingTierClampResult {
  const normalizedModel = normalizeModelName(model) || DEFAULT_GEMINI_MODEL;
  const normDesired = normalizeThinkingTier(desiredTier) || "medium";
  const matched = findSupportedTiersForModel(normalizedModel);

  if (!matched) {
    return {
      normalizedModel,
      matchedModelPrefix: null,
      desiredTier: normDesired,
      effectiveTier: normDesired,
      adjusted: false,
      reason: "unknown",
      message: UNKNOWN_MODEL_NOTICE,
    };
  }

  if (!isStandardThinkingTier(normDesired)) {
    return {
      normalizedModel,
      matchedModelPrefix: matched.prefix,
      desiredTier: normDesired,
      effectiveTier: normDesired,
      adjusted: false,
      reason: "custom",
      message: "自訂思考檔位將以伺服器驗證為準",
    };
  }

  if (matched.tiers.includes(normDesired)) {
    return {
      normalizedModel,
      matchedModelPrefix: matched.prefix,
      desiredTier: normDesired,
      effectiveTier: normDesired,
      adjusted: false,
      reason: "supported",
      message: "",
    };
  }

  const desiredIdx = THINKING_TIERS.indexOf(normDesired);
  const sortedCandidates = [...matched.tiers].sort(
    (a, b) => THINKING_TIERS.indexOf(a) - THINKING_TIERS.indexOf(b)
  );
  // 距離相等時採降檔優先：由低到高掃描，僅在距離嚴格更小時替換
  let bestTier: AiThinkingTier = sortedCandidates[0];
  let bestDist = Math.abs(THINKING_TIERS.indexOf(bestTier) - desiredIdx);
  for (let i = 1; i < sortedCandidates.length; i++) {
    const candidate = sortedCandidates[i];
    const dist = Math.abs(THINKING_TIERS.indexOf(candidate) - desiredIdx);
    if (dist < bestDist) {
      bestDist = dist;
      bestTier = candidate;
    }
  }

  return {
    normalizedModel,
    matchedModelPrefix: matched.prefix,
    desiredTier: normDesired,
    effectiveTier: bestTier,
    adjusted: true,
    reason: "clamped",
    message: `${normalizedModel} 不支援 ${normDesired}，已自動調整為 ${bestTier}`,
  };
}

export const OPENROUTER_FREE_VISION_MODELS = [
  "google/gemma-3-27b-it:free",
  "qwen/qwen2.5-vl-72b-instruct:free",
  "meta-llama/llama-3.2-11b-vision-instruct:free",
  "openrouter/free",
] as const;

export const DEFAULT_AI_CONFIG: AiEngineConfig = {
  geminiApiKey: "",
  geminiModel: DEFAULT_GEMINI_MODEL,
  geminiThinkingMode: "balance",
  geminiThinkingLevel: "medium",
  geminiDesiredThinkingTier: "medium",
  openRouterApiKey: "",
  preferredProvider: "gemini",
};

export function loadAiConfig(): AiEngineConfig {
  try {
    const raw = localStorage.getItem(KEY_AI_CONFIG);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw);
    const geminiModel =
      typeof parsed.geminiModel === "string" && parsed.geminiModel.trim()
        ? parsed.geminiModel.trim()
        : DEFAULT_GEMINI_MODEL;
    const legacyMode: AiThinkingMode =
      parsed.geminiThinkingMode === "fast" ||
      parsed.geminiThinkingMode === "balance" ||
      parsed.geminiThinkingMode === "hard"
        ? parsed.geminiThinkingMode
        : "balance";
    const desiredTier =
      typeof parsed.geminiDesiredThinkingTier === "string" && parsed.geminiDesiredThinkingTier.trim()
        ? normalizeThinkingTier(parsed.geminiDesiredThinkingTier)
        : typeof parsed.geminiThinkingLevel === "string" && parsed.geminiThinkingLevel.trim()
          ? normalizeThinkingTier(parsed.geminiThinkingLevel)
          : mapLegacyThinkingModeToTier(legacyMode);
    const clamped = clampThinkingTierForModel(geminiModel, desiredTier);
    const effectiveTier =
      typeof parsed.geminiThinkingLevel === "string" && parsed.geminiThinkingLevel.trim()
        ? normalizeThinkingTier(parsed.geminiThinkingLevel)
        : clamped.effectiveTier;

    return {
      geminiApiKey: typeof parsed.geminiApiKey === "string" ? parsed.geminiApiKey : "",
      geminiModel,
      geminiThinkingMode: legacyMode,
      geminiThinkingLevel: effectiveTier,
      geminiDesiredThinkingTier: desiredTier,
      openRouterApiKey: typeof parsed.openRouterApiKey === "string" ? parsed.openRouterApiKey : "",
      preferredProvider: parsed.preferredProvider === "openrouter" ? "openrouter" : "gemini",
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(config: AiEngineConfig): void {
  const geminiModel = config.geminiModel.trim() || DEFAULT_GEMINI_MODEL;
  const desiredTier = normalizeThinkingTier(
    config.geminiDesiredThinkingTier ??
      config.geminiThinkingLevel ??
      mapLegacyThinkingModeToTier(config.geminiThinkingMode)
  );
  const clamped = clampThinkingTierForModel(geminiModel, desiredTier);
  const effectiveTier = clamped.effectiveTier;

  const normalized: AiEngineConfig = {
    geminiApiKey: config.geminiApiKey.trim(),
    geminiModel,
    geminiThinkingMode: mapThinkingTierToLegacyMode(effectiveTier),
    geminiThinkingLevel: effectiveTier,
    geminiDesiredThinkingTier: desiredTier || "medium",
    openRouterApiKey: config.openRouterApiKey.trim(),
    preferredProvider: config.preferredProvider,
  };
  localStorage.setItem(KEY_AI_CONFIG, JSON.stringify(normalized));
}

export function hasAnyAiKey(config: AiEngineConfig): boolean {
  return Boolean(config.geminiApiKey.trim() || config.openRouterApiKey.trim());
}

// 保留既有函式以維持舊測試與相容性
export function getThinkingBudgetForMode(mode: AiThinkingMode): number {
  switch (mode) {
    case "fast":
      return 0;
    case "hard":
      return 8192;
    case "balance":
    default:
      return 2048;
  }
}

export function resolveEffectiveThinkingLevel(config: Pick<
  AiEngineConfig,
  "geminiModel" | "geminiThinkingMode" | "geminiThinkingLevel" | "geminiDesiredThinkingTier"
>): ThinkingTierClampResult {
  const model = config.geminiModel.trim() || DEFAULT_GEMINI_MODEL;
  const desiredTier =
    config.geminiDesiredThinkingTier?.trim() ||
    config.geminiThinkingLevel?.trim() ||
    mapLegacyThinkingModeToTier(config.geminiThinkingMode);
  return clampThinkingTierForModel(model, desiredTier);
}

export function buildGeminiGenerationConfig(
  modeOrTier: AiThinkingMode | string,
  includeThinking = true,
  model?: string
): Record<string, unknown> {
  const rawDesired =
    modeOrTier === "fast" || modeOrTier === "balance" || modeOrTier === "hard"
      ? mapLegacyThinkingModeToTier(modeOrTier)
      : normalizeThinkingTier(modeOrTier);
  const effectiveTier = model
    ? clampThinkingTierForModel(model, rawDesired).effectiveTier
    : rawDesired || "medium";

  const base: Record<string, unknown> = {
    temperature: effectiveTier === "high" || effectiveTier === "xhigh" ? 0.2 : 0.1,
    responseMimeType: "application/json",
  };
  if (includeThinking && effectiveTier) {
    base.thinkingConfig = {
      thinkingLevel: effectiveTier,
    };
  }
  return base;
}

export interface ConnectionTestResult {
  ok: boolean;
  provider: AiEngineProvider;
  model: string;
  latencyMs: number;
  message: string;
}

export function buildGeminiEndpoints(model: string, apiKey: string): string[] {
  const m = encodeURIComponent(model.trim() || DEFAULT_GEMINI_MODEL);
  const k = encodeURIComponent(apiKey.trim());
  const vertex = `https://aiplatform.googleapis.com/v1/publishers/google/models/${m}:generateContent?key=${k}`;
  const studio = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${k}`;
  return apiKey.trim().startsWith("AQ.") ? [vertex, studio] : [studio, vertex];
}

async function testGeminiConnection(config: AiEngineConfig): Promise<ConnectionTestResult> {
  const model = config.geminiModel.trim() || DEFAULT_GEMINI_MODEL;
  const apiKey = config.geminiApiKey.trim();
  const clamped = resolveEffectiveThinkingLevel(config);
  const effectiveTier = clamped.effectiveTier;
  const start = Date.now();
  const endpoints = buildGeminiEndpoints(model, apiKey);

  const sendReq = async (endpoint: string, includeThinking: boolean) => {
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: "Reply OK" }] }],
      generationConfig: {
        maxOutputTokens: 16,
        ...(includeThinking && effectiveTier
          ? { thinkingConfig: { thinkingLevel: effectiveTier } }
          : {}),
      },
    };
    return fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  };

  let lastStatus = 0;
  let lastErr = "網路異常";
  try {
    for (const endpoint of endpoints) {
      let res = await sendReq(endpoint, true);
      if (res.status === 400) {
        res = await sendReq(endpoint, false);
      }
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          provider: "gemini",
          model,
          latencyMs,
          message: `Gemini 連線成功（${model}・${effectiveTier.toUpperCase()}・${latencyMs}ms）`,
        };
      }
      lastStatus = res.status;
      lastErr = extractErrorMessage(await res.text());
    }
    return {
      ok: false,
      provider: "gemini",
      model,
      latencyMs: Date.now() - start,
      message: `Gemini 連線失敗 (${lastStatus})：${lastErr}`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: "gemini",
      model,
      latencyMs: Date.now() - start,
      message: `Gemini 網路異常：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function testOpenRouterConnection(config: AiEngineConfig): Promise<ConnectionTestResult> {
  const apiKey = config.openRouterApiKey.trim();
  const start = Date.now();
  let lastError = "無法連線至 OpenRouter 免費模型";

  for (const model of OPENROUTER_FREE_VISION_MODELS) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://bard0228.github.io/lovetravel/",
          "X-Title": "LoveTravel Ledger",
        },
        body: JSON.stringify({
          model,
          max_tokens: 16,
          messages: [{ role: "user", content: "Reply OK" }],
        }),
      });

      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          provider: "openrouter",
          model,
          latencyMs,
          message: `OpenRouter 連線成功（${model}・${latencyMs}ms）`,
        };
      }

      const errText = await res.text();
      lastError = `(${res.status}) ${extractErrorMessage(errText)}`;
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          provider: "openrouter",
          model,
          latencyMs,
          message: `OpenRouter 金鑰無效或權限不足：${lastError}`,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    provider: "openrouter",
    model: OPENROUTER_FREE_VISION_MODELS[0],
    latencyMs: Date.now() - start,
    message: `OpenRouter 連線失敗：${lastError}`,
  };
}

export async function testAiConnections(config: AiEngineConfig): Promise<ConnectionTestResult[]> {
  if (window.LoveTravelAndroid?.testAiConnectionAsync) {
    try {
      const asyncRes = await new Promise<ConnectionTestResult[] | null>((resolve) => {
        const cbName = `__lvTestAiCb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const timer = window.setTimeout(() => {
          delete (window as unknown as Record<string, unknown>)[cbName];
          resolve(null);
        }, 25000);
        (window as unknown as Record<string, unknown>)[cbName] = (res: unknown) => {
          window.clearTimeout(timer);
          delete (window as unknown as Record<string, unknown>)[cbName];
          resolve(Array.isArray(res) ? (res as ConnectionTestResult[]) : null);
        };
        window.LoveTravelAndroid?.testAiConnectionAsync?.(JSON.stringify(config), cbName);
      });
      if (asyncRes) return asyncRes;
    } catch {
      // 若非同步橋接異常則退回同步或前端 fetch
    }
  }
  if (window.LoveTravelAndroid?.testAiConnection) {
    try {
      const raw = window.LoveTravelAndroid.testAiConnection(JSON.stringify(config));
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as ConnectionTestResult[];
      }
    } catch {
      // 若橋接異常則退回前端 fetch
    }
  }
  const results: ConnectionTestResult[] = [];
  if (config.geminiApiKey.trim()) {
    results.push(await testGeminiConnection(config));
  }
  if (config.openRouterApiKey.trim()) {
    results.push(await testOpenRouterConnection(config));
  }
  return results;
}

function extractErrorMessage(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    const msg = parsed?.error?.message || parsed?.message || raw;
    return String(msg).slice(0, 140);
  } catch {
    return raw.slice(0, 140) || "未知錯誤";
  }
}

export interface AiParsedExpenseLine {
  title: string;
  category: CategoryType;
  originalAmount: number;
  originalCurrency: string;
  merchant?: string;
  date?: string;
  time?: string;
  paymentMethod?: PaymentMethod;
  notes?: string;
  matchedImageIndices?: number[];
}

export interface AiReceiptAnalysisResult {
  items: AiParsedExpenseLine[];
  imageTypes: Array<"receipt" | "item">;
  inferredCoordinates?: string;
  summary: string;
  providerUsed?: AiEngineProvider;
  modelUsed?: string;
}

const VALID_CATEGORIES: CategoryType[] = ["機票", "交通", "住宿", "吃喝", "購物", "其他"];
const VALID_PAYMENTS: PaymentMethod[] = ["信用卡", "現金", "行動支付", "其他"];

function buildReceiptPrompt(params: {
  defaultCurrency: string;
  todayStr: string;
  singleMode: boolean;
  existingCoordinates?: string;
  imageCount: number;
}): string {
  const modeRule = params.singleMode
    ? "請將所有照片與商品彙總為「單筆消費」（items 陣列長度為 1），title 填寫代表性的消費名稱，originalAmount 填寫總金額。"
    : "請將收據／發票上的每個獨立購買商品逐項拆解為獨立的消費項目（items 陣列每項代表一個商品，嚴禁合併為單一超市採購）。若無法辨識細項才合併為一筆。";

  const coordRule = params.existingCoordinates
    ? `已取得裝置或 EXIF 座標（${params.existingCoordinates}），inferredCoordinates 可留空字串。`
    : "目前無座標，請盡量根據收據上的商家名稱與分店地址推估 WGS 84 經緯度，格式為 \"lat, lng\"（例如 \"35.6812, 139.7671\"）；若無法判斷則回傳空字串。";

  return [
    "你是旅遊記帳 AI 助手。請分析附上的圖片（可能是收據、發票或實物照片，共 " + params.imageCount + " 張，索引從 0 開始），並嚴格只回傳 JSON 物件，不要加任何 markdown 說明。",
    modeRule,
    coordRule,
    `預設幣別：${params.defaultCurrency}（若圖片上有明確幣別如 JPY/USD/KRW/TWD/EUR/HKD/THB/SGD/GBP/AUD/CNY 請以圖片為準）。`,
    `預設日期：${params.todayStr}（格式 YYYY-MM-DD，若收據有明確日期時間請以收據為準）。`,
    "category 必須是以下之一：機票、交通、住宿、吃喝、購物、其他。",
    "paymentMethod 必須是以下之一：信用卡、現金、行動支付、其他。",
    "imageTypes 長度必須等於圖片張數，每個元素為 \"receipt\"（發票/收據）或 \"item\"（商品/食物實拍）。",
    "JSON 結構如下：",
    JSON.stringify({
      items: [
        {
          title: "品項名稱（繁體中文）",
          category: "吃喝",
          originalAmount: 1200,
          originalCurrency: params.defaultCurrency,
          merchant: "商家名稱",
          date: params.todayStr,
          time: "14:30",
          paymentMethod: "信用卡",
          notes: "簡短備註（可留空）",
          matchedImageIndices: [0],
        },
      ],
      imageTypes: ["receipt"],
      inferredCoordinates: "",
      summary: "簡短通知摘要，例如：已記帳 3 筆・合計 JPY 2,480（羅森超商）",
    }),
  ].join("\n");
}

function stripDataUrlPrefix(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: "image/jpeg", base64: dataUrl };
}

export function parseAiExpenseResponse(
  rawText: string,
  fallbackCurrency: string,
  imageCount: number
): AiReceiptAnalysisResult {
  let cleaned = rawText.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) cleaned = fenced[1].trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  const parsed = JSON.parse(cleaned);
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const todayStr = getTaiwanTimeInfo().dateStr;

  const items: AiParsedExpenseLine[] = rawItems
    .map((it: Record<string, unknown>) => {
      const cat = VALID_CATEGORIES.includes(it.category as CategoryType)
        ? (it.category as CategoryType)
        : "其他";
      const pm = VALID_PAYMENTS.includes(it.paymentMethod as PaymentMethod)
        ? (it.paymentMethod as PaymentMethod)
        : "信用卡";
      const amt = Number(it.originalAmount);
      const curr =
        typeof it.originalCurrency === "string" && it.originalCurrency.trim()
          ? it.originalCurrency.trim().toUpperCase()
          : fallbackCurrency;
      return {
        title: String(it.title || "").trim() || "未命名消費",
        category: cat,
        originalAmount: Number.isFinite(amt) && amt >= 0 ? amt : 0,
        originalCurrency: curr,
        merchant: typeof it.merchant === "string" ? it.merchant.trim() || undefined : undefined,
        date:
          typeof it.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(it.date.trim())
            ? it.date.trim()
            : todayStr,
        time:
          typeof it.time === "string" && /^\d{2}:\d{2}$/.test(it.time.trim())
            ? it.time.trim()
            : undefined,
        paymentMethod: pm,
        notes: typeof it.notes === "string" ? it.notes.trim() || undefined : undefined,
        matchedImageIndices: Array.isArray(it.matchedImageIndices)
          ? it.matchedImageIndices
              .map((n: unknown) => Number(n))
              .filter((n: number) => Number.isInteger(n) && n >= 0 && n < imageCount)
          : undefined,
      };
    })
    .filter((it: AiParsedExpenseLine) => Boolean(it.title));

  if (items.length === 0) {
    throw new Error("AI 未回傳任何有效消費品項");
  }

  const rawTypes = Array.isArray(parsed.imageTypes) ? parsed.imageTypes : [];
  const imageTypes: Array<"receipt" | "item"> = Array.from({ length: imageCount }, (_, idx) =>
    rawTypes[idx] === "receipt" ? "receipt" : "item"
  );

  const inferredCoordinates =
    typeof parsed.inferredCoordinates === "string" &&
    /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(parsed.inferredCoordinates.trim())
      ? parsed.inferredCoordinates.trim()
      : undefined;

  const totalAmt = items.reduce((sum, i) => sum + i.originalAmount, 0);
  const firstCurr = items[0].originalCurrency;
  const merchantLabel = items[0].merchant ? `（${items[0].merchant}）` : "";
  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim()
      : `已自動記帳 ${items.length} 筆・合計 ${firstCurr} ${totalAmt.toLocaleString()}${merchantLabel}`;

  return {
    items,
    imageTypes,
    inferredCoordinates,
    summary,
  };
}

async function analyzeWithGemini(
  config: AiEngineConfig,
  images: CompressedImage[],
  prompt: string,
  fallbackCurrency: string
): Promise<AiReceiptAnalysisResult> {
  const model = config.geminiModel.trim() || DEFAULT_GEMINI_MODEL;
  const endpoints = buildGeminiEndpoints(model, config.geminiApiKey);

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const img of images) {
    if (!img.dataUrl) continue;
    const { mimeType, base64 } = stripDataUrlPrefix(img.dataUrl);
    parts.push({
      inlineData: {
        mimeType,
        data: base64,
      },
    });
  }

  const clampedThinking = resolveEffectiveThinkingLevel(config);
  const sendReq = async (endpoint: string, includeThinking: boolean) =>
    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: buildGeminiGenerationConfig(
          clampedThinking.desiredTier,
          includeThinking,
          model
        ),
      }),
    });

  let lastErr = "Gemini 無法連線";
  for (const endpoint of endpoints) {
    let res = await sendReq(endpoint, true);
    if (res.status === 400) {
      res = await sendReq(endpoint, false);
    }
    if (res.ok) {
      const data = await res.json();
      const textParts =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text || "")
          .join("\n") || "";
      const parsed = parseAiExpenseResponse(textParts, fallbackCurrency, images.length);
      return { ...parsed, providerUsed: "gemini", modelUsed: model };
    }
    lastErr = `Gemini 失敗 (${res.status}): ${extractErrorMessage(await res.text())}`;
  }
  throw new Error(lastErr);
}

async function analyzeWithOpenRouter(
  config: AiEngineConfig,
  images: CompressedImage[],
  prompt: string,
  fallbackCurrency: string
): Promise<AiReceiptAnalysisResult> {
  const content: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  for (const img of images) {
    if (!img.dataUrl) continue;
    content.push({
      type: "image_url",
      image_url: { url: img.dataUrl },
    });
  }

  let lastError = "OpenRouter 所有免費視覺模型皆暫時無法回應";
  for (const model of OPENROUTER_FREE_VISION_MODELS) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.openRouterApiKey.trim()}`,
          "HTTP-Referer": "https://bard0228.github.io/lovetravel/",
          "X-Title": "LoveTravel Ledger",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content }],
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        lastError = `${model} (${res.status}): ${extractErrorMessage(errText)}`;
        if (res.status === 401 || res.status === 403) {
          throw new Error(lastError);
        }
        continue;
      }
      const data = await res.json();
      const text = String(data?.choices?.[0]?.message?.content || "");
      const parsed = parseAiExpenseResponse(text, fallbackCurrency, images.length);
      return { ...parsed, providerUsed: "openrouter", modelUsed: model };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(lastError);
}

export async function analyzeReceiptImages(params: {
  config: AiEngineConfig;
  images: CompressedImage[];
  defaultCurrency: string;
  singleMode: boolean;
  existingCoordinates?: string;
}): Promise<AiReceiptAnalysisResult> {
  const { config, images, defaultCurrency, singleMode, existingCoordinates } = params;
  if (!images.length) {
    throw new Error("未提供任何照片");
  }
  const prompt = buildReceiptPrompt({
    defaultCurrency,
    todayStr: getTaiwanTimeInfo().dateStr,
    singleMode,
    existingCoordinates,
    imageCount: images.length,
  });

  const order: AiEngineProvider[] = [];
  if (config.preferredProvider === "openrouter") {
    if (config.openRouterApiKey.trim()) order.push("openrouter");
    if (config.geminiApiKey.trim()) order.push("gemini");
  } else {
    if (config.geminiApiKey.trim()) order.push("gemini");
    if (config.openRouterApiKey.trim()) order.push("openrouter");
  }

  if (order.length === 0) {
    throw new Error("尚未設定 Gemini 或 OpenRouter API 金鑰");
  }

  const errors: string[] = [];
  for (const provider of order) {
    try {
      if (provider === "gemini") {
        return await analyzeWithGemini(config, images, prompt, defaultCurrency);
      }
      return await analyzeWithOpenRouter(config, images, prompt, defaultCurrency);
    } catch (err) {
      errors.push(`${provider}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(errors.join(" | "));
}

export function buildExpensesFromAiResult(params: {
  result: AiReceiptAnalysisResult;
  tripId: string;
  images: CompressedImage[];
  rates: Record<string, number>;
  resolvedCoordinates?: string;
  singleMode: boolean;
  nowMs?: number;
}): ExpenseItem[] {
  const { result, tripId, images, rates, resolvedCoordinates, singleMode } = params;
  const nowMs = params.nowMs ?? Date.now();
  const finalCoords = resolvedCoordinates || result.inferredCoordinates || undefined;

  const taggedImages: CompressedImage[] = images.map((img, idx) => ({
    ...img,
    typeHint: result.imageTypes[idx] || img.typeHint || "item",
  }));

  if (singleMode) {
    const first = result.items[0];
    const totalAmount =
      result.items.length === 1
        ? first.originalAmount
        : result.items.reduce((sum, it) => sum + it.originalAmount, 0);
    const curr = first.originalCurrency;
    const rate = rates[curr] ?? SUPPORTED_CURRENCIES[curr]?.defaultRate ?? 1;
    const title =
      result.items.length === 1
        ? first.title
        : `${first.merchant || first.title} 等 ${result.items.length} 項`;

    return [
      {
        id: `exp_${nowMs}_0`,
        tripId,
        title,
        category: first.category,
        originalAmount: totalAmount,
        originalCurrency: curr,
        exchangeRate: rate,
        amountTwd: Math.round(totalAmount * rate),
        date: first.date || getTaiwanTimeInfo().dateStr,
        time: first.time,
        merchant: first.merchant,
        paymentMethod: first.paymentMethod || "信用卡",
        coordinates: finalCoords,
        notes: first.notes,
        images: taggedImages,
        aiAnalysisSummary: result.summary,
        createdAt: nowMs,
      },
    ];
  }

  // 逐項拆解模式：收據照只放第 1 筆；實物照依 matchedImageIndices 掛載，未配對的也放第 1 筆
  const assignedImageIndices = new Set<number>();
  const perItemImages: CompressedImage[][] = result.items.map(() => []);

  taggedImages.forEach((img, imgIdx) => {
    if (img.typeHint === "receipt") {
      perItemImages[0].push(img);
      assignedImageIndices.add(imgIdx);
    }
  });

  result.items.forEach((line, itemIdx) => {
    (line.matchedImageIndices || []).forEach((imgIdx) => {
      if (!assignedImageIndices.has(imgIdx) && taggedImages[imgIdx]) {
        perItemImages[itemIdx].push(taggedImages[imgIdx]);
        assignedImageIndices.add(imgIdx);
      }
    });
  });

  taggedImages.forEach((img, imgIdx) => {
    if (!assignedImageIndices.has(imgIdx)) {
      perItemImages[0].push(img);
      assignedImageIndices.add(imgIdx);
    }
  });

  return result.items.map((line, idx) => {
    const rate = rates[line.originalCurrency] ?? SUPPORTED_CURRENCIES[line.originalCurrency]?.defaultRate ?? 1;
    return {
      id: `exp_${nowMs}_${idx}`,
      tripId,
      title: line.title,
      category: line.category,
      originalAmount: line.originalAmount,
      originalCurrency: line.originalCurrency,
      exchangeRate: rate,
      amountTwd: Math.round(line.originalAmount * rate),
      date: line.date || getTaiwanTimeInfo().dateStr,
      time: line.time,
      merchant: line.merchant,
      paymentMethod: line.paymentMethod || "信用卡",
      coordinates: finalCoords,
      notes: line.notes,
      images: perItemImages[idx],
      aiAnalysisSummary: idx === 0 ? result.summary : undefined,
      createdAt: nowMs + idx,
    };
  });
}
