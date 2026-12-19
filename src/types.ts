export type CategoryType = "機票" | "交通" | "住宿" | "吃喝" | "購物" | "其他";

export type PaymentMethod = "信用卡" | "現金" | "行動支付" | "其他";

export interface CompressedImage {
  id: string;
  dataUrl?: string; // Base64 or Drive thumbnail URL
  driveUrl?: string;
  originalSizeKb?: number;
  compressedSizeKb?: number;
  typeHint?: "item" | "receipt" | "general";
  name?: string;
}

export interface ExpenseItem {
  id: string;
  tripId: string;
  title: string;
  category: CategoryType;
  originalAmount: number;
  originalCurrency: string;
  exchangeRate: number;
  amountTwd: number;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  merchant?: string;
  paymentMethod: PaymentMethod;
  coordinates?: string; // WGS 84 "lat, lng"
  notes?: string;
  images: CompressedImage[];
  aiAnalysisSummary?: string;
  createdAt: number;
}

export interface Trip {
  id: string;
  name: string;
  destination: string;
  defaultCurrency: string;
  budgetTwd?: number | null;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  driveFolderId?: string;
  updatedAt?: string;
}

export interface GoogleUser {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  trips: Trip[];
  expenses: ExpenseItem[];
  exchangeRates?: Record<string, number>;
}

export type AiThinkingMode = "fast" | "balance" | "hard";
export type AiThinkingTier = "minimal" | "low" | "medium" | "high" | "xhigh";
export type AiEngineProvider = "gemini" | "openrouter";

export interface AiEngineConfig {
  geminiApiKey: string;
  geminiModel: string;
  geminiThinkingMode: AiThinkingMode;
  geminiThinkingLevel?: string;
  geminiDesiredThinkingTier?: string;
  openRouterApiKey: string;
  preferredProvider: AiEngineProvider;
}

export interface PendingAiDraft {
  id: string;
  tripId: string;
  images: CompressedImage[];
  coordinates?: string;
  singleMode: boolean;
  status: "analyzing" | "failed";
  errorMessage?: string;
  createdAt: number;
}

export interface LoveTravelAndroidBridge {
  isCompanionApp?: () => boolean;
  closeQuickAdd?: () => void;
  startBackgroundAnalysis?: (payloadJson: string) => void;
  consumePendingResults?: () => string;
  showNotification?: (title: string, body: string) => void;
  exportHtmlReport?: (filename: string, html: string) => void;
  testAiConnection?: (configJson: string) => string;
  testAiConnectionAsync?: (configJson: string, callbackName: string) => void;
}

declare global {
  interface Window {
    LoveTravelAndroid?: LoveTravelAndroidBridge;
  }
}

