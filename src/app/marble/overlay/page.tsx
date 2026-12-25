"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Dice3D, MiniDiceIcon } from "@/components/marble/Dice3D";
import { INITIAL_GAME_STATE } from "@/data/defaultBoard";
import { useGameAudio } from "@/hooks/useGameAudio";
import { DEFAULT_SIG_RULES } from "@/lib/marble-engine";
import {
  createBroadcastSyncAdapter,
  getVerticalBoardTileRects,
  resolveEffectiveTimerSeconds,
  type TileRect,
} from "@/lib/marble-sync";
import { connectSync } from "@/lib/sync";
import type { BoardTile, CrewMember, GameState, ResultType, TileType } from "@/types/game";
import type { SigRule } from "@/types/webhook";

const TILE_TYPE_META: Record<
  TileType,
  {
    label: string;
    accent: string;
    badgeBg: string;
    tintBg: string;
    topBar: string;
    iconBg: string;
    iconText: string;
  }
> = {
  START: {
    label: "START",
    accent: "rgba(52, 211, 153, 0.6)",
    badgeBg: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
    tintBg: "linear-gradient(160deg, rgba(16, 48, 38, 0.82) 0%, rgba(13, 18, 26, 0.82) 100%)",
    topBar: "linear-gradient(90deg, rgba(52, 211, 153, 0.85), rgba(16, 185, 129, 0.15))",
    iconBg: "bg-emerald-500/15 border-emerald-400/30",
    iconText: "text-emerald-300",
  },
  MISSION: {
    label: "MISSION",
    accent: "rgba(56, 189, 248, 0.6)",
    badgeBg: "bg-sky-500/15 text-sky-300 border-sky-400/30",
    tintBg: "linear-gradient(160deg, rgba(16, 34, 54, 0.80) 0%, rgba(13, 18, 26, 0.80) 100%)",
    topBar: "linear-gradient(90deg, rgba(56, 189, 248, 0.8), rgba(56, 189, 248, 0.1))",
    iconBg: "bg-sky-500/15 border-sky-400/25",
    iconText: "text-sky-300",
  },
  PENALTY: {
    label: "PENALTY",
    accent: "rgba(251, 113, 133, 0.6)",
    badgeBg: "bg-rose-500/15 text-rose-300 border-rose-400/30",
    tintBg: "linear-gradient(160deg, rgba(52, 18, 28, 0.80) 0%, rgba(15, 16, 24, 0.82) 100%)",
    topBar: "linear-gradient(90deg, rgba(251, 113, 133, 0.85), rgba(244, 63, 94, 0.1))",
    iconBg: "bg-rose-500/15 border-rose-400/25",
    iconText: "text-rose-300",
  },
  GOLDEN_KEY: {
    label: "KEY",
    accent: "rgba(251, 191, 36, 0.65)",
    badgeBg: "bg-amber-500/20 text-amber-200 border-amber-400/35",
    tintBg: "linear-gradient(160deg, rgba(52, 38, 14, 0.82) 0%, rgba(16, 17, 24, 0.82) 100%)",
    topBar: "linear-gradient(90deg, rgba(251, 191, 36, 0.9), rgba(245, 158, 11, 0.15))",
    iconBg: "bg-amber-500/15 border-amber-400/35",
    iconText: "text-amber-300",
  },
  ISLAND: {
    label: "ISLAND",
    accent: "rgba(148, 163, 184, 0.6)",
    badgeBg: "bg-slate-400/15 text-slate-200 border-slate-300/30",
    tintBg: "linear-gradient(160deg, rgba(30, 41, 59, 0.82) 0%, rgba(14, 17, 25, 0.82) 100%)",
    topBar: "linear-gradient(90deg, rgba(148, 163, 184, 0.8), rgba(148, 163, 184, 0.15))",
    iconBg: "bg-slate-400/15 border-slate-300/25",
    iconText: "text-slate-200",
  },
  WARP: {
    label: "WARP",
    accent: "rgba(167, 139, 250, 0.65)",
    badgeBg: "bg-violet-500/20 text-violet-200 border-violet-400/35",
    tintBg: "linear-gradient(160deg, rgba(38, 22, 62, 0.82) 0%, rgba(15, 16, 25, 0.82) 100%)",
    topBar: "linear-gradient(90deg, rgba(167, 139, 250, 0.9), rgba(139, 92, 246, 0.15))",
    iconBg: "bg-violet-500/15 border-violet-400/35",
    iconText: "text-violet-300",
  },
  TARGET_MISSION: {
    label: "TARGET",
    accent: "rgba(244, 114, 182, 0.65)",
    badgeBg: "bg-pink-500/20 text-pink-200 border-pink-400/35",
    tintBg: "linear-gradient(160deg, rgba(56, 20, 42, 0.82) 0%, rgba(15, 16, 25, 0.82) 100%)",
    topBar: "linear-gradient(90deg, rgba(244, 114, 182, 0.9), rgba(236, 72, 153, 0.15))",
    iconBg: "bg-pink-500/15 border-pink-400/35",
    iconText: "text-pink-300",
  },
};

