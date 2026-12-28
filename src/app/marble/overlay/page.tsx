"use client";

import { useEffect, useMemo, useState } from "react";
import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "framer-motion";
import { Dice3D } from "@/components/marble/Dice3D";
import { DEFAULT_BOARD, INITIAL_GAME_STATE } from "@/data/defaultBoard";
import { useGameAudio } from "@/hooks/useGameAudio";
import { DEFAULT_SIG_RULES } from "@/lib/marble-engine";
import {
  BOARD_SIZE,
  createBroadcastSyncAdapter,
  getHorizontalBoardTileRects,
  getVerticalBoardTileRects,
  resolveEffectiveTimerSeconds,
  type TileRect,
} from "@/lib/marble-sync";
import { connectSync } from "@/lib/sync";
import type {
  BoardTile,
  CrewMember,
  GameState,
  MarbleBoardTheme,
  ResultType,
  TileType,
} from "@/types/game";
import type { SigRule } from "@/types/webhook";

const TWEMOJI_BASE = "https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72";

const TILE_VISUAL_META: Record<
  TileType,
  {
    bg: string;
    border: string;
    glow: string;
    iconUrl: string;
    titleColor: string;
    badgeText?: string;
  }
> = {
  START: {
    bg: "linear-gradient(160deg, #065f46 0%, #022c22 100%)",
    border: "2px solid rgba(52, 211, 153, 0.7)",
    glow: "rgba(52, 211, 153, 0.6)",
    iconUrl: `${TWEMOJI_BASE}/1f3c1.png`,
    titleColor: "text-amber-200",
  },
  SIG_MYSTERY: {
    bg: "linear-gradient(180deg, #ffffff 0%, #ede9fe 100%)",
    border: "2.5px solid #a855f7",
    glow: "rgba(168, 85, 247, 0.65)",
    iconUrl: `${TWEMOJI_BASE}/2753.png`,
    titleColor: "text-purple-950",
  },
  MULTIPLIER_2X: {
    bg: "linear-gradient(160deg, #312e81 0%, #1e1b4b 100%)",
    border: "2px solid rgba(129, 140, 248, 0.75)",
    glow: "rgba(129, 140, 248, 0.65)",
    iconUrl: `${TWEMOJI_BASE}/1f48e.png`,
    titleColor: "text-white",
  },
  MULTIPLIER_3X: {
    bg: "linear-gradient(160deg, #064e3b 0%, #052e16 100%)",
    border: "2px solid rgba(52, 211, 153, 0.75)",
    glow: "rgba(52, 211, 153, 0.65)",
    iconUrl: `${TWEMOJI_BASE}/1f451.png`,
    titleColor: "text-amber-200",
  },
  DOUBLE_OR_NOTHING: {
    bg: "linear-gradient(160deg, #14532d 0%, #052e16 100%)",
    border: "2px solid rgba(251, 191, 36, 0.75)",
    glow: "rgba(251, 191, 36, 0.6)",
    iconUrl: `${TWEMOJI_BASE}/1f0cf.png`,
    titleColor: "text-amber-100",
  },
  HELL: {
    bg: "linear-gradient(160deg, #7f1d1d 0%, #270909 100%)",
    border: "2px solid rgba(248, 113, 113, 0.8)",
    glow: "rgba(248, 113, 113, 0.7)",
    iconUrl: `${TWEMOJI_BASE}/1f525.png`,
    titleColor: "text-amber-100",
  },
  PRISON: {
    bg: "linear-gradient(160deg, #450a0a 0%, #1c0505 100%)",
    border: "2px solid rgba(248, 113, 113, 0.75)",
    glow: "rgba(248, 113, 113, 0.6)",
    iconUrl: `${TWEMOJI_BASE}/1f512.png`,
    titleColor: "text-white",
  },
  CHANCE: {
    bg: "linear-gradient(160deg, #14532d 0%, #422006 100%)",
    border: "2px solid rgba(251, 191, 36, 0.8)",
    glow: "rgba(251, 191, 36, 0.7)",
    iconUrl: `${TWEMOJI_BASE}/1f511.png`,
    titleColor: "text-amber-200",
  },
  WORLD_TOUR: {
    bg: "linear-gradient(160deg, #0c4a6e 0%, #082f49 100%)",
    border: "2px solid rgba(56, 189, 248, 0.8)",
    glow: "rgba(56, 189, 248, 0.7)",
    iconUrl: `${TWEMOJI_BASE}/1f30f.png`,
    titleColor: "text-sky-100",
  },
};

const RESULT_META: Record<
  ResultType,
  { title: string; subtitle: string; border: string; text: string; bg: string }
> = {
  CLEAR: {
    title: "판매 성공",
    subtitle: "미션 클리어!",
    border: "border-emerald-400/60",
    text: "text-emerald-300",
    bg: "bg-emerald-950/90",
  },
  FAIL: {
    title: "판매 실패",
    subtitle: "원위치 복귀!",
    border: "border-rose-400/60",
    text: "text-rose-300",
    bg: "bg-rose-950/90",
  },
  DEFENSE: {
    title: "DEFENSE",
    subtitle: "시그 방어 완료",
    border: "border-amber-400/60",
    text: "text-amber-200",
    bg: "bg-amber-950/90",
  },
};

function getTokenCoordinates(
  rect: TileRect,
  slotIndex: number,
  slotCount: number
): { x: number; y: number } {
  const tokenW = 84;
  const tokenH = 96;
  const centerX = rect.x + rect.w / 2 - tokenW / 2;
  const centerY = rect.y + rect.h / 2 - tokenH / 2;
  if (slotCount <= 1) {
    return { x: centerX, y: Math.max(rect.y + 6, centerY - (rect.h > 200 ? 18 : 10)) };
  }
  const cols = rect.h < 160 ? (rect.w > 320 ? 4 : 3) : 2;
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const rows = Math.ceil(slotCount / cols);
  const spacingX = rect.h < 160 ? 64 : rect.w >= 200 ? 96 : 74;
  const spacingY = rect.h < 160 ? 48 : rect.h >= 200 ? 88 : 68;
  const offsetX = (col - (cols - 1) / 2) * spacingX;
  const offsetY = (row - (rows - 1) / 2) * spacingY;
  return {
    x: centerX + offsetX,
    y: Math.max(rect.y + 4, centerY + offsetY - 8),
  };
}

