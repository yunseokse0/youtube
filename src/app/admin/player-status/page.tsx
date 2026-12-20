"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSSEConnection } from "@/lib/sse-client";
import {
  DEFAULT_PLAYER_STATUS_STYLE,
  MAX_PLAYER_STATUS_COUNT,
  PLAYER_STATUS_LAYOUTS,
  PLAYER_STATUS_THEMES,
  STATUS_KEYS,
  STATUS_META,
  createDefaultInputPolicy,
  createEmptyStatusCounts,
  getEffectivePlayerStatusLimit,
  getPlayerStatusMaxCount,
  normalizePlayerStatusLayout,
  normalizePlayerStatusState,
  normalizePlayerStatusStyle,
  normalizePlayerStatusTheme,
} from "@/lib/player-status";
import type {
  PlayerStatusOverlayLayout,
  PlayerStatusOverlayStyle,
  PlayerStatusOverlayTheme,
  PlayerStatusState,
  StatusKey,
} from "@/types";

type SimpleMember = { id: string; name: string };

function CountInputCell({
  value,
  max = MAX_PLAYER_STATUS_COUNT,
  className,
  onCommit,
}: {
  value: number;
  max?: number;
  className?: string;
  onCommit: (nextVal: number) => void;
}) {
  const [draft, setDraft] = useState<string>(String(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(String(value));
    }
  }, [value, editing]);

  const commit = () => {
    setEditing(false);
    const parsed = Math.max(0, Math.min(max, Math.floor(Number(draft) || 0)));
    setDraft(String(parsed));
    if (parsed !== value) {
      onCommit(parsed);
    }
  };

  return (
    <input
      type="number"
      min={0}
      max={max}
      value={editing ? draft : String(value)}
      onFocus={() => {
        setEditing(true);
        setDraft(String(value));
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
      className={
        className ||
        "h-7 w-12 rounded border border-white/15 bg-neutral-950 text-center font-bold tabular-nums text-white"
      }
    />
  );
}

function MaxLimitControl({
  value,
  onCommit,
}: {
  value: number | null;
  onCommit: (nextMax: number | null) => void;
}) {
  const [draft, setDraft] = useState<string>(value === null ? "" : String(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(value === null ? "" : String(value));
    }
  }, [value, editing]);

  const commitNumber = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed === "") {
      setDraft(value === null ? "0" : String(value));
      return;
    }
    const parsed = Math.max(0, Math.min(MAX_PLAYER_STATUS_COUNT, Math.floor(Number(trimmed) || 0)));
    setDraft(String(parsed));
    if (parsed !== value) {
      onCommit(parsed);
    }
  };

  if (value === null) {
    return (
      <div className="flex items-center gap-1.5">
        <span className="rounded bg-sky-500/20 border border-sky-400/40 px-2 py-0.5 text-[11px] font-bold text-sky-200">
          무제한
        </span>
        <button
          type="button"
          onClick={() => onCommit(3)}
          className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-1.5 py-0.5 text-[10px] text-neutral-300 cursor-pointer"
          title="최대 횟수 제한 설정"
        >
          제한
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        type="number"
        min={0}
        max={MAX_PLAYER_STATUS_COUNT}
        value={editing ? draft : String(value)}
        onFocus={() => {
          setEditing(true);
          setDraft(String(value));
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitNumber}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
        className="h-6 w-12 rounded border border-amber-400/40 bg-neutral-950 text-center text-xs font-bold tabular-nums text-amber-200"
      />
      <button
        type="button"
        onClick={() => onCommit(null)}
        title="무제한으로 전환"
        className="rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-400/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 cursor-pointer"
      >
        무제한
      </button>
    </div>
  );
}

function AdminPlayerStatusContent() {
  const sp = useSearchParams();
  const [userId, setUserId] = useState<string>((sp.get("u") || "").trim());
  const [members, setMembers] = useState<SimpleMember[]>([]);
  const [playerStatus, setPlayerStatus] = useState<PlayerStatusState>({
    policy: createDefaultInputPolicy(),
    counts: {},
  });
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const lastUpdatedAtRef = useRef<number>(0);

  const applyIncomingStatus = useCallback((rawStatus: unknown, incomingAt?: number) => {
    const ts = Number(incomingAt || 0);
    if (ts > 0 && ts < lastUpdatedAtRef.current) return;
    if (ts > 0) lastUpdatedAtRef.current = ts;
    setPlayerStatus(normalizePlayerStatusState(rawStatus));
  }, []);

  useEffect(() => {
    const fromQuery = (sp.get("u") || "").trim();
    if (fromQuery) {
      setUserId(fromQuery);
      return;
    }
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.user?.id) setUserId(String(d.user.id));
        else setUserId("finalent");
      })
      .catch(() => setUserId("finalent"));
  }, [sp]);

  const fetchState = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/player-status?u=${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (data?.ok) {
        setMembers(Array.isArray(data.members) ? data.members : []);
        applyIncomingStatus(data.playerStatus, data.updatedAt);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void fetchState();
    const onVis = () => {
      if (document.visibilityState === "visible") void fetchState();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [fetchState]);

  useSSEConnection((incoming: unknown) => {
    const ev = incoming as {
      type?: string;
      userId?: string;
      playerStatus?: unknown;
      updatedAt?: number;
    } | null;
    if (!ev) return;
    if (ev.userId && userId && String(ev.userId) !== String(userId)) return;
    if (ev.type === "player_status_updated" && ev.playerStatus) {
      applyIncomingStatus(ev.playerStatus, ev.updatedAt);
    } else if (ev.type === "state_updated") {
      void fetchState();
    }
  });

  const postAction = async (payload: Record<string, unknown>, label?: string) => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/player-status?u=${encodeURIComponent(userId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ userId, ...payload }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data.playerStatus) {
        applyIncomingStatus(data.playerStatus, data.updatedAt);
        if (label) setStatusMsg(`${label} 반영됨`);
      } else {
        setStatusMsg(data?.error ? `오류: ${data.error}` : "저장 실패");
      }
    } catch {
      setStatusMsg("네트워크 오류");
    }
  };

  const togglePolicy = (key: StatusKey) => {
    const nextEnabled = !playerStatus.policy[key];
    setPlayerStatus((prev) => ({
      ...prev,
      policy: { ...prev.policy, [key]: nextEnabled },
    }));
    void postAction(
      { action: "admin:setPolicy", key, enabled: nextEnabled },
      `${STATUS_META[key].label} ${nextEnabled ? "입력 허용" : "잠금"}`
    );
  };

  const toggleVisible = (key: StatusKey) => {
    const nextVisible = !(playerStatus.visible?.[key] !== false);
    setPlayerStatus((prev) => ({
      ...prev,
      visible: {
        restroom: prev.visible?.restroom !== false,
        eat: prev.visible?.eat !== false,
        noEat: prev.visible?.noEat !== false,
        smoke: prev.visible?.smoke !== false,
        noSmoke: prev.visible?.noSmoke !== false,
        [key]: nextVisible,
      },
    }));
    void postAction(
      { action: "admin:setVisible", key, visible: nextVisible },
      `${STATUS_META[key].label} ${nextVisible ? "표시" : "숨김"}`
    );
  };

  const adjustCount = (playerId: string, key: StatusKey, opts: { delta?: number; value?: number }) => {
    setPlayerStatus((prev) => {
      const row = prev.counts[playerId] ?? createEmptyStatusCounts();
      const limit = getEffectivePlayerStatusLimit(prev, key);
      const nextVal =
        typeof opts.value === "number"
          ? Math.max(0, Math.min(limit, Math.floor(opts.value)))
          : Math.max(0, Math.min(limit, Math.floor(row[key] + (opts.delta ?? 0))));
      return {
        ...prev,
        counts: {
          ...prev.counts,
          [playerId]: { ...row, [key]: nextVal },
        },
      };
    });
    void postAction({ action: "admin:adjustCount", playerId, key, ...opts });
  };

  const setMaxCount = (key: StatusKey, maxCount: number | null) => {
    const nextVal =
      maxCount === null ? null : Math.max(0, Math.min(MAX_PLAYER_STATUS_COUNT, Math.floor(maxCount)));
    setPlayerStatus((prev) => {
      const nextMax = { ...(prev.maxCounts ?? {}) };
      if (nextVal === null) {
        delete nextMax[key];
      } else {
        nextMax[key] = nextVal;
      }
      return {
        ...prev,
        maxCounts: nextMax,
      };
    });
    void postAction(
      { action: "admin:setMaxCount", key, maxCount: nextVal },
      `${STATUS_META[key].label} 최대값: ${nextVal !== null ? `${nextVal}회` : "무제한"}`
    );
  };

  const selectTheme = (theme: PlayerStatusOverlayTheme) => {
    setPlayerStatus((prev) => ({
      ...prev,
      theme,
    }));
    const label = PLAYER_STATUS_THEMES.find((t) => t.id === theme)?.label ?? theme;
    void postAction({ action: "admin:setTheme", theme }, `오버레이 테마: ${label}`);
  };

  const selectLayout = (layout: PlayerStatusOverlayLayout) => {
    setPlayerStatus((prev) => ({
      ...prev,
      layout,
    }));
    const label = PLAYER_STATUS_LAYOUTS.find((l) => l.id === layout)?.label ?? layout;
    void postAction({ action: "admin:setLayout", layout }, `오버레이 배치: ${label}`);
  };

  const updateStyle = (patch: Partial<PlayerStatusOverlayStyle>, label?: string) => {
    setPlayerStatus((prev) => ({
      ...prev,
      style: normalizePlayerStatusStyle({
        ...(prev.style ?? DEFAULT_PLAYER_STATUS_STYLE),
        ...patch,
      }),
    }));
    void postAction({ action: "admin:setStyle", style: patch }, label);
  };

  const handleResetAll = () => {
    if (!confirm("모든 플레이어의 화장실/먹어/먹지마/흡연/금연 횟수를 0으로 초기화할까요?")) return;
    void postAction({ action: "admin:resetAll" }, "전체 0으로 초기화");
  };

  const copyLink = async (key: string, path: string) => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {}
  };

  const currentTheme = normalizePlayerStatusTheme(playerStatus.theme);
  const currentLayout = normalizePlayerStatusLayout(playerStatus.layout);
  const currentStyle = normalizePlayerStatusStyle(playerStatus.style);
  const playerPagePath = `/player?u=${encodeURIComponent(userId || "finalent")}`;
  const overlayPath = `/overlay/player-status?u=${encodeURIComponent(userId || "finalent")}&host=obs`;

  return (
    <main className="min-h-screen bg-[#0c0d12] text-neutral-100 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h1 className="text-xl font-bold text-white">
              🎮 플레이어 상태 제어 (화장실 · 먹어 · 먹지마 · 흡연 · 금연)
            </h1>
            <p className="text-xs text-neutral-400 mt-1">
              항목별 입력 허용/잠금 전환 및 플레이어별 숫자 보정(-/+/직접입력) · 실시간 동기화
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {statusMsg && (
              <span className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                {statusMsg}
              </span>
            )}
            <Link
              href="/admin"
              className="rounded border border-white/15 bg-neutral-900 hover:bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200"
            >
              ← 관리자 홈
            </Link>
          </div>
        </div>

        {/* 빠른 링크 (플레이어 페이지 / 방송 오버레이) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-neutral-900/70 px-3 py-2.5 text-xs">
            <div className="min-w-0">
              <div className="font-semibold text-sky-300">📱 플레이어 입력 페이지 (`/player`)</div>
              <div className="truncate text-[11px] text-neutral-400">{playerPagePath}</div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() => void copyLink("player", playerPagePath)}
                className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1 text-[11px]"
              >
                {copiedKey === "player" ? "복사됨!" : "링크 복사"}
              </button>
              <a
                href={playerPagePath}
                target="_blank"
                rel="noreferrer"
                className="rounded bg-sky-700 hover:bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white"
              >
                열기 ↗
              </a>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-neutral-900/70 px-3 py-2.5 text-xs">
            <div className="min-w-0">
              <div className="font-semibold text-amber-300">📺 방송 오버레이 (`/overlay/player-status`)</div>
              <div className="truncate text-[11px] text-neutral-400">{overlayPath}</div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() => void copyLink("overlay", overlayPath)}
                className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1 text-[11px]"
              >
                {copiedKey === "overlay" ? "복사됨!" : "URL 복사"}
              </button>
              <a
                href={overlayPath}
                target="_blank"
                rel="noreferrer"
                className="rounded bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-black"
              >
                미리보기 ↗
              </a>
            </div>
          </div>
        </div>

        {/* 상단 제어 바: 4개 항목 입력 허용 / 잠금 */}
        <section className="rounded-lg border border-white/10 bg-neutral-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white">상단 제어 바 — 항목별 플레이어 입력 ON/OFF</h2>
            <button
              type="button"
              onClick={handleResetAll}
              className="rounded border border-rose-400/40 bg-rose-950/40 hover:bg-rose-900/60 px-3 py-1 text-xs font-semibold text-rose-200"
            >
              전체 카운트 0 초기화
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {STATUS_KEYS.map((key) => {
              const meta = STATUS_META[key];
              const enabled = playerStatus.policy[key];
              const isVisible = playerStatus.visible?.[key] !== false;
              return (
                <div
                  key={key}
                  className={`rounded-lg border p-3 space-y-2 transition ${
                    !isVisible
                      ? "border-white/10 bg-neutral-950/60 opacity-65"
                      : enabled
                        ? "border-emerald-400/40 bg-emerald-500/10"
                        : "border-rose-400/40 bg-rose-950/25"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-white">
                      {meta.emoji} {meta.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleVisible(key)}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold cursor-pointer transition ${
                        isVisible
                          ? "bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-white/15"
                          : "bg-neutral-700 hover:bg-neutral-600 text-neutral-300 border border-white/20"
                      }`}
                    >
                      {isVisible ? "👁️ 표시중" : "🙈 가림"}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePolicy(key)}
                    className={`w-full rounded-md py-1.5 text-xs font-black transition cursor-pointer ${
                      enabled
                        ? "bg-emerald-500 hover:bg-emerald-400 text-black"
                        : "bg-rose-600 hover:bg-rose-500 text-white"
                    }`}
                  >
                    {enabled ? "입력 허용" : "🔒 잠금"}
                  </button>
                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/10 text-[11px]">
                    <span className="text-neutral-400">최대 횟수</span>
                    <MaxLimitControl
                      value={getPlayerStatusMaxCount(playerStatus, key)}
                      onCommit={(nextMax) => setMaxCount(key, nextMax)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 오버레이 테마 선택 */}
        <section className="rounded-lg border border-white/10 bg-neutral-900/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">🎨 방송 오버레이 테마 (실시간 적용)</h2>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                선택 즉시 연결된 OBS 오버레이에 반영됩니다. URL에 <code>&amp;theme=테마ID</code>로 개별 고정도 가능합니다.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {PLAYER_STATUS_THEMES.map((t) => {
              const active = currentTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTheme(t.id)}
                  className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                    active
                      ? "border-amber-400/70 bg-amber-500/15 text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.18)]"
                      : "border-white/10 bg-neutral-950/70 hover:bg-neutral-800/70 text-neutral-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold">{t.label}</span>
                    {active && (
                      <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-black">
                        사용중
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-neutral-400 leading-snug">{t.desc}</div>
                </button>
              );
            })}
          </div>
          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="text-xs font-bold text-neutral-300">📐 오버레이 배치 방향</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {PLAYER_STATUS_LAYOUTS.map((l) => {
                const active = currentLayout === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => selectLayout(l.id)}
                    className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                      active
                        ? "border-sky-400/70 bg-sky-500/15 text-sky-100 shadow-[0_0_16px_rgba(56,189,248,0.18)]"
                        : "border-white/10 bg-neutral-950/70 hover:bg-neutral-800/70 text-neutral-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold">{l.label}</span>
                      {active && (
                        <span className="rounded bg-sky-400 px-1.5 py-0.5 text-[10px] font-black text-black">
                          사용중
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-neutral-400 leading-snug">{l.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-neutral-300">
                ✨ 텍스트 크기 · 컬러 · 외곽선 (UI 크기 유동 연동)
              </div>
              <button
                type="button"
                onClick={() => updateStyle({ ...DEFAULT_PLAYER_STATUS_STYLE }, "스타일 기본값 초기화")}
                className="rounded border border-white/15 bg-neutral-800 hover:bg-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 cursor-pointer"
              >
                스타일 초기화
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-white/10 bg-neutral-950/60 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-neutral-300 font-semibold">글자 · UI 크기</span>
                  <span className="font-mono font-bold text-sky-300">{currentStyle.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={48}
                  step={1}
                  value={currentStyle.fontSize}
                  onChange={(e) => updateStyle({ fontSize: Number(e.target.value) })}
                  className="w-full accent-sky-400 cursor-pointer"
                />
              </div>

              <div className="rounded-lg border border-white/10 bg-neutral-950/60 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-neutral-300 font-semibold">텍스트 색상</span>
                  <button
                    type="button"
                    onClick={() => updateStyle({ textColor: "" }, "텍스트 색상: 테마 기본")}
                    className="text-[10px] text-neutral-400 hover:text-white underline cursor-pointer"
                  >
                    테마 기본
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={currentStyle.textColor || "#ffffff"}
                    onChange={(e) => updateStyle({ textColor: e.target.value })}
                    className="h-7 w-12 rounded border border-white/15 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">
                    {currentStyle.textColor || "테마 기본값"}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-neutral-950/60 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-neutral-300 font-semibold">텍스트 외곽선</span>
                  <span className="font-mono font-bold text-amber-300">{currentStyle.outlineWidth}px</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={0.5}
                    value={currentStyle.outlineWidth}
                    onChange={(e) => updateStyle({ outlineWidth: Number(e.target.value) })}
                    className="flex-1 accent-amber-400 cursor-pointer"
                  />
                  <input
                    type="color"
                    value={currentStyle.outlineColor || "#000000"}
                    onChange={(e) => updateStyle({ outlineColor: e.target.value })}
                    className="h-7 w-10 rounded border border-white/15 bg-transparent cursor-pointer"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-neutral-950/60 p-2.5 space-y-1.5 sm:col-span-2 lg:col-span-3">
                <div className="flex items-center justify-between">
                  <span className="text-neutral-300 font-semibold">카드 테두리 두께 · 색상</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-emerald-300">{currentStyle.borderWidth}px</span>
                    <button
                      type="button"
                      onClick={() => updateStyle({ borderColor: "" }, "테두리 색상: 테마 기본")}
                      className="text-[10px] text-neutral-400 hover:text-white underline cursor-pointer"
                    >
                      테두리 색상 기본
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={1}
                    value={currentStyle.borderWidth}
                    onChange={(e) => updateStyle({ borderWidth: Number(e.target.value) })}
                    className="flex-1 accent-emerald-400 cursor-pointer"
                  />
                  <input
                    type="color"
                    value={currentStyle.borderColor || "#38bdf8"}
                    onChange={(e) => updateStyle({ borderColor: e.target.value })}
                    className="h-7 w-10 rounded border border-white/15 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-[11px] text-neutral-400">
                    {currentStyle.borderColor || "테마 기본"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 하단 플레이어 테이블 */}
        <section className="rounded-lg border border-white/10 bg-neutral-900/70 overflow-x-auto">
          <table className="min-w-[760px] w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-black/30 text-neutral-300">
                <th className="px-3 py-2.5 text-left">플레이어</th>
                {STATUS_KEYS.map((key) => {
                  const isVisible = playerStatus.visible?.[key] !== false;
                  const maxCap = getPlayerStatusMaxCount(playerStatus, key);
                  return (
                    <th key={`th-${key}`} className="px-3 py-2.5 text-center">
                      <span>{STATUS_META[key].emoji} {STATUS_META[key].label}</span>
                      {maxCap !== null ? (
                        <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] text-amber-200">
                          최대 {maxCap}
                        </span>
                      ) : (
                        <span className="ml-1 rounded bg-sky-500/15 px-1 py-0.5 text-[10px] text-sky-300">
                          무제한
                        </span>
                      )}
                      {!isVisible && (
                        <span className="ml-1 rounded bg-neutral-700 px-1 py-0.5 text-[10px] text-neutral-300">
                          가림
                        </span>
                      )}
                    </th>
                  );
                })}
                <th className="px-3 py-2.5 text-right">개인 링크</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-neutral-400">
                    불러오는 중…
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-neutral-400">
                    등록된 멤버가 없습니다.
                  </td>
                </tr>
              ) : (
                members.map((m) => {
                  const counts = playerStatus.counts[m.id] ?? createEmptyStatusCounts();
                  const personalUrl = `${playerPagePath}&m=${encodeURIComponent(m.id)}`;
                  return (
                    <tr key={m.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                      <td className="px-3 py-2.5 font-semibold text-white whitespace-nowrap">{m.name}</td>
                      {STATUS_KEYS.map((key) => (
                        <td key={`${m.id}-${key}`} className="px-2 py-2 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => adjustCount(m.id, key, { delta: -1 })}
                              className="h-7 w-7 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 font-bold text-neutral-200 cursor-pointer"
                            >
                              -
                            </button>
                            <CountInputCell
                              value={counts[key]}
                              max={getEffectivePlayerStatusLimit(playerStatus, key)}
                              onCommit={(nextVal) => adjustCount(m.id, key, { value: nextVal })}
                            />
                            <button
                              type="button"
                              onClick={() => adjustCount(m.id, key, { delta: 1 })}
                              className="h-7 w-7 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 font-bold text-neutral-200 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void copyLink(`m-${m.id}`, personalUrl)}
                          className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1 text-xs text-neutral-200"
                        >
                          {copiedKey === `m-${m.id}` ? "복사됨!" : "링크 복사"}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}

export default function AdminPlayerStatusPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0c0d12] p-6 text-neutral-400">로딩 중…</div>}>
      <AdminPlayerStatusContent />
    </Suspense>
  );
}
