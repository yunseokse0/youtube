"use client";

import React, { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useOverlayRemoteState } from "@/hooks/useOverlayRemoteState";
import { getOverlayUserIdFromSearchParams } from "@/lib/overlay-params";
import {
  STATUS_KEYS,
  STATUS_META,
  getPlayerStatusCounts,
  normalizePlayerStatusState,
} from "@/lib/player-status";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";

function PlayerStatusOverlayContent() {
  const sp = useSearchParams();
  const userId = getOverlayUserIdFromSearchParams(sp);
  const showZero = sp.get("showZero") === "1";

  const { state } = useOverlayRemoteState(userId, {
    statePick: "overlay",
    adminPreviewAllowPoll: true,
    overlayPollMs: 2500,
  });

  const playerStatus = useMemo(
    () => normalizePlayerStatusState(state?.playerStatus),
    [state?.playerStatus]
  );

  const playableMembers = useMemo(
    () =>
      (state?.members || []).filter(
        (m) => !isOperatingSettlementMember(m, state?.memberPositions)
      ),
    [state?.members, state?.memberPositions]
  );

  return (
    <main className="min-h-screen w-full bg-transparent p-3 text-white select-none">
      <div className="flex flex-wrap gap-2.5">
        {playableMembers.map((m) => {
          const counts = getPlayerStatusCounts(playerStatus, m.id);
          const visibleKeys = showZero
            ? STATUS_KEYS
            : STATUS_KEYS.filter((k) => counts[k] > 0);
          if (!showZero && visibleKeys.length === 0) return null;

          return (
            <div
              key={m.id}
              className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-neutral-950/85 px-3 py-2 shadow-lg backdrop-blur-md"
            >
              <span className="text-sm font-black text-white">{m.name}</span>
              <div className="flex items-center gap-1.5">
                {visibleKeys.map((k) => {
                  const meta = STATUS_META[k];
                  const val = counts[k];
                  const dimmed = val === 0;
                  return (
                    <span
                      key={`${m.id}-${k}`}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-extrabold tabular-nums ${
                        dimmed
                          ? "border-white/10 bg-white/5 text-neutral-500 opacity-45"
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
