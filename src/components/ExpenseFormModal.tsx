import React, { useState, useEffect, useRef } from "react";
import {
  Calculator,
  Camera,
  Image as ImageIcon,
  Layers,
  Loader2,
  Locate,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CategoryType, CompressedImage, ExpenseItem, PaymentMethod, Trip } from "../types";
import { SUPPORTED_CURRENCIES, formatTwd } from "../utils/currencies";
import { getTaiwanTimeInfo } from "../utils/taiwanTime";
import { fetchDeviceCoordinates } from "../utils/geolocation";
import { compressImageFile } from "../utils/compression";
import { resolveCoordinatesBeforeAi } from "../utils/exif";
import { hasAnyAiKey, loadAiConfig } from "../services/aiService";
import { CATEGORY_COLORS, CATEGORY_LIST } from "./CategoryIcon";
import { MiniCalculator } from "./MiniCalculator";
import { GlassModal } from "./GlassModal";
import { ImageLightboxModal } from "./ImageLightboxModal";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";

export interface AutoAnalyzeRequest {
  tripId: string;
  images: CompressedImage[];
  coordinates?: string;
  singleMode: boolean;
}

interface ExpenseFormModalProps {
  isOpen: boolean;
  trip: Trip;
  trips?: Trip[];
  rates: Record<string, number>;
  editingExpense?: ExpenseItem | null;
  onClose: () => void;
  onSave: (expense: ExpenseItem) => void;
  onStartAutoAnalyze?: (request: AutoAnalyzeRequest) => void;
  onOpenAiSettings?: () => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ["信用卡", "現金", "行動支付", "其他"];

export const ExpenseFormModal: React.FC<ExpenseFormModalProps> = ({
  isOpen,
  trip,
  trips,
  rates,
  editingExpense,
  onClose,
  onSave,
  onStartAutoAnalyze,
  onOpenAiSettings,
}) => {
  const [entryMode, setEntryMode] = useState<"manual" | "auto">("manual");
  const [selectedTripId, setSelectedTripId] = useState(trip.id);
  const [singleMode, setSingleMode] = useState(false);
  const [isPreparingAuto, setIsPreparingAuto] = useState(false);
  const [autoError, setAutoError] = useState("");

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<CategoryType>("吃喝");
  const [amountStr, setAmountStr] = useState("");
  const [currency, setCurrency] = useState(trip.defaultCurrency || "JPY");
  const [date, setDate] = useState("");
  const [merchant, setMerchant] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("信用卡");
  const [coordinates, setCoordinates] = useState("");
  const [notes, setNotes] = useState("");
  const [images, setImages] = useState<CompressedImage[]>([]);
  const [showCalc, setShowCalc] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [pendingDeleteImgId, setPendingDeleteImgId] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const autoAlbumRef = useRef<HTMLInputElement | null>(null);
  const autoCameraRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setShowCalc(false);
      setAutoError("");
      setIsPreparingAuto(false);
      setSelectedTripId(trip.id);
      setSingleMode(false);
      if (editingExpense) {
        setEntryMode("manual");
        setTitle(editingExpense.title);
        setCategory(editingExpense.category);
        setAmountStr(String(editingExpense.originalAmount));
        setCurrency(editingExpense.originalCurrency);
        setDate(editingExpense.date);
        setMerchant(editingExpense.merchant || "");
        setPaymentMethod(editingExpense.paymentMethod);
        setCoordinates(editingExpense.coordinates || "");
        setNotes(editingExpense.notes || "");
        setImages(editingExpense.images || []);
      } else {
        setEntryMode("manual");
        setTitle("");
        setCategory("吃喝");
        setAmountStr("");
        setCurrency(trip.defaultCurrency || "JPY");
        setDate(getTaiwanTimeInfo().dateStr);
        setMerchant("");
        setPaymentMethod("信用卡");
        setCoordinates("");
        setNotes("");
        setImages([]);
      }
    }
  }, [isOpen, editingExpense, trip]);

  const rate = rates[currency] ?? SUPPORTED_CURRENCIES[currency]?.defaultRate ?? 1;
  const originalAmount = parseFloat(amountStr) || 0;
  const amountTwd = Math.round(originalAmount * rate);

  const handleLocate = async () => {
    setIsLocating(true);
    const gps = await fetchDeviceCoordinates();
    if (gps) setCoordinates(gps.formatted);
    setIsLocating(false);
  };

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      const compressed = await compressImageFile(f, "item");
      setImages((prev) => [...prev, compressed]);
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleAutoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    const cfg = loadAiConfig();
    if (!hasAnyAiKey(cfg)) {
      setAutoError("尚未設定 Gemini 或 OpenRouter API 金鑰，請先至設定中心填入。");
      return;
    }

    setAutoError("");
    setIsPreparingAuto(true);
    try {
      // 1. 壓縮前先讀原始照片 EXIF GPS → 無則抓當下手機 GPS → 仍無交給 AI 推估
      const [resolvedCoords, compressedList] = await Promise.all([
        resolveCoordinatesBeforeAi(files),
        Promise.all(files.map((f) => compressImageFile(f, "item", 1280, 0.8))),
      ]);

      // 2. 交給背景分析並立即關閉視窗
      onStartAutoAnalyze?.({
        tripId: selectedTripId || trip.id,
        images: compressedList,
        coordinates: resolvedCoords,
        singleMode,
      });
      onClose();
    } catch (err) {
      setAutoError(`照片處理失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPreparingAuto(false);
    }
  };

  const toggleImageType = (id: string) => {
    setImages((prev) =>
      prev.map((img) =>
        img.id === id
          ? { ...img, typeHint: img.typeHint === "receipt" ? "item" : "receipt" }
          : img
      )
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const item: ExpenseItem = {
      id: editingExpense?.id || `exp_${Date.now()}`,
      tripId: selectedTripId || trip.id,
      title: title.trim(),
      category,
      originalAmount,
      originalCurrency: currency,
      exchangeRate: rate,
      amountTwd,
      date: date || getTaiwanTimeInfo().dateStr,
      merchant: merchant.trim() || undefined,
      paymentMethod,
      coordinates: coordinates.trim() || undefined,
      notes: notes.trim() || undefined,
      images,
      createdAt: editingExpense?.createdAt || Date.now(),
    };
    onSave(item);
    onClose();
  };

  const aiConfigured = hasAnyAiKey(loadAiConfig());

  return (
    <>
      <GlassModal isOpen={isOpen} title={editingExpense ? "編輯消費" : "新增消費"} onClose={onClose}>
        {/* 新增模式頂部「手動 / 自動」切換 */}
        {!editingExpense && (
          <div className="grid grid-cols-2 gap-1.5 p-1 mb-3.5 rounded-[14px] bg-slate-900/5 border border-white/80">
            <button
              type="button"
              onClick={() => setEntryMode("manual")}
              className={`min-h-[38px] rounded-[11px] text-xs font-bold transition-all ${
                entryMode === "manual"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              手動
            </button>
            <button
              type="button"
              onClick={() => setEntryMode("auto")}
              className={`min-h-[38px] rounded-[11px] text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                entryMode === "auto"
                  ? "bg-[#5b8270] text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Sparkles size={13} strokeWidth={2.2} />
              <span>自動</span>
            </button>
          </div>
        )}

        {entryMode === "auto" && !editingExpense ? (
          <div className="space-y-3.5">
            {/* 目標旅程膠囊 */}
            {trips && trips.length > 1 && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[13px] bg-white/65 border border-white/90">
                <span className="text-xs font-semibold text-slate-600 shrink-0">歸戶旅程</span>
                <select
                  value={selectedTripId}
                  onChange={(e) => setSelectedTripId(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 text-right outline-none truncate max-w-[200px]"
                >
                  {trips.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 單筆消費彙總開關 */}
            <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[14px] bg-white/65 border border-white/90">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Layers size={14} className="text-[#5b8270]" />
                  <span>視為單筆消費彙總</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  {singleMode
                    ? "開啟：所有照片與品項合併為單筆消費"
                    : "預設關閉：逐項拆成多筆消費（照片僅附於其中一項）"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={singleMode}
                aria-label="視為單筆消費彙總"
                onClick={() => setSingleMode((v) => !v)}
                className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${
                  singleMode ? "bg-[#5b8270]" : "bg-slate-300"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    singleMode ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {!aiConfigured && (
              <div className="p-3 rounded-[14px] bg-amber-50/90 border border-amber-200/80 text-xs text-amber-900 space-y-2">
                <p className="font-semibold">尚未設定 AI 金鑰</p>
                <p className="text-[11px] text-amber-800/90">
                  請先於設定中心輸入 Gemini API 或 OpenRouter API 金鑰，即可啟用拍照自動辨識記帳。
                </p>
                {onOpenAiSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAiSettings();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold text-[11px]"
                  >
                    <Settings2 size={13} />
                    <span>前往 AI 設定</span>
                  </button>
                )}
              </div>
            )}

            {autoError && (
              <div className="p-2.5 rounded-[12px] bg-rose-50/90 border border-rose-200 text-xs text-rose-700">
                {autoError}
              </div>
            )}

            {/* 多圖上傳隱藏 input */}
            <input
              ref={autoAlbumRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleAutoFiles}
            />
            <input
              ref={autoCameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={handleAutoFiles}
            />

            {/* 兩顆主動作按鈕 */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={isPreparingAuto}
                onClick={() => autoAlbumRef.current?.click()}
                className="lg-btn min-h-[108px] flex-col gap-2 bg-white/85 border border-white text-slate-800 shadow-sm active:scale-[0.98]"
              >
                {isPreparingAuto ? (
                  <Loader2 size={24} className="animate-spin text-[#5b8270]" />
                ) : (
                  <ImageIcon size={26} strokeWidth={1.9} className="text-[#5b8270]" />
                )}
                <span className="text-sm font-bold">從相簿選擇</span>
                <span className="text-[10px] text-slate-400 font-medium">支援多張照片</span>
              </button>

              <button
                type="button"
                disabled={isPreparingAuto}
                onClick={() => autoCameraRef.current?.click()}
                className="lg-btn min-h-[108px] flex-col gap-2 bg-[#5b8270] text-white shadow-sm active:scale-[0.98]"
              >
                {isPreparingAuto ? (
                  <Loader2 size={24} className="animate-spin text-white" />
                ) : (
                  <Camera size={26} strokeWidth={1.9} />
                )}
                <span className="text-sm font-bold">開啟相機</span>
                <span className="text-[10px] text-white/80 font-medium">即拍即析・背景入帳</span>
              </button>
            </div>

            <p className="text-[11px] text-center text-slate-500 leading-relaxed pt-1">
              上傳完成後視窗會自動關閉並於背景分析，完成後以通知回報摘要。
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">消費品項</label>
              <input
                type="text"
                required
                placeholder="一蘭拉麵"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[46px] px-3 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {CATEGORY_LIST.map((cat) => {
                const meta = CATEGORY_COLORS[cat];
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    style={{
                      backgroundColor: active ? meta.color : meta.bg,
                      color: active ? "#ffffff" : meta.color,
                      borderColor: active ? meta.color : "rgba(255,255,255,0.85)",
                    }}
                    className="min-h-[42px] rounded-xl text-xs font-bold border transition active:scale-95"
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-5 gap-2 items-end">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">幣別</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full min-h-[46px] px-2 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
                >
                  {Object.values(SUPPORTED_CURRENCIES).map((c) => (
                    <option key={c.code} value={c.code}>{c.code}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">金額</label>
                <input
                  type="number"
                  step="any"
                  required
                  inputMode="decimal"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  className="w-full min-h-[46px] px-3 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowCalc((v) => !v)}
                aria-label="計算機"
                className="lg-btn bg-white/75 border border-white/90 !min-h-[46px] flex items-center justify-center text-slate-700"
              >
                <Calculator size={18} strokeWidth={2} />
              </button>
            </div>

            <div className={`lg-accordion ${showCalc ? "is-open" : ""}`}>
              <div className="lg-accordion-inner">
                <MiniCalculator onApply={(val) => setAmountStr(String(val))} />
              </div>
            </div>

            <div className="text-right text-xs font-bold text-[#5b8270] tabular-nums">
              約 {formatTwd(amountTwd)}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">日期</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[46px] px-2.5 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">付款方式</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[46px] px-2.5 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">商家 (選填)</label>
              <input
                type="text"
                placeholder="新宿中央東口店"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                className="w-full min-h-[46px] px-3 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
              />
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-600 mb-1">位置座標 (選填)</label>
                <input
                  type="text"
                  placeholder="35.6912, 139.7023"
                  value={coordinates}
                  onChange={(e) => setCoordinates(e.target.value)}
                  className="w-full min-h-[46px] px-3 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={handleLocate}
                disabled={isLocating}
                className="lg-btn bg-white/75 border border-white/90 !min-h-[46px] px-3 flex items-center justify-center text-slate-700"
              >
                <Locate size={18} strokeWidth={2} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">備註 (選填)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full p-2.5 rounded-[13px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
              />
            </div>

            <div>
              <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFiles} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="lg-btn w-full bg-white/70 border border-white/90 text-xs font-bold text-slate-700 flex items-center justify-center gap-2"
              >
                <ImageIcon size={16} strokeWidth={2} />
                <span>加入照片</span>
              </button>
              {images.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pt-2">
                  {images.map((img, idx) => (
                    <div key={img.id} className="relative shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-white">
                      <img
                        src={img.dataUrl || img.driveUrl}
                        alt=""
                        onClick={() => setLightboxIdx(idx)}
                        className="w-full h-full object-cover cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() => toggleImageType(img.id)}
                        className="absolute bottom-0 inset-x-0 bg-slate-900/65 text-white text-[10px] py-0.5 text-center"
                      >
                        {img.typeHint === "receipt" ? "收據" : "實品"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteImgId(img.id)}
                        aria-label="刪除照片"
                        className="absolute top-0.5 right-0.5 bg-slate-900/65 text-white rounded-full p-0.5"
                      >
                        <Trash2 size={10} strokeWidth={2} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              className="lg-btn w-full bg-[#5b8270] text-white font-bold text-sm shadow-sm"
            >
              儲存紀錄
            </button>
          </form>
        )}
      </GlassModal>

      <ImageLightboxModal
        images={images}
        initialIndex={lightboxIdx}
        onClose={() => setLightboxIdx(null)}
      />

      <ConfirmDeleteModal
        isOpen={pendingDeleteImgId !== null}
        targetName="這張照片"
        onCancel={() => setPendingDeleteImgId(null)}
        onConfirm={() => {
          setImages((p) => p.filter((x) => x.id !== pendingDeleteImgId));
          setPendingDeleteImgId(null);
        }}
      />
    </>
  );
};
