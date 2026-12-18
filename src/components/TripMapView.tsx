import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Edit3, ExternalLink, MapPin } from "lucide-react";
import { ExpenseItem } from "../types";
import { parseCoordinates, getGoogleMapsUrl } from "../utils/geolocation";
import { formatForeign, formatTwd } from "../utils/currencies";
import { normalizeDate } from "../utils/tripDates";
import { GlassModal } from "./GlassModal";

interface TripMapViewProps {
  expenses: ExpenseItem[];
  onSelectExpense: (expense: ExpenseItem) => void;
}

const KEY_MAP_ORDER = "lovetravel_map_order_v1";

// 每天專屬莫蘭迪低飽和色票
const DAY_PALETTE = [
  "#5b8270", // 鼠尾草綠
  "#5c738c", // 霧藍灰
  "#a86c72", // 乾燥玫瑰
  "#9c7e56", // 琥珀棕
  "#7a6f92", // 薰衣草灰
  "#4e7e8a", // 青石藍
];

function escapeMapHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function loadCustomOrderMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(KEY_MAP_ORDER);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCustomOrderMap(map: Record<string, string[]>): void {
  try {
    localStorage.setItem(KEY_MAP_ORDER, JSON.stringify(map));
  } catch {
    // 忽略儲存空間不足
  }
}

function createFootprintSvg(color: string, angleDeg: number, isLeft: boolean): string {
  const mirror = isLeft ? "" : "scale(-1,1)";
  return `<div style="transform:translate(-50%,-50%) rotate(${angleDeg.toFixed(1)}deg) ${mirror};width:20px;height:20px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
    <svg width="16" height="20" viewBox="0 0 10 14" fill="${color}" opacity="0.82" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="5" cy="9.8" rx="2.4" ry="3.4"/>
      <circle cx="2.5" cy="4.2" r="1.15"/>
      <circle cx="4.8" cy="3.1" r="1.2"/>
      <circle cx="7.1" cy="4.3" r="1.05"/>
    </svg>
  </div>`;
}

