"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Dice3D, MiniDiceIcon } from "@/components/marble/Dice3D";
import { DEFAULT_BOARD, INITIAL_GAME_STATE } from "@/data/defaultBoard";
import { useGameAudio } from "@/hooks/useGameAudio";
import { DEFAULT_SIG_RULES } from "@/lib/marble-engine";
import {
  createBroadcastSyncAdapter,
  getVerticalBoardTileRects,
  resolveEffectiveTimerSeconds,
  type TileRect,
} from "@/lib/marble-sync";
import { connectSync } from "@/lib/sync";
import type { BoardTile, CrewMember, GameState, MarbleBoardTheme, ResultType, TileType } from "@/types/game";
import type { SigRule } from "@/types/webhook";

const TILE_TYPE_META: Record<
  TileType,
  {
    label: string;
    accent: string;
    headerBg: string;
    headerText: string;
    badgeBg: string;
    tintBg: string;
    iconBg: string;
    iconText: string;
  }
> = {
  START: {
    label: "START",
    accent: "rgba(16, 185, 129, 0.7)",
    headerBg: "linear-gradient(135deg, rgba(16, 185, 129, 0.92), rgba(5, 150, 105, 0.85))",
    headerText: "text-emerald-950",
    badgeBg: "bg-emerald-500/20 text-emerald-200 border-emerald-400/35",
    tintBg: "linear-gradient(180deg, rgba(14, 42, 34, 0.88) 0%, rgba(12, 16, 24, 0.86) 100%)",
    iconBg: "bg-emerald-500/20 border-emerald-400/40",
    iconText: "text-emerald-300",
  },
  MISSION: {
    label: "MISSION",
    accent: "rgba(56, 189, 248, 0.65)",
    headerBg: "linear-gradient(135deg, rgba(56, 189, 248, 0.9), rgba(14, 165, 233, 0.82))",
    headerText: "text-sky-950",
    badgeBg: "bg-sky-500/20 text-sky-200 border-sky-400/35",
    tintBg: "linear-gradient(180deg, rgba(15, 29, 48, 0.86) 0%, rgba(12, 16, 24, 0.84) 100%)",
    iconBg: "bg-sky-500/15 border-sky-400/30",
    iconText: "text-sky-300",
  },
  PENALTY: {
    label: "PENALTY",
    accent: "rgba(244, 63, 94, 0.65)",
    headerBg: "linear-gradient(135deg, rgba(251, 113, 133, 0.92), rgba(225, 29, 72, 0.85))",
    headerText: "text-rose-950",
    badgeBg: "bg-rose-500/20 text-rose-200 border-rose-400/35",
    tintBg: "linear-gradient(180deg, rgba(46, 17, 27, 0.86) 0%, rgba(13, 15, 24, 0.85) 100%)",
    iconBg: "bg-rose-500/15 border-rose-400/30",
    iconText: "text-rose-300",
  },
  GOLDEN_KEY: {
    label: "GOLDEN KEY",
    accent: "rgba(251, 191, 36, 0.75)",
    headerBg: "linear-gradient(135deg, rgba(251, 191, 36, 0.95), rgba(217, 119, 6, 0.88))",
    headerText: "text-amber-950",
    badgeBg: "bg-amber-500/20 text-amber-200 border-amber-400/40",
    tintBg: "linear-gradient(180deg, rgba(54, 38, 12, 0.9) 0%, rgba(18, 16, 22, 0.86) 100%)",
    iconBg: "bg-amber-400/20 border-amber-300/45",
    iconText: "text-amber-300",
  },
  ISLAND: {
    label: "무인도",
    accent: "rgba(100, 116, 139, 0.7)",
    headerBg: "linear-gradient(135deg, rgba(148, 163, 184, 0.88), rgba(71, 85, 105, 0.88))",
    headerText: "text-slate-950",
    badgeBg: "bg-slate-400/20 text-slate-200 border-slate-300/35",
    tintBg: "linear-gradient(180deg, rgba(26, 36, 52, 0.88) 0%, rgba(13, 16, 24, 0.86) 100%)",
    iconBg: "bg-slate-400/15 border-slate-300/30",
    iconText: "text-slate-200",
  },
  WARP: {
    label: "WARP",
    accent: "rgba(167, 139, 250, 0.7)",
    headerBg: "linear-gradient(135deg, rgba(167, 139, 250, 0.92), rgba(124, 58, 237, 0.85))",
    headerText: "text-violet-950",
    badgeBg: "bg-violet-500/20 text-violet-200 border-violet-400/35",
    tintBg: "linear-gradient(180deg, rgba(35, 20, 58, 0.88) 0%, rgba(13, 15, 24, 0.86) 100%)",
    iconBg: "bg-violet-500/20 border-violet-400/40",
    iconText: "text-violet-300",
  },
  TARGET_MISSION: {
    label: "TARGET",
    accent: "rgba(244, 114, 182, 0.7)",
    headerBg: "linear-gradient(135deg, rgba(244, 114, 182, 0.92), rgba(219, 39, 119, 0.85))",
    headerText: "text-pink-950",
    badgeBg: "bg-pink-500/20 text-pink-200 border-pink-400/35",
    tintBg: "linear-gradient(180deg, rgba(50, 18, 38, 0.88) 0%, rgba(13, 15, 24, 0.86) 100%)",
    iconBg: "bg-pink-500/20 border-pink-400/40",
    iconText: "text-pink-300",
  },
};

