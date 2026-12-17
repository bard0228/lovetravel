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
import { normalizeDate } from "../utils/tripDates";
import { fetchDeviceCoordinates } from "../utils/geolocation";
import { compressImageFile } from "../utils/compression";
import { resolveCoordinatesBeforeAi } from "../utils/exif";
import { hasAnyAiKey, loadAiConfig } from "../services/aiService";
import { CATEGORY_COLORS, CATEGORY_LIST } from "./CategoryIcon";
import { MiniCalculator } from "./MiniCalculator";
import { GlassModal } from "./GlassModal";
import { GlassSelect } from "./GlassSelect";
import { GlassDatePicker } from "./GlassDatePicker";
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
  defaultEntryMode?: "manual" | "auto";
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
  defaultEntryMode = "manual",
  onClose,
  onSave,
  onStartAutoAnalyze,
  onOpenAiSettings,
}) => {
  const [entryMode, setEntryMode] = useState<"manual" | "auto">(defaultEntryMode);
  const [selectedTripId, setSelectedTripId] = useState(trip.id);
  const [singleMode, setSingleMode] = useState(false);
  const [autoImages, setAutoImages] = useState<CompressedImage[]>([]);
  const [autoCoordinates, setAutoCoordinates] = useState<string | undefined>(undefined);
  const [isPreparingAuto, setIsPreparingAuto] = useState(false);
  const [autoError, setAutoError] = useState("");

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<CategoryType>("吃喝");
  const [amountStr, setAmountStr] = useState("");
  const [currency, setCurrency] = useState(trip.defaultCurrency || "JPY");
  const [lockedRate, setLockedRate] = useState<number>(1);
  const [date, setDate] = useState("");
  const [merchant, setMerchant] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("信用卡");
  const [coordinates, setCoordinates] = useState("");
  const [notes, setNotes] = useState("");
  const [images, setImages] = useState<CompressedImage[]>([]);
  const [showCalc, setShowCalc] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<CompressedImage[]>([]);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [pendingDeleteImg, setPendingDeleteImg] = useState<{ id: string; scope: "manual" | "auto" } | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const autoAlbumRef = useRef<HTMLInputElement | null>(null);
  const autoCameraRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setShowCalc(false);
      setAutoError("");
      setIsPreparingAuto(false);
      setAutoImages([]);
      setAutoCoordinates(undefined);
      setSingleMode(false);
      if (editingExpense) {
        setEntryMode("manual");
        setSelectedTripId(editingExpense.tripId || trip.id);
        setTitle(editingExpense.title);
        setCategory(editingExpense.category);
        setAmountStr(String(editingExpense.originalAmount));
        setCurrency(editingExpense.originalCurrency);
        // 編輯既有消費時鎖定當時儲存的匯率
        setLockedRate(
          editingExpense.exchangeRate ||
            rates[editingExpense.originalCurrency] ||
            SUPPORTED_CURRENCIES[editingExpense.originalCurrency]?.defaultRate ||
            1
        );
        setDate(normalizeDate(editingExpense.date));
        setMerchant(editingExpense.merchant || "");
        setPaymentMethod(editingExpense.paymentMethod);
        setCoordinates(editingExpense.coordinates || "");
        setNotes(editingExpense.notes || "");
        setImages(editingExpense.images || []);
      } else {
        setEntryMode(defaultEntryMode);
        setSelectedTripId(trip.id);
        const defCurr = trip.defaultCurrency || "JPY";
        setTitle("");
        setCategory("吃喝");
        setAmountStr("");
        setCurrency(defCurr);
        setLockedRate(rates[defCurr] ?? SUPPORTED_CURRENCIES[defCurr]?.defaultRate ?? 1);
        setDate(getTaiwanTimeInfo().dateStr);
        setMerchant("");
        setPaymentMethod("信用卡");
        setCoordinates("");
        setNotes("");
        setImages([]);
      }
    }
  }, [isOpen, editingExpense, trip, defaultEntryMode, rates]);

  const handleCurrencyChange = (nextCurr: string) => {
    setCurrency(nextCurr);
    // 切換幣別時抓取當下即時匯率並鎖定
    const liveRate = rates[nextCurr] ?? SUPPORTED_CURRENCIES[nextCurr]?.defaultRate ?? 1;
    setLockedRate(liveRate);
  };

  const originalAmount = parseFloat(amountStr) || 0;
  const amountTwd = Math.round(originalAmount * lockedRate);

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

    setAutoError("");
    setIsPreparingAuto(true);
    try {
      const [resolvedCoords, compressedList] = await Promise.all([
        autoCoordinates ? Promise.resolve(autoCoordinates) : resolveCoordinatesBeforeAi(files),
        Promise.all(files.map((f) => compressImageFile(f, "item", 1280, 0.8))),
      ]);
      if (resolvedCoords && !autoCoordinates) {
        setAutoCoordinates(resolvedCoords);
      }
      setAutoImages((prev) => [...prev, ...compressedList]);
    } catch (err) {
      setAutoError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsPreparingAuto(false);
    }
  };

  const handleSubmitAuto = () => {
    if (!autoImages.length) return;
    const cfg = loadAiConfig();
    if (!hasAnyAiKey(cfg)) {
      setAutoError("尚未設定 API 金鑰");
      return;
    }
    onStartAutoAnalyze?.({
      tripId: selectedTripId || trip.id,
      images: autoImages,
      coordinates: autoCoordinates,
      singleMode,
    });
    onClose();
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

  const handleSubmitManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const item: ExpenseItem = {
      id: editingExpense?.id || `exp_${Date.now()}`,
      tripId: selectedTripId || trip.id,
      title: title.trim(),
      category,
      originalAmount,
      originalCurrency: currency,
      exchangeRate: lockedRate,
      amountTwd,
      date: normalizeDate(date) || getTaiwanTimeInfo().dateStr,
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
  const tripOptions = (trips && trips.length > 0 ? trips : [trip]).map((t) => ({
    value: t.id,
    label: t.name,
  }));
  const currencyOptions = Object.values(SUPPORTED_CURRENCIES).map((c) => ({
    value: c.code,
    label: `${c.code} ${c.name}`,
  }));
  const paymentOptions = PAYMENT_METHODS.map((m) => ({ value: m, label: m }));

  return (
    <>
      <GlassModal isOpen={isOpen} title={editingExpense ? "編輯消費" : "新增消費"} onClose={onClose}>
        {!editingExpense && (
          <div className="grid grid-cols-2 gap-1.5 p-1 mb-3.5 rounded-[16px] bg-slate-900/5 border border-white/80">
            <button
              type="button"
              onClick={() => setEntryMode("manual")}
              className={`min-h-[40px] rounded-[12px] text-xs font-bold transition-all ${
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
              className={`min-h-[40px] rounded-[12px] text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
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

        {/* 固定等高容器，確保手動 / 自動切換完全無割裂感 */}
        <div className="h-[490px] max-h-[64dvh] overflow-y-auto pr-0.5 flex flex-col">
          {entryMode === "auto" && !editingExpense ? (
            <div className="flex flex-col flex-1 justify-between gap-3.5">
              <div className="space-y-3.5">
                {tripOptions.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">歸戶旅程</label>
                    <GlassSelect
                      title="歸戶旅程"
                      value={selectedTripId}
                      options={tripOptions}
                      onChange={setSelectedTripId}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-[16px] bg-white/70 border border-white/90">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Layers size={15} strokeWidth={2} className="text-[#5b8270]" />
                    <span>視為單筆消費彙總</span>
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
                  <div className="p-3 rounded-[16px] bg-amber-50/90 border border-amber-200/80 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span className="font-semibold">尚未設定 API 金鑰</span>
                    {onOpenAiSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAiSettings();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-amber-600 text-white font-bold text-[11px] shrink-0"
                      >
                        <Settings2 size={13} strokeWidth={2} />
                        <span>前往設定</span>
                      </button>
                    )}
                  </div>
                )}

                {autoError && (
                  <div className="p-2.5 rounded-[14px] bg-rose-50/90 border border-rose-200 text-xs text-rose-700">
                    {autoError}
                  </div>
                )}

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

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={isPreparingAuto}
                    onClick={() => autoAlbumRef.current?.click()}
                    className="lg-btn min-h-[120px] px-4 py-6 flex flex-col items-center justify-center gap-2.5 rounded-[20px] bg-white/85 border border-white text-slate-800 shadow-sm active:scale-[0.98]"
                  >
                    {isPreparingAuto ? (
                      <Loader2 size={26} className="animate-spin text-[#5b8270]" />
                    ) : (
                      <ImageIcon size={28} strokeWidth={2} className="text-[#5b8270]" />
                    )}
                    <span className="text-sm font-bold">從相簿選擇</span>
                  </button>

                  <button
                    type="button"
                    disabled={isPreparingAuto}
                    onClick={() => autoCameraRef.current?.click()}
                    className="lg-btn min-h-[120px] px-4 py-6 flex flex-col items-center justify-center gap-2.5 rounded-[20px] bg-[#5b8270] text-white shadow-sm active:scale-[0.98]"
                  >
                    {isPreparingAuto ? (
                      <Loader2 size={26} className="animate-spin text-white" />
                    ) : (
                      <Camera size={28} strokeWidth={2} />
                    )}
                    <span className="text-sm font-bold">開啟相機</span>
                  </button>
                </div>

                {autoImages.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                      <span>已選取照片 ({autoImages.length})</span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {autoImages.map((img, idx) => (
                        <div
                          key={img.id}
                          className="relative shrink-0 w-[72px] h-[72px] rounded-[14px] overflow-hidden border border-white shadow-sm"
                        >
                          <img
                            src={img.dataUrl || img.driveUrl}
                            alt=""
                            onClick={() => {
                              setLightboxImages(autoImages);
                              setLightboxIdx(idx);
                            }}
                            className="w-full h-full object-cover cursor-zoom-in"
                          />
                          <button
                            type="button"
                            onClick={() => setPendingDeleteImg({ id: img.id, scope: "auto" })}
                            aria-label="刪除照片"
                            className="absolute top-1 right-1 bg-slate-900/70 text-white rounded-full p-1"
                          >
                            <Trash2 size={11} strokeWidth={2} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={autoImages.length === 0 || isPreparingAuto}
                onClick={handleSubmitAuto}
                className={`lg-btn w-full font-bold text-sm shadow-sm ${
                  autoImages.length > 0 && !isPreparingAuto
                    ? "bg-[#5b8270] text-white"
                    : "bg-slate-200/80 text-slate-400 cursor-not-allowed"
                }`}
              >
                儲存紀錄
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitManual} className="space-y-3">
              {tripOptions.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">歸戶旅程</label>
                  <GlassSelect
                    title="歸戶旅程"
                    value={selectedTripId}
                    options={tripOptions}
                    onChange={setSelectedTripId}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">消費品項</label>
                <input
                  type="text"
                  required
                  placeholder="一蘭拉麵"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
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
                      className="min-h-[42px] rounded-[14px] text-xs font-bold border transition active:scale-95"
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-5 gap-2 items-end">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">幣別</label>
                  <GlassSelect
                    title="選擇幣別"
                    value={currency}
                    options={currencyOptions}
                    onChange={handleCurrencyChange}
                  />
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
                    className="w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 tabular-nums"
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

              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-slate-500">
                  {currency !== "TWD" ? `1 ${currency} = ${lockedRate.toFixed(4)} TWD` : ""}
                </span>
                <span className="font-bold text-[#5b8270]">約 {formatTwd(amountTwd)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">日期</label>
                  <GlassDatePicker title="消費日期" value={date} onChange={setDate} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">付款方式</label>
                  <GlassSelect
                    title="付款方式"
                    value={paymentMethod}
                    options={paymentOptions}
                    onChange={(v) => setPaymentMethod(v as PaymentMethod)}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">商家</label>
                <input
                  type="text"
                  placeholder="新宿中央東口店"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  className="w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
                />
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">位置座標</label>
                  <input
                    type="text"
                    placeholder="35.6912, 139.7023"
                    value={coordinates}
                    onChange={(e) => setCoordinates(e.target.value)}
                    className="w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 tabular-nums"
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
                <label className="block text-xs font-semibold text-slate-600 mb-1">備註</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800"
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
                      <div key={img.id} className="relative shrink-0 w-16 h-16 rounded-[12px] overflow-hidden border border-white">
                        <img
                          src={img.dataUrl || img.driveUrl}
                          alt=""
                          onClick={() => {
                            setLightboxImages(images);
                            setLightboxIdx(idx);
                          }}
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
                          onClick={() => setPendingDeleteImg({ id: img.id, scope: "manual" })}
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
        </div>
      </GlassModal>

      <ImageLightboxModal
        images={lightboxImages}
        initialIndex={lightboxIdx}
        onClose={() => setLightboxIdx(null)}
      />

      <ConfirmDeleteModal
        isOpen={pendingDeleteImg !== null}
        targetName="這張照片"
        onCancel={() => setPendingDeleteImg(null)}
        onConfirm={() => {
          if (pendingDeleteImg?.scope === "auto") {
            setAutoImages((p) => p.filter((x) => x.id !== pendingDeleteImg.id));
          } else if (pendingDeleteImg?.scope === "manual") {
            setImages((p) => p.filter((x) => x.id !== pendingDeleteImg.id));
          }
          setPendingDeleteImg(null);
        }}
      />
    </>
  );
};