export const TripMapView: React.FC<TripMapViewProps> = ({
  expenses,
  onSelectExpense,
}) => {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<L.Map | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const [focusedExpense, setFocusedExpense] = useState<ExpenseItem | null>(null);
  const [orderMap, setOrderMap] = useState<Record<string, string[]>>(() => loadCustomOrderMap());
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [activeOrderDate, setActiveOrderDate] = useState<string>("");

  // 長按拖曳排序狀態
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragMetaRef = useRef<{
    timer: number | null;
    active: boolean;
    startY: number;
    currentIdx: number;
    itemHeight: number;
    dateKey: string;
    ids: string[];
  } | null>(null);

  // 依日期分組並套用「預設登錄時間 / 使用者自訂順序」，同時連續編號
  const { dayGroups, flatOrdered } = useMemo(() => {
    const valid = expenses
      .map((e) => ({ expense: e, coords: parseCoordinates(e.coordinates) }))
      .filter((x): x is { expense: ExpenseItem; coords: { lat: number; lng: number } } => x.coords !== null);

    const byDate = new Map<string, Array<{ expense: ExpenseItem; coords: { lat: number; lng: number } }>>();
    for (const item of valid) {
      const d = normalizeDate(item.expense.date) || "未分類";
      const list = byDate.get(d) || [];
      list.push(item);
      byDate.set(d, list);
    }

    const sortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
    let runningNumber = 1;
    const groups: Array<{
      date: string;
      color: string;
      items: Array<{ expense: ExpenseItem; coords: { lat: number; lng: number }; seq: number; color: string }>;
    }> = [];
    const flat: Array<{ expense: ExpenseItem; coords: { lat: number; lng: number }; seq: number; color: string }> = [];

    sortedDates.forEach((date, dayIdx) => {
      const color = DAY_PALETTE[dayIdx % DAY_PALETTE.length];
      const rawList = byDate.get(date) || [];
      const customIds = orderMap[date];

      // 預設依登錄時間 createdAt 升冪排序，若有自訂順序則依自訂順序
      const sortedList = [...rawList].sort((a, b) => {
        if (customIds && customIds.length > 0) {
          const ia = customIds.indexOf(a.expense.id);
          const ib = customIds.indexOf(b.expense.id);
          if (ia !== -1 && ib !== -1) return ia - ib;
          if (ia !== -1) return -1;
          if (ib !== -1) return 1;
        }
        return (a.expense.createdAt || 0) - (b.expense.createdAt || 0);
      });

      const numbered = sortedList.map((entry) => {
        const node = { ...entry, seq: runningNumber++, color };
        flat.push(node);
        return node;
      });
      groups.push({ date, color, items: numbered });
    });

    return { dayGroups: groups, flatOrdered: flat };
  }, [expenses, orderMap]);

  useEffect(() => {
    if (isOrderModalOpen && dayGroups.length > 0 && !dayGroups.some((g) => g.date === activeOrderDate)) {
      setActiveOrderDate(dayGroups[0].date);
    }
  }, [isOrderModalOpen, dayGroups, activeOrderDate]);

  // 點擊地圖任一點後，平滑下滑至品項卡片底部高於底部 Dock 按鈕
  useEffect(() => {
    if (!focusedExpense) return;
    const t = window.setTimeout(() => {
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [focusedExpense]);

  useEffect(() => {
    if (!mapRef.current) return;

    if (instanceRef.current) {
      instanceRef.current.remove();
      instanceRef.current = null;
    }

    const defaultCenter: [number, number] =
      flatOrdered.length > 0
        ? [flatOrdered[0].coords.lat, flatOrdered[0].coords.lng]
        : [35.681236, 139.767125];

    const map = L.map(mapRef.current, {
      center: defaultCenter,
      zoom: flatOrdered.length > 0 ? 11 : 5,
      zoomControl: false,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OSM",
      maxZoom: 19,
    }).addTo(map);

    const bounds: [number, number][] = [];

    // 1. 同天之間以非常小的小腳印連結（跨天不連線，各天不同顏色）
    dayGroups.forEach((group) => {
      for (let i = 0; i < group.items.length - 1; i++) {
        const a = group.items[i].coords;
        const b = group.items[i + 1].coords;
        const dLat = b.lat - a.lat;
        const dLng = b.lng - a.lng;
        const dist = Math.hypot(dLat, dLng);
        if (dist < 1e-6) continue;

        // 計算前進角度（北為 0°，順時針）
        const angleDeg = (Math.atan2(dLng, dLat) * 180) / Math.PI;
        const steps = Math.min(9, Math.max(3, Math.round(dist * 120)));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const lat = a.lat + dLat * t;
          const lng = a.lng + dLng * t;
          const fpIcon = L.divIcon({
            className: "lv-map-fp",
            html: createFootprintSvg(group.color, angleDeg, s % 2 === 0),
            iconSize: [0, 0],
          });
          L.marker([lat, lng], { icon: fpIcon, interactive: false }).addTo(map);
        }
      }
    });

    // 2. 正圓形編號＋圓形上方對話框
    flatOrdered.forEach(({ expense, coords, seq, color }) => {
      bounds.push([coords.lat, coords.lng]);
      const safeTitle = escapeMapHtml(expense.title.slice(0, 10));
      const icon = L.divIcon({
        className: "lv-map-pin",
        html: `<div style="position:relative;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;">
          <div style="position:absolute;bottom:32px;left:50%;transform:translateX(-50%);background:rgba(255,255,255,0.95);backdrop-filter:blur(8px);border:1.5px solid ${color};color:#1e293b;border-radius:10px;padding:2px 7px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 3px 10px rgba(30,41,59,0.16);line-height:1.3;">
            ${safeTitle}
            <span style="position:absolute;left:50%;bottom:-5px;transform:translateX(-50%) rotate(45deg);width:7px;height:7px;background:rgba(255,255,255,0.95);border-right:1.5px solid ${color};border-bottom:1.5px solid ${color};"></span>
          </div>
          <div style="width:28px;height:28px;border-radius:50%;background:${color};border:2px solid #ffffff;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;box-shadow:0 3px 10px rgba(30,41,59,0.28);line-height:1;">
            ${seq}
          </div>
        </div>`,
        iconSize: [0, 0],
      });
      const marker = L.marker([coords.lat, coords.lng], { icon }).addTo(map);
      marker.on("click", () => setFocusedExpense(expense));
    });

    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    }

    setTimeout(() => map.invalidateSize(), 150);
    instanceRef.current = map;

    return () => {
      if (instanceRef.current) {
        instanceRef.current.remove();
        instanceRef.current = null;
      }
    };
  }, [dayGroups, flatOrdered]);

  // 長按啟動拖曳排序（支援手指跟隨＋互相推擠動畫）
  const activeGroup = dayGroups.find((g) => g.date === activeOrderDate) || dayGroups[0];

  const cleanupWindowListenersRef = useRef<(() => void) | null>(null);

  const handleRowPointerEnd = () => {
    if (cleanupWindowListenersRef.current) {
      cleanupWindowListenersRef.current();
      cleanupWindowListenersRef.current = null;
    }
    if (dragMetaRef.current?.timer) {
      window.clearTimeout(dragMetaRef.current.timer);
    }
    dragMetaRef.current = null;
    setDraggingId(null);
    setDragOffsetY(0);
  };

  useEffect(() => {
    return () => {
      if (cleanupWindowListenersRef.current) {
        cleanupWindowListenersRef.current();
        cleanupWindowListenersRef.current = null;
      }
    };
  }, []);

  const handleRowPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    idx: number,
    dateKey: string,
    ids: string[]
  ) => {
    e.stopPropagation();
    handleRowPointerEnd();

    const startY = e.clientY;
    const rowEl = e.currentTarget.closest("[data-order-row]") as HTMLElement | null;
    const itemHeight = (rowEl ? rowEl.getBoundingClientRect().height : 48) + 8;
    const targetId = ids[idx];
    const pointerId = e.pointerId;

    const timer = window.setTimeout(() => {
      if (!dragMetaRef.current) return;
      dragMetaRef.current.active = true;
      setDraggingId(targetId);
      setDragOffsetY(0);
    }, 180);

    dragMetaRef.current = {
      timer,
      active: false,
      startY,
      currentIdx: idx,
      itemHeight,
      dateKey,
      ids: [...ids],
    };

    const onWinMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const meta = dragMetaRef.current;
      if (!meta) return;

      if (!meta.active) {
        if (Math.abs(ev.clientY - meta.startY) > 12 && meta.timer) {
          window.clearTimeout(meta.timer);
          meta.timer = null;
        }
        return;
      }

      ev.preventDefault();
      const dy = ev.clientY - meta.startY;
      setDragOffsetY(dy);

      const shift = Math.round(dy / meta.itemHeight);
      const nextIdx = Math.max(0, Math.min(meta.ids.length - 1, meta.currentIdx + shift));
      if (nextIdx !== meta.currentIdx) {
        const updatedIds = [...meta.ids];
        const [moved] = updatedIds.splice(meta.currentIdx, 1);
        updatedIds.splice(nextIdx, 0, moved);

        meta.ids = updatedIds;
        meta.startY += (nextIdx - meta.currentIdx) * meta.itemHeight;
        meta.currentIdx = nextIdx;
        setDragOffsetY(ev.clientY - meta.startY);

        setOrderMap((prev) => {
          const nextOrderMap = { ...prev, [meta.dateKey]: updatedIds };
          saveCustomOrderMap(nextOrderMap);
          return nextOrderMap;
        });
      }
    };

    const onWinEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      handleRowPointerEnd();
    };

    window.addEventListener("pointermove", onWinMove, { passive: false });
    window.addEventListener("pointerup", onWinEnd);
    window.addEventListener("pointercancel", onWinEnd);
    window.addEventListener("blur", handleRowPointerEnd);

    cleanupWindowListenersRef.current = () => {
      window.removeEventListener("pointermove", onWinMove);
      window.removeEventListener("pointerup", onWinEnd);
      window.removeEventListener("pointercancel", onWinEnd);
      window.removeEventListener("blur", handleRowPointerEnd);
    };
  };

  return (
    <div className="space-y-3">
      <div className="lg-card p-3">
        <div className="flex items-center justify-between px-1 pb-2.5 text-xs font-semibold text-slate-600">
          <span className="flex items-center gap-1.5">
            <MapPin size={14} strokeWidth={2} />
            <span>已定位足跡</span>
          </span>
          <div className="flex items-center gap-2">
            {dayGroups.length > 0 && (
              <button
                type="button"
                onClick={() => setIsOrderModalOpen(true)}
                aria-label="調整足跡順序"
                className="w-7 h-7 rounded-[10px] bg-white/80 border border-white flex items-center justify-center text-slate-600 active:scale-95 transition"
              >
                <Edit3 size={13} strokeWidth={2} />
              </button>
            )}
            <span className="tabular-nums">
              {flatOrdered.length} / {expenses.length} 筆
            </span>
          </div>
        </div>
        <div ref={mapRef} className="w-full h-[360px] rounded-[18px] bg-slate-200/60 overflow-hidden" />
      </div>

      {focusedExpense && (
        <div
          ref={cardRef}
          onClick={() => onSelectExpense(focusedExpense)}
          className="lg-card p-3.5 flex items-center justify-between gap-3 cursor-pointer scroll-mb-28"
        >
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-800 truncate">{focusedExpense.title}</div>
            <div className="text-xs text-slate-500 tabular-nums mt-0.5">
              {normalizeDate(focusedExpense.date)} · {focusedExpense.merchant || focusedExpense.category}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right">
              <div className="text-sm font-bold text-slate-800 tabular-nums">
                {formatTwd(focusedExpense.amountTwd)}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {formatForeign(focusedExpense.originalAmount, focusedExpense.originalCurrency)}
              </div>
            </div>
            {focusedExpense.coordinates && (
              <a
                href={getGoogleMapsUrl(focusedExpense.coordinates)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="lg-btn bg-white/70 border border-white/90 !min-w-[40px] !min-h-[40px] w-10 h-10 flex items-center justify-center text-slate-600"
              >
                <ExternalLink size={15} strokeWidth={2} />
              </a>
            )}
          </div>
        </div>
      )}

      {/* 足跡順序調整視窗（上排日期＋下方長按拖曳互相推擠排序） */}
      <GlassModal
        isOpen={isOrderModalOpen}
        title="足跡順序"
        onClose={() => {
          handleRowPointerEnd();
          setIsOrderModalOpen(false);
        }}
      >
        <div className="space-y-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {dayGroups.map((g) => {
              const active = g.date === activeGroup?.date;
              return (
                <button
                  key={g.date}
                  type="button"
                  onClick={() => setActiveOrderDate(g.date)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold tabular-nums flex items-center gap-1.5 border transition ${
                    active
                      ? "bg-slate-800 text-white border-slate-800 shadow-sm"
                      : "bg-white/75 text-slate-700 border-white"
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: g.color }}
                  />
                  <span>{g.date}</span>
                </button>
              );
            })}
          </div>

          <div className="h-[320px] max-h-[50dvh] overflow-y-auto pr-0.5 space-y-2 select-none">
            {activeGroup &&
              activeGroup.items.map((item, idx) => {
                const isDragging = draggingId === item.expense.id;
                const ids = activeGroup.items.map((x) => x.expense.id);
                return (
                  <div
                    key={item.expense.id}
                    data-order-row="true"
                    style={{
                      transform: isDragging ? `translateY(${dragOffsetY}px) scale(1.03)` : "translateY(0)",
                      transition: isDragging
                        ? "box-shadow 150ms ease"
                        : "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
                      zIndex: isDragging ? 30 : 1,
                    }}
                    className={`relative flex items-center gap-3 px-3 py-2.5 rounded-[16px] border ${
                      isDragging
                        ? "bg-white shadow-xl border-[#5b8270]"
                        : "bg-white/80 border-white/95 shadow-sm"
                    }`}
                  >
                    {/* 2 條橫線拖曳把手（touch-action: none 確保長按移動不觸發捲動取消） */}
                    <div
                      onPointerDown={(e) => handleRowPointerDown(e, idx, activeGroup.date, ids)}
                      style={{ touchAction: "none" }}
                      className="flex flex-col gap-1 -ml-1 px-2 py-2 shrink-0 text-slate-400 cursor-grab active:cursor-grabbing"
                    >
                      <span className="block w-4 h-[2px] rounded-full bg-current" />
                      <span className="block w-4 h-[2px] rounded-full bg-current" />
                    </div>
                    <span
                      className="w-6 h-6 rounded-full text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums"
                      style={{ backgroundColor: item.color }}
                    >
                      {item.seq}
                    </span>
                    <span className="text-sm font-semibold text-slate-800 truncate flex-1">
                      {item.expense.title}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      </GlassModal>
    </div>
  );
};
