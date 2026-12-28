"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Dice3D } from "@/components/marble/Dice3D";
import { DEFAULT_BOARD, INITIAL_GAME_STATE } from "@/data/defaultBoard";
import { useGameAudio } from "@/hooks/useGameAudio";
import { DEFAULT_SIG_RULES } from "@/lib/marble-engine";
import {
  BOARD_SIZE,
  createBroadcastSyncAdapter,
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
  const cols = 2;
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const rows = Math.ceil(slotCount / cols);
  const spacingX = rect.w >= 200 ? 96 : 74;
  const spacingY = rect.h >= 200 ? 88 : 68;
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

  useEffect(() => {
    const updateScale = () => {
      const s = Math.min(window.innerWidth / 1080, window.innerHeight / 1920);
      if (!Number.isFinite(s) || s <= 0 || Math.abs(s - 1) < 0.002) {
        setViewportScale(1);
      } else {
        setViewportScale(s);
      }
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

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

  const safeTop = Math.max(0, Number(gameState.safeMargin?.top || 0));
  const rawSafeBottom = Math.max(0, Number(gameState.safeMargin?.bottom || 0));
  const safeBottom = gameState.noticeText ? Math.max(rawSafeBottom, 46) : rawSafeBottom;
  const tileRects = useMemo(
    () => getVerticalBoardTileRects(safeTop, safeBottom),
    [safeTop, safeBottom]
  );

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

  const showTopHud = true;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center overflow-hidden"
      style={{ background: "transparent" }}
    >
      <div
        className="relative w-[1080px] h-[1920px] shrink-0 overflow-hidden select-none font-sans"
        style={{
          background: "transparent",
          transform: viewportScale === 1 ? undefined : `scale(${viewportScale})`,
          transformOrigin: "center center",
          WebkitFontSmoothing: "antialiased",
        }}
      >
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
              border: isToonTheme
                ? isCurrentTile
                  ? "3px solid #facc15"
                  : "2.5px solid #0f172a"
                : meta.border,
              boxShadow: isCurrentTile
                ? `0 0 28px ${meta.glow}, inset 0 0 18px rgba(255, 255, 255, 0.2)`
                : isHighlighted
                ? `0 0 16px ${meta.glow}`
                : isToonTheme
                ? "3px 3px 0px #0f172a"
                : "0 4px 14px rgba(0, 0, 0, 0.45)",
            }}
            className={`absolute rounded-2xl flex flex-col items-center justify-between overflow-hidden transition-all duration-300 ${
              isMystery ? "p-2" : "p-0"
            }`}
          >
            {isMystery ? (
              opened ? (
                /* 오픈 완료된 시그칸 */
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
                  <div className="text-xs font-extrabold text-purple-950 truncate max-w-full px-1">
                    {opened.name}
                  </div>
                  <div className="w-full py-1 rounded-lg bg-purple-950 text-white text-center text-xs font-black tracking-tight tabular-nums">
                    {opened.price.toLocaleString()}원
                  </div>
                </div>
              ) : (
                /* 미오픈 ??? 시그칸 (3D 글로시 라벤더·퍼플 카드) */
                <div
                  className="relative w-full h-full flex flex-col items-center justify-center gap-2.5 py-1.5 px-1 rounded-xl overflow-hidden"
                  style={{
                    background:
                      "radial-gradient(circle at 50% 25%, #ffffff 0%, #f3e8ff 52%, #ddd6fe 100%)",
                    boxShadow: "inset 0 2px 6px rgba(255,255,255,0.9), inset 0 -4px 10px rgba(124,58,237,0.18)",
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
                  <span className="absolute top-2 left-2 text-xs text-amber-400 drop-shadow-[0_0_4px_rgba(251,191,36,0.9)]">✦</span>
                  <span className="absolute top-4 right-2 text-[11px] text-purple-400 drop-shadow">✦</span>
                  <span className="absolute bottom-11 left-2.5 text-[10px] text-amber-400/90">✦</span>
                  <div
                    className="relative z-10 w-[86%] py-2 rounded-xl border border-purple-200/90 flex items-center justify-center"
                    style={{
                      background:
                        "linear-gradient(180deg, #c084fc 0%, #9333ea 52%, #6b21a8 100%)",
                      boxShadow:
                        "0 6px 14px rgba(107,33,168,0.4), inset 0 2px 4px rgba(255,255,255,0.5)",
                    }}
                  >
                    <span
                      className="text-3xl font-black tracking-wider text-amber-300"
                      style={{
                        textShadow: "0 2px 0 #581c87, 0 4px 10px rgba(0,0,0,0.45)",
                      }}
                    >
                      ???
                    </span>
                  </div>
                  <div className="relative z-10 text-[18px] font-black text-purple-950 tracking-tight leading-none">
                    시그칸
                  </div>
                  <div
                    className="relative z-10 w-[94%] py-1.5 rounded-lg text-white text-center text-[15px] font-black tracking-tight leading-none"
                    style={{
                      background:
                        "linear-gradient(90deg, #3b0764 0%, #6b21a8 50%, #3b0764 100%)",
                      boxShadow:
                        "inset 0 1px 0 rgba(255,255,255,0.28), 0 3px 8px rgba(59,7,100,0.45)",
                    }}
                  >
                    가격 ???원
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
                    background:
                      "linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.28) 50%, rgba(0,0,0,0.94) 100%)",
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
                    className={`text-[21px] font-black leading-tight break-keep px-1 ${meta.titleColor}`}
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
            style={{ top: `${safeTop + 170}px`, left: "196px", right: "196px" }}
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

        {/* RESULT 스탬프 */}
        {gameState.phase === "RESULT" && gameState.resultType && (
          <motion.div
            key={`result-${gameState.resultType}`}
            initial={{ opacity: 0, scale: 1.3 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 300, damping: 20 }}
            className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none"
          >
            <div
              className={`rounded-2xl px-10 py-6 border-2 backdrop-blur-md text-center shadow-2xl max-w-[520px] ${
                RESULT_META[gameState.resultType].bg
              } ${RESULT_META[gameState.resultType].border}`}
            >
              <div
                className={`text-4xl font-black tracking-wider ${
                  RESULT_META[gameState.resultType].text
                }`}
              >
                {RESULT_META[gameState.resultType].title}
              </div>
              {gameState.resultType === "DEFENSE" && gameState.defenseDonorName ? (
                <div className="mt-2 text-lg font-bold text-amber-200">
                  {gameState.defenseDonorName}님의 흑기사 방어 성공!
                </div>
              ) : null}
              {gameState.resultType === "FAIL" && gameState.failPenalty ? (
                <div className="mt-3 rounded-xl px-4 py-2.5 bg-black/45 border border-white/15">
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
          bottom: `${safeBottom + 166}px`,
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
          <div className="text-xs font-extrabold text-white/80 text-center mb-1.5">진행 순서</div>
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
                    {(m.laps || 0) > 0 ? `(${m.laps})` : ""}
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
      </div>
    </div>
  );
}
