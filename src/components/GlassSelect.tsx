import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, X } from "lucide-react";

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
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full min-h-[46px] px-3 rounded-[16px] border border-slate-400/25 bg-white/75 text-sm text-slate-800 flex items-center justify-between gap-2 text-left transition active:scale-[0.98] ${className}`}
      >
        <span className="truncate font-medium">{selected ? selected.label : placeholder}</span>
        <ChevronDown size={15} strokeWidth={2} className="shrink-0 text-slate-500" />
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
            <div className="lg-glass w-full max-w-[392px] max-h-[72dvh] flex flex-col rounded-[26px] p-4 shadow-2xl anim-modal-in">
              <div className="flex items-center justify-between pb-3 mb-2 border-b border-slate-300/40 shrink-0">
                <h4 className="text-sm font-bold text-slate-800">{title}</h4>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="關閉選單"
                  className="lg-btn !min-w-[36px] !min-h-[36px] w-9 h-9 rounded-full bg-white/70 border border-white/90 flex items-center justify-center text-slate-600"
                >
                  <X size={16} strokeWidth={2} />
                </button>
              </div>
              <div className="overflow-y-auto space-y-1.5 pr-0.5">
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
                      className={`w-full min-h-[46px] px-3.5 rounded-[16px] text-sm font-semibold flex items-center justify-between gap-2 transition ${
                        isActive
                          ? "bg-[#5b8270] text-white shadow-sm"
                          : "bg-white/75 text-slate-800 border border-white/90 hover:bg-white"
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isActive && <Check size={16} strokeWidth={2.4} className="shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
