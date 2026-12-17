import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { getTaiwanTimeInfo } from "../utils/taiwanTime";

interface GlassDatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  title: string;
  allowClear?: boolean;
  placeholder?: string;
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
  if (m) {
    return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
  }
  const today = getTaiwanTimeInfo().dateStr;
  const tm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  return {
    year: tm ? Number(tm[1]) : new Date().getFullYear(),
    month: tm ? Number(tm[2]) - 1 : new Date().getMonth(),
    day: tm ? Number(tm[3]) : new Date().getDate(),
  };
}

function formatYmd(year: number, month: number, day: number): string {
  const mm = String(month + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

export const GlassDatePicker: React.FC<GlassDatePickerProps> = ({
  value,
  onChange,
  title,
  allowClear = false,
  placeholder = "選擇日期",
}) => {
  const [open, setOpen] = useState(false);
  const initial = parseYmd(value);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);

  const openPicker = () => {
    const parsed = parseYmd(value);
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    setOpen(true);
  };

  const daysGrid = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const todayStr = getTaiwanTimeInfo().dateStr;

  return (
    <>
      <button
        type="button"
        onClick={openPicker}
        className="w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 flex items-center justify-between gap-2 tabular-nums transition active:scale-[0.98]"
      >
        <span className={value ? "font-medium" : "text-slate-400"}>{value || placeholder}</span>
        <Calendar size={15} strokeWidth={2} className="shrink-0 text-slate-500" />
      </button>

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center p-4 bg-slate-900/35 backdrop-blur-md"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div className="lg-glass w-full max-w-[392px] rounded-[26px] p-4 shadow-2xl anim-modal-in space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-300/40">
                <h4 className="text-sm font-bold text-slate-800">{title}</h4>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="關閉日曆"
                  className="lg-btn !min-w-[36px] !min-h-[36px] w-9 h-9 rounded-full bg-white/70 border border-white/90 flex items-center justify-center text-slate-600"
                >
                  <X size={16} strokeWidth={2} />
                </button>
              </div>

              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="上個月"
                  className="w-9 h-9 rounded-[12px] bg-white/80 border border-white flex items-center justify-center text-slate-700"
                >
                  <ChevronLeft size={16} strokeWidth={2} />
                </button>
                <div className="text-sm font-extrabold text-slate-800 tabular-nums">
                  {viewYear} 年 {viewMonth + 1} 月
                </div>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="下個月"
                  className="w-9 h-9 rounded-[12px] bg-white/80 border border-white flex items-center justify-center text-slate-700"
                >
                  <ChevronRight size={16} strokeWidth={2} />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="text-[11px] font-bold text-slate-400 py-1">
                    {w}
                  </div>
                ))}
                {daysGrid.map((d, idx) => {
                  if (d === null) return <div key={`empty_${idx}`} />;
                  const ymd = formatYmd(viewYear, viewMonth, d);
                  const isSelected = ymd === value;
                  const isToday = ymd === todayStr;
                  return (
                    <button
                      key={ymd}
                      type="button"
                      onClick={() => {
                        onChange(ymd);
                        setOpen(false);
                      }}
                      className={`h-9 rounded-[12px] text-xs font-bold tabular-nums transition ${
                        isSelected
                          ? "bg-[#5b8270] text-white shadow-sm"
                          : isToday
                          ? "bg-[#5b8270]/15 text-[#5b8270] border border-[#5b8270]/35"
                          : "bg-white/65 text-slate-700 hover:bg-white"
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {allowClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      onChange("");
                      setOpen(false);
                    }}
                    className="lg-btn flex-1 !min-h-[40px] bg-white/75 border border-white text-slate-600 text-xs font-bold"
                  >
                    清除
                  </button>
                ) : (
                  <div className="flex-1" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onChange(todayStr);
                    setOpen(false);
                  }}
                  className="lg-btn flex-1 !min-h-[40px] bg-white/85 border border-white text-[#5b8270] text-xs font-bold"
                >
                  今天
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
