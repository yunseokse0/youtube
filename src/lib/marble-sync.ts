import { DEFAULT_BOARD, INITIAL_GAME_STATE, STUDIO_FAIL_PENALTIES, SUDDEN_MISSIONS } from "@/data/defaultBoard";
import { MOCK_SIGS } from "@/lib/sigClient";
import type {
  BoardTile,
  FailPenaltyInfo,
  GameState,
  GameSyncAdapter,
  OpenedSigInfo,
  ResultType,
} from "@/types/game";
import type { SigItem } from "@/types/sig";

export const MARBLE_STORAGE_KEY = "marble_game_state_v2";
export const MARBLE_CHANNEL_NAME = "marble_game_sync_v2";
export const BOARD_SIZE = 22;

export interface TileRect {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  edge: "TOP" | "RIGHT" | "BOTTOM" | "LEFT";
  isCorner: boolean;
}

/**
 * 1080x1920 9:16 세로 액자형 22칸 보드 좌표 (좌하단 #00 출발 → 시계 방향)
 * - 하단 5칸: #00(좌하) · #21 · #20 · #19 · #18(우하)
 * - 좌측 6칸: #01 ~ #06 (아래 → 위)
 * - 상단 5칸: #07(좌상 감옥) · #08 · #09 · #10 · #11(우상 행운의 찬스카드)
 * - 우측 6칸: #12 ~ #17 (위 → 아래)
 */
