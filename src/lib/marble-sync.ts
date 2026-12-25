import { DEFAULT_BOARD, INITIAL_GAME_STATE, STUDIO_FAIL_PENALTIES } from "@/data/defaultBoard";
import type { FailPenaltyInfo, GameState, GameSyncAdapter, ResultType } from "@/types/game";

export const MARBLE_STORAGE_KEY = "marble_game_state_v1";
export const MARBLE_CHANNEL_NAME = "marble_game_sync_v1";
export const BOARD_SIZE = 20;

export interface TileRect {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  edge: "TOP" | "RIGHT" | "BOTTOM" | "LEFT";
  isCorner: boolean;
}

const TOP_MID_W = 1620 / 5; // 324px
const SIDE_H = 880 / 3; // ~293.333px

/**
 * 1080x1920 9:16 세로 액자형 20칸 보드 좌표 (시계 방향 0..19)
 * - 상단 4칸(0..3, 높이 120px, 너비 270px)
 * - 우측 6칸(4..9, 너비 120px)
 * - 하단 4칸(10..13, 우->좌, 높이 120px, 너비 270px)
 * - 좌측 6칸(14..19, 하->상, 너비 120px)
 * - 중앙 840px 너비 완전 투명
 */
export function getVerticalBoardTileRects(safeTop = 0, safeBottom = 0): TileRect[] {
  const top = Math.max(0, Math.min(400, Math.floor(safeTop)));
  const bottom = Math.max(0, Math.min(600, Math.floor(safeBottom)));
  const usableH = Math.max(960, 1920 - top - bottom);
  const topBarH = 120;
  const bottomBarH = 120;
  const sideBarW = 120;
  const topTileW = 1080 / 4; // 270px
  const sideTileH = (usableH - topBarH - bottomBarH) / 6; // 280px when safeTop=0, safeBottom=0
  const bottomY = top + usableH - bottomBarH;

  return [
    // Top row (left -> right: 0..3)
    { id: 0, x: topTileW * 0, y: top, w: topTileW, h: topBarH, edge: "TOP", isCorner: true },
    { id: 1, x: topTileW * 1, y: top, w: topTileW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 2, x: topTileW * 2, y: top, w: topTileW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 3, x: topTileW * 3, y: top, w: topTileW, h: topBarH, edge: "TOP", isCorner: true },

    // Right col (top -> bottom: 4..9)
    { id: 4, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 0, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 5, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 1, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 6, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 2, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 7, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 3, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 8, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 4, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 9, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 5, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },

    // Bottom row (right -> left: 10..13)
    { id: 10, x: topTileW * 3, y: bottomY, w: topTileW, h: bottomBarH, edge: "BOTTOM", isCorner: true },
    { id: 11, x: topTileW * 2, y: bottomY, w: topTileW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
    { id: 12, x: topTileW * 1, y: bottomY, w: topTileW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
    { id: 13, x: topTileW * 0, y: bottomY, w: topTileW, h: bottomBarH, edge: "BOTTOM", isCorner: true },

    // Left col (bottom -> top: 14..19)
    { id: 14, x: 0, y: top + topBarH + sideTileH * 5, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 15, x: 0, y: top + topBarH + sideTileH * 4, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 16, x: 0, y: top + topBarH + sideTileH * 3, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 17, x: 0, y: top + topBarH + sideTileH * 2, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 18, x: 0, y: top + topBarH + sideTileH * 1, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 19, x: 0, y: top + topBarH + sideTileH * 0, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
  ];
}

/**
 * 1920x1080 16:9 액자형 20칸 보드 좌표 (시계 방향 0..19)
 * - 상단 7칸(0..6, 높이 100px), 하단 7칸(10..16, 높이 100px)
 * - 우측 3칸(7..9, 너비 150px), 좌측 3칸(17..19, 너비 150px)
 * - 중앙 1620x880px 완전 투명
 */
export const BOARD_TILE_RECTS: TileRect[] = [
  // Top edge (left -> right: 0..6)
  { id: 0, x: 0, y: 0, w: 150, h: 100, edge: "TOP", isCorner: true },
  { id: 1, x: 150 + TOP_MID_W * 0, y: 0, w: TOP_MID_W, h: 100, edge: "TOP", isCorner: false },
  { id: 2, x: 150 + TOP_MID_W * 1, y: 0, w: TOP_MID_W, h: 100, edge: "TOP", isCorner: false },
  { id: 3, x: 150 + TOP_MID_W * 2, y: 0, w: TOP_MID_W, h: 100, edge: "TOP", isCorner: false },
  { id: 4, x: 150 + TOP_MID_W * 3, y: 0, w: TOP_MID_W, h: 100, edge: "TOP", isCorner: false },
  { id: 5, x: 150 + TOP_MID_W * 4, y: 0, w: TOP_MID_W, h: 100, edge: "TOP", isCorner: false },
  { id: 6, x: 1770, y: 0, w: 150, h: 100, edge: "TOP", isCorner: true },

  // Right edge (top -> bottom: 7..9)
  { id: 7, x: 1770, y: 100 + SIDE_H * 0, w: 150, h: SIDE_H, edge: "RIGHT", isCorner: false },
  { id: 8, x: 1770, y: 100 + SIDE_H * 1, w: 150, h: SIDE_H, edge: "RIGHT", isCorner: false },
  { id: 9, x: 1770, y: 100 + SIDE_H * 2, w: 150, h: SIDE_H, edge: "RIGHT", isCorner: false },

  // Bottom edge (right -> left: 10..16)
  { id: 10, x: 1770, y: 980, w: 150, h: 100, edge: "BOTTOM", isCorner: true },
  { id: 11, x: 150 + TOP_MID_W * 4, y: 980, w: TOP_MID_W, h: 100, edge: "BOTTOM", isCorner: false },
  { id: 12, x: 150 + TOP_MID_W * 3, y: 980, w: TOP_MID_W, h: 100, edge: "BOTTOM", isCorner: false },
  { id: 13, x: 150 + TOP_MID_W * 2, y: 980, w: TOP_MID_W, h: 100, edge: "BOTTOM", isCorner: false },
  { id: 14, x: 150 + TOP_MID_W * 1, y: 980, w: TOP_MID_W, h: 100, edge: "BOTTOM", isCorner: false },
  { id: 15, x: 150 + TOP_MID_W * 0, y: 980, w: TOP_MID_W, h: 100, edge: "BOTTOM", isCorner: false },
  { id: 16, x: 0, y: 980, w: 150, h: 100, edge: "BOTTOM", isCorner: true },

  // Left edge (bottom -> top: 17..19)
  { id: 17, x: 0, y: 100 + SIDE_H * 2, w: 150, h: SIDE_H, edge: "LEFT", isCorner: false },
  { id: 18, x: 0, y: 100 + SIDE_H * 1, w: 150, h: SIDE_H, edge: "LEFT", isCorner: false },
  { id: 19, x: 0, y: 100 + SIDE_H * 0, w: 150, h: SIDE_H, edge: "LEFT", isCorner: false },
];

export function normalizeTileIndex(index: number): number {
  const n = Math.floor(index) % BOARD_SIZE;
  return n < 0 ? n + BOARD_SIZE : n;
}

export function computeMovePath(fromIndex: number, steps: number): number[] {
  const count = Math.max(0, Math.floor(steps));
  const path: number[] = [];
  for (let i = 1; i <= count; i++) {
    path.push(normalizeTileIndex(fromIndex + i));
  }
  return path;
}

export function stampState(prev: GameState, patch: Partial<GameState>): GameState {
  return {
    ...prev,
    ...patch,
    revision: (prev.revision || 0) + 1,
    updatedAt: Date.now(),
  };
}

export function resolveEffectiveTimerSeconds(state: GameState, now = Date.now()): number {
  if (!state.timerRunning || !state.timerLastTickAt) {
    return Math.max(0, state.timerSeconds);
  }
  const elapsedSec = Math.floor(Math.max(0, now - state.timerLastTickAt) / 1000);
  return Math.max(0, state.timerSeconds - elapsedSec);
}

export function applyPhaseResult(state: GameState, resultType: ResultType): GameState {
  if (resultType !== "FAIL") {
    return stampState(state, {
      phase: "RESULT",
      resultType,
      failPenalty: null,
      timerRunning: false,
      timerLastTickAt: null,
    });
  }

  const active = state.crew[state.currentTurnIndex] ?? state.crew[0];
  let nextCrew = state.crew;
  let failPenalty: FailPenaltyInfo;

  if (active && (active.shields || 0) > 0) {
    nextCrew = state.crew.map((c) =>
      c.id === active.id ? { ...c, shields: Math.max(0, (c.shields || 0) - 1) } : c
    );
    failPenalty = {
      title: "🛡️ 천사 방어권 자동 발동!",
      description: `${active.name}님이 보유한 방어권 1회를 사용해 벌칙을 면제받았습니다.`,
      autoShieldUsed: true,
    };
  } else {
    const picked =
      STUDIO_FAIL_PENALTIES[Math.floor(Math.random() * STUDIO_FAIL_PENALTIES.length)] ||
      STUDIO_FAIL_PENALTIES[0];
    failPenalty = {
      title: picked.title,
      description: picked.description,
      autoShieldUsed: false,
    };
  }

  return stampState(state, {
    crew: nextCrew,
    phase: "RESULT",
    resultType,
    failPenalty,
    timerRunning: false,
    timerLastTickAt: null,
  });
}

export function getNextActiveTurnIndex(
  crew: GameState["crew"],
  currentIndex: number
): number {
  const count = crew.length;
  if (count === 0) return 0;
  for (let offset = 1; offset <= count; offset++) {
    const idx = (currentIndex + offset) % count;
    if (!crew[idx]?.excluded) return idx;
  }
  return (currentIndex + 1) % count;
}

export function applyGoldenKeyCardEffect(
  state: GameState,
  options?: { targetCrewId?: string }
): GameState {
  const card = state.goldenKeyCard;
  const active = state.crew[state.currentTurnIndex] ?? state.crew[0];
  if (!card?.effect || !active) return state;

  const { kind, value = 1 } = card.effect;
  let nextCrew = [...state.crew];
  let nextActiveTile = state.activeTileIndex;

  switch (kind) {
    case "ADD_SHIELD":
      nextCrew = nextCrew.map((c) =>
        c.id === active.id ? { ...c, shields: (c.shields || 0) + value } : c
      );
      break;
    case "ADD_GOLDEN_DICE":
      nextCrew = nextCrew.map((c) =>
        c.id === active.id
          ? { ...c, goldenDiceCount: (c.goldenDiceCount || 0) + value }
          : c
      );
      break;
    case "ADD_ESCAPE":
      nextCrew = nextCrew.map((c) =>
        c.id === active.id
          ? { ...c, escapeTickets: (c.escapeTickets || 0) + value }
          : c
      );
      break;
    case "MOVE_DELTA": {
      const dest = normalizeTileIndex(active.position + value);
      nextCrew = nextCrew.map((c) =>
        c.id === active.id ? { ...c, position: dest } : c
      );
      nextActiveTile = dest;
      break;
    }
    case "GOTO_TILE": {
      const dest = normalizeTileIndex(value);
      nextCrew = nextCrew.map((c) =>
        c.id === active.id ? { ...c, position: dest } : c
      );
      nextActiveTile = dest;
      break;
    }
    case "ALL_FORWARD":
      nextCrew = nextCrew.map((c) =>
        c.excluded ? c : { ...c, position: normalizeTileIndex(c.position + value) }
      );
      break;
    case "SWAP_CREW": {
      const targetId = options?.targetCrewId;
      const target = nextCrew.find((c) => c.id === targetId && c.id !== active.id);
      if (!target) return state;
      const activePos = active.position;
      const targetPos = target.position;
      nextCrew = nextCrew.map((c) => {
        if (c.id === active.id) return { ...c, position: targetPos };
        if (c.id === target.id) return { ...c, position: activePos };
        return c;
      });
      nextActiveTile = targetPos;
      break;
    }
    case "JACKPOT": {
      const dest = normalizeTileIndex(active.position + 1);
      nextCrew = nextCrew.map((c) =>
        c.id === active.id
          ? { ...c, shields: (c.shields || 0) + 1, position: dest }
          : c
      );
      nextActiveTile = dest;
      break;
    }
  }

  return stampState(state, {
    crew: nextCrew,
    activeTileIndex: nextActiveTile,
  });
}

export function resetPhaseToIdle(state: GameState, advanceTurn = false): GameState {
  const nextTurn = advanceTurn
    ? getNextActiveTurnIndex(state.crew, state.currentTurnIndex)
    : state.currentTurnIndex;
  return stampState(state, {
    phase: "IDLE",
    diceValue: null,
    movingPath: [],
    activeTileIndex: null,
    goldenKeyCard: null,
    resultType: null,
    failPenalty: null,
    timerRunning: false,
    timerLastTickAt: null,
    currentTurnIndex: nextTurn,
  });
}

/**
 * BroadcastChannel + localStorage 기반 로컬 실시간 동기화 어댑터.
 * 추후 Socket.io 어댑터로 교체 시 GameSyncAdapter 인터페이스만 구현하면 됨.
 */
export function createBroadcastSyncAdapter(): GameSyncAdapter {
  const loadInitial = (): GameState | null => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(MARBLE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as GameState;
      if (!parsed || !Array.isArray(parsed.board) || parsed.board.length !== BOARD_SIZE) {
        return null;
      }
      return {
        ...parsed,
        board: parsed.board.map((t, idx) => ({
          ...t,
          imageUrl: t.imageUrl ?? DEFAULT_BOARD[idx]?.imageUrl,
        })),
      };
    } catch {
      return null;
    }
  };

  const publish = (state: GameState) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(MARBLE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
    try {
      if (typeof BroadcastChannel !== "undefined") {
        const ch = new BroadcastChannel(MARBLE_CHANNEL_NAME);
        ch.postMessage(state);
        ch.close();
      }
    } catch {
      // ignore BroadcastChannel errors
    }
  };

  const subscribe = (onState: (state: GameState) => void) => {
    if (typeof window === "undefined") return () => {};
    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        ch = new BroadcastChannel(MARBLE_CHANNEL_NAME);
        ch.onmessage = (ev) => {
          if (ev?.data && Array.isArray(ev.data.board)) {
            onState(ev.data as GameState);
          }
        };
      }
    } catch {
      ch = null;
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== MARBLE_STORAGE_KEY || !ev.newValue) return;
      try {
        const parsed = JSON.parse(ev.newValue) as GameState;
        if (parsed && Array.isArray(parsed.board)) {
          onState(parsed);
        }
      } catch {
        // ignore parse errors
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener("storage", onStorage);
      try {
        ch?.close();
      } catch {
        // ignore
      }
    };
  };

  return { subscribe, publish, loadInitial };
}

export function getInitialOrStoredState(): GameState {
  const adapter = createBroadcastSyncAdapter();
  return adapter.loadInitial() ?? INITIAL_GAME_STATE;
}
