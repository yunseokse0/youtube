"use client";

import { useEffect, useRef, useState } from "react";

type DraftTextInputProps = {
  value: string;
  placeholder?: string;
  className?: string;
  trimOnCommit?: boolean;
  onCommit: (nextValue: string) => void;
};

/**
 * 한글 IME 조합 중이나 타이핑 중 실시간 저장/리렌더로 인한 글자 끊김·공백 제거를 막고,
 * 입력 완료(blur / Enter) 시에만 최종 텍스트를 반영하는 입력기.
 */
export function DraftTextInput({
  value,
  placeholder,
  className = "",
  trimOnCommit = true,
  onCommit,
}: DraftTextInputProps) {
  const [draft, setDraft] = useState<string>(value || "");
  const focusedRef = useRef(false);
  const composingRef = useRef(false);
  const revertOnBlurRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value || "");
    }
  }, [value]);

  const commitDraft = (raw: string) => {
    const next = trimOnCommit ? raw.trim() : raw;
    setDraft(next);
    if (next !== (value || "")) {
      onCommit(next);
    }
  };

  return (
    <input
      type="text"
      className={className}
      value={draft}
      placeholder={placeholder}
      onFocus={() => {
        focusedRef.current = true;
        revertOnBlurRef.current = false;
      }}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        setDraft(e.currentTarget.value);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        composingRef.current = false;
        if (revertOnBlurRef.current) {
          revertOnBlurRef.current = false;
          setDraft(value || "");
          return;
        }
        commitDraft(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !composingRef.current && !e.nativeEvent.isComposing) {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          revertOnBlurRef.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}
