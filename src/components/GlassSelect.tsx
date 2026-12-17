import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface GlassSelectOption {
  value: string;
  label: string;
}

interface GlassSelectProps {
  value: string;
  options: GlassSelectOption[];
  onChange: (value: string) => void;
  title: string;
  placeholder?: string;
  className?: string;
}

export const GlassSelect: React.FC<GlassSelectProps> = ({
  value,
  options,
  onChange,
  title,
  placeholder = "請選擇",
  className = "",
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [open]);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        aria-expanded={open}
        aria-label={title}
        onClick={() => setOpen((v) => !v)}
        className={`w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 flex items-center justify-between gap-2 text-left transition active:scale-[0.98] ${className}`}
      >
        <span className="truncate font-medium">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          size={15}
          strokeWidth={2}
          className={`shrink-0 text-slate-500 transition-transform duration-300 ${
            open ? "rotate-180" : "rotate-0"
          }`}
        />
      </button>

      {/* 浮動覆蓋下拉選單（不推擠同列金額或下方欄位） */}
      <div
        className={`absolute left-0 right-0 top-full mt-1.5 z-[80] origin-top transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          open
            ? "opacity-100 scale-y-100 translate-y-0 pointer-events-auto"
            : "opacity-0 scale-y-95 -translate-y-1 pointer-events-none"
        }`}
      >
        <div className="p-1.5 rounded-[16px] bg-white/95 backdrop-blur-xl border border-white shadow-xl max-h-[210px] overflow-y-auto space-y-1">
          {options.map((opt) => {
            const isActive = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full min-h-[40px] px-3 rounded-[12px] text-xs font-semibold flex items-center justify-between gap-2 transition ${
                  isActive
                    ? "bg-[#5b8270] text-white shadow-sm"
                    : "bg-white/70 text-slate-800 hover:bg-slate-100/80"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isActive && <Check size={14} strokeWidth={2.4} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