const TWEMOJI_BASE = "https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72";

const TILE_TYPE_FREE_IMAGE: Record<TileType, string> = {
  START: `${TWEMOJI_BASE}/1f3c1.png`, // checkered flag
  MISSION: `${TWEMOJI_BASE}/2b50.png`, // star
  PENALTY: `${TWEMOJI_BASE}/1f525.png`, // fire
  GOLDEN_KEY: `${TWEMOJI_BASE}/1f511.png`, // key
  ISLAND: `${TWEMOJI_BASE}/1f3dd.png`, // desert island
  WARP: `${TWEMOJI_BASE}/1f300.png`, // cyclone
  TARGET_MISSION: `${TWEMOJI_BASE}/1f3af.png`, // bullseye target
};

function resolveTileFreeImageUrl(tile: BoardTile): string {
  if (tile.imageUrl) return tile.imageUrl;
  const title = String(tile.title || "");
  if (title.includes("물")) return `${TWEMOJI_BASE}/1f4a7.png`;
  if (title.includes("스쿼트") || title.includes("플랭크")) return `${TWEMOJI_BASE}/1f4aa.png`;
  if (title.includes("눈싸움")) return `${TWEMOJI_BASE}/1f440.png`;
  if (title.includes("매운") || title.includes("레몬")) return `${TWEMOJI_BASE}/1f336.png`;
  if (title.includes("퀴즈")) return `${TWEMOJI_BASE}/1f9e0.png`;
  if (title.includes("보스")) return `${TWEMOJI_BASE}/1f479.png`;
  if (title.includes("노래")) return `${TWEMOJI_BASE}/1f3a4.png`;
  if (title.includes("댄스")) return `${TWEMOJI_BASE}/1f483.png`;
  return TILE_TYPE_FREE_IMAGE[tile.type];
}

