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
import { AiEngineConfig, ExpenseItem, Trip } from "../types";
import {
  clampThinkingTierForModel,
  ConnectionTestResult,
  DEFAULT_GEMINI_MODEL,
  hasAnyAiKey,
  loadAiConfig,
  mapLegacyThinkingModeToTier,
  mapThinkingTierToLegacyMode,
  normalizeThinkingTier,
  saveAiConfig,
  testAiConnections,
  THINKING_TIERS,
  ThinkingTierClampResult,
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
  const [thinkingInput, setThinkingInput] = useState<string>(() => {
    const cfg = loadAiConfig();
    return cfg.geminiThinkingLevel || mapLegacyThinkingModeToTier(cfg.geminiThinkingMode);
  });
  const [tierNotice, setTierNotice] = useState<ThinkingTierClampResult | null>(() => {
    const cfg = loadAiConfig();
    const desired =
      cfg.geminiDesiredThinkingTier ||
      cfg.geminiThinkingLevel ||
      mapLegacyThinkingModeToTier(cfg.geminiThinkingMode);
    return clampThinkingTierForModel(cfg.geminiModel, desired);
  });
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
      const loaded = loadAiConfig();
      const desired =
        loaded.geminiDesiredThinkingTier ||
        loaded.geminiThinkingLevel ||
        mapLegacyThinkingModeToTier(loaded.geminiThinkingMode);
      const clamped = clampThinkingTierForModel(loaded.geminiModel, desired);
      setAiConfig(loaded);
      setThinkingInput(loaded.geminiThinkingLevel || clamped.effectiveTier);
      setTierNotice(clamped);
      setTestResults([]);
      setSaveNotice("");
    }
  }, [isOpen, initialTab, gasUrl, gasToken]);

  const applyClamp = (nextModel: string, nextDesiredTier?: string): AiEngineConfig => {
    const model = nextModel.trim() || DEFAULT_GEMINI_MODEL;
    const desired = normalizeThinkingTier(
      nextDesiredTier ??
        aiConfig.geminiDesiredThinkingTier ??
        aiConfig.geminiThinkingLevel ??
        mapLegacyThinkingModeToTier(aiConfig.geminiThinkingMode)
    );
    const clamped = clampThinkingTierForModel(model, desired);
    setTierNotice(clamped);
    setThinkingInput(clamped.effectiveTier);
    const updated: AiEngineConfig = {
      ...aiConfig,
      geminiModel: model,
      geminiDesiredThinkingTier: clamped.desiredTier,
      geminiThinkingLevel: clamped.effectiveTier,
      geminiThinkingMode: mapThinkingTierToLegacyMode(clamped.effectiveTier),
    };
    setAiConfig(updated);
    return updated;
  };

  const handleRestoreDesiredTier = () => {
    const desired = normalizeThinkingTier(
      aiConfig.geminiDesiredThinkingTier ||
        tierNotice?.desiredTier ||
        mapLegacyThinkingModeToTier(aiConfig.geminiThinkingMode)
    );
    setThinkingInput(desired);
    setAiConfig((prev) => ({
      ...prev,
      geminiThinkingLevel: desired,
      geminiThinkingMode: mapThinkingTierToLegacyMode(desired),
    }));
    setTierNotice(null);
  };

  const buildNormalizedConfig = (): AiEngineConfig => {
    const model = aiConfig.geminiModel.trim() || DEFAULT_GEMINI_MODEL;
    const desired = normalizeThinkingTier(
      aiConfig.geminiDesiredThinkingTier ??
        thinkingInput ??
        aiConfig.geminiThinkingLevel ??
        mapLegacyThinkingModeToTier(aiConfig.geminiThinkingMode)
    );
    const clamped = clampThinkingTierForModel(model, desired);
    setTierNotice(clamped);
    setThinkingInput(clamped.effectiveTier);
    return {
      ...aiConfig,
      geminiApiKey: aiConfig.geminiApiKey.trim(),
      geminiModel: model,
      geminiDesiredThinkingTier: clamped.desiredTier,
      geminiThinkingLevel: clamped.effectiveTier,
      geminiThinkingMode: mapThinkingTierToLegacyMode(clamped.effectiveTier),
      openRouterApiKey: aiConfig.openRouterApiKey.trim(),
    };
  };

  const handleSaveAi = () => {
    const normalized = buildNormalizedConfig();
    saveAiConfig(normalized);
    setAiConfig(normalized);
    onAiConfigSaved?.(normalized);
    setSaveNotice("已儲存");
    setTimeout(() => setSaveNotice(""), 2000);
  };

  const handleTestConnection = async () => {
    const normalized = buildNormalizedConfig();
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
                          data-testid="gemini-model-input"
                          placeholder={DEFAULT_GEMINI_MODEL}
                          value={aiConfig.geminiModel}
                          onChange={(e) => setAiConfig((prev) => ({ ...prev, geminiModel: e.target.value }))}
                          onBlur={(e) => applyClamp(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              applyClamp(e.currentTarget.value);
                            }
                          }}
                          className="w-full min-h-[42px] px-3 rounded-[14px] border border-slate-400/25 bg-white/85 text-xs text-slate-800 font-mono"
                        />
                        {tierNotice?.reason === "unknown" && (
                          <p
                            data-testid="unknown-model-notice"
                            className="mt-1 text-xs text-amber-700 leading-snug"
                          >
                            {tierNotice.message}
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block text-xs font-semibold text-slate-600">
                            思考程度（thinkingLevel）
                          </label>
                          {aiConfig.geminiDesiredThinkingTier &&
                            aiConfig.geminiDesiredThinkingTier !== thinkingInput && (
                              <span className="text-xs text-slate-500 font-mono">
                                期望：{aiConfig.geminiDesiredThinkingTier}
                              </span>
                            )}
                        </div>
                        <input
                          type="text"
                          data-testid="gemini-thinking-input"
                          list="lovetravel-thinking-tiers"
                          placeholder="minimal / low / medium / high / xhigh"
                          value={thinkingInput}
                          onChange={(e) => setThinkingInput(e.target.value)}
                          onBlur={(e) => applyClamp(aiConfig.geminiModel, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              applyClamp(aiConfig.geminiModel, e.currentTarget.value);
                            }
                          }}
                          className="w-full min-h-[40px] px-3 mb-2 rounded-[12px] border border-slate-400/25 bg-white/85 text-xs text-slate-800 font-mono"
                        />
                        <datalist id="lovetravel-thinking-tiers">
                          {THINKING_TIERS.map((tier) => (
                            <option key={tier} value={tier} />
                          ))}
                        </datalist>
                        <div className="grid grid-cols-5 gap-1">
                          {THINKING_TIERS.map((tier) => {
                            const active = normalizeThinkingTier(thinkingInput) === tier;
                            return (
                              <button
                                key={tier}
                                type="button"
                                data-testid={`tier-btn-${tier}`}
                                onClick={() => applyClamp(aiConfig.geminiModel, tier)}
                                className={`min-h-[36px] px-1 rounded-[10px] border text-xs font-bold flex items-center justify-center transition-all ${
                                  active
                                    ? "bg-[#5b8270] text-white border-[#5b8270] shadow-sm"
                                    : "bg-white/80 text-slate-700 border-slate-200/90"
                                }`}
                              >
                                {tier}
                              </button>
                            );
                          })}
                        </div>
                        {tierNotice?.adjusted && tierNotice.message && (
                          <div
                            data-testid="thinking-clamp-notice"
                            className="mt-1.5 flex items-center justify-between gap-2 text-xs text-amber-800 bg-amber-50/90 border border-amber-200/80 rounded-[10px] px-2.5 py-1.5"
                          >
                            <span className="min-w-0 leading-snug">{tierNotice.message}</span>
                            <button
                              type="button"
                              onClick={handleRestoreDesiredTier}
                              className="shrink-0 font-bold text-[#5b8270] hover:underline"
                            >
                              恢復 {tierNotice.desiredTier}
                            </button>
                          </div>
                        )}
                        {tierNotice?.reason === "custom" && tierNotice.message && (
                          <p className="mt-1 text-xs text-slate-500">{tierNotice.message}</p>
                        )}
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
