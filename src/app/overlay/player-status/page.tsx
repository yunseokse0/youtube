"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useOverlayRemoteState } from "@/hooks/useOverlayRemoteState";
import { getOverlayUserIdFromSearchParams } from "@/lib/overlay-params";
import { useSSEConnection } from "@/lib/sse-client";
import {
  STATUS_KEYS,
  STATUS_META,
  getPlayerStatusCounts,
  getPlayerStatusMaxCount,
  isValidPlayerStatusLayout,
  isValidPlayerStatusTheme,
  normalizePlayerStatusLayout,
  normalizePlayerStatusState,
  normalizePlayerStatusStyle,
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
  const lastUpdatedAtRef = useRef<number>(0);

  const applyIncomingStatus = useCallback((rawStatus: unknown, incomingAt?: number) => {
    const ts = Number(incomingAt || 0);
    if (ts > 0 && ts < lastUpdatedAtRef.current) return;
    if (ts > 0) lastUpdatedAtRef.current = ts;
    setLivePlayerStatus(normalizePlayerStatusState(rawStatus));
  }, []);

  const fetchLatestStatus = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/player-status?u=${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data.playerStatus) {
        applyIncomingStatus(data.playerStatus, data.updatedAt);
      }
    } catch {
      // ignore transient error
    }
  }, [userId, applyIncomingStatus]);

  useEffect(() => {
    void fetchLatestStatus();
    const timer = window.setInterval(() => {
      void fetchLatestStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [fetchLatestStatus]);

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

  const styleCfg = useMemo(
    () => normalizePlayerStatusStyle(playerStatus.style),
    [playerStatus.style]
  );

  const fontSize = styleCfg.fontSize;
  const scale = fontSize / 18;
  const textOutlineStyle: React.CSSProperties =
    styleCfg.outlineWidth > 0
      ? {
          WebkitTextStroke: `${styleCfg.outlineWidth * 2}px ${styleCfg.outlineColor}`,
          paintOrder: "stroke fill",
        }
      : {};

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

  const containerStyle: React.CSSProperties = {
    gap: `${Math.round(10 * scale)}px`,
  };

  const containerClass =
    activeLayout === "vertical"
      ? "flex flex-col w-fit"
      : activeLayout === "grid"
        ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 w-full"
        : "flex flex-wrap";

  return (
    <main className="min-h-screen w-full bg-transparent p-3 text-white select-none">
      <div className={containerClass} style={containerStyle}>
        {playableMembers.map((m) => {
          const counts = getPlayerStatusCounts(playerStatus, m.id);
          const visibleKeys = hideZero
            ? enabledKeys.filter((k) => counts[k] > 0)
            : enabledKeys;
          if (visibleKeys.length === 0) return null;

          if (activeTheme === "broadcast-board" || activeLayout === "grid") {
            const boardCardClass =
              activeTheme === "light-clean"
                ? "border-neutral-300 bg-white/95 text-neutral-900 shadow-xl"
                : activeTheme === "neon-arcade"
                  ? "border-fuchsia-400/75 bg-[#090414]/95 shadow-[0_0_24px_rgba(217,70,239,0.35)]"
                  : "border-indigo-400/50 bg-[#090c16]/95 shadow-2xl";

            return (
              <div
                key={m.id}
                className={boardCardClass}
                style={{
                  borderRadius: `${Math.round(12 * scale)}px`,
                  padding: `${Math.round(12 * scale)}px ${Math.round(16 * scale)}px`,
                  borderWidth: `${styleCfg.borderWidth}px`,
                  borderStyle: styleCfg.borderWidth > 0 ? "solid" : "none",
                  borderColor: styleCfg.borderColor || undefined,
                }}
              >
                <div
                  className={`flex items-center justify-between border-b ${
                    activeTheme === "light-clean" ? "border-neutral-200" : "border-white/15"
                  }`}
                  style={{
                    paddingBottom: `${Math.round(6 * scale)}px`,
                    marginBottom: `${Math.round(10 * scale)}px`,
                  }}
                >
                  <span
                    className={`font-black tracking-tight ${
                      activeTheme === "light-clean" ? "text-neutral-900" : "text-white"
                    }`}
                    style={{
                      fontSize: `${fontSize}px`,
                      lineHeight: 1.2,
                      color: styleCfg.textColor || undefined,
                      ...textOutlineStyle,
                    }}
                  >
                    {m.name}
                  </span>
                </div>
                <div
                  className="grid grid-cols-2"
                  style={{ gap: `${Math.round(8 * scale)}px` }}
                >
                  {visibleKeys.map((k) => {
                    const meta = STATUS_META[k];
                    const val = counts[k];
                    const maxCap = getPlayerStatusMaxCount(playerStatus, k);
                    return (
                      <div
                        key={`${m.id}-${k}`}
                        className={`flex items-center justify-between ${
                          activeTheme === "light-clean"
                            ? "bg-neutral-900 text-white"
                            : "bg-black/75 text-white"
                        }`}
                        style={{
                          borderRadius: `${Math.round(8 * scale)}px`,
                          padding: `${Math.round(6 * scale)}px ${Math.round(10 * scale)}px`,
                          gap: `${Math.round(8 * scale)}px`,
                          borderWidth: `${Math.max(1, styleCfg.borderWidth)}px`,
                          borderStyle: "solid",
                          borderColor: `${meta.accent}cc`,
                        }}
                      >
                        <span
                          className="flex items-center font-extrabold whitespace-nowrap"
                          style={{
                            fontSize: `${Math.max(11, Math.round(fontSize * 0.72))}px`,
                            gap: `${Math.round(5 * scale)}px`,
                          }}
                        >
                          <span style={{ fontSize: `${Math.max(13, Math.round(fontSize * 0.85))}px` }}>
                            {meta.emoji}
                          </span>
                          <span
                            className="text-neutral-100"
                            style={{
                              color: styleCfg.textColor || undefined,
                              ...textOutlineStyle,
                            }}
                          >
                            {meta.label}
                          </span>
                        </span>
                        <span
                          className="font-black tabular-nums"
                          style={{
                            fontSize: `${fontSize}px`,
                            color: meta.accent,
                            ...textOutlineStyle,
                          }}
                        >
                          {maxCap !== null ? `${val}/${maxCap}` : val}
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
              ? "flex items-center justify-between border-fuchsia-400/75 bg-[#090414]/95 shadow-[0_0_24px_rgba(217,70,239,0.35)]"
              : activeTheme === "minimal-pill"
                ? "flex items-center justify-between border-white/30 bg-[#07090f]/92 shadow-xl"
                : activeTheme === "light-clean"
                  ? "flex items-center justify-between border-neutral-300 bg-white/95 text-neutral-900 shadow-xl"
                  : "flex items-center justify-between border-white/25 bg-[#090c15]/95 shadow-2xl";

          const defaultNameColor =
            activeTheme === "light-clean"
              ? "#171717"
              : activeTheme === "neon-arcade"
                ? "#fae8ff"
                : "#ffffff";

          return (
            <div
              key={m.id}
              className={cardClass}
              style={{
                borderRadius:
                  activeTheme === "minimal-pill"
                    ? "9999px"
                    : `${Math.round(12 * scale)}px`,
                padding: `${Math.round(9 * scale)}px ${Math.round(15 * scale)}px`,
                gap: `${Math.round(14 * scale)}px`,
                borderWidth: `${styleCfg.borderWidth}px`,
                borderStyle: styleCfg.borderWidth > 0 ? "solid" : "none",
                borderColor: styleCfg.borderColor || undefined,
              }}
            >
              <span
                className="font-black tracking-tight whitespace-nowrap"
                style={{
                  fontSize: `${fontSize}px`,
                  lineHeight: 1.2,
                  minWidth: activeLayout === "vertical" ? `${Math.round(fontSize * 4.4)}px` : undefined,
                  color: styleCfg.textColor || defaultNameColor,
                  ...textOutlineStyle,
                }}
              >
                {m.name}
              </span>
              <div
                className="flex items-center flex-wrap"
                style={{ gap: `${Math.round(8 * scale)}px` }}
              >
                {visibleKeys.map((k) => {
                  const meta = STATUS_META[k];
                  const val = counts[k];
                  const maxCap = getPlayerStatusMaxCount(playerStatus, k);

                  return (
                    <span
                      key={`${m.id}-${k}`}
                      className={`inline-flex items-center rounded-full font-black tabular-nums ${
                        activeTheme === "light-clean"
                          ? "bg-neutral-900 text-white"
                          : activeTheme === "neon-arcade"
                            ? "bg-fuchsia-950/85 text-white shadow-[0_0_12px_rgba(255,255,255,0.16)]"
                            : "bg-black/80 text-white"
                      }`}
                      style={{
                        fontSize: `${Math.max(12, Math.round(fontSize * 0.88))}px`,
                        lineHeight: 1.1,
                        padding: `${Math.round(5 * scale)}px ${Math.round(12 * scale)}px`,
                        gap: `${Math.round(6 * scale)}px`,
                        borderWidth: `${Math.max(1, styleCfg.borderWidth)}px`,
                        borderStyle: "solid",
                        borderColor: meta.accent,
                        color: meta.accent,
                        ...textOutlineStyle,
                      }}
                    >
                      <span style={{ fontSize: `${Math.max(14, Math.round(fontSize * 0.95))}px`, lineHeight: 1 }}>
                        {meta.emoji}
                      </span>
                      <span>{maxCap !== null ? `${val}/${maxCap}` : val}</span>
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
