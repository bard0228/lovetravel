import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
  Wifi,
  XCircle,
} from "lucide-react";
import { AiEngineConfig, AiThinkingMode, ExpenseItem, Trip } from "../types";
import {
  ConnectionTestResult,
  DEFAULT_GEMINI_MODEL,
  hasAnyAiKey,
  loadAiConfig,
  saveAiConfig,
  testAiConnections,
} from "../services/aiService";
import { GlassModal } from "./GlassModal";

interface SyncSettingsModalProps {
  isOpen: boolean;
  initialTab?: "ai" | "sync";
  gasUrl: string;
  gasToken: string;
  trips: Trip[];
  expenses: ExpenseItem[];
  onSaveGasUrl: (url: string) => void;
  onSaveGasToken: (token: string) => void;
  onSyncNow: () => Promise<{ ok: boolean; message: string } | void>;
  onImportBackup: (trips: Trip[], expenses: ExpenseItem[]) => void;
  onAiConfigSaved?: (config: AiEngineConfig) => void;
  onClose: () => void;
}

const THINKING_MODES: Array<{ value: AiThinkingMode; label: string }> = [
  { value: "fast", label: "Fast" },
  { value: "balance", label: "Balance" },
  { value: "hard", label: "Hard" },
];

export const SyncSettingsModal: React.FC<SyncSettingsModalProps> = ({
  isOpen,
  initialTab = "ai",
  gasUrl,
  gasToken,
  trips,
  expenses,
  onSaveGasUrl,
  onSaveGasToken,
  onSyncNow,
  onImportBackup,
  onAiConfigSaved,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<"ai" | "sync">(initialTab);
  const [urlInput, setUrlInput] = useState(gasUrl);
  const [tokenInput, setTokenInput] = useState(gasToken);
  const [showGasToken, setShowGasToken] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [aiConfig, setAiConfig] = useState<AiEngineConfig>(() => loadAiConfig());
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOpenRouterKey, setShowOpenRouterKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResults, setTestResults] = useState<ConnectionTestResult[]>([]);
  const [saveNotice, setSaveNotice] = useState("");

  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setUrlInput(gasUrl);
      setTokenInput(gasToken);
      setAiConfig(loadAiConfig());
      setTestResults([]);
      setSaveNotice("");
    }
  }, [isOpen, initialTab, gasUrl, gasToken]);

  const handleSaveAi = () => {
    const normalized: AiEngineConfig = {
      ...aiConfig,
      geminiApiKey: aiConfig.geminiApiKey.trim(),
      geminiModel: aiConfig.geminiModel.trim() || DEFAULT_GEMINI_MODEL,
      openRouterApiKey: aiConfig.openRouterApiKey.trim(),
    };
    saveAiConfig(normalized);
    setAiConfig(normalized);
    onAiConfigSaved?.(normalized);
    setSaveNotice("已儲存");
    setTimeout(() => setSaveNotice(""), 2000);
  };

  const handleTestConnection = async () => {
    const normalized: AiEngineConfig = {
      ...aiConfig,
      geminiApiKey: aiConfig.geminiApiKey.trim(),
      geminiModel: aiConfig.geminiModel.trim() || DEFAULT_GEMINI_MODEL,
      openRouterApiKey: aiConfig.openRouterApiKey.trim(),
    };
    saveAiConfig(normalized);
    setAiConfig(normalized);
    onAiConfigSaved?.(normalized);

    if (!hasAnyAiKey(normalized)) {
      setTestResults([
        {
          ok: false,
          provider: "gemini",
          model: normalized.geminiModel,
          latencyMs: 0,
          message: "請先輸入 API 金鑰",
        },
      ]);
      return;
    }

    setIsTesting(true);
    setTestResults([]);
    await new Promise((r) => setTimeout(r, 60));
    const results = await testAiConnections(normalized);
    setTestResults(results);
    setIsTesting(false);
  };

  const handleExportJson = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      trips,
      expenses,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lovetravel_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const p = parsed.payload || parsed;
        if (Array.isArray(p.trips) && Array.isArray(p.expenses)) {
          onImportBackup(p.trips, p.expenses);
          onClose();
        }
      } catch {
        // 略過格式不符的檔案
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleSync = async () => {
    setIsSyncing(true);
    setSyncResult(null);
    onSaveGasUrl(urlInput.trim());
    onSaveGasToken(tokenInput.trim());
    const res = await onSyncNow();
    if (res && typeof res.ok === "boolean") {
      setSyncResult(res);
    }
    setIsSyncing(false);
  };

  const hasGemini = Boolean(aiConfig.geminiApiKey.trim());
  const hasOpenRouter = Boolean(aiConfig.openRouterApiKey.trim());

  return (
    <GlassModal isOpen={isOpen} title="設定中心" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[16px] bg-slate-900/5 border border-white/80">
          <button
            type="button"
            onClick={() => setActiveTab("ai")}
            className={`min-h-[40px] rounded-[12px] text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "ai"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <Sparkles size={14} strokeWidth={2} />
            <span>AI 辨識設定</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("sync")}
            className={`min-h-[40px] rounded-[12px] text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "sync"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <Cloud size={14} strokeWidth={2} />
            <span>雲端同步與備份</span>
          </button>
        </div>

        {/* 固定等高容器，確保兩個分頁切換零割裂感 */}
        <div className="h-[440px] max-h-[62dvh] overflow-y-auto pr-0.5 flex flex-col">
          {activeTab === "ai" ? (
            <div className="flex flex-col flex-1 justify-between gap-3.5">
              <div className="space-y-3">
                <div className="space-y-2.5 p-3.5 rounded-[20px] bg-white/60 border border-white/90">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Gemini API Key</label>
                    <div className="relative">
                      <input
                        type={showGeminiKey ? "text" : "password"}
                        placeholder="AIzaSy..."
                        value={aiConfig.geminiApiKey}
                        onChange={(e) => setAiConfig((prev) => ({ ...prev, geminiApiKey: e.target.value }))}
                        className="w-full min-h-[44px] pl-3 pr-10 rounded-[14px] border border-slate-400/25 bg-white/85 text-xs text-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGeminiKey((v) => !v)}
                        aria-label="顯示或隱藏 Gemini API Key"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showGeminiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {hasGemini && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Gemini 模型名稱
                        </label>
                        <input
                          type="text"
                          placeholder={DEFAULT_GEMINI_MODEL}
                          value={aiConfig.geminiModel}
                          onChange={(e) => setAiConfig((prev) => ({ ...prev, geminiModel: e.target.value }))}
                          className="w-full min-h-[42px] px-3 rounded-[14px] border border-slate-400/25 bg-white/85 text-xs text-slate-800 font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          思考模式檔位
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {THINKING_MODES.map((m) => {
                            const active = aiConfig.geminiThinkingMode === m.value;
                            return (
                              <button
                                key={m.value}
                                type="button"
                                onClick={() =>
                                  setAiConfig((prev) => ({ ...prev, geminiThinkingMode: m.value }))
                                }
                                className={`min-h-[40px] rounded-[12px] border text-xs font-bold flex items-center justify-center transition-all ${
                                  active
                                    ? "bg-[#5b8270] text-white border-[#5b8270] shadow-sm"
                                    : "bg-white/80 text-slate-700 border-slate-200/90"
                                }`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="space-y-2 p-3.5 rounded-[20px] bg-white/60 border border-white/90">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">OpenRouter API Key</label>
                    <div className="relative">
                      <input
                        type={showOpenRouterKey ? "text" : "password"}
                        placeholder="sk-or-v1-..."
                        value={aiConfig.openRouterApiKey}
                        onChange={(e) =>
                          setAiConfig((prev) => ({ ...prev, openRouterApiKey: e.target.value }))
                        }
                        className="w-full min-h-[44px] pl-3 pr-10 rounded-[14px] border border-slate-400/25 bg-white/85 text-xs text-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => setShowOpenRouterKey((v) => !v)}
                        aria-label="顯示或隱藏 OpenRouter API Key"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showOpenRouterKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>

                {hasGemini && hasOpenRouter && (
                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[16px] bg-white/60 border border-white/90">
                    <span className="text-xs font-semibold text-slate-600">預設優先引擎</span>
                    <div className="flex gap-1.5">
                      {(["gemini", "openrouter"] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setAiConfig((prev) => ({ ...prev, preferredProvider: p }))}
                          className={`px-3 py-1.5 rounded-[10px] text-[11px] font-bold ${
                            aiConfig.preferredProvider === p
                              ? "bg-slate-800 text-white"
                              : "bg-white/80 text-slate-600"
                          }`}
                        >
                          {p === "gemini" ? "Gemini" : "OpenRouter"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {testResults.length > 0 && (
                  <div className="space-y-1.5">
                    {testResults.map((r, i) => (
                      <div
                        key={`${r.provider}_${i}`}
                        className={`px-3 py-2 rounded-[14px] text-xs flex items-start gap-2 border ${
                          r.ok
                            ? "bg-emerald-50/90 text-emerald-800 border-emerald-200"
                            : "bg-rose-50/90 text-rose-800 border-rose-200"
                        }`}
                      >
                        {r.ok ? (
                          <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                        ) : (
                          <XCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                        )}
                        <span className="leading-snug break-all">{r.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={isTesting}
                  className="lg-btn bg-white/85 border border-white text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  {isTesting ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Wifi size={15} strokeWidth={2} />
                  )}
                  <span>{isTesting ? "連線中..." : "連線測試"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveAi}
                  className="lg-btn bg-[#5b8270] text-white font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <span>{saveNotice || "儲存設定"}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col flex-1 justify-between gap-4">
              <div className="space-y-3 p-3.5 rounded-[20px] bg-white/60 border border-white/90">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">GAS Live Sync URL</label>
                  <input
                    type="url"
                    placeholder="https://script.google.com/macros/s/.../exec"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    className="w-full min-h-[46px] px-3 rounded-[14px] border border-slate-400/25 bg-white/85 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">同步金鑰</label>
                  <div className="relative">
                    <input
                      type={showGasToken ? "text" : "password"}
                      placeholder="SYNC_TOKEN"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      className="w-full min-h-[46px] pl-3 pr-10 rounded-[14px] border border-slate-400/25 bg-white/85 text-xs text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGasToken((v) => !v)}
                      aria-label="顯示或隱藏同步金鑰"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                    >
                      {showGasToken ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSync}
                  disabled={isSyncing}
                  className="lg-btn w-full bg-[#5b8270] text-white font-bold text-sm mt-1 flex items-center justify-center gap-2"
                >
                  <RefreshCw size={16} strokeWidth={2} className={isSyncing ? "animate-spin" : ""} />
                  <span>{isSyncing ? "同步中..." : "立即同步"}</span>
                </button>
                {syncResult && (
                  <div
                    className={`px-3 py-2 rounded-[14px] text-xs flex items-start gap-2 border ${
                      syncResult.ok
                        ? "bg-emerald-50/90 text-emerald-800 border-emerald-200"
                        : "bg-rose-50/90 text-rose-800 border-rose-200"
                    }`}
                  >
                    {syncResult.ok ? (
                      <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                    ) : (
                      <XCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                    )}
                    <span className="leading-snug">{syncResult.message}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/70">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="lg-btn bg-white/80 border border-white text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Download size={15} strokeWidth={2} />
                  <span>匯出 JSON</span>
                </button>
                <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={handleImportJson} />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="lg-btn bg-white/80 border border-white text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Upload size={15} strokeWidth={2} />
                  <span>匯入還原</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </GlassModal>
  );
};