export default function MarbleOverlayPage() {
  const [gameState, setGameState] = useState<GameState>(INITIAL_GAME_STATE);
  const [sigRules, setSigRules] = useState<SigRule[]>(DEFAULT_SIG_RULES);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [ruleRevealVisible, setRuleRevealVisible] = useState(false);
  const [viewportScale, setViewportScale] = useState(1);
  const [orientationParam, setOrientationParam] = useState<"vertical" | "horizontal" | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("orientation")?.toLowerCase();
    if (p === "horizontal" || p === "vertical") {
      setOrientationParam(p);
    }
  }, []);

  const isHorizontal =
    orientationParam === "horizontal" ||
    (orientationParam !== "vertical" && gameState.overlayOrientation === "HORIZONTAL");
  const canvasW = isHorizontal ? 1920 : 1080;
  const canvasH = isHorizontal ? 1080 : 1920;

  useEffect(() => {
    const updateScale = () => {
      const s = Math.min(window.innerWidth / canvasW, window.innerHeight / canvasH);
      if (!Number.isFinite(s) || s <= 0 || Math.abs(s - 1) < 0.002) {
        setViewportScale(1);
      } else {
        setViewportScale(s);
      }
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, [canvasH, canvasW]);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    const hydrateBoardImages = (board: BoardTile[]) =>
      board.map((t, idx) => {
        const isStaleLocalAsset =
          !t.imageUrl ||
          t.imageUrl.startsWith("/marble/tiles/");
        return {
          ...t,
          imageUrl: isStaleLocalAsset ? DEFAULT_BOARD[idx]?.imageUrl : t.imageUrl,
        };
      });

    const adapter = createBroadcastSyncAdapter();
    const initial = adapter.loadInitial();
    if (initial && Array.isArray(initial.board) && initial.board.length === BOARD_SIZE) {
      setGameState({ ...initial, board: hydrateBoardImages(initial.board) });
    }

    const unsubscribe = connectSync({
      onStateSync: ({ gameState: next, sigRules: nextRules }) => {
        if (!next || !Array.isArray(next.board) || next.board.length !== BOARD_SIZE) return;
        const nextWithImages = { ...next, board: hydrateBoardImages(next.board) };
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

  // Live timer tick
  useEffect(() => {
    if (!gameState.timerRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [gameState.timerRunning]);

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

  const themeStyle = useMemo(() => {
    switch (themeId) {
      case "toonPop":
        return {
          border: "2.5px solid #0f172a",
          shadow: "3px 3px 0px #0f172a",
          mysteryCardBg: "radial-gradient(circle at 50% 25%, #ffffff 0%, #fef9c3 55%, #fde68a 100%)",
          mysteryCardShadow: "inset 0 2px 6px rgba(255,255,255,0.95), inset 0 -4px 10px rgba(217,119,6,0.22)",
          mysteryBadgeBg: "linear-gradient(180deg, #fbbf24 0%, #f59e0b 52%, #d97706 100%)",
          mysteryBadgeBorder: "2px solid #0f172a",
          mysteryBadgeText: "#ffffff",
          mysteryTitleColor: "text-slate-900",
          mysteryPriceBg: "linear-gradient(90deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)",
          openedNameColor: "text-slate-950",
          openedPriceBg: "bg-slate-950 text-amber-300",
          specialOverlay: "linear-gradient(180deg, rgba(0,0,0,0.04) 0%, rgba(0,0,0,0.22) 50%, rgba(15,23,42,0.92) 100%)",
        };
      case "royalGold":
        return {
          border: "2px solid rgba(251, 191, 36, 0.78)",
          shadow: "0 4px 18px rgba(217, 119, 6, 0.32), inset 0 0 12px rgba(251, 191, 36, 0.16)",
          mysteryCardBg: "radial-gradient(circle at 50% 25%, #1e293b 0%, #0f172a 65%, #020617 100%)",
          mysteryCardShadow: "inset 0 1px 8px rgba(251,191,36,0.35), inset 0 -6px 14px rgba(0,0,0,0.7)",
          mysteryBadgeBg: "linear-gradient(180deg, #fef08a 0%, #f59e0b 52%, #b45309 100%)",
          mysteryBadgeBorder: "1.5px solid rgba(254, 240, 138, 0.9)",
          mysteryBadgeText: "#451a03",
          mysteryTitleColor: "text-amber-200",
          mysteryPriceBg: "linear-gradient(90deg, #451a03 0%, #92400e 50%, #451a03 100%)",
          openedNameColor: "text-amber-100",
          openedPriceBg: "bg-amber-950 text-amber-200 border border-amber-500/40",
          specialOverlay: "linear-gradient(180deg, rgba(15,23,42,0.12) 0%, rgba(15,23,42,0.35) 50%, rgba(28,16,4,0.94) 100%)",
        };
      case "pastelCandy":
        return {
          border: "2px solid rgba(244, 114, 182, 0.72)",
          shadow: "0 4px 16px rgba(236, 72, 153, 0.25)",
          mysteryCardBg: "radial-gradient(circle at 50% 25%, #fff1f2 0%, #fce7f3 55%, #e0e7ff 100%)",
          mysteryCardShadow: "inset 0 2px 8px rgba(255,255,255,0.95), inset 0 -4px 10px rgba(236,72,153,0.18)",
          mysteryBadgeBg: "linear-gradient(180deg, #f9a8d4 0%, #ec4899 52%, #be185d 100%)",
          mysteryBadgeBorder: "1px solid rgba(251, 207, 232, 0.95)",
          mysteryBadgeText: "#fef08a",
          mysteryTitleColor: "text-pink-950",
          mysteryPriceBg: "linear-gradient(90deg, #831843 0%, #db2777 50%, #831843 100%)",
          openedNameColor: "text-pink-950",
          openedPriceBg: "bg-pink-900 text-pink-50",
          specialOverlay: "linear-gradient(180deg, rgba(253,242,248,0.06) 0%, rgba(80,7,36,0.22) 50%, rgba(80,7,36,0.9) 100%)",
        };
      case "cyberArcade":
        return {
          border: "2px solid rgba(34, 211, 238, 0.82)",
          shadow: "0 0 16px rgba(34, 211, 238, 0.34), 0 0 24px rgba(217, 70, 239, 0.22)",
          mysteryCardBg: "radial-gradient(circle at 50% 25%, #1e1b4b 0%, #090d16 68%, #311042 100%)",
          mysteryCardShadow: "inset 0 0 14px rgba(34,211,238,0.28), inset 0 -6px 14px rgba(217,70,239,0.25)",
          mysteryBadgeBg: "linear-gradient(180deg, #22d3ee 0%, #a855f7 52%, #ec4899 100%)",
          mysteryBadgeBorder: "1px solid rgba(103, 232, 249, 0.9)",
          mysteryBadgeText: "#ffffff",
          mysteryTitleColor: "text-cyan-200",
          mysteryPriceBg: "linear-gradient(90deg, #083344 0%, #701a75 50%, #083344 100%)",
          openedNameColor: "text-cyan-100",
          openedPriceBg: "bg-slate-950 text-cyan-300 border border-cyan-400/50",
          specialOverlay: "linear-gradient(180deg, rgba(8,51,68,0.12) 0%, rgba(15,23,42,0.32) 50%, rgba(9,13,22,0.95) 100%)",
        };
      case "classicGlass":
      default:
        return {
          border: null as string | null,
          shadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
          mysteryCardBg: "radial-gradient(circle at 50% 25%, #ffffff 0%, #f3e8ff 52%, #ddd6fe 100%)",
          mysteryCardShadow: "inset 0 2px 6px rgba(255,255,255,0.9), inset 0 -4px 10px rgba(124,58,237,0.18)",
          mysteryBadgeBg: "linear-gradient(180deg, #c084fc 0%, #9333ea 52%, #6b21a8 100%)",
          mysteryBadgeBorder: "1px solid rgba(233, 213, 255, 0.9)",
          mysteryBadgeText: "#fcd34d",
          mysteryTitleColor: "text-purple-950",
          mysteryPriceBg: "linear-gradient(90deg, #3b0764 0%, #6b21a8 50%, #3b0764 100%)",
          openedNameColor: "text-purple-950",
          openedPriceBg: "bg-purple-950 text-white",
          specialOverlay: "linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.28) 50%, rgba(0,0,0,0.94) 100%)",
        };
    }
  }, [themeId]);

  const safeTop = Math.max(0, Number(gameState.safeMargin?.top || 0));
  const rawSafeBottom = Math.max(0, Number(gameState.safeMargin?.bottom || 0));
  const safeBottom = gameState.noticeText ? Math.max(rawSafeBottom, 46) : rawSafeBottom;
  const tileRects = useMemo(
    () =>
      isHorizontal
        ? getHorizontalBoardTileRects(safeTop, safeBottom)
        : getVerticalBoardTileRects(safeTop, safeBottom),
    [isHorizontal, safeTop, safeBottom]
  );

  const [movingStepIdx, setMovingStepIdx] = useState<number>(-1);
  useEffect(() => {
    if (gameState.phase !== "MOVING" || !gameState.movingPath?.length) {
      setMovingStepIdx(-1);
      return;
    }
    setMovingStepIdx(0);
    const id = window.setInterval(() => {
      setMovingStepIdx((prev) => {
        const next = prev + 1;
        return next < gameState.movingPath.length ? next : prev;
      });
    }, 280);
    return () => window.clearInterval(id);
  }, [gameState.phase, gameState.movingPath]);

  const displayCrew = useMemo(() => {
    if (
      gameState.phase !== "MOVING" ||
      movingStepIdx < 0 ||
      !gameState.movingPath?.length ||
      !activeCrew
    ) {
      return participatingCrew;
    }
    const stepTile = gameState.movingPath[Math.min(movingStepIdx, gameState.movingPath.length - 1)];
    if (typeof stepTile !== "number") return participatingCrew;
    return participatingCrew.map((m) =>
      m.id === activeCrew.id ? { ...m, position: stepTile } : m
    );
  }, [activeCrew, gameState.movingPath, gameState.phase, movingStepIdx, participatingCrew]);

  const crewPlacements = useMemo(() => {
    const byTile = new Map<number, CrewMember[]>();
    for (const member of displayCrew) {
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
  }, [displayCrew, tileRects]);

  const effectiveTimerSeconds = resolveEffectiveTimerSeconds(gameState, nowMs);
  const audioState = useMemo(
    () => (displayCrew === participatingCrew ? gameState : { ...gameState, crew: displayCrew }),
    [displayCrew, gameState, participatingCrew]
  );
  useGameAudio(audioState, effectiveTimerSeconds);

  const d1 = gameState.dicePair?.[0] ?? (gameState.diceValue ? Math.max(1, Math.min(6, Math.floor(gameState.diceValue / 2))) : 1);
  const d2 = gameState.dicePair?.[1] ?? (gameState.diceValue ? Math.max(1, Math.min(6, gameState.diceValue - d1)) : 1);
  const isDouble = Boolean(gameState.dicePair && gameState.dicePair[0] === gameState.dicePair[1]);

  const isRuleTile =
    Boolean(activeTile) &&
    (activeTile?.type === "HELL" ||
      activeTile?.type === "MULTIPLIER_2X" ||
      activeTile?.type === "MULTIPLIER_3X" ||
      activeTile?.type === "DOUBLE_OR_NOTHING" ||
      activeTile?.type === "PRISON" ||
      activeTile?.type === "WORLD_TOUR");

  useEffect(() => {
    if (gameState.phase !== "CARD_POPUP" || !isRuleTile) {
      setRuleRevealVisible(false);
      return;
    }
    setRuleRevealVisible(true);
    if (gameState.openedSig) {
      const id = window.setTimeout(() => setRuleRevealVisible(false), 2200);
      return () => window.clearTimeout(id);
    }
  }, [gameState.phase, gameState.revision, isRuleTile, gameState.openedSig]);

  useEffect(() => {
    if (gameState.phase !== "RESULT" || !gameState.resultType) return;
    if (gameState.resultType === "CLEAR") {
      const isBig =
        activeTile?.type === "MULTIPLIER_2X" ||
        activeTile?.type === "MULTIPLIER_3X" ||
        activeTile?.type === "HELL";
      const colors = isBig
        ? ["#fbbf24", "#34d399", "#f472b6", "#38bdf8", "#ffffff"]
        : ["#34d399", "#6ee7b7", "#fbbf24", "#ffffff"];
      void confetti({
        particleCount: isBig ? 90 : 55,
        spread: 75,
        origin: { x: 0.35, y: 0.55 },
        colors,
        disableForReducedMotion: true,
      });
      void confetti({
        particleCount: isBig ? 90 : 55,
        spread: 75,
        origin: { x: 0.65, y: 0.55 },
        colors,
        disableForReducedMotion: true,
      });
    } else if (gameState.resultType === "DEFENSE") {
      void confetti({
        particleCount: 65,
        spread: 85,
        origin: { x: 0.5, y: 0.5 },
        colors: ["#fbbf24", "#fde047", "#ffffff", "#38bdf8"],
        disableForReducedMotion: true,
      });
    }
  }, [gameState.phase, gameState.resultType, gameState.revision, activeTile?.type]);

  const showTopHud = true;

  const isFailShake = gameState.phase === "RESULT" && gameState.resultType === "FAIL";
  const isClearFlash = gameState.phase === "RESULT" && gameState.resultType === "CLEAR";
  const isDefenseFlash = gameState.phase === "RESULT" && gameState.resultType === "DEFENSE";

  return (
    <div
      className="fixed inset-0 flex items-center justify-center overflow-hidden"
      style={{ background: "transparent" }}
    >
      <motion.div
        animate={
          isFailShake
            ? { x: [0, -10, 10, -7, 7, -3, 0], y: [0, 4, -4, 3, -2, 0] }
            : { x: 0, y: 0 }
        }
        transition={isFailShake ? { duration: 0.42, ease: "easeOut" } : { duration: 0.15 }}
        className="relative shrink-0 overflow-hidden select-none font-sans"
        style={{
          width: `${canvasW}px`,
          height: `${canvasH}px`,
          background: "transparent",
          transform: viewportScale === 1 ? undefined : `scale(${viewportScale})`,
          transformOrigin: "center center",
          WebkitFontSmoothing: "antialiased",
          textRendering: "geometricPrecision",
        }}
      >
      {/* 성공/실패/방어 화면 테두리 플래시 비네트 */}
      <AnimatePresence>
        {(isFailShake || isClearFlash || isDefenseFlash) && (
          <motion.div
            key={`vignette-${gameState.resultType}-${gameState.revision}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.9, 0.35, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.85, ease: "easeOut" }}
            className="pointer-events-none absolute inset-0 z-30"
            style={{
              boxShadow: isFailShake
                ? "inset 0 0 110px rgba(244, 63, 94, 0.72)"
                : isDefenseFlash
                ? "inset 0 0 110px rgba(251, 191, 36, 0.65)"
                : "inset 0 0 110px rgba(52, 211, 153, 0.65)",
            }}
          />
        )}
      </AnimatePresence>
      {/* 22칸 세로 액자형 보드 외곽 (좌하단 #00 출발 → 시계 방향) */}
      {tileRects.map((rect) => {
        const tile = gameState.board[rect.id];
        if (!tile) return null;
        const meta = TILE_VISUAL_META[tile.type] ?? TILE_VISUAL_META.SIG_MYSTERY;
        const isHighlighted = highlightedTileIds.has(tile.id);
        const isCurrentTile = activeCrew?.position === tile.id;
        const isMystery = tile.type === "SIG_MYSTERY";
        const opened = tile.openedSig;
        const gap = 4;

        return (
          <div
            key={tile.id}
            style={{
              left: `${rect.x + gap}px`,
              top: `${rect.y + gap}px`,
              width: `${rect.w - gap * 2}px`,
              height: `${rect.h - gap * 2}px`,
              background: meta.bg,
              border: isCurrentTile && isToonTheme
                ? "3px solid #facc15"
                : themeStyle.border ?? meta.border,
              boxShadow: isCurrentTile
                ? `0 0 28px ${meta.glow}, inset 0 0 18px rgba(255, 255, 255, 0.2)`
                : isHighlighted
                ? `0 0 16px ${meta.glow}`
                : themeStyle.shadow,
            }}
            className={`absolute rounded-2xl flex flex-col items-center justify-between overflow-hidden transition-all duration-300 ${
              isMystery ? (rect.h < 160 ? "p-1.5" : "p-2") : "p-0"
            }`}
          >
            {isMystery ? (
              opened ? (
                /* 오픈 완료된 시그칸 */
                rect.h < 160 ? (
                  <div className="w-full h-full flex items-center gap-2.5 px-2">
                    <div className="relative w-14 h-14 shrink-0 rounded-xl overflow-hidden border-2 border-purple-500 shadow">
                      {opened.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={opened.imageUrl} alt={opened.name} className="w-full h-full object-cover" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={meta.iconUrl} alt="" className="w-full h-full object-contain p-1.5 bg-purple-900" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-center gap-1">
                      <div className={`text-sm font-extrabold truncate ${themeStyle.openedNameColor}`}>
                        {opened.name}
                      </div>
                      <div className={`w-full py-1 px-2 rounded-lg text-center text-xs font-black tracking-tight tabular-nums ${themeStyle.openedPriceBg}`}>
                        {opened.price.toLocaleString()}원
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-between py-0.5">
                    <div className="relative w-16 h-16 rounded-xl overflow-hidden border-2 border-purple-500 shadow">
                      {opened.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={opened.imageUrl} alt={opened.name} className="w-full h-full object-cover" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={meta.iconUrl} alt="" className="w-full h-full object-contain p-2 bg-purple-900" />
                      )}
                    </div>
                    <div className={`text-xs font-extrabold truncate max-w-full px-1 ${themeStyle.openedNameColor}`}>
                      {opened.name}
                    </div>
                    <div className={`w-full py-1 rounded-lg text-center text-xs font-black tracking-tight tabular-nums ${themeStyle.openedPriceBg}`}>
                      {opened.price.toLocaleString()}원
                    </div>
                  </div>
                )
              ) : (
                /* 미오픈 ??? 시그칸 */
                <div
                  className={`relative w-full h-full flex items-center justify-center rounded-xl overflow-hidden ${
                    rect.h < 160 ? "flex-row gap-2.5 px-2.5 py-1" : "flex-col gap-2.5 py-1.5 px-1"
                  }`}
                  style={{
                    background: themeStyle.mysteryCardBg,
                    boxShadow: themeStyle.mysteryCardShadow,
                  }}
                >
                  {/* 상단 유리광택 하이라이트 */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-1/3 opacity-70"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0) 100%)",
                    }}
                  />
                  <span className="absolute top-1.5 left-2 text-xs text-amber-400 drop-shadow-[0_0_4px_rgba(251,191,36,0.9)]">✦</span>
                  <span className="absolute top-3 right-2 text-[11px] text-purple-400 drop-shadow">✦</span>
                  <div
                    className={`relative z-10 rounded-xl flex items-center justify-center shrink-0 ${
                      rect.h < 160 ? "w-[74px] h-[68px]" : "w-[86%] py-2"
                    }`}
                    style={{
                      background: themeStyle.mysteryBadgeBg,
                      border: themeStyle.mysteryBadgeBorder,
                      boxShadow:
                        "0 6px 14px rgba(0,0,0,0.35), inset 0 2px 4px rgba(255,255,255,0.45)",
                    }}
                  >
                    <span
                      className={`${rect.h < 160 ? "text-2xl" : "text-3xl"} font-black tracking-wider`}
                      style={{
                        color: themeStyle.mysteryBadgeText,
                        textShadow: "0 2px 0 rgba(0,0,0,0.35), 0 4px 10px rgba(0,0,0,0.45)",
                      }}
                    >
                      ???
                    </span>
                  </div>
                  <div
                    className={`relative z-10 flex flex-col items-center justify-center gap-1.5 ${
                      rect.h < 160 ? "flex-1 min-w-0" : "w-full"
                    }`}
                  >
                    <div
                      className={`font-black tracking-tight leading-none ${
                        rect.h < 160 ? "text-[15px]" : "text-[18px]"
                      } ${themeStyle.mysteryTitleColor}`}
                    >
                      시그칸
                    </div>
                    <div
                      className={`relative z-10 rounded-lg text-white text-center font-black tracking-tight leading-none ${
                        rect.h < 160 ? "w-full py-1.5 text-[13px]" : "w-[94%] py-1.5 text-[15px]"
                      }`}
                      style={{
                        background: themeStyle.mysteryPriceBg,
                        boxShadow:
                          "inset 0 1px 0 rgba(255,255,255,0.28), 0 3px 8px rgba(0,0,0,0.4)",
                      }}
                    >
                      가격 ???원
                    </div>
                  </div>
                </div>
              )
            ) : (
              /* 특수 칸 (풀블리드 일러스트 + 하단 타이틀 오버레이) */
              <div className="relative w-full h-full flex flex-col items-center justify-between p-2 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={
                    tile.imageUrl && !tile.imageUrl.startsWith("/marble/tiles/")
                      ? tile.imageUrl
                      : DEFAULT_BOARD[tile.id]?.imageUrl || meta.iconUrl
                  }
                  alt={tile.title}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background: themeStyle.specialOverlay,
                  }}
                />
                <div className="relative z-10 w-full flex items-center justify-between px-0.5">
                  <span className="text-[10px] font-bold text-white/60 tabular-nums drop-shadow">
                    {String(tile.id).padStart(2, "0")}
                  </span>
                  {tile.multiplier ? (
                    <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-200 text-[10px] font-black border border-amber-300/50 backdrop-blur-sm">
                      ×{tile.multiplier}
                    </span>
                  ) : null}
                </div>
                <div className="relative z-10 mt-auto pb-0.5 w-full">
                  <div
                    className={`${
                      rect.h < 160 ? "text-[17px]" : "text-[21px]"
                    } font-black leading-tight break-keep px-1 ${meta.titleColor}`}
                    style={{ textShadow: "0 2px 3px rgba(0, 0, 0, 0.98), 0 1px 1px rgba(0,0,0,1)" }}
                  >
                    {tile.shortTitle || tile.title}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* 크루원 토큰 (원형 아바타 + ♡이름♡) */}
      {participatingCrew.map((member) => {
        const pos = crewPlacements.get(member.id) ?? { x: 40, y: 1780 };
        const isActive = activeCrew?.id === member.id;
        return (
          <motion.div
            key={member.id}
            animate={{ x: pos.x, y: pos.y, scale: isActive ? 1.1 : 1 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            style={{ left: 0, top: 0 }}
            className="absolute z-20 flex flex-col items-center pointer-events-none"
          >
            <div
              className="relative w-[72px] h-[72px] rounded-full border-[4px] overflow-hidden flex items-center justify-center bg-slate-900 shadow-2xl"
              style={{
                borderColor: isActive ? "#facc15" : member.color,
                boxShadow: isActive
                  ? "0 0 22px rgba(250, 204, 21, 0.95)"
                  : "0 4px 14px rgba(0,0,0,0.7)",
              }}
            >
              {member.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={member.avatarUrl}
                  alt={member.name}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <span className="text-base font-black" style={{ color: member.color }}>
                  {member.name.replace(/\s+/g, "").slice(0, 3)}
                </span>
              )}
              {(member.shields || 0) > 0 ? (
                <span className="absolute -top-0.5 -right-0.5 px-1.5 rounded-full text-[11px] font-black bg-emerald-400 text-emerald-950">
                  🛡{member.shields}
                </span>
              ) : null}
            </div>
            <div
              className="relative z-10 -mt-2 px-3.5 py-0.5 min-w-[78px] text-center rounded-full text-[20px] font-black whitespace-nowrap shadow-2xl border-2 leading-tight tracking-tight"
              style={{
                background: isActive ? "#facc15" : "#0b1020",
                color: isActive ? "#0f172a" : "#ffffff",
                borderColor: isActive ? "#ffffff" : member.color,
                textShadow: isActive ? "none" : "0 1px 2px rgba(0,0,0,0.95)",
              }}
            >
              {member.name}
            </div>
          </motion.div>
        );
      })}

      {/* 상단 HUD: 1줄 좌측 주사위 -> 아래쪽에 타이머 & 미션/룰 UI 배치 (중앙 카메라 영역 확보) */}
      <AnimatePresence>
        {showTopHud && (
          <motion.div
            key="top-hud"
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            className="absolute flex flex-col items-start gap-3 z-30 pointer-events-none"
            style={{
              top: `${safeTop + (isHorizontal ? 196 : 170)}px`,
              left: isHorizontal ? "258px" : "196px",
              right: isHorizontal ? "258px" : "196px",
            }}
          >
            {/* 1줄: 좌측 주사위 2개 + 합산/대기 + 정중앙 대형 타이머 */}
            <div className="flex flex-col items-center gap-2.5 shrink-0">
              <div className="flex items-center gap-3">
                <div className="scale-[0.88] origin-center">
                  <Dice3D
                    value={d1}
                    isGolden={gameState.diceMode === "GOLDEN"}
                    tiltX={-16}
                    tiltY={22}
                    isRolling={gameState.phase === "ROLLING"}
                    rollKey={gameState.phase === "ROLLING" ? `r1-${gameState.revision}` : undefined}
                    diceIndex={0}
                  />
                </div>
                <div className="scale-[0.88] origin-center">
                  <Dice3D
                    value={d2}
                    isGolden={gameState.diceMode === "GOLDEN"}
                    tiltX={-16}
                    tiltY={-22}
                    isRolling={gameState.phase === "ROLLING"}
                    rollKey={gameState.phase === "ROLLING" ? `r2-${gameState.revision}` : undefined}
                    diceIndex={1}
                  />
                </div>
              </div>
              {gameState.phase === "IDLE" || gameState.diceValue == null ? (
                <div className="px-5 py-1.5 rounded-xl border bg-purple-100/95 border-purple-300 text-slate-900 text-center shadow-lg">
                  <div className="text-sm font-black tracking-tight">주사위 대기</div>
                </div>
              ) : (
                <div
                  className={`px-5 py-1.5 rounded-xl border text-center shadow-lg ${
                    isDouble
                      ? "bg-amber-100/95 border-amber-400 text-amber-950"
                      : "bg-purple-100/95 border-purple-300 text-slate-900"
                  }`}
                >
                  {isDouble ? (
                    <div className="text-xs font-black text-rose-600 leading-none mb-0.5">
                      더블!
                    </div>
                  ) : null}
                  <div className="text-xl font-black tracking-tight tabular-nums">
                    {d1} + {d2} = {gameState.diceValue}
                  </div>
                </div>
              )}

              {(gameState.timerRunning ||
                gameState.phase === "ACTIVE_DOCKED" ||
                (gameState.phase === "CARD_POPUP" &&
                  (Boolean(gameState.openedSig) || activeTile?.type === "DOUBLE_OR_NOTHING"))) && (
                <div
                  className={`px-10 py-2.5 min-w-[148px] text-center rounded-2xl border-2 shadow-2xl ${
                    effectiveTimerSeconds <= 5 && gameState.timerRunning
                      ? "bg-rose-950/95 border-rose-400 text-rose-200 animate-pulse"
                      : effectiveTimerSeconds === 0
                      ? "bg-rose-950/95 border-rose-400/80 text-rose-100"
                      : "bg-[#0f121d]/95 border-white/40 text-white"
                  }`}
                >
                  <span className="text-6xl font-black tabular-nums tracking-tight leading-none">
                    {effectiveTimerSeconds}
                  </span>
                </div>
              )}
            </div>

            {/* 2줄: 미션 상태 안내 (룰 카드와 중복될 때는 숨김) */}
            {gameState.statusBanner &&
            !(ruleRevealVisible && activeTile?.type === "DOUBLE_OR_NOTHING") &&
            gameState.statusBanner !== `${d1} + ${d2} = ${gameState.diceValue}` &&
            gameState.statusBanner !== `더블! ${d1} + ${d2} = ${gameState.diceValue}` ? (
              <div className="px-4 py-2 rounded-xl bg-[#0f121d]/95 border border-white/25 text-base font-extrabold text-amber-200 shadow-lg leading-snug max-w-full">
                {gameState.statusBanner}
              </div>
            ) : null}

            {/* 3줄: 주사위 및 타이머 아래쪽에 3D 룰 카드 배치 (겹침 없는 자연스러운 수직 정렬) */}
            {ruleRevealVisible && gameState.phase === "CARD_POPUP" && activeTile && isRuleTile ? (
              <motion.div
                key={`rule-flip-${activeTile.id}-${gameState.revision}`}
                initial={{ opacity: 0, scale: 0.84, rotateY: 180 }}
                animate={{ opacity: 1, scale: 1, rotateY: 0 }}
                exit={{ opacity: 0, scale: 0.9, rotateY: -90 }}
                transition={{ type: "spring", stiffness: 165, damping: 18 }}
                style={{ perspective: "1200px", transformStyle: "preserve-3d" }}
                className="w-[420px] max-w-full"
              >
                <div
                  className="rounded-2xl p-5 bg-[#0f121d] border-2 shadow-2xl text-center"
                  style={{
                    borderColor:
                      activeTile.type === "HELL" || activeTile.type === "PRISON"
                        ? "rgba(248, 113, 113, 0.9)"
                        : activeTile.type === "WORLD_TOUR"
                        ? "rgba(56, 189, 248, 0.9)"
                        : "rgba(251, 191, 36, 0.9)",
                  }}
                >
                  <div className="mx-auto w-24 h-24 rounded-2xl overflow-hidden border-2 border-white/30 shadow-xl mb-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={
                        activeTile.imageUrl && !activeTile.imageUrl.startsWith("/marble/tiles/")
                          ? activeTile.imageUrl
                          : DEFAULT_BOARD[activeTile.id]?.imageUrl ||
                            TILE_VISUAL_META[activeTile.type]?.iconUrl
                      }
                      alt={activeTile.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="inline-block px-3 py-0.5 rounded-full text-xs font-black bg-white/15 text-amber-200 border border-white/25">
                    #{String(activeTile.id).padStart(2, "0")} 룰 발동
                  </div>
                  <h2 className="mt-2 text-3xl font-black text-white tracking-tight">
                    {activeTile.title}
                  </h2>
                  <p className="mt-2 text-lg font-extrabold text-amber-200 leading-snug">
                    {activeTile.type === "DOUBLE_OR_NOTHING" && gameState.statusBanner
                      ? gameState.statusBanner
                      : activeTile.description}
                  </p>
                  {activeTile.defenseSig ? (
                    <div className="mt-3 inline-block px-3.5 py-1 rounded-lg bg-rose-900 border border-rose-300/70 text-xs font-black text-rose-50">
                      탈출/방어 조건: {activeTile.defenseSig}
                    </div>
                  ) : null}
                </div>
              </motion.div>
            ) : null}

            {/* 4줄: 주사위 및 타이머 아래쪽에 오픈 시그 카드 배치 */}
            {gameState.openedSig ? (
              <motion.div
                key={`opened-${activeTile?.id ?? 0}-${gameState.openedSig.name}-${gameState.revision}`}
                initial={{ opacity: 0, rotateY: 180, scale: 0.86 }}
                animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                transition={{ type: "spring", stiffness: 170, damping: 18 }}
                style={{ perspective: "1000px", transformStyle: "preserve-3d" }}
                className="w-[240px] rounded-2xl bg-[#f8f6ff] border-2 border-purple-400 p-3 text-center shadow-2xl"
              >
                <div className="w-full h-28 rounded-xl overflow-hidden bg-slate-900 border border-purple-300">
                  {gameState.openedSig.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={gameState.openedSig.imageUrl}
                      alt={gameState.openedSig.name}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : null}
                </div>
                <div className="mt-2 text-sm font-extrabold text-slate-800 truncate">
                  {gameState.openedSig.name}
                </div>
                <div className="text-2xl font-black text-slate-950 tabular-nums leading-tight">
                  {gameState.openedSig.price.toLocaleString()}원
                </div>
                {gameState.openedSig.multiplier ? (
                  <div className="mt-0.5 text-sm font-black text-rose-600">
                    기여도 {gameState.openedSig.multiplier}배
                  </div>
                ) : activeTile?.type === "HELL" ? (
                  <div className="mt-0.5 text-sm font-black text-rose-600">지옥칸</div>
                ) : activeTile?.type === "DOUBLE_OR_NOTHING" ? (
                  <div className="mt-0.5 text-sm font-black text-emerald-700">돌발 미션</div>
                ) : null}
              </motion.div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 찬스카드 3D 회전 오픈 팝업 & RESULT 스탬프 */}
      <AnimatePresence>
        {gameState.phase === "CARD_POPUP" && activeTile?.type === "CHANCE" && gameState.goldenKeyCard && (
          <motion.div
            key="chance-flip"
            initial={{ opacity: 0, scale: 0.85, rotateY: 180 }}
            animate={{ opacity: 1, scale: 1, rotateY: 0 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 170, damping: 18 }}
            style={{ perspective: "1200px" }}
            className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none"
          >
            <div className="w-[540px] rounded-2xl p-6 bg-[#13111c]/95 border-2 border-amber-400/70 shadow-2xl text-center">
              <div className="inline-block px-3 py-1 rounded-full text-xs font-black bg-amber-400/20 text-amber-200 border border-amber-400/40">
                🔑 {gameState.goldenKeyCard.badge} 카드 오픈!
              </div>
              <h2 className="mt-3 text-3xl font-black text-white">
                {gameState.goldenKeyCard.title}
              </h2>
              <p className="mt-2 text-base font-medium text-white/85">
                {gameState.goldenKeyCard.description}
              </p>
            </div>
          </motion.div>
        )}

        {/* RESULT 스탬프 (성공 · 실패 · 방어 강화 연출) */}
        {gameState.phase === "RESULT" && gameState.resultType && (
          <motion.div
            key={`result-${gameState.resultType}-${gameState.revision}`}
            initial={{ opacity: 0, scale: 1.55, rotate: gameState.resultType === "FAIL" ? -4 : 2 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.88 }}
            transition={{ type: "spring", stiffness: 360, damping: 20 }}
            className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none"
          >
            {/* 확장 충격파 링 */}
            <motion.div
              initial={{ opacity: 0.85, scale: 0.6 }}
              animate={{ opacity: 0, scale: 1.9 }}
              transition={{ duration: 0.7, ease: "easeOut" }}
              className="absolute w-72 h-72 rounded-full border-4"
              style={{
                borderColor:
                  gameState.resultType === "CLEAR"
                    ? "rgba(52, 211, 153, 0.85)"
                    : gameState.resultType === "DEFENSE"
                    ? "rgba(251, 191, 36, 0.9)"
                    : "rgba(244, 63, 94, 0.85)",
              }}
            />
            <div
              className={`relative rounded-3xl px-12 py-7 border-2 backdrop-blur-md text-center shadow-2xl max-w-[560px] overflow-hidden ${
                RESULT_META[gameState.resultType].bg
              } ${RESULT_META[gameState.resultType].border}`}
              style={{
                boxShadow:
                  gameState.resultType === "CLEAR"
                    ? "0 0 60px rgba(16, 185, 129, 0.5), 0 20px 45px rgba(0,0,0,0.65)"
                    : gameState.resultType === "DEFENSE"
                    ? "0 0 60px rgba(245, 158, 11, 0.5), 0 20px 45px rgba(0,0,0,0.65)"
                    : "0 0 60px rgba(244, 63, 94, 0.5), 0 20px 45px rgba(0,0,0,0.65)",
              }}
            >
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-white/10 border border-white/20 text-white/95 mb-2">
                {gameState.resultType === "CLEAR"
                  ? activeTile?.type === "MULTIPLIER_3X"
                    ? "✨ 기여도 3배 대성공!"
                    : activeTile?.type === "MULTIPLIER_2X"
                    ? "✨ 기여도 2배 대성공!"
                    : activeTile?.type === "HELL"
                    ? "🔥 지옥칸 생환 성공!"
                    : activeTile?.type === "DOUBLE_OR_NOTHING"
                    ? "⚡ 돌발 미션 클리어!"
                    : "🎉 시그 판매 완료!"
                  : gameState.resultType === "DEFENSE"
                  ? "🛡️ 방어권 발동"
                  : activeTile?.type === "HELL"
                  ? "🔥 지옥칸 추락!"
                  : activeTile?.type === "DOUBLE_OR_NOTHING"
                  ? "⚡ 돌발 미션 실패"
                  : "💥 판매 실패"}
              </div>
              <div
                className={`text-5xl font-black tracking-wider drop-shadow-lg ${
                  RESULT_META[gameState.resultType].text
                }`}
              >
                {RESULT_META[gameState.resultType].title}
              </div>
              {gameState.resultType === "CLEAR" && gameState.openedSig ? (
                <div className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2 bg-black/35 border border-emerald-300/30">
                  <span className="text-sm font-extrabold text-white">{gameState.openedSig.name}</span>
                  <span className="text-sm font-black text-emerald-300 tabular-nums">
                    {gameState.openedSig.price.toLocaleString()}원
                  </span>
                </div>
              ) : null}
              {gameState.resultType === "DEFENSE" && gameState.defenseDonorName ? (
                <div className="mt-2.5 text-lg font-bold text-amber-200">
                  {gameState.defenseDonorName}님의 흑기사 방어 성공!
                </div>
              ) : null}
              {gameState.resultType === "FAIL" && gameState.failPenalty ? (
                <div className="mt-3 rounded-xl px-4 py-2.5 bg-black/45 border border-rose-300/25">
                  <div className="text-lg font-extrabold text-white">
                    {gameState.failPenalty.title}
                  </div>
                  <div className="text-xs text-white/80 mt-0.5">
                    {gameState.failPenalty.description}
                  </div>
                </div>
              ) : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 하단 중앙 게임 정보 & 진행 순서 HUD */}
      <div
        className="absolute left-1/2 -translate-x-1/2 z-20 pointer-events-none flex flex-col items-center text-center gap-1.5"
        style={{
          bottom: `${safeBottom + (isHorizontal ? 194 : 166)}px`,
        }}
      >
        <div className="px-2 space-y-0.5">
          <div
            className="text-2xl font-black text-white tracking-tight"
            style={{ textShadow: "0 2px 3px rgba(0,0,0,0.95)" }}
          >
            {gameState.gameTitle || "🎲 부루마불 ✈️"}
          </div>
          {gameState.raceRuleText ? (
            <div
              className="text-lg font-black text-lime-300 leading-snug"
              style={{ textShadow: "0 2px 3px rgba(0,0,0,0.95)" }}
            >
              {gameState.raceRuleText}
            </div>
          ) : null}
          {gameState.subRuleText ? (
            <div
              className="text-base font-extrabold text-amber-200 leading-snug"
              style={{ textShadow: "0 2px 3px rgba(0,0,0,0.95)" }}
            >
              {gameState.subRuleText}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl bg-[#0f121d]/95 border border-white/25 px-4 py-2.5 shadow-xl max-w-[420px]">
          <div className="text-xs font-extrabold text-white/80 text-center mb-1.5">
            진행 순서 · 목표 {gameState.targetLaps ?? 2}바퀴
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-sm font-extrabold">
            {participatingCrew.map((m, idx) => {
              const isTurn = activeCrew?.id === m.id;
              return (
                <span key={m.id} className="flex items-center gap-1">
                  <span
                    className={`px-1.5 py-0.5 rounded ${
                      isTurn
                        ? "bg-amber-400 text-slate-950 font-black"
                        : "text-white/90"
                    }`}
                  >
                    {m.name}
                    {(m.laps || 0) > 0 ? `(${m.laps}/${gameState.targetLaps ?? 2})` : ""}
                  </span>
                  {idx < participatingCrew.length - 1 ? (
                    <span className="text-white/40">→</span>
                  ) : null}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단 공지 바 (입력 시에만 표시, 하단 타일 아래 여백에 배치) */}
      {gameState.noticeText ? (
        <div
          className="absolute left-3 right-3 z-30 rounded-lg bg-slate-950/92 border border-emerald-400/40 px-3 py-1.5 flex items-center gap-2 shadow-lg"
          style={{ bottom: `${Math.max(4, safeBottom - 40)}px` }}
        >
          <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-xs font-black shrink-0">
            NOTICE
          </span>
          <span className="text-sm font-bold text-white truncate">
            {gameState.noticeText}
          </span>
        </div>
      ) : null}
      </motion.div>
    </div>
  );
}
