import React, { useState } from "react";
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
  const selected = options.find((o) => o.value === value);

  return (
    <div className="w-full">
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

      {/* 原地手風琴展開 / 收合動畫 */}
      <div
        className="grid transition-[grid-template-rows,opacity,margin] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
        style={{
          gridTemplateRows: open ? "1fr" : "0fr",
          opacity: open ? 1 : 0,
          marginTop: open ? "6px" : "0px",
        }}
      >
        <div className="overflow-hidden">
          <div className="p-1.5 rounded-[16px] bg-white/85 border border-white/95 shadow-sm max-h-[210px] overflow-y-auto space-y-1">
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
    </div>
  );
};
