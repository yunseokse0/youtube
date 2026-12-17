"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useOverlayRemoteState } from "@/hooks/useOverlayRemoteState";
import { getOverlayUserIdFromSearchParams } from "@/lib/overlay-params";
import { useSSEConnection } from "@/lib/sse-client";
import {
  STATUS_KEYS,
  STATUS_META,
  getPlayerStatusCounts,
  isValidPlayerStatusLayout,
  isValidPlayerStatusTheme,
  normalizePlayerStatusLayout,
  normalizePlayerStatusState,
  normalizePlayerStatusTheme,
} from "@/lib/player-status";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import type {
  PlayerStatusOverlayLayout,
  PlayerStatusOverlayTheme,
  PlayerStatusState,
} from "@/types";

function PlayerStatusOverlayContent() {
  const sp = useSearchParams();
  const userId = getOverlayUserIdFromSearchParams(sp);
  const hideZero = sp.get("hideZero") === "1";
  const themeParam = (sp.get("theme") || "").trim();
  const layoutParam = (sp.get("layout") || "").trim();

  const { state } = useOverlayRemoteState(userId, {
    statePick: "overlay",
    adminPreviewAllowPoll: true,
    overlayPollMs: 2500,
  });

  const [livePlayerStatus, setLivePlayerStatus] = useState<PlayerStatusState | null>(null);

  const fetchLatestStatus = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/player-status?u=${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data.playerStatus) {
        setLivePlayerStatus(normalizePlayerStatusState(data.playerStatus));
      }
    } catch {
      // ignore transient error
    }
  }, [userId]);

  useEffect(() => {
    void fetchLatestStatus();
    const timer = window.setInterval(() => {
      void fetchLatestStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [fetchLatestStatus]);

  useSSEConnection((incoming: unknown) => {
    const ev = incoming as { type?: string; userId?: string; playerStatus?: unknown } | null;
    if (!ev) return;
    if (ev.userId && userId && String(ev.userId) !== String(userId)) return;
    if (ev.type === "player_status_updated" && ev.playerStatus) {
      setLivePlayerStatus(normalizePlayerStatusState(ev.playerStatus));
    } else if (ev.type === "state_updated") {
      void fetchLatestStatus();
    }
  });

  const playerStatus = useMemo(
    () => normalizePlayerStatusState(livePlayerStatus ?? state?.playerStatus),
    [livePlayerStatus, state?.playerStatus]
  );

  const activeTheme: PlayerStatusOverlayTheme = isValidPlayerStatusTheme(themeParam)
    ? themeParam
    : normalizePlayerStatusTheme(playerStatus.theme);

  const activeLayout: PlayerStatusOverlayLayout = isValidPlayerStatusLayout(layoutParam)
    ? layoutParam
    : normalizePlayerStatusLayout(playerStatus.layout);

  const playableMembers = useMemo(
    () =>
      (state?.members || []).filter(
        (m) => !isOperatingSettlementMember(m, state?.memberPositions)
      ),
    [state?.members, state?.memberPositions]
  );

  const enabledKeys = useMemo(
    () =>
      STATUS_KEYS.filter(
        (k) => playerStatus.visible?.[k] !== false && playerStatus.policy?.[k] !== false
      ),
    [playerStatus.visible, playerStatus.policy]
  );

  const containerClass =
    activeLayout === "vertical"
      ? "flex flex-col gap-2 w-fit"
      : activeLayout === "grid"
        ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-w-5xl"
        : "flex flex-wrap gap-2.5";

  return (
    <main className="min-h-screen w-full bg-transparent p-3 text-white select-none">
      <div className={containerClass}>
        {playableMembers.map((m) => {
          const counts = getPlayerStatusCounts(playerStatus, m.id);
          const visibleKeys = hideZero
            ? enabledKeys.filter((k) => counts[k] > 0)
            : enabledKeys;
          if (visibleKeys.length === 0) return null;

          if (activeTheme === "broadcast-board" || activeLayout === "grid") {
            const boardCardClass =
              activeTheme === "light-clean"
                ? "rounded-xl border-2 border-neutral-300 bg-white/95 px-4 py-3 text-neutral-900 shadow-xl"
                : activeTheme === "neon-arcade"
                  ? "rounded-xl border-2 border-fuchsia-400/75 bg-[#090414]/95 px-4 py-3 shadow-[0_0_24px_rgba(217,70,239,0.35)]"
                  : "rounded-xl border-2 border-indigo-400/50 bg-[#090c16]/95 px-4 py-3 shadow-2xl";

            return (
              <div key={m.id} className={boardCardClass}>
                <div
                  className={`flex items-center justify-between border-b pb-1.5 mb-2.5 ${
                    activeTheme === "light-clean" ? "border-neutral-200" : "border-white/15"
                  }`}
                >
                  <span
                    className={`text-base font-black tracking-tight ${
                      activeTheme === "light-clean"
                        ? "text-neutral-900"
                        : "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                    }`}
                  >
                    {m.name}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {visibleKeys.map((k) => {
                    const meta = STATUS_META[k];
                    const val = counts[k];
                    return (
                      <div
                        key={`${m.id}-${k}`}
                        className={`flex items-center justify-between gap-2 rounded-lg border-2 px-2.5 py-1.5 ${
                          activeTheme === "light-clean"
                            ? "bg-neutral-900 text-white"
                            : "bg-black/75 text-white"
                        }`}
                        style={{ borderColor: `${meta.accent}cc` }}
                      >
                        <span className="flex items-center gap-1.5 text-xs font-extrabold">
                          <span className="text-sm">{meta.emoji}</span>
                          <span className="text-neutral-100">{meta.label}</span>
                        </span>
                        <span
                          className="text-base font-black tabular-nums"
                          style={{ color: meta.accent }}
                        >
                          {val}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }

          const cardClass =
            activeTheme === "neon-arcade"
              ? `flex items-center justify-between gap-3.5 rounded-xl border-2 border-fuchsia-400/75 bg-[#090414]/95 px-4 py-2.5 shadow-[0_0_24px_rgba(217,70,239,0.35)]`
              : activeTheme === "minimal-pill"
                ? `flex items-center justify-between gap-3 rounded-full border-2 border-white/30 bg-[#07090f]/92 px-4 py-1.5 shadow-xl`
                : activeTheme === "light-clean"
                  ? `flex items-center justify-between gap-3.5 rounded-xl border-2 border-neutral-300 bg-white/95 px-4 py-2.5 text-neutral-900 shadow-xl`
                  : `flex items-center justify-between gap-3.5 rounded-xl border-2 border-white/25 bg-[#090c15]/95 px-4 py-2.5 shadow-2xl`;

          const nameClass =
            activeTheme === "light-clean"
              ? `text-base font-black tracking-tight text-neutral-900 ${
                  activeLayout === "vertical" ? "min-w-[78px]" : ""
                }`
              : activeTheme === "neon-arcade"
                ? `text-base font-black tracking-tight text-fuchsia-100 drop-shadow-[0_0_8px_rgba(232,121,249,0.65)] ${
                    activeLayout === "vertical" ? "min-w-[78px]" : ""
                  }`
                : activeTheme === "minimal-pill"
                  ? `text-sm font-black tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                      activeLayout === "vertical" ? "min-w-[72px]" : ""
                    }`
                  : `text-base font-black tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                      activeLayout === "vertical" ? "min-w-[78px]" : ""
                    }`;

          return (
            <div key={m.id} className={cardClass}>
              <span className={nameClass}>{m.name}</span>
              <div className="flex items-center gap-2">
                {visibleKeys.map((k) => {
                  const meta = STATUS_META[k];
                  const val = counts[k];

                  if (activeTheme === "light-clean") {
                    return (
                      <span
                        key={`${m.id}-${k}`}
                        className="inline-flex items-center gap-1.5 rounded-full border-2 bg-neutral-900 px-3 py-1 text-sm font-black tabular-nums text-white"
                        style={{ borderColor: meta.accent, color: meta.accent }}
                      >
                        <span className="text-base leading-none">{meta.emoji}</span>
                        <span>{val}</span>
                      </span>
                    );
                  }

                  return (
                    <span
                      key={`${m.id}-${k}`}
                      className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-sm font-black tabular-nums ${
                        activeTheme === "neon-arcade"
                          ? "bg-fuchsia-950/85 text-white shadow-[0_0_12px_rgba(255,255,255,0.16)]"
                          : "bg-black/80 text-white"
                      }`}
                      style={{ borderColor: meta.accent, color: meta.accent }}
                    >
                      <span className="text-base leading-none">{meta.emoji}</span>
                      <span>{val}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}

export default function PlayerStatusOverlayPage() {
  return (
    <Suspense fallback={null}>
      <PlayerStatusOverlayContent />
    </Suspense>
  );
}