function TileIcon({ type, className = "w-4 h-4" }: { type: TileType; className?: string }) {
  switch (type) {
    case "START":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <path d="M5 3v18M5 4h11l-2.5 4L16 12H5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "MISSION":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <path d="M12 3l2.6 5.3 5.9.8-4.2 4.1 1 5.8L12 16.2 6.7 19l1-5.8L3.5 9.1l5.9-.8L12 3z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "PENALTY":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "GOLDEN_KEY":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <circle cx="8" cy="15" r="4" />
          <path d="M10.8 12.2L19 4m0 0h-4m4 0v4m-2.5-1.5L18 8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "ISLAND":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <path d="M4 19h16M12 19V9m0 0c-2-3-6-3-7-1 2.5 0 4.5 1 7 1zm0 0c2-3 6-3 7-1-2.5 0-4.5 1-7 1z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "WARP":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3a9 9 0 0 1 9 9M12 21a9 9 0 0 1-9-9M5.6 5.6A9 9 0 0 1 18.4 5.6" strokeLinecap="round" />
        </svg>
      );
    case "TARGET_MISSION":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
        </svg>
      );
  }
}

const RESULT_META: Record<
  ResultType,
  { title: string; subtitle: string; border: string; text: string; bg: string }
> = {
  CLEAR: {
    title: "CLEAR",
    subtitle: "미션 성공",
    border: "border-emerald-400/50",
    text: "text-emerald-300",
    bg: "bg-emerald-950/75",
  },
  FAIL: {
    title: "FAIL",
    subtitle: "미션 실패",
    border: "border-rose-400/50",
    text: "text-rose-300",
    bg: "bg-rose-950/75",
  },
  DEFENSE: {
    title: "DEFENSE",
    subtitle: "시그 방어 완료",
    border: "border-amber-400/50",
    text: "text-amber-200",
    bg: "bg-amber-950/75",
  },
};