export function getVerticalBoardTileRects(safeTop = 0, safeBottom = 0): TileRect[] {
  const top = Math.max(0, Math.min(400, Math.floor(safeTop)));
  const bottom = Math.max(0, Math.min(600, Math.floor(safeBottom)));
  const usableH = Math.max(1080, 1920 - top - bottom);
  const topBarH = 152;
  const bottomBarH = 152;
  const sideBarW = 176;
  const cornerW = 216;
  const midTopW = (1080 - cornerW * 2) / 3; // 216px
  const sideTileH = (usableH - topBarH - bottomBarH) / 6; // ~269.33px when safeTop=0, safeBottom=0
  const bottomY = top + usableH - bottomBarH;

  return [
    // Bottom-left corner (#00 출발)
    { id: 0, x: 0, y: bottomY, w: cornerW, h: bottomBarH, edge: "BOTTOM", isCorner: true },

    // Left col bottom -> top (#01 .. #06)
    { id: 1, x: 0, y: top + topBarH + sideTileH * 5, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 2, x: 0, y: top + topBarH + sideTileH * 4, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 3, x: 0, y: top + topBarH + sideTileH * 3, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 4, x: 0, y: top + topBarH + sideTileH * 2, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 5, x: 0, y: top + topBarH + sideTileH * 1, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 6, x: 0, y: top + topBarH + sideTileH * 0, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },

    // Top-left corner (#07 감옥) -> Top row left -> right (#08 .. #11)
    { id: 7, x: 0, y: top, w: cornerW, h: topBarH, edge: "TOP", isCorner: true },
    { id: 8, x: cornerW + midTopW * 0, y: top, w: midTopW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 9, x: cornerW + midTopW * 1, y: top, w: midTopW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 10, x: cornerW + midTopW * 2, y: top, w: midTopW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 11, x: 1080 - cornerW, y: top, w: cornerW, h: topBarH, edge: "TOP", isCorner: true },

    // Right col top -> bottom (#12 .. #17)
    { id: 12, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 0, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 13, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 1, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 14, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 2, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 15, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 3, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 16, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 4, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 17, x: 1080 - sideBarW, y: top + topBarH + sideTileH * 5, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },

    // Bottom-right corner (#18 월드투어) -> Bottom row right -> left (#19 .. #21)
    { id: 18, x: 1080 - cornerW, y: bottomY, w: cornerW, h: bottomBarH, edge: "BOTTOM", isCorner: true },
    { id: 19, x: cornerW + midTopW * 2, y: bottomY, w: midTopW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
    { id: 20, x: cornerW + midTopW * 1, y: bottomY, w: midTopW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
    { id: 21, x: cornerW + midTopW * 0, y: bottomY, w: midTopW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
  ];
}

/**
 * 1920x1080 16:9 가로 액자형 22칸 보드 좌표 (좌하단 #00 출발 → 시계 방향)
 */
export function getHorizontalBoardTileRects(safeTop = 0, safeBottom = 0): TileRect[] {
  const top = Math.max(0, Math.min(240, Math.floor(safeTop)));
  const bottom = Math.max(0, Math.min(240, Math.floor(safeBottom)));
  const usableH = Math.max(600, 1080 - top - bottom);
  const topBarH = 144;
  const bottomBarH = 144;
  const sideBarW = 230;
  const cornerW = 230;
  const midTopW = (1920 - cornerW * 2) / 3; // ~486.67px
  const sideTileH = (usableH - topBarH - bottomBarH) / 6; // 132px when safeTop=0, safeBottom=0
  const bottomY = top + usableH - bottomBarH;

  return [
    { id: 0, x: 0, y: bottomY, w: cornerW, h: bottomBarH, edge: "BOTTOM", isCorner: true },

    { id: 1, x: 0, y: top + topBarH + sideTileH * 5, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 2, x: 0, y: top + topBarH + sideTileH * 4, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 3, x: 0, y: top + topBarH + sideTileH * 3, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 4, x: 0, y: top + topBarH + sideTileH * 2, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 5, x: 0, y: top + topBarH + sideTileH * 1, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },
    { id: 6, x: 0, y: top + topBarH + sideTileH * 0, w: sideBarW, h: sideTileH, edge: "LEFT", isCorner: false },

    { id: 7, x: 0, y: top, w: cornerW, h: topBarH, edge: "TOP", isCorner: true },
    { id: 8, x: cornerW + midTopW * 0, y: top, w: midTopW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 9, x: cornerW + midTopW * 1, y: top, w: midTopW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 10, x: cornerW + midTopW * 2, y: top, w: midTopW, h: topBarH, edge: "TOP", isCorner: false },
    { id: 11, x: 1920 - cornerW, y: top, w: cornerW, h: topBarH, edge: "TOP", isCorner: true },

    { id: 12, x: 1920 - sideBarW, y: top + topBarH + sideTileH * 0, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 13, x: 1920 - sideBarW, y: top + topBarH + sideTileH * 1, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 14, x: 1920 - sideBarW, y: top + topBarH + sideTileH * 2, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 15, x: 1920 - sideBarW, y: top + topBarH + sideTileH * 3, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 16, x: 1920 - sideBarW, y: top + topBarH + sideTileH * 4, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },
    { id: 17, x: 1920 - sideBarW, y: top + topBarH + sideTileH * 5, w: sideBarW, h: sideTileH, edge: "RIGHT", isCorner: false },

    { id: 18, x: 1920 - cornerW, y: bottomY, w: cornerW, h: bottomBarH, edge: "BOTTOM", isCorner: true },
    { id: 19, x: cornerW + midTopW * 2, y: bottomY, w: midTopW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
    { id: 20, x: cornerW + midTopW * 1, y: bottomY, w: midTopW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
    { id: 21, x: cornerW + midTopW * 0, y: bottomY, w: midTopW, h: bottomBarH, edge: "BOTTOM", isCorner: false },
  ];
}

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

export function rollTwoDice(mode: "NORMAL" | "GOLDEN" = "NORMAL"): [number, number] {
  if (mode === "GOLDEN") {
    return [
      Math.floor(Math.random() * 3) + 4,
      Math.floor(Math.random() * 3) + 4,
    ];
  }
  return [
    Math.floor(Math.random() * 6) + 1,
    Math.floor(Math.random() * 6) + 1,
  ];
}

export function pickSigForTile(
  tile: BoardTile | undefined,
  sigPool: SigItem[] = MOCK_SIGS
): OpenedSigInfo | null {
  if (!tile) return null;
  if (
    tile.type === "START" ||
    tile.type === "PRISON" ||
    tile.type === "CHANCE" ||
    tile.type === "WORLD_TOUR" ||
    tile.type === "DOUBLE_OR_NOTHING"
  ) {
    return null;
  }
  const rawPool = sigPool.length > 0 ? sigPool : MOCK_SIGS;
  const pricedPool = rawPool.filter((s) => s.price > 0);
  const pool = pricedPool.length > 0 ? pricedPool : rawPool;
  const linked = tile.linkedSigId ? rawPool.find((s) => s.id === tile.linkedSigId) : undefined;
  const chosen = linked || pool[Math.floor(Math.random() * pool.length)];
  if (!chosen) return null;
  return {
    sigCode: chosen.sigCode,
    name: chosen.name,
    price: chosen.price,
    imageUrl: chosen.imageUrl || tile.imageUrl,
    multiplier: tile.multiplier,
  };
}

export function pickSuddenMission(): { title: string; description: string } {
  return (
    SUDDEN_MISSIONS[Math.floor(Math.random() * SUDDEN_MISSIONS.length)] ||
    SUDDEN_MISSIONS[0]
  );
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
  const active = state.crew[state.currentTurnIndex] ?? state.crew[0];
  const tileIdx = state.activeTileIndex ?? active?.position ?? 0;
  const tile = state.board[tileIdx];

  if (resultType === "CLEAR") {
    const mult = tile?.multiplier;
    const nextBoard =
      state.openedSig && tile
        ? state.board.map((t) =>
            t.id === tile.id
              ? {
                  ...t,
                  openedSig: {
                    ...state.openedSig!,
                    ownerName: active?.name || state.openedSig?.ownerName,
                  },
                }
              : t
          )
        : state.board;
    const banner = mult
      ? `해당 시그 기여도 ${mult}배 획득!`
      : "판매 성공";
    return stampState(state, {
      board: nextBoard,
      phase: "RESULT",
      resultType,
      statusBanner: banner,
      failPenalty: null,
      timerRunning: false,
      timerLastTickAt: null,
    });
  }

  if (resultType === "DEFENSE") {
    return stampState(state, {
      phase: "RESULT",
      resultType,
      openedSig: null,
      statusBanner: "시그 방어 완료!",
      failPenalty: null,
      timerRunning: false,
      timerLastTickAt: null,
    });
  }

  // FAIL: Check shield first; otherwise return to previousPosition (or #00 START for 지옥칸)
  let nextCrew = state.crew;
  let failPenalty: FailPenaltyInfo;
  let banner = "판매 실패 · 주사위 돌리기 전 위치로";

  if (active && (active.shields || 0) > 0) {
    nextCrew = state.crew.map((c) =>
      c.id === active.id ? { ...c, shields: Math.max(0, (c.shields || 0) - 1) } : c
    );
    failPenalty = {
      title: "🛡️ 천사 방어권 자동 발동!",
      description: `${active.name}님이 보유한 방어권으로 원위치 복귀를 면제받았습니다.`,
      autoShieldUsed: true,
    };
    banner = "방어권 발동 · 현재 위치 유지!";
  } else if (tile?.type === "HELL") {
    nextCrew = state.crew.map((c) =>
      active && c.id === active.id ? { ...c, position: 0 } : c
    );
    failPenalty = {
      title: "지옥칸 판매 실패!",
      description: "해당 시그 판매 실패로 #00 출발지로 이동합니다.",
      autoShieldUsed: false,
    };
    banner = "해당 시그 판매 실패 시 출발지로 이동";
  } else {
    const returnPos =
      state.previousPosition != null ? normalizeTileIndex(state.previousPosition) : active?.position ?? 0;
    nextCrew = state.crew.map((c) =>
      active && c.id === active.id ? { ...c, position: returnPos } : c
    );
    failPenalty = {
      title: "이전 칸으로 복귀",
      description: `${active?.name ?? "크루원"}님이 주사위를 굴리기 전 위치(#${String(returnPos).padStart(2, "0")})로 돌아갑니다.`,
      autoShieldUsed: false,
    };
  }

  return stampState(state, {
    crew: nextCrew,
    phase: "RESULT",
    resultType,
    openedSig: null,
    statusBanner: banner,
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
  const isDoubleBonus =
    advanceTurn &&
    state.resultType !== "FAIL" &&
    Boolean(state.dicePair && state.dicePair[0] > 0 && state.dicePair[0] === state.dicePair[1]);
  const nextTurn =
    advanceTurn && !isDoubleBonus
      ? getNextActiveTurnIndex(state.crew, state.currentTurnIndex)
      : state.currentTurnIndex;
  return stampState(state, {
    phase: "IDLE",
    diceValue: null,
    dicePair: null,
    movingPath: [],
    activeTileIndex: null,
    openedSig: null,
    statusBanner: isDoubleBonus ? "🎲 더블! 한 번 더 굴리세요!" : null,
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
          if (ev?.data && Array.isArray(ev.data.board) && ev.data.board.length === BOARD_SIZE) {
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
        if (parsed && Array.isArray(parsed.board) && parsed.board.length === BOARD_SIZE) {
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