function TileIcon({
  tile,
  type,
  className = "w-4 h-4",
}: {
  tile?: BoardTile;
  type: TileType;
  className?: string;
}) {
  const src = tile ? resolveTileFreeImageUrl(tile) : TILE_TYPE_FREE_IMAGE[type];
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={type} className={`${className} object-contain`} />
  );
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
        const hydratedBoard = next.board.map((t, idx) => ({
          ...t,
          imageUrl: t.imageUrl ?? DEFAULT_BOARD[idx]?.imageUrl,
        }));
        const nextWithImages = { ...next, board: hydratedBoard };
        setGameState((prev) =>
          nextWithImages.revision >= prev.revision || nextWithImages.updatedAt >= prev.updatedAt
            ? nextWithImages
            : prev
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

  const participatingCrew = useMemo(
    () => gameState.crew.filter((m) => !m.excluded),
    [gameState.crew]
  );

  const activeCrew: CrewMember | null =
    (gameState.crew[gameState.currentTurnIndex] &&
    !gameState.crew[gameState.currentTurnIndex].excluded
      ? gameState.crew[gameState.currentTurnIndex]
      : participatingCrew[0]) ?? null;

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

  const themeId: MarbleBoardTheme = gameState.boardTheme || "classicGlass";
  const isToonTheme = themeId === "toonPop";
  const isPastelTheme = themeId === "pastelCandy";
  const isLightCard = isToonTheme || isPastelTheme;
  const isRoyalTheme = themeId === "royalGold";
  const isCyberTheme = themeId === "cyberArcade";

  const safeTop = Math.max(0, Number(gameState.safeMargin?.top || 0));
  const safeBottom = Math.max(0, Number(gameState.safeMargin?.bottom || 0));
  const tileRects = useMemo(
    () => getVerticalBoardTileRects(safeTop, safeBottom),
    [safeTop, safeBottom]
  );

  // Group participating crew by tile for non-overlapping token placement
  const crewPlacements = useMemo(() => {
    const byTile = new Map<number, CrewMember[]>();
    for (const member of participatingCrew) {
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
  }, [participatingCrew, tileRects]);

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
      {/* 20칸 부루마불 클래식 컬러 헤더 밴드 + 다크 글래스 보드 외곽 (상4 · 우6 · 하4 · 좌6) */}
      {tileRects.map((rect) => {
        const tile = gameState.board[rect.id];
        if (!tile) return null;
        const meta = TILE_TYPE_META[tile.type];
        const isHighlighted = highlightedTileIds.has(tile.id);
        const isCurrentTile = activeCrew?.position === tile.id;
        const isSide = rect.edge === "LEFT" || rect.edge === "RIGHT";
        const gap = 3;

        const tileBg = isToonTheme
          ? isCurrentTile
            ? "#fef9c3"
            : tile.type === "GOLDEN_KEY"
            ? "#fef3c7"
            : "#fffdf7"
          : isPastelTheme
          ? isCurrentTile
            ? "rgba(255, 241, 248, 0.96)"
            : "rgba(250, 247, 255, 0.92)"
          : isRoyalTheme
          ? isCurrentTile || rect.isCorner || tile.type === "GOLDEN_KEY"
            ? "linear-gradient(180deg, rgba(46, 33, 10, 0.92), rgba(11, 19, 43, 0.92))"
            : "linear-gradient(180deg, rgba(15, 24, 52, 0.9), rgba(9, 14, 30, 0.9))"
          : isCyberTheme
          ? isCurrentTile
            ? "linear-gradient(180deg, rgba(22, 16, 48, 0.92), rgba(8, 12, 24, 0.94))"
            : "rgba(8, 11, 22, 0.88)"
          : isCurrentTile || rect.isCorner || tile.type === "GOLDEN_KEY"
          ? meta.tintBg
          : "rgba(15, 18, 26, 0.82)";

        const tileBorder = isToonTheme
          ? isHighlighted
            ? "2.5px solid #0f172a"
            : "2px solid #1e293b"
          : isPastelTheme
          ? isHighlighted
            ? `2px solid ${meta.accent}`
            : "1.5px solid rgba(167, 139, 250, 0.35)"
          : isRoyalTheme
          ? isHighlighted
            ? "1.5px solid rgba(251, 191, 36, 0.85)"
            : "1px solid rgba(251, 191, 36, 0.32)"
          : isCyberTheme
          ? isHighlighted
            ? "1.5px solid rgba(34, 211, 238, 0.85)"
            : "1px solid rgba(34, 211, 238, 0.25)"
          : isHighlighted
          ? `1.5px solid ${meta.accent}`
          : "1px solid rgba(255, 255, 255, 0.14)";

        const tileShadow = isToonTheme
          ? isCurrentTile
            ? "4px 4px 0px #0f172a, 0 0 22px rgba(251, 191, 36, 0.5)"
            : "3px 3px 0px #0f172a"
          : isCurrentTile
          ? `0 0 26px ${meta.accent}, inset 0 0 18px rgba(255, 255, 255, 0.1)`
          : isHighlighted
          ? `0 0 14px ${meta.accent}`
          : "0 4px 14px rgba(0, 0, 0, 0.35)";

        return (
          <div
            key={tile.id}
            style={{
              left: `${rect.x + gap}px`,
              top: `${rect.y + gap}px`,
              width: `${rect.w - gap * 2}px`,
              height: `${rect.h - gap * 2}px`,
              background: tileBg,
              border: tileBorder,
              boxShadow: tileShadow,
            }}
            className={`absolute flex flex-col overflow-hidden transition-all duration-300 ${
              isToonTheme ? "rounded-xl" : isPastelTheme ? "rounded-2xl" : "rounded-lg backdrop-blur-md"
            }`}
          >
            {/* 부루마불 고유 컬러 헤더 밴드 (땅/칸 상단 띠) */}
            <div
              className={`h-6 px-2 flex items-center justify-between shrink-0 ${
                isToonTheme ? "border-b-2 border-slate-900" : ""
              }`}
              style={{ background: meta.headerBg }}
            >
              <div className={`flex items-center gap-1 font-extrabold text-[10px] tracking-wider ${meta.headerText}`}>
                <TileIcon type={tile.type} className="w-3 h-3" />
                <span>{meta.label}</span>
              </div>
              <span className={`text-[10px] font-bold tabular-nums opacity-75 ${meta.headerText}`}>
                #{String(tile.id).padStart(2, "0")}
              </span>
            </div>

            {/* 코너 칸 은은한 워터마크 아이콘 */}
            {rect.isCorner ? (
              <div className={`absolute right-1 bottom-1 opacity-[0.12] pointer-events-none ${meta.iconText}`}>
                <TileIcon type={tile.type} className="w-12 h-12" />
              </div>
            ) : null}

            {/* 칸 본문 */}
            {isSide ? (
              <div className="flex-1 flex flex-col items-center justify-start pt-2.5 px-1.5 text-center gap-1.5">
                {tile.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={tile.imageUrl}
                    alt={tile.title}
                    className="w-12 h-12 rounded-xl object-cover border border-white/30 shadow-md"
                  />
                ) : (
                  <div
                    className={`w-12 h-12 rounded-xl border flex items-center justify-center shadow-inner ${meta.iconBg}`}
                  >
                    <TileIcon tile={tile} type={tile.type} className="w-8 h-8" />
                  </div>
                )}
                <div
                  className={`text-[14px] font-extrabold leading-snug line-clamp-2 break-keep ${
                    isLightCard ? "text-slate-900" : "text-white"
                  }`}
                  style={
                    isLightCard ? undefined : { textShadow: "0 1px 4px rgba(0, 0, 0, 0.9)" }
                  }
                >
                  {tile.shortTitle || tile.title}
                </div>
                {tile.type === "GOLDEN_KEY" ? (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${
                      isLightCard
                        ? "bg-amber-300 text-amber-950 border-amber-700/40"
                        : "bg-amber-400/20 text-amber-200 border-amber-400/40"
                    }`}
                  >
                    CHANCE
                  </span>
                ) : tile.defenseSig && tile.defenseSig !== "없음 (안전 칸)" ? (
                  <span
                    className={`text-[10px] font-semibold truncate max-w-full ${
                      isLightCard ? "text-slate-600" : "text-white/75"
                    }`}
                  >
                    {tile.defenseSig}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="px-2 pt-1.5 flex items-center gap-2">
                {tile.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={tile.imageUrl}
                    alt={tile.title}
                    className="w-8 h-8 rounded-lg object-cover border border-white/30 shrink-0 shadow"
                  />
                ) : (
                  <div
                    className={`w-8 h-8 rounded-lg border shrink-0 flex items-center justify-center ${meta.iconBg}`}
                  >
                    <TileIcon tile={tile} type={tile.type} className="w-5 h-5" />
                  </div>
                )}
                <div
                  className={`text-[15px] font-extrabold leading-tight truncate ${
                    isLightCard ? "text-slate-900" : "text-white"
                  }`}
                  style={
                    isLightCard ? undefined : { textShadow: "0 1px 4px rgba(0, 0, 0, 0.9)" }
                  }
                >
                  {tile.title}
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* 중앙 세이프존 내측 액자 베젤 (100% 투명 유지) */}
      <div
        className="absolute pointer-events-none rounded-xl"
        style={{
          left: "120px",
          right: "120px",
          top: `${safeTop + 120}px`,
          bottom: `${safeBottom + 120}px`,
          border: "1px solid rgba(255, 255, 255, 0.1)",
          boxShadow: "inset 0 0 24px rgba(0, 0, 0, 0.35)",
        }}
      />

      {/* 크루원 원형 프로필 토큰 (참여 제외 멤버 숨김) */}
      {participatingCrew.map((member) => {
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
            {(member.shields || 0) > 0 ? (
              <span className="absolute -top-1.5 -right-1.5 px-1 rounded-full text-[9px] font-extrabold bg-emerald-500 text-emerald-950 shadow">
                🛡{member.shields}
              </span>
            ) : (member.goldenDiceCount || 0) > 0 ? (
              <span className="absolute -top-1.5 -right-1.5 px-1 rounded-full text-[9px] font-extrabold bg-amber-400 text-amber-950 shadow">
                ✨{member.goldenDiceCount}
              </span>
            ) : null}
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
            initial={{
              opacity: 0,
              scale: 0.85,
              rotateY: activeTile.type === "GOLDEN_KEY" ? 180 : 0,
              y: 16,
            }}
            animate={{ opacity: 1, scale: 1, rotateY: 0, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -20 }}
            transition={{
              type: "spring",
              stiffness: activeTile.type === "GOLDEN_KEY" ? 170 : 260,
              damping: activeTile.type === "GOLDEN_KEY" ? 18 : 22,
            }}
            style={{ perspective: "1200px" }}
            className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none"
          >
            <div
              className="w-full max-w-[720px] mx-6 rounded-2xl p-7 backdrop-blur-md"
              style={{
                background:
                  activeTile.type === "GOLDEN_KEY"
                    ? "linear-gradient(155deg, rgba(46, 33, 10, 0.94), rgba(14, 15, 22, 0.94))"
                    : "rgba(10, 13, 20, 0.92)",
                border:
                  activeTile.type === "GOLDEN_KEY"
                    ? "1.5px solid rgba(251, 191, 36, 0.55)"
                    : "1px solid rgba(255, 255, 255, 0.18)",
                boxShadow:
                  activeTile.type === "GOLDEN_KEY"
                    ? "0 24px 64px rgba(0, 0, 0, 0.65), 0 0 42px rgba(251, 191, 36, 0.22)"
                    : "0 24px 60px rgba(0, 0, 0, 0.6)",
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
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-md text-xs font-bold tabular-nums bg-white/10 text-sky-200 border border-white/15">
                    ⏱️ {formatTimer(effectiveTimerSeconds)}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                      TILE_TYPE_META[activeTile.type].badgeBg
                    }`}
                  >
                    {TILE_TYPE_META[activeTile.type].label}
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-4">
                {activeTile.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeTile.imageUrl}
                    alt={activeTile.title}
                    className="w-24 h-24 rounded-xl object-cover border border-white/25 shrink-0 shadow-lg"
                  />
                ) : (
                  <div
                    className={`w-20 h-20 rounded-xl border shrink-0 flex items-center justify-center ${
                      TILE_TYPE_META[activeTile.type].iconBg
                    }`}
                  >
                    <TileIcon tile={activeTile} type={activeTile.type} className="w-12 h-12" />
                  </div>
                )}
                <div className="min-w-0">
                  {activeTile.type === "GOLDEN_KEY" && gameState.goldenKeyCard ? (
                    <div className="mb-1.5 inline-block px-2 py-0.5 rounded text-[11px] font-extrabold tracking-wider bg-amber-400/20 text-amber-200 border border-amber-400/40">
                      🔑 {gameState.goldenKeyCard.badge} 카드 오픈!
                    </div>
                  ) : null}
                  <h2 className="text-3xl font-extrabold tracking-tight text-white">
                    {activeTile.type === "GOLDEN_KEY" && gameState.goldenKeyCard
                      ? gameState.goldenKeyCard.title
                      : activeTile.title}
                  </h2>
                  <p className="mt-2 text-lg leading-relaxed text-white/95 font-medium">
                    {activeTile.type === "GOLDEN_KEY" && gameState.goldenKeyCard
                      ? gameState.goldenKeyCard.description
                      : activeTile.description}
                  </p>
                </div>
              </div>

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
              className={`w-auto min-w-[300px] max-w-[440px] rounded-2xl px-5 py-3 flex flex-col justify-center ${
                isToonTheme ? "" : "backdrop-blur-md"
              }`}
              style={{
                background: isToonTheme
                  ? "#fffbeb"
                  : isPastelTheme
                  ? "rgba(255, 247, 252, 0.94)"
                  : "rgba(12, 16, 24, 0.88)",
                border: isToonTheme
                  ? "2.5px solid #0f172a"
                  : isRoyalTheme
                  ? "1.5px solid rgba(251, 191, 36, 0.45)"
                  : "1px solid rgba(255, 255, 255, 0.18)",
                boxShadow: isToonTheme
                  ? "4px 4px 0px #0f172a"
                  : "0 14px 32px rgba(0, 0, 0, 0.55)",
              }}
            >
              <div className="flex items-center justify-between gap-5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-full border-2 shrink-0 flex items-center justify-center text-[11px] font-extrabold bg-slate-900 overflow-hidden"
                    style={{
                      borderColor: activeCrew?.color || "#fff",
                      color: activeCrew?.color || "#fff",
                    }}
                  >
                    {activeCrew?.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activeCrew.avatarUrl}
                        alt={activeCrew.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      activeCrew?.name.replace(/\s+/g, "").slice(0, 3)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div
                      className={`text-[11px] font-bold truncate ${
                        isLightCard ? "text-slate-600" : "text-white/65"
                      }`}
                    >
                      {activeCrew?.name}
                    </div>
                    <div
                      className={`text-sm font-extrabold truncate max-w-[190px] ${
                        isLightCard ? "text-slate-900" : "text-white"
                      }`}
                    >
                      {activeTile.title}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-3xl font-black tracking-tight tabular-nums shrink-0 ${
                    effectiveTimerSeconds <= 5 && gameState.timerRunning
                      ? "text-rose-500 animate-pulse"
                      : isLightCard
                      ? "text-slate-900"
                      : "text-sky-300"
                  }`}
                >
                  {formatTimer(effectiveTimerSeconds)}
                </span>
              </div>
              <div
                className={`mt-2 h-2 w-full rounded-full overflow-hidden ${
                  isLightCard ? "bg-slate-200" : "bg-white/12"
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    effectiveTimerSeconds <= 5 && gameState.timerRunning
                      ? "bg-rose-500"
                      : isToonTheme
                      ? "bg-amber-400"
                      : "bg-sky-400"
                  }`}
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
              {gameState.resultType === "FAIL" && gameState.failPenalty ? (
                <div
                  className={`mt-5 rounded-xl px-5 py-4 border text-left max-w-[460px] ${
                    gameState.failPenalty.autoShieldUsed
                      ? "bg-emerald-950/70 border-emerald-400/50"
                      : "bg-black/45 border-rose-400/45"
                  }`}
                >
                  <div
                    className={`text-xs font-extrabold tracking-wider uppercase ${
                      gameState.failPenalty.autoShieldUsed
                        ? "text-emerald-300"
                        : "text-rose-300"
                    }`}
                  >
                    {gameState.failPenalty.autoShieldUsed ? "SHIELD USED" : "⚡ 랜덤 벌칙 당첨"}
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-white">
                    {gameState.failPenalty.title}
                  </div>
                  <div className="mt-1 text-sm text-white/85">
                    {gameState.failPenalty.description}
                  </div>
                </div>
              ) : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
