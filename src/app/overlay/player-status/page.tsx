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
  isValidPlayerStatusTheme,
  normalizePlayerStatusState,
  normalizePlayerStatusTheme,
} from "@/lib/player-status";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import type { PlayerStatusOverlayTheme, PlayerStatusState } from "@/types";

function PlayerStatusOverlayContent() {
  const sp = useSearchParams();
  const userId = getOverlayUserIdFromSearchParams(sp);
  const hideZero = sp.get("hideZero") === "1";
  const themeParam = (sp.get("theme") || "").trim();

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

  const playableMembers = useMemo(
    () =>
      (state?.members || []).filter(
        (m) => !isOperatingSettlementMember(m, state?.memberPositions)
      ),
    [state?.members, state?.memberPositions]
  );

  const enabledKeys = useMemo(
    () => STATUS_KEYS.filter((k) => playerStatus.visible?.[k] !== false),
    [playerStatus.visible]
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
          const visibleKeys = hideZero
            ? enabledKeys.filter((k) => counts[k] > 0)
            : enabledKeys;
          if (visibleKeys.length === 0) return null;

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
                    return (
                      <div
                        key={`${m.id}-${k}`}
                        className="flex items-center justify-between rounded-lg border bg-black/50 px-2 py-1 text-xs font-bold text-white"
                        style={{ borderColor: `${meta.accent}88` }}
                      >
                        <span className="flex items-center gap-1 text-[11px]">
                          <span>{meta.emoji}</span>
                          <span className="text-neutral-200">{meta.label}</span>
                        </span>
                        <span
                          className="text-sm font-black tabular-nums"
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

                  if (activeTheme === "light-clean") {
                    return (
                      <span
                        key={`${m.id}-${k}`}
                        className="inline-flex items-center gap-1 rounded-full border bg-neutral-900 px-2 py-0.5 text-xs font-extrabold tabular-nums text-white"
                        style={{ borderColor: meta.accent, color: meta.accent }}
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
                        activeTheme === "neon-arcade"
                          ? "bg-fuchsia-950/60 text-white shadow-[0_0_10px_rgba(255,255,255,0.12)]"
                          : "bg-black/60 text-white"
                      }`}
                      style={{ borderColor: `${meta.accent}99`, color: meta.accent }}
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
