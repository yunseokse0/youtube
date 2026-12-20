"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSSEConnection } from "@/lib/sse-client";
import {
  STATUS_KEYS,
  STATUS_META,
  createDefaultInputPolicy,
  createEmptyStatusCounts,
  getEffectivePlayerStatusLimit,
  getPlayerStatusCounts,
  getPlayerStatusMaxCount,
  normalizePlayerStatusState,
} from "@/lib/player-status";
import type { PlayerStatusState, StatusKey } from "@/types";

type SimpleMember = { id: string; name: string };

const CLICK_COOLDOWN_MS = 1200;

function PlayerInputContent() {
  const sp = useSearchParams();
  const queryUserId = (sp.get("u") || "").trim();
  const memberParam = (sp.get("m") || "").trim();
  const isLockedToMember = Boolean(memberParam);

  const [userId, setUserId] = useState<string>(queryUserId);
  const [members, setMembers] = useState<SimpleMember[]>([]);
  const [selectedId, setSelectedId] = useState<string>(memberParam);
  const [playerStatus, setPlayerStatus] = useState<PlayerStatusState>({
    policy: createDefaultInputPolicy(),
    visible: createDefaultInputPolicy(),
    counts: {},
  });
  const [loading, setLoading] = useState(true);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const [feedback, setFeedback] = useState<string>("");
  const lastTapAtRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const lastUpdatedAtRef = useRef<number>(0);

  const applyIncomingStatus = useCallback((rawStatus: unknown, incomingAt?: number) => {
    const ts = Number(incomingAt || 0);
    if (ts > 0 && ts < lastUpdatedAtRef.current) return;
    if (ts > 0) lastUpdatedAtRef.current = ts;
    setPlayerStatus(normalizePlayerStatusState(rawStatus));
  }, []);

  useEffect(() => {
    if (queryUserId) {
      setUserId(queryUserId);
      return;
    }
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.user?.id) setUserId(String(d.user.id));
        else setUserId("finalent");
      })
      .catch(() => setUserId("finalent"));
  }, [queryUserId]);

  const fetchState = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/player-status?u=${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (data?.ok) {
        const list = Array.isArray(data.members) ? (data.members as SimpleMember[]) : [];
        setMembers(list);
        applyIncomingStatus(data.playerStatus, data.updatedAt);
        const savedId =
          typeof window !== "undefined"
            ? window.localStorage.getItem(`player_status_selected_${userId}`) || ""
            : "";
        setSelectedId((prev) => {
          if (memberParam && list.some((m) => m.id === memberParam)) return memberParam;
          if (prev && list.some((m) => m.id === prev)) return prev;
          if (savedId && list.some((m) => m.id === savedId)) return savedId;
          return list[0]?.id || "";
        });
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [userId, memberParam]);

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
    if (ev.userId && String(ev.userId) !== String(userId)) return;
    if (ev.type === "player_status_updated" && ev.playerStatus) {
      applyIncomingStatus(ev.playerStatus, ev.updatedAt);
    } else if (ev.type === "state_updated") {
      void fetchState();
    }
  });

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const t = window.setTimeout(() => setCooldownUntil(0), Math.max(50, cooldownUntil - Date.now()));
    return () => window.clearTimeout(t);
  }, [cooldownUntil]);

  const isCoolingDown = cooldownUntil > Date.now();
  const myCounts = getPlayerStatusCounts(playerStatus, selectedId);
  const selectedMember = members.find((m) => m.id === selectedId);

  const handleDelta = async (key: StatusKey, delta: 1 | -1) => {
    if (!selectedId) {
      setFeedback("플레이어를 먼저 선택해 주세요.");
      return;
    }
    if (playerStatus.visible?.[key] === false) {
      setFeedback("현재 사용하지 않는 항목입니다.");
      return;
    }
    if (!playerStatus.policy[key]) {
      setFeedback("현재 입력이 제한된 항목입니다.");
      return;
    }
    if (delta === -1 && (myCounts[key] ?? 0) <= 0) {
      return;
    }
    const effectiveLimit = getEffectivePlayerStatusLimit(playerStatus, key);
    if (delta === 1 && (myCounts[key] ?? 0) >= effectiveLimit) {
      const customMax = getPlayerStatusMaxCount(playerStatus, key);
      setFeedback(
        customMax !== null
          ? `최대 ${customMax}회까지만 입력할 수 있습니다.`
          : `최대 ${effectiveLimit}회까지만 입력할 수 있습니다.`
      );
      return;
    }
    const now = Date.now();
    if (inFlightRef.current || now - lastTapAtRef.current < CLICK_COOLDOWN_MS) {
      return;
    }
    inFlightRef.current = true;
    lastTapAtRef.current = now;
    setCooldownUntil(now + CLICK_COOLDOWN_MS);

    // 낙관적 업데이트
    setPlayerStatus((prev) => {
      const row = prev.counts[selectedId] ?? createEmptyStatusCounts();
      const limit = getEffectivePlayerStatusLimit(prev, key);
      return {
        ...prev,
        counts: {
          ...prev.counts,
          [selectedId]: { ...row, [key]: Math.max(0, Math.min(limit, row[key] + delta)) },
        },
      };
    });

    try {
      const action = delta === 1 ? "player:add" : "player:sub";
      const res = await fetch(`/api/player-status?u=${encodeURIComponent(userId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          userId,
          playerId: selectedId,
          key,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data.playerStatus) {
        applyIncomingStatus(data.playerStatus, data.updatedAt);
        setFeedback(
          `${STATUS_META[key].emoji} ${STATUS_META[key].label} ${delta === 1 ? "+1" : "-1"} 반영됨!`
        );
      } else {
        setFeedback(data?.message || data?.error || "입력 실패");
        if (data?.playerStatus) {
          applyIncomingStatus(data.playerStatus, data.updatedAt);
        } else {
          void fetchState();
        }
      }
    } catch {
      setFeedback("네트워크 오류 — 다시 시도해 주세요.");
      void fetchState();
    } finally {
      inFlightRef.current = false;
    }
  };

  return (
    <main className="min-h-screen bg-[#0c0d12] text-white p-4 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-5">
        <div className="rounded-xl border border-white/10 bg-neutral-900/80 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold">🎮 내 상태 입력</h1>
            {selectedMember && (
              <span className="rounded-full bg-amber-500/20 border border-amber-400/40 px-3 py-1 text-sm font-bold text-amber-200">
                {selectedMember.name}
              </span>
            )}
          </div>

          {isLockedToMember ? (
            <p className="text-xs text-neutral-400">
              내 전용 입력 페이지입니다. 본인 항목만 수정할 수 있습니다.
            </p>
          ) : (
            <label className="block space-y-1">
              <span className="text-xs text-neutral-400">플레이어 선택</span>
              <select
                value={selectedId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedId(nextId);
                  if (typeof window !== "undefined" && userId && nextId) {
                    window.localStorage.setItem(`player_status_selected_${userId}`, nextId);
                  }
                }}
                disabled={loading}
                className="w-full rounded-lg border border-white/15 bg-neutral-950 px-3 py-2.5 text-sm font-semibold text-white"
              >
                {members.length === 0 ? (
                  <option value="">멤버 불러오는 중…</option>
                ) : (
                  members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))
                )}
              </select>
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          {STATUS_KEYS.map((key) => {
            const meta = STATUS_META[key];
            const isUsed = playerStatus.visible?.[key] !== false;
            const allowed = isUsed && playerStatus.policy[key];
            const count = myCounts[key] ?? 0;
            const customMax = getPlayerStatusMaxCount(playerStatus, key);
            const effectiveLimit = getEffectivePlayerStatusLimit(playerStatus, key);
            const isAtMax = count >= effectiveLimit;
            const disabledBase = !allowed || !selectedId || isCoolingDown;
            const disabledAdd = disabledBase || isAtMax;
            const disabledSub = disabledBase || count <= 0;
            return (
              <div
                key={key}
                className={`relative flex flex-col items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                  !isUsed
                    ? "border-white/10 bg-neutral-950/60 text-neutral-600 opacity-55"
                    : !allowed
                      ? "border-rose-500/30 bg-neutral-900/40 text-neutral-500"
                      : "border-white/20 bg-neutral-900 text-white shadow-lg"
                }`}
                style={
                  allowed
                    ? { boxShadow: `0 4px 20px ${meta.accent}22`, borderColor: `${meta.accent}66` }
                    : undefined
                }
              >
                {!isUsed ? (
                  <span className="absolute top-2 right-2 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] font-bold text-neutral-400">
                    사용 안함
                  </span>
                ) : !allowed ? (
                  <span className="absolute top-2 right-2 rounded bg-rose-600/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    🔒 잠금
                  </span>
                ) : isAtMax ? (
                  <span className="absolute top-2 right-2 rounded bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-black text-black">
                    MAX
                  </span>
                ) : null}
                <div className="flex flex-col items-center gap-1 pt-1">
                  <span className="text-4xl">{meta.emoji}</span>
                  <span className="text-base font-extrabold">{meta.label}</span>
                  <span
                    className="rounded-full bg-black/50 px-3 py-0.5 text-sm font-black tabular-nums"
                    style={{ color: allowed ? meta.accent : "#737373" }}
                  >
                    {customMax !== null ? `${count} / ${customMax}회` : `${count}회 · 무제한`}
                  </span>
                </div>
                <div className="grid w-full grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={disabledSub}
                    onClick={() => void handleDelta(key, -1)}
                    className={`rounded-xl border py-2 text-sm font-black transition active:scale-[0.97] ${
                      disabledSub
                        ? "border-white/10 bg-neutral-950/60 text-neutral-600 cursor-not-allowed"
                        : "border-white/20 bg-neutral-800 hover:bg-neutral-700 text-neutral-100 cursor-pointer"
                    }`}
                  >
                    -1
                  </button>
                  <button
                    type="button"
                    disabled={disabledAdd}
                    onClick={() => void handleDelta(key, 1)}
                    className={`rounded-xl border py-2 text-sm font-black transition active:scale-[0.97] ${
                      disabledAdd
                        ? "border-white/10 bg-neutral-950/60 text-neutral-600 cursor-not-allowed"
                        : "border-emerald-400/50 bg-emerald-600/85 hover:bg-emerald-500 text-white cursor-pointer"
                    }`}
                  >
                    +1
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="min-h-[24px] text-center text-xs font-semibold text-emerald-300">
          {isCoolingDown ? "잠시 대기 중… (연타 방지)" : feedback}
        </div>
      </div>
    </main>
  );
}

export default function PlayerStatusPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0c0d12] p-6 text-neutral-400">로딩 중…</div>}>
      <PlayerInputContent />
    </Suspense>
  );
}
