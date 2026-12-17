import React, { useState } from "react";
import { Delete } from "lucide-react";

interface MiniCalculatorProps {
  onApply: (value: number) => void;
}

/**
 * 純手寫安全四則運算解析器（不依賴 eval / Function，100% 相容嚴格 CSP 與 Android WebView）
 */
export function evaluateSafeExpression(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9+\-*/.]/g, "").replace(/[+\-*/.]+$/, "");
  if (!cleaned) return null;

  const tokens: Array<number | string> = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if ("+-*/".includes(ch)) {
      // 處理開頭或運算符後的負號
      if (ch === "-" && (tokens.length === 0 || typeof tokens[tokens.length - 1] === "string")) {
        let numStr = "-";
        i++;
        while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
          numStr += cleaned[i++];
        }
        const n = parseFloat(numStr);
        if (!Number.isFinite(n)) return null;
        tokens.push(n);
      } else {
        tokens.push(ch);
        i++;
      }
    } else {
      let numStr = "";
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
        numStr += cleaned[i++];
      }
      const n = parseFloat(numStr);
      if (!Number.isFinite(n)) return null;
      tokens.push(n);
    }
  }

  if (tokens.length === 0 || typeof tokens[0] !== "number") return null;

  // 第一輪：先算乘除
  const stack: Array<number | string> = [tokens[0]];
  for (let idx = 1; idx < tokens.length; idx += 2) {
    const op = tokens[idx];
    const rhs = tokens[idx + 1];
    if (typeof op !== "string" || typeof rhs !== "number") return null;
    if (op === "*" || op === "/") {
      const lhs = stack.pop() as number;
      if (op === "/" && rhs === 0) return null;
      stack.push(op === "*" ? lhs * rhs : lhs / rhs);
    } else {
      stack.push(op, rhs);
    }
  }

  // 第二輪：再算加減
  let result = stack[0] as number;
  for (let idx = 1; idx < stack.length; idx += 2) {
    const op = stack[idx] as string;
    const rhs = stack[idx + 1] as number;
    result = op === "+" ? result + rhs : result - rhs;
  }

  if (!Number.isFinite(result)) return null;
  return Math.round(result * 100) / 100;
}

export const MiniCalculator: React.FC<MiniCalculatorProps> = ({ onApply }) => {
  const [expr, setExpr] = useState("");

  const append = (ch: string) => {
    setExpr((prev) => prev + ch);
  };

  const evaluate = () => {
    const res = evaluateSafeExpression(expr);
    if (res !== null) {
      setExpr(String(res));
      onApply(res);
    }
  };

  const keys = ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "=", "+"];

  return (
    <div className="p-3 rounded-[20px] bg-white/60 border border-white/80 space-y-2">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[14px] bg-white/75 border border-slate-200/60">
        <span className="tabular-nums text-sm font-bold text-slate-800 truncate min-h-[20px]">
          {expr || "0"}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setExpr((p) => p.slice(0, -1))}
            aria-label="倒退"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/50"
          >
            <Delete size={15} strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => setExpr("")}
            className="px-2 py-1 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-200/50"
          >
            C
          </button>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => (k === "=" ? evaluate() : append(k))}
            className={`h-10 rounded-[12px] font-bold text-sm tabular-nums transition active:scale-95 ${
              k === "="
                ? "bg-[#5b8270] text-white"
                : ["/", "*", "-", "+"].includes(k)
                ? "bg-slate-200/70 text-slate-700"
                : "bg-white/80 text-slate-800"
            }`}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  );
};
