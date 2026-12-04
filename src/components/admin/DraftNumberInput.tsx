"use client";

import { useEffect, useRef, useState } from "react";

type DraftNumberInputProps = {
  value: number;
  min?: number;
  max?: number;
  emptyAsZero?: boolean;
  allowZeroDisplay?: boolean;
  /** true면 타이핑 중에도 유효 값을 즉시 반영(로컬 상태 전용). 기본 false(blur/Enter 시 반영). */
  commitOnChange?: boolean;
  placeholder?: string;
  className?: string;
  onCommit: (nextValue: number) => void;
};

/**
 * 포커스 중에는 사용자 입력을 그대로 유지(실시간 저장/덮어쓰기 차단)하고,
 * 입력 완료(blur / Enter) 시 최종 클램핑하여 반영하는 숫자 입력기.
 */
export function DraftNumberInput({
  value,
  min = 0,
  max,
  emptyAsZero = true,
  allowZeroDisplay = true,
  commitOnChange = false,
  placeholder,
  className = "",
  onCommit,
}: DraftNumberInputProps) {
  const formatPropValue = (n: number) => {
    if (!allowZeroDisplay && n <= 0) return "";
    return String(Math.floor(Number(n) || 0));
  };

  const [draft, setDraft] = useState<string>(() => formatPropValue(value));
  const focusedRef = useRef(false);
  const revertOnBlurRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(formatPropValue(value));
    }
  }, [value, allowZeroDisplay]);

  const clampValue = (n: number) => {
    let clamped = Math.max(min, Math.floor(n));
    if (typeof max === "number" && Number.isFinite(max)) {
      clamped = Math.min(max, clamped);
    }
    return clamped;
  };

  const commitDraft = (raw: string) => {
    const cleaned = raw.replace(/[^\d]/g, "");
    if (!cleaned) {
      const next = emptyAsZero ? clampValue(0) : value;
      setDraft(formatPropValue(next));
      if (next !== value) onCommit(next);
      return;
    }
    const parsed = parseInt(cleaned, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(formatPropValue(value));
      return;
    }
    const clamped = clampValue(parsed);
    setDraft(formatPropValue(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      className={className}
      value={draft}
      placeholder={placeholder}
      onFocus={() => {
        focusedRef.current = true;
        revertOnBlurRef.current = false;
      }}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^\d]/g, "");
        setDraft(cleaned);
        if (!commitOnChange) return;
        if (!cleaned) {
          if (emptyAsZero && min <= 0) {
            onCommit(0);
          }
          return;
        }
        const parsed = parseInt(cleaned, 10);
        if (!Number.isFinite(parsed)) return;
        const aboveMin = parsed >= min;
        const belowMax = typeof max !== "number" || parsed <= max;
        if (aboveMin && belowMax) {
          onCommit(parsed);
        }
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        if (revertOnBlurRef.current) {
          revertOnBlurRef.current = false;
          setDraft(formatPropValue(value));
          return;
        }
        commitDraft(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          revertOnBlurRef.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}
