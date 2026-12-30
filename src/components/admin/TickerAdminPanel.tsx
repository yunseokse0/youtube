"use client";

import React, { useState, useEffect, useRef } from "react";
import type { AppState, TickerPreset, TickerSettings } from "@/types";
import { MarqueeTickerOverlay } from "@/components/overlay/MarqueeTickerOverlay";

type Props = {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  userId: string;
};

const DEFAULT_TICKER_SETTINGS: TickerSettings = {
  enabled: false,
  badgeText: "NOTICE",
  badgeBgColor: "#dc2626",
  badgeTextColor: "#ffffff",
  text: "",
  speedSec: 35,
  fontSizePx: 14,
  textColor: "#ffffff",
  bgColor: "rgba(10, 10, 10, 0.85)",
};

export function TickerAdminPanel({ state, onUpdateState, userId }: Props) {
  const settings: TickerSettings = state.tickerSettings || DEFAULT_TICKER_SETTINGS;
  const savedBadgeText = settings.badgeText ?? "NOTICE";
  const savedBadgeBgColor = settings.badgeBgColor || "#dc2626";
  const savedText = settings.text ?? "";
  const savedSpeedSec = settings.speedSec || 35;
  const savedFontSizePx = settings.fontSizePx || 14;

  const [badgeText, setBadgeText] = useState(savedBadgeText);
  const [badgeBgColor, setBadgeBgColor] = useState(savedBadgeBgColor);
  const [text, setText] = useState(savedText);
  const [speedSec, setSpeedSec] = useState(savedSpeedSec);
  const [fontSizePx, setFontSizePx] = useState(savedFontSizePx);
  const [newPresetName, setNewPresetName] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const presets: TickerPreset[] = Array.isArray(settings.presets) ? settings.presets : [];
  const activePresetId = settings.activePresetId || "";
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDirtyRef = useRef(false);

  const hasUnsavedChanges =
    badgeText !== savedBadgeText ||
    badgeBgColor !== savedBadgeBgColor ||
    text !== savedText ||
    speedSec !== savedSpeedSec ||
    fontSizePx !== savedFontSizePx;

  const lastRemoteSigRef = useRef("");
  const remoteSig = JSON.stringify([
    savedBadgeText,
    savedBadgeBgColor,
    savedText,
    savedSpeedSec,
    savedFontSizePx,
  ]);

  // 원격/외부 상태가 실제로 바뀌었고 사용자가 현재 편집 중(dirty)이 아닐 때만 로컬 입력폼 동기화
  useEffect(() => {
    if (remoteSig === lastRemoteSigRef.current) return;
    lastRemoteSigRef.current = remoteSig;
    if (isDirtyRef.current) return;
    setBadgeText(savedBadgeText);
    setBadgeBgColor(savedBadgeBgColor);
    setText(savedText);
    setSpeedSec(savedSpeedSec);
    setFontSizePx(savedFontSizePx);
  }, [
    remoteSig,
    savedBadgeText,
    savedBadgeBgColor,
    savedText,
    savedSpeedSec,
    savedFontSizePx,
  ]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  const updateSettings = async (patch: Partial<TickerSettings>, opts?: { clearDirty?: boolean }) => {
    const nextSettings: TickerSettings = {
      ...settings,
      ...patch,
    };
    if (opts?.clearDirty) {
      isDirtyRef.current = false;
    }
    const nextState: AppState = {
      ...state,
      tickerSettings: nextSettings,
      updatedAt: Date.now(),
    };
    lastRemoteSigRef.current = JSON.stringify([
      nextSettings.badgeText ?? "NOTICE",
      nextSettings.badgeBgColor || "#dc2626",
      nextSettings.text ?? "",
      nextSettings.speedSec || 35,
      nextSettings.fontSizePx || 14,
    ]);
    onUpdateState(nextState);

    if (userId) {
      try {
        setSaveStatus("saving");
        await fetch("/api/ticker", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            settings: nextSettings,
          }),
        });
        setSaveStatus("saved");
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        savedTimerRef.current = setTimeout(() => setSaveStatus("idle"), 2500);
      } catch (err) {
        console.error("[TickerAdminPanel] api update error:", err);
        setSaveStatus("idle");
      }
    }
  };

  // 현재 등록된 시그니처 목록에서 미리보기/입력칸만 채움 (저장·송출 버튼을 눌러야 실제 교체됨)
  const handleAutoFillFromSigs = () => {
    const inv = state.sigInventory || [];
    if (inv.length === 0) {
      alert("현재 등록된 시그니처가 없습니다. 시그 판매 관리에서 시그니처를 먼저 등록해주세요.");
      return;
    }
    const formatted = inv
      .map((s) => `✦ ${s.name} ${Number(s.price || 0).toLocaleString()}원`)
      .join(" ");
    isDirtyRef.current = true;
    setText(formatted);
    setSaveStatus("idle");
  };

  const handleSaveNewPreset = () => {
    if (!text.trim()) {
      alert("프리셋으로 저장할 전광판 문구를 먼저 입력해주세요.");
      return;
    }
    const name =
      newPresetName.trim() ||
      (badgeText.trim() ? `${badgeText.trim()} · ${text.trim().slice(0, 12)}` : text.trim().slice(0, 16));
    const nextPreset: TickerPreset = {
      id: `tp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      badgeText,
      badgeBgColor,
      text,
      speedSec,
      fontSizePx,
    };
    const nextPresets = [...presets, nextPreset].slice(-30);
    setNewPresetName("");
    void updateSettings({ presets: nextPresets });
  };

  const handleApplyPreset = (preset: TickerPreset) => {
    const nextBadge = preset.badgeText ?? "NOTICE";
    const nextColor = preset.badgeBgColor || "#dc2626";
    const nextText = preset.text ?? "";
    const nextSpeed = preset.speedSec || 35;
    const nextFont = preset.fontSizePx || 14;
    setBadgeText(nextBadge);
    setBadgeBgColor(nextColor);
    setText(nextText);
    setSpeedSec(nextSpeed);
    setFontSizePx(nextFont);
    void updateSettings(
      {
        badgeText: nextBadge,
        badgeBgColor: nextColor,
        text: nextText,
        speedSec: nextSpeed,
        fontSizePx: nextFont,
        activePresetId: preset.id,
      },
      { clearDirty: true }
    );
  };

  const handleLoadPresetToEditor = (preset: TickerPreset) => {
    isDirtyRef.current = true;
    setBadgeText(preset.badgeText ?? "NOTICE");
    setBadgeBgColor(preset.badgeBgColor || "#dc2626");
    setText(preset.text ?? "");
    setSpeedSec(preset.speedSec || 35);
    setFontSizePx(preset.fontSizePx || 14);
    setSaveStatus("idle");
  };

  const handleOverwritePreset = (presetId: string) => {
    const nextPresets = presets.map((p) =>
      p.id === presetId
        ? {
            ...p,
            badgeText,
            badgeBgColor,
            text,
            speedSec,
            fontSizePx,
          }
        : p
    );
    void updateSettings({ presets: nextPresets });
  };

  const handleDeletePreset = (presetId: string) => {
    const nextPresets = presets.filter((p) => p.id !== presetId);
    void updateSettings({
      presets: nextPresets,
      ...(activePresetId === presetId ? { activePresetId: "" } : {}),
    });
  };

  return (
    <div className="space-y-4 text-xs text-neutral-300">
      {/* 1. 상단 마스터 스위치 및 OBS 링크 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-neutral-900/80 p-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-white">📢 하단 횡스크롤 전광판 (Marquee Ticker)</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                settings.enabled
                  ? "bg-red-500/20 text-red-300 border border-red-500/30"
                  : "bg-neutral-800 text-neutral-400 border border-neutral-700"
              }`}
            >
              {settings.enabled ? "● 전광판 활성화" : "○ 비활성화"}
            </span>
          </div>
          <p className="text-[11px] text-neutral-400">
            방송 화면 최하단에 좌측 고정 배지([NOTICE])와 함께 우측에서 좌측으로 끊김 없이 흐르는 티커를 송출합니다.
          </p>
        </div>

        <button
          type="button"
          onClick={() => updateSettings({ enabled: !settings.enabled })}
          className={`rounded-lg px-4 py-2 font-bold text-xs transition-colors shadow-sm ${
            settings.enabled
              ? "bg-red-600 hover:bg-red-500 text-white"
              : "bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-white/10"
          }`}
        >
          {settings.enabled ? "전광판 끄기 (OFF)" : "전광판 켜기 (ON)"}
        </button>
      </div>

      {/* OBS 오버레이 링크 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-950/20 px-3 py-2.5 text-[11px]">
        <div className="flex items-center gap-2 text-neutral-200">
          <span className="text-base">📺</span>
          <div>
            <div className="font-bold text-red-300">전광판 오버레이 (`/overlay/ticker`)</div>
            <div className="text-[11px] text-neutral-400">
              OBS 브라우저 소스(권장 너비 1920, 높이 60~80)로 추가하여 화면 최하단에 배치하세요.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const origin = typeof window !== "undefined" ? window.location.origin : "";
              const url = `${origin}/overlay/ticker?u=${encodeURIComponent(userId)}&host=obs`;
              navigator.clipboard.writeText(url);
              alert(`전광판 오버레이 URL이 복사되었습니다:\n${url}`);
            }}
            className="rounded bg-red-600 hover:bg-red-500 px-3 py-1.5 text-white font-bold text-[11px] shadow-sm flex items-center gap-1"
          >
            📋 오버레이 URL 복사
          </button>
          <a
            href={`/overlay/ticker?u=${encodeURIComponent(userId)}&host=obs`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1.5 text-neutral-300 border border-white/10 text-[11px] font-medium"
          >
            ↗️ 오버레이 열기
          </a>
        </div>
      </div>

      {/* 2. 세부 설정 그리드 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-white/10 bg-neutral-950/40 p-3">
        {/* 배지 설정 */}
        <div className="space-y-2">
          <label className="text-[11px] font-medium text-neutral-400">
            🏷️ 좌측 고정 배지 문구 & 색상
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              className="w-full rounded bg-neutral-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
              value={badgeText}
              onChange={(e) => {
                isDirtyRef.current = true;
                setBadgeText(e.target.value);
                setSaveStatus("idle");
              }}
              placeholder="NOTICE"
            />
            <input
              type="color"
              className="h-8 w-10 rounded border border-white/10 bg-neutral-900 p-0.5 cursor-pointer"
              value={badgeBgColor}
              onChange={(e) => {
                isDirtyRef.current = true;
                setBadgeBgColor(e.target.value);
                setSaveStatus("idle");
              }}
              title="배지 배경색 선택"
            />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {["NOTICE", "공지사항", "시그안내", "출근전쟁", "방송규칙"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  isDirtyRef.current = true;
                  setBadgeText(preset);
                  setSaveStatus("idle");
                }}
                className="rounded bg-neutral-900 hover:bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300 border border-white/10"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* 스크롤 속도 및 글자 크기 */}
        <div className="space-y-2">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>⚡ 롤링 속도 (글자 길이에 맞춰 체감 속도 자동 보정)</span>
            <span className="font-mono text-amber-400 font-bold">{speedSec}초 ({speedSec <= 20 ? "빠름" : speedSec <= 40 ? "보통" : "느림"})</span>
          </div>
          <input
            type="range"
            min="10"
            max="90"
            step="5"
            className="w-full cursor-pointer accent-red-500"
            value={speedSec}
            onChange={(e) => {
              isDirtyRef.current = true;
              setSpeedSec(Number(e.target.value));
              setSaveStatus("idle");
            }}
          />

          <div className="flex justify-between text-[11px] text-neutral-400 pt-1">
            <span>🔤 글자 크기</span>
            <span className="font-mono text-amber-400 font-bold">{fontSizePx}px</span>
          </div>
          <input
            type="range"
            min="11"
            max="24"
            step="1"
            className="w-full cursor-pointer accent-red-500"
            value={fontSizePx}
            onChange={(e) => {
              isDirtyRef.current = true;
              setFontSizePx(Number(e.target.value));
              setSaveStatus("idle");
            }}
          />
        </div>
      </div>

      {/* 2.5 전광판 메시지 프리셋 (미리 만들어두고 수동 교체) */}
      <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-xs text-amber-300 flex items-center gap-1.5">
              <span>📌</span>
              <span>전광판 메시지 프리셋 (수동 교체)</span>
              <span className="rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] text-amber-200">
                {presets.length}개 저장됨
              </span>
            </div>
            <p className="text-[10px] text-neutral-400 mt-0.5">
              자주 쓰는 공지·규칙·시그 안내 문구를 프리셋으로 저장해 두고, 방송 중 클릭 한 번으로 즉시 송출 문구를 교체할 수 있습니다.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  handleSaveNewPreset();
                }
              }}
              placeholder="프리셋 이름 (예: 난사데이 규칙)"
              className="w-44 rounded bg-neutral-900 border border-white/15 px-2.5 py-1 text-[11px] text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={handleSaveNewPreset}
              className="rounded bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
            >
              ➕ 현재 내용 프리셋 저장
            </button>
          </div>
        </div>

        {presets.length === 0 ? (
          <div className="rounded border border-dashed border-white/10 bg-black/30 px-3 py-2.5 text-center text-[11px] text-neutral-500">
            저장된 프리셋이 없습니다. 아래에서 배지·문구·속도를 작성한 뒤 <b>[➕ 현재 내용 프리셋 저장]</b>을 눌러 미리 등록해 보세요.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {presets.map((preset) => {
              const isCurrentLive =
                activePresetId === preset.id &&
                savedText === preset.text &&
                savedBadgeText === preset.badgeText;
              return (
                <div
                  key={preset.id}
                  className={`flex flex-col justify-between gap-2 rounded-lg border p-2.5 transition-colors ${
                    isCurrentLive
                      ? "border-emerald-400/60 bg-emerald-950/25 shadow-[0_0_12px_rgba(16,185,129,0.15)]"
                      : "border-white/10 bg-neutral-900/80 hover:border-amber-400/40"
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: preset.badgeBgColor || "#dc2626" }}
                        >
                          {preset.badgeText || "NOTICE"}
                        </span>
                        <span className="truncate font-bold text-xs text-white">
                          {preset.name}
                        </span>
                        {isCurrentLive && (
                          <span className="shrink-0 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-300">
                            송출중
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px] text-neutral-500 font-mono">
                        {preset.speedSec || 35}s · {preset.fontSizePx || 14}px
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[11px] text-neutral-300 break-all">
                      {preset.text || "(문구 없음)"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-white/5">
                    <button
                      type="button"
                      onClick={() => handleLoadPresetToEditor(preset)}
                      className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-2 py-0.5 text-[10px] text-neutral-300 cursor-pointer"
                      title="아래 편집창으로 불러오기"
                    >
                      ✏️ 불러오기
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOverwritePreset(preset.id)}
                      className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-2 py-0.5 text-[10px] text-amber-300 cursor-pointer"
                      title="현재 편집창 내용으로 이 프리셋 덮어쓰기"
                    >
                      💾 덮어쓰기
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePreset(preset.id)}
                      className="rounded bg-rose-950/50 hover:bg-rose-900/70 border border-rose-500/30 px-2 py-0.5 text-[10px] text-rose-300 cursor-pointer"
                    >
                      삭제
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className={`rounded px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm cursor-pointer ${
                        isCurrentLive
                          ? "bg-emerald-600 hover:bg-emerald-500"
                          : "bg-red-600 hover:bg-red-500"
                      }`}
                    >
                      {isCurrentLive ? "🔄 재송출" : "🚀 송출 교체"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. 티커 본문 텍스트 편집 & 자동 생성 버튼 */}
      <div className="rounded-lg border border-white/10 bg-neutral-950/40 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-neutral-400">
            📝 전광판 본문 문구 (우측에서 좌측으로 흐를 내용)
          </label>
          <div className="flex items-center gap-2">
            {hasUnsavedChanges && saveStatus !== "saving" && (
              <span className="rounded bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                미송출 변경 있음
              </span>
            )}
            <button
              type="button"
              onClick={() => updateSettings({ badgeText, badgeBgColor, text, speedSec, fontSizePx }, { clearDirty: true })}
              disabled={saveStatus === "saving"}
              className={`rounded px-3 py-1 text-[11px] font-bold flex items-center gap-1 shadow-sm transition-all cursor-pointer ${
                saveStatus === "saved"
                  ? "bg-emerald-600 text-white"
                  : saveStatus === "saving"
                  ? "bg-amber-600 text-white animate-pulse"
                  : hasUnsavedChanges
                  ? "bg-red-600 hover:bg-red-500 text-white ring-2 ring-amber-400/70"
                  : "bg-red-600 hover:bg-red-500 text-white"
              }`}
            >
              {saveStatus === "saved"
                ? "✅ 저장 및 송출 완료!"
                : saveStatus === "saving"
                ? "⏳ 저장 중..."
                : "💾 전광판 설정 저장 및 즉시 송출"}
            </button>
            <button
              type="button"
              onClick={handleAutoFillFromSigs}
              className="rounded bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] text-white font-bold flex items-center gap-1 shadow-sm cursor-pointer"
            >
              🪄 시그 목록에서 자동 채우기
            </button>
          </div>
        </div>

        <textarea
          rows={3}
          className="w-full rounded bg-neutral-900 border border-white/10 p-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-red-500"
          value={text}
          onChange={(e) => {
            isDirtyRef.current = true;
            setText(e.target.value);
            setSaveStatus("idle");
          }}
          placeholder="✦ 시그니처 1 30000원 ✦ 시그니처 2 50000원 ✦ 후원 감사드립니다 ✦ ..."
        />
        <div className="flex items-center justify-between text-[10px] text-neutral-500">
          <span>* 입력·배지·속도 변경은 아래 실시간 미리보기에만 표시되며, [💾 전광판 설정 저장 및 즉시 송출]을 눌러야 실제 오버레이 내용이 교체됩니다.</span>
          {saveStatus === "saved" && <span className="text-emerald-400 font-semibold">오버레이 실시간 송출됨</span>}
        </div>
      </div>

      {/* 4. 실시간 미리보기 (Admin Live Preview) */}
      <div className="rounded-lg border border-white/10 bg-neutral-900/60 p-3 space-y-2">
        <div className="text-[11px] font-semibold text-neutral-400 flex items-center justify-between">
          <span>👀 전광판 실시간 미리보기</span>
          <span className="text-[10px] text-neutral-500">
            {hasUnsavedChanges ? "편집 중 미리보기 (버튼을 눌러야 실제 송출 교체)" : "실제 오버레이 송출 화면과 동일"}
          </span>
        </div>
        <div className="relative h-12 w-full rounded-md border border-white/10 bg-neutral-950 overflow-hidden flex items-center justify-center">
          {text.trim() ? (
            <MarqueeTickerOverlay
              inlinePreview
              settings={{
                enabled: true,
                badgeText,
                badgeBgColor,
                badgeTextColor: "#ffffff",
                text,
                speedSec,
                fontSizePx,
                textColor: "#ffffff",
                bgColor: "rgba(10, 10, 10, 0.95)",
              }}
            />
          ) : (
            <span className="text-[11px] text-neutral-500">문구를 입력하면 여기에 전광판 흐름 미리보기가 표시됩니다.</span>
          )}
        </div>
      </div>
    </div>
  );
}
