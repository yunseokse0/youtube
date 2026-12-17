"use client";

import React, { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useOverlayRemoteState } from "@/hooks/useOverlayRemoteState";
import { getOverlayUserIdFromSearchParams } from "@/lib/overlay-params";
import {
  STATUS_KEYS,
  STATUS_META,
  getPlayerStatusCounts,
  isValidPlayerStatusTheme,
  normalizePlayerStatusState,
  normalizePlayerStatusTheme,
} from "@/lib/player-status";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import type { PlayerStatusOverlayTheme } from "@/types";

function PlayerStatusOverlayContent() {
  const sp = useSearchParams();
  const userId = getOverlayUserIdFromSearchParams(sp);
  const showZero = sp.get("showZero") === "1";
  const themeParam = (sp.get("theme") || "").trim();

  const { state } = useOverlayRemoteState(userId, {
    statePick: "overlay",
    adminPreviewAllowPoll: true,
    overlayPollMs: 2500,
  });

  const playerStatus = useMemo(
    () => normalizePlayerStatusState(state?.playerStatus),
    [state?.playerStatus]
  );

  const activeTheme: PlayerStatusOverlayTheme = isValidPlayerStatusTheme(themeParam)
    ? themeParam
    : normalizePlayerStatusTheme(playerStatus.theme);

  const playableMembers = useMemo(
    () =>
      (state?.members || []).filter(
        (m) => !isOperatingSettlementMember(m, state?.memberPositions)
      ),
    [state?.members, state?.memberPositions]
  );

  const containerClass =
    activeTheme === "broadcast-board"
      ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-w-4xl"
      : activeTheme === "minimal-pill"
        ? "flex flex-wrap gap-2"
        : "flex flex-wrap gap-2.5";

  return (
    <main className="min-h-screen w-full bg-transparent p-3 text-white select-none">
      <div className={containerClass}>
        {playableMembers.map((m) => {
          const counts = getPlayerStatusCounts(playerStatus, m.id);
          const visibleKeys = showZero
            ? STATUS_KEYS
            : STATUS_KEYS.filter((k) => counts[k] > 0);
          if (!showZero && visibleKeys.length === 0) return null;

          if (activeTheme === "broadcast-board") {
            return (
              <div
                key={m.id}
                className="rounded-xl border border-indigo-400/35 bg-[#0b0e18]/90 px-3.5 py-2.5 shadow-xl backdrop-blur-md"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-1.5 mb-2">
                  <span className="text-sm font-black tracking-tight text-white">{m.name}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300/80">
                    STATUS
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {visibleKeys.map((k) => {
                    const meta = STATUS_META[k];
                    const val = counts[k];
                    const dimmed = val === 0;
                    return (
                      <div
                        key={`${m.id}-${k}`}
                        className={`flex items-center justify-between rounded-lg border px-2 py-1 text-xs ${
                          dimmed
                            ? "border-white/10 bg-white/5 text-neutral-500 opacity-45"
                            : "bg-black/50 text-white font-bold"
                        }`}
                        style={!dimmed ? { borderColor: `${meta.accent}88` } : undefined}
                      >
                        <span className="flex items-center gap-1 text-[11px]">
                          <span>{meta.emoji}</span>
                          <span className={dimmed ? "text-neutral-500" : "text-neutral-200"}>
                            {meta.label}
                          </span>
                        </span>
                        <span
                          className="text-sm font-black tabular-nums"
                          style={!dimmed ? { color: meta.accent } : undefined}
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
              ? "flex items-center gap-2.5 rounded-xl border border-fuchsia-400/55 bg-[#0b0618]/90 px-3.5 py-2 shadow-[0_0_22px_rgba(217,70,239,0.28)] backdrop-blur-md"
              : activeTheme === "minimal-pill"
                ? "flex items-center gap-2 rounded-full border border-white/20 bg-black/75 px-3 py-1 shadow-md backdrop-blur-sm"
                : activeTheme === "light-clean"
                  ? "flex items-center gap-2.5 rounded-xl border border-neutral-200/90 bg-white/95 px-3.5 py-2 text-neutral-900 shadow-lg"
                  : "flex items-center gap-2.5 rounded-xl border border-white/15 bg-neutral-950/85 px-3 py-2 shadow-lg backdrop-blur-md";

          const nameClass =
            activeTheme === "light-clean"
              ? "text-sm font-black text-neutral-900"
              : activeTheme === "neon-arcade"
                ? "text-sm font-black text-fuchsia-100 drop-shadow-[0_0_6px_rgba(232,121,249,0.55)]"
                : activeTheme === "minimal-pill"
                  ? "text-xs font-extrabold text-white"
                  : "text-sm font-black text-white";

          return (
            <div key={m.id} className={cardClass}>
              <span className={nameClass}>{m.name}</span>
              <div className="flex items-center gap-1.5">
                {visibleKeys.map((k) => {
                  const meta = STATUS_META[k];
                  const val = counts[k];
                  const dimmed = val === 0;

                  if (activeTheme === "light-clean") {
                    return (
                      <span
                        key={`${m.id}-${k}`}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-extrabold tabular-nums ${
                          dimmed
                            ? "border-neutral-200 bg-neutral-100 text-neutral-400 opacity-55"
                            : "bg-neutral-900 text-white"
                        }`}
                        style={
                          !dimmed
                            ? { borderColor: meta.accent, color: meta.accent }
                            : undefined
                        }
                      >
                        <span>{meta.emoji}</span>
                        <span>{val}</span>
                      </span>
                    );
                  }

                  return (
                    <span
                      key={`${m.id}-${k}`}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-extrabold tabular-nums ${
                        dimmed
                          ? "border-white/10 bg-white/5 text-neutral-500 opacity-45"
                          : activeTheme === "neon-arcade"
                            ? "bg-fuchsia-950/60 text-white shadow-[0_0_10px_rgba(255,255,255,0.12)]"
                            : "bg-black/60 text-white"
                      }`}
                      style={
                        !dimmed
                          ? { borderColor: `${meta.accent}99`, color: meta.accent }
                          : undefined
                      }
                    >
                      <span>{meta.emoji}</span>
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