function getTokenCoordinates(
  rect: TileRect,
  slotIndex: number,
  slotCount: number
): { x: number; y: number } {
  const tokenSize = 34;
  const centerX = rect.x + rect.w / 2 - tokenSize / 2;
  const centerY = rect.y + rect.h / 2 - tokenSize / 2;
  if (slotCount <= 1) {
    return {
      x: centerX,
      y: rect.y + rect.h - tokenSize - 8,
    };
  }
  const cols = rect.edge === "LEFT" || rect.edge === "RIGHT" ? Math.min(slotCount, 2) : Math.min(slotCount, 4);
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const spacingX = 38;
  const spacingY = 38;
  const offsetX = (col - (cols - 1) / 2) * spacingX;
  const baseY = rect.y + rect.h - tokenSize - 8;
  return {
    x: centerX + offsetX,
    y: baseY - row * spacingY,
  };
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export default function MarbleOverlayPage() {
  const [gameState, setGameState] = useState<GameState>(INITIAL_GAME_STATE);
  const [sigRules, setSigRules] = useState<SigRule[]>(DEFAULT_SIG_RULES);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    const adapter = createBroadcastSyncAdapter();
    const initial = adapter.loadInitial();
    if (initial) setGameState(initial);

    const unsubscribe = connectSync({
      onStateSync: ({ gameState: next, sigRules: nextRules }) => {
        setGameState((prev) =>
          next.revision >= prev.revision || next.updatedAt >= prev.updatedAt ? next : prev
        );
        if (Array.isArray(nextRules) && nextRules.length > 0) {
          setSigRules(nextRules);
        }
      },
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Live timer tick for docked banner
  useEffect(() => {
    if (gameState.phase !== "ACTIVE_DOCKED" || !gameState.timerRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [gameState.phase, gameState.timerRunning]);

  const activeCrew: CrewMember | null =
    gameState.crew[gameState.currentTurnIndex] ?? gameState.crew[0] ?? null;

  const activeTile: BoardTile | null = useMemo(() => {
    const idx = gameState.activeTileIndex ?? activeCrew?.position ?? null;
    if (idx == null) return null;
    return gameState.board[idx] ?? null;
  }, [gameState.activeTileIndex, gameState.board, activeCrew]);

  const highlightedTileIds = useMemo(() => {
    const set = new Set<number>();
    if (activeCrew) set.add(activeCrew.position);
    for (const id of gameState.movingPath || []) set.add(id);
    if (gameState.activeTileIndex != null) set.add(gameState.activeTileIndex);
    return set;
  }, [activeCrew, gameState.movingPath, gameState.activeTileIndex]);

  const safeTop = Math.max(0, Number(gameState.safeMargin?.top || 0));
  const safeBottom = Math.max(0, Number(gameState.safeMargin?.bottom || 0));
  const tileRects = useMemo(
    () => getVerticalBoardTileRects(safeTop, safeBottom),
    [safeTop, safeBottom]
  );

  // Group crew by tile for non-overlapping token placement
  const crewPlacements = useMemo(() => {
    const byTile = new Map<number, CrewMember[]>();
    for (const member of gameState.crew) {
      const list = byTile.get(member.position) || [];
      list.push(member);
      byTile.set(member.position, list);
    }
    const placements = new Map<string, { x: number; y: number }>();
    for (const [tileIdx, members] of byTile.entries()) {
      const rect = tileRects[tileIdx] ?? tileRects[0];
      members.forEach((m, idx) => {
        placements.set(m.id, getTokenCoordinates(rect, idx, members.length));
      });
    }
    return placements;
  }, [gameState.crew, tileRects]);

  const effectiveTimerSeconds = resolveEffectiveTimerSeconds(gameState, nowMs);
  useGameAudio(gameState, effectiveTimerSeconds);
  const timerPct =
    gameState.timerDurationSeconds > 0
      ? Math.max(0, Math.min(100, (effectiveTimerSeconds / gameState.timerDurationSeconds) * 100))
      : 0;

  return (
    <div
      className="relative w-[1080px] h-[1920px] overflow-hidden select-none font-sans"
      style={{ background: "transparent" }}
    >
      {/* 20칸 세로 액자형 보드 외곽 (상4 · 우6 · 하4 · 좌6) */}
      {tileRects.map((rect) => {
        const tile = gameState.board[rect.id];
        if (!tile) return null;
        const meta = TILE_TYPE_META[tile.type];
        const isHighlighted = highlightedTileIds.has(tile.id);
        const isCurrentTile = activeCrew?.position === tile.id;
        const isSide = rect.edge === "LEFT" || rect.edge === "RIGHT";

        return (
          <div
            key={tile.id}
            style={{
              left: `${rect.x}px`,
              top: `${rect.y}px`,
              width: `${rect.w}px`,
              height: `${rect.h}px`,
              background: isCurrentTile
                ? meta.tintBg
                : rect.isCorner
                ? meta.tintBg
                : "rgba(15, 18, 25, 0.78)",
              border: isHighlighted
                ? `1px solid ${meta.accent}`
                : "1px solid rgba(255, 255, 255, 0.12)",
              boxShadow: isCurrentTile
                ? `0 0 28px ${meta.accent}, inset 0 0 20px rgba(255, 255, 255, 0.08)`
                : isHighlighted
                ? `0 0 16px ${meta.accent}`
                : "inset 0 1px 0 rgba(255, 255, 255, 0.05)",
            }}
            className={`absolute backdrop-blur-md flex flex-col p-2.5 overflow-hidden transition-all duration-300 ${
              isSide ? "justify-between items-center text-center" : "justify-between"
            }`}
          >
            {/* 상단 컬러 액센트 헤어라인 */}
            <div
              className="absolute top-0 left-0 right-0 h-[2px] opacity-85"
              style={{ background: meta.topBar }}
            />

            {/* 코너 칸 은은한 워터마크 아이콘 */}
            {rect.isCorner ? (
              <div className={`absolute -right-2 -bottom-2 opacity-[0.09] pointer-events-none ${meta.iconText}`}>
                <TileIcon type={tile.type} className="w-16 h-16" />
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-1 w-full">
              <span className="text-[10px] font-semibold tracking-wider text-white/45 tabular-nums">
                {String(tile.id).padStart(2, "0")}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold tracking-wide border ${meta.badgeBg}`}
              >
                {meta.label}
              </span>
            </div>

            {isSide ? (
              <div className="flex flex-col items-center gap-2 my-auto px-1">
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center ${meta.iconBg} ${meta.iconText}`}
                >
                  <TileIcon type={tile.type} className="w-4 h-4" />
                </div>
                <div className="text-[13px] font-semibold leading-snug text-white/95 line-clamp-2 break-keep">
                  {tile.shortTitle || tile.title}
                </div>
                {tile.defenseSig && tile.defenseSig !== "없음 (안전 칸)" ? (
                  <span className="text-[10px] text-white/45 truncate max-w-full">
                    {tile.defenseSig}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="my-auto flex items-center gap-2.5 px-0.5">
                <div
                  className={`w-8 h-8 rounded-lg border shrink-0 flex items-center justify-center ${meta.iconBg} ${meta.iconText}`}
                >
                  <TileIcon type={tile.type} className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold leading-tight text-white/95 truncate">
                    {tile.title}
                  </div>
                  <div className="text-[10px] text-white/45 truncate mt-0.5">
                    {tile.defenseSig || TILE_TYPE_META[tile.type].label}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* 중앙 세이프존 미세 내측 프레임 (100% 투명 유지) */}
      <div
        className="absolute pointer-events-none rounded-lg"
        style={{
          left: "120px",
          right: "120px",
          top: `${safeTop + 120}px`,
          bottom: `${safeBottom + 120}px`,
          border: "1px solid rgba(255, 255, 255, 0.06)",
        }}
      />

      {/* 크루원 원형 프로필 토큰 */}
      {gameState.crew.map((member) => {
        const pos = crewPlacements.get(member.id) ?? { x: 40, y: 40 };
        const isActive = activeCrew?.id === member.id;
        return (
          <motion.div
            key={member.id}
            animate={{ x: pos.x, y: pos.y, scale: isActive ? 1.08 : 1 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            style={{
              left: 0,
              top: 0,
              borderColor: isActive ? "#ffffff" : member.color,
              boxShadow: isActive
                ? `0 0 16px ${member.color}`
                : "0 4px 12px rgba(0, 0, 0, 0.45)",
            }}
            className="absolute z-20 w-9 h-9 rounded-full border-2 overflow-hidden flex items-center justify-center bg-slate-900/90"
            title={member.name}
          >
            {member.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={member.avatarUrl}
                alt={member.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <span
                className="text-[10px] font-bold tracking-tight text-white leading-none"
                style={{ color: member.color }}
              >
                {member.name.replace(/\s+/g, "").slice(0, 3)}
              </span>
            )}
          </motion.div>
        );
      })}

      {/* 중앙 연출 영역 (IDLE 및 ACTIVE_DOCKED 시 100% 비움) */}
      <AnimatePresence mode="wait">
        {gameState.phase === "ROLLING" && (
          <motion.div
            key="dice-rolling"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center pointer-events-none"
          >
            <div
              className="rounded-2xl px-10 py-8 flex flex-col items-center gap-5 backdrop-blur-md"
              style={{
                background:
                  gameState.diceMode === "GOLDEN"
                    ? "rgba(28, 22, 10, 0.84)"
                    : "rgba(15, 18, 25, 0.78)",
                border:
                  gameState.diceMode === "GOLDEN"
                    ? "1px solid rgba(251, 191, 36, 0.35)"
                    : "1px solid rgba(255, 255, 255, 0.14)",
                boxShadow:
                  gameState.diceMode === "GOLDEN"
                    ? "0 20px 50px rgba(0, 0, 0, 0.55), 0 0 36px rgba(251, 191, 36, 0.18)"
                    : "0 20px 50px rgba(0, 0, 0, 0.5)",
              }}
            >
              <span
                className={`text-xs font-semibold uppercase tracking-[0.2em] ${
                  gameState.diceMode === "GOLDEN" ? "text-amber-300/85" : "text-white/60"
                }`}
              >
                {activeCrew?.name || "CREW"} ·{" "}
                {gameState.diceMode === "GOLDEN" ? "GOLDEN DICE" : "TURN"}
              </span>
              <Dice3D
                value={gameState.diceValue ?? 1}
                isGolden={gameState.diceMode === "GOLDEN"}
              />
              <span className="text-sm text-white/75">
                {gameState.diceMode === "GOLDEN"
                  ? "황금 주사위 굴리는 중..."
                  : "주사위 굴리는 중..."}
              </span>
            </div>
          </motion.div>
        )}

        {gameState.phase === "MOVING" && gameState.diceValue != null && (
          <motion.div
            key="dice-moving"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="absolute left-0 right-0 flex justify-center z-30 pointer-events-none"
            style={{ top: `${safeTop + 132}px` }}
          >
            <div
              className="rounded-full px-5 py-2 flex items-center gap-3 backdrop-blur-md"
              style={{
                background: "rgba(15, 18, 25, 0.78)",
                border:
                  gameState.diceMode === "GOLDEN"
                    ? "1px solid rgba(251, 191, 36, 0.35)"
                    : "1px solid rgba(255, 255, 255, 0.14)",
              }}
            >
              <MiniDiceIcon
                value={gameState.diceValue}
                isGolden={gameState.diceMode === "GOLDEN"}
              />
              <span className="text-xs font-semibold text-white/70">
                {activeCrew?.name}
              </span>
              <span
                className={`text-sm font-bold tabular-nums ${
                  gameState.diceMode === "GOLDEN" ? "text-amber-300" : "text-sky-300"
                }`}
              >
                주사위 {gameState.diceValue} 이동 중
              </span>
            </div>
          </motion.div>
        )}

        {gameState.phase === "CARD_POPUP" && activeTile && (
          <motion.div
            key={`card-${activeTile.id}`}
            initial={{ opacity: 0, scale: 0.9, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -20 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
            className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none"
          >
            <div
              className="w-full max-w-[720px] mx-6 rounded-2xl p-7 backdrop-blur-md"
              style={{
                background: "rgba(15, 18, 25, 0.82)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-full border border-white/30 flex items-center justify-center text-xs font-bold bg-slate-900 overflow-hidden"
                    style={{ color: activeCrew?.color || "#fff" }}
                  >
                    {activeCrew?.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activeCrew.avatarUrl}
                        alt={activeCrew.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      activeCrew?.name.slice(0, 2)
                    )}
                  </div>
                  <span className="text-sm font-medium text-white/80">
                    {activeCrew?.name || "크루원"}
                  </span>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    TILE_TYPE_META[activeTile.type].badgeBg
                  }`}
                >
                  {TILE_TYPE_META[activeTile.type].label}
                </span>
              </div>

              <h2 className="mt-5 text-3xl font-bold tracking-tight text-white">
                {activeTile.title}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-white/75">
                {activeTile.description}
              </p>

              {(() => {
                const defenseRule = sigRules.find((r) => r.action === "DEFENSE");
                const defenseLabel = defenseRule
                  ? `${defenseRule.label}${defenseRule.price ? ` (${defenseRule.price}개)` : ""}`
                  : activeTile.defenseSig;
                if (!defenseLabel) return null;
                return (
                  <div
                    className="mt-6 rounded-xl px-4 py-3 flex items-center justify-between"
                    style={{
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                    }}
                  >
                    <span className="text-xs font-medium text-white/55">방어 시그 조건</span>
                    <span className="text-sm font-semibold text-amber-200">
                      {defenseLabel}
                    </span>
                  </div>
                );
              })()}
            </div>
          </motion.div>
        )}

        {gameState.phase === "ACTIVE_DOCKED" && activeTile && (
          <motion.div
            key="docked-banner"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            className="absolute left-0 right-0 flex justify-center z-30 pointer-events-none"
            style={{ top: `${safeTop + 132}px` }}
          >
            <div
              className="w-[780px] h-[64px] rounded-xl px-4 flex flex-col justify-center backdrop-blur-md"
              style={{
                background: "rgba(15, 18, 25, 0.78)",
                border: "1px solid rgba(255, 255, 255, 0.12)",
                boxShadow: "0 12px 30px rgba(0, 0, 0, 0.4)",
              }}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-7 h-7 rounded-full border border-white/25 shrink-0 flex items-center justify-center text-[11px] font-bold bg-slate-900 overflow-hidden"
                    style={{ color: activeCrew?.color || "#fff" }}
                  >
                    {activeCrew?.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activeCrew.avatarUrl}
                        alt={activeCrew.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      activeCrew?.name.slice(0, 2)
                    )}
                  </div>
                  <span className="text-xs font-medium text-white/65 shrink-0">
                    {activeCrew?.name}
                  </span>
                  <span className="text-white/25">·</span>
                  <span className="text-sm font-semibold text-white truncate">
                    {activeTile.title}
                  </span>
                </div>
                <span className="text-base font-bold text-white/90 tabular-nums shrink-0">
                  {formatTimer(effectiveTimerSeconds)}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-sky-400/80 transition-all duration-200"
                  style={{ width: `${timerPct}%` }}
                />
              </div>
            </div>
          </motion.div>
        )}

        {gameState.phase === "RESULT" && gameState.resultType && (
          <motion.div
            key={`result-${gameState.resultType}`}
            initial={{ opacity: 0, scale: 1.35, rotate: -6 }}
            animate={{ opacity: 1, scale: 1, rotate: -3 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 320, damping: 20 }}
            className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none"
          >
            <div
              className={`rounded-2xl px-14 py-8 border-2 backdrop-blur-md text-center shadow-2xl ${
                RESULT_META[gameState.resultType].bg
              } ${RESULT_META[gameState.resultType].border}`}
            >
              <div
                className={`text-6xl font-extrabold tracking-widest ${
                  RESULT_META[gameState.resultType].text
                }`}
              >
                {RESULT_META[gameState.resultType].title}
              </div>
              <div className="mt-2 text-base font-medium text-white/80">
                {RESULT_META[gameState.resultType].subtitle}
              </div>
              {gameState.resultType === "DEFENSE" && gameState.defenseDonorName ? (
                <div className="mt-2 text-lg font-bold text-amber-200">
                  {gameState.defenseDonorName}님의 흑기사 방어 성공!
                </div>
              ) : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
