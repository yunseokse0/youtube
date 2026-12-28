import { DEFAULT_BOARD, GOLDEN_KEY_CARDS, INITIAL_GAME_STATE } from "@/data/defaultBoard";
import {
  applyPhaseResult,
  BOARD_SIZE,
  computeMovePath,
  pickSigForTile,
  pickSuddenMission,
  resetPhaseToIdle,
  rollTwoDice,
  stampState,
} from "@/lib/marble-sync";
import type { GameState } from "@/types/game";
import type { SigItem } from "@/types/sig";
import type { DonationWebhookPayload, QueuedRoll, SigRule } from "@/types/webhook";

export const DEFAULT_SIG_RULES: SigRule[] = [
  { sigCode: "SIG_DICE", action: "ROLL_DICE", label: "일반 주사위", price: 100 },
  { sigCode: "SIG_GOLD", action: "GOLDEN_DICE", label: "황금 주사위", price: 300 },
  { sigCode: "SIG_1004", action: "DEFENSE", label: "미션 방어(면제)", price: 1004 },
  { sigCode: "SIG_ESCAPE", action: "ESCAPE_ISLAND", label: "감옥 탈출", price: 200 },
];

export interface MarbleHubSnapshot {
  gameState: GameState;
  rollQueue: QueuedRoll[];
  autoTriggerEnabled: boolean;
  sigRules: SigRule[];
}

type Subscriber = (snapshot: MarbleHubSnapshot) => void;

interface MarbleHubStore {
  gameState: GameState;
  rollQueue: QueuedRoll[];
  autoTriggerEnabled: boolean;
  sigRules: SigRule[];
  processedDonations: Map<string, number>;
  subscribers: Set<Subscriber>;
  pendingTimers: ReturnType<typeof setTimeout>[];
}

const GLOBAL_KEY = "__marble_hub_store_v1__";

function getStore(): MarbleHubStore {
  const g = globalThis as unknown as Record<string, MarbleHubStore | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = {
      gameState: { ...INITIAL_GAME_STATE },
      rollQueue: [],
      autoTriggerEnabled: true,
      sigRules: [...DEFAULT_SIG_RULES],
      processedDonations: new Map<string, number>(),
      subscribers: new Set<Subscriber>(),
      pendingTimers: [],
    };
  }
  return g[GLOBAL_KEY]!;
}

function clearServerTimers(store: MarbleHubStore) {
  for (const id of store.pendingTimers) {
    clearTimeout(id);
  }
  store.pendingTimers = [];
}

export function getMarbleHubSnapshot(): MarbleHubSnapshot {
  const store = getStore();
  const board =
    store.gameState.board.length === BOARD_SIZE ? store.gameState.board : DEFAULT_BOARD;
  return {
    gameState: {
      ...store.gameState,
      board: board.map((t) => ({
        ...t,
        imageUrl:
          t.imageUrl ?? DEFAULT_BOARD.find((d) => d.type === t.type && d.imageUrl)?.imageUrl,
      })),
    },
    rollQueue: [...store.rollQueue],
    autoTriggerEnabled: store.autoTriggerEnabled,
    sigRules: [...store.sigRules],
  };
}

function notifySubscribers(store: MarbleHubStore) {
  const snap = getMarbleHubSnapshot();
  for (const sub of store.subscribers) {
    try {
      sub(snap);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeMarbleHub(sub: Subscriber): () => void {
  const store = getStore();
  store.subscribers.add(sub);
  return () => {
    store.subscribers.delete(sub);
  };
}

export function setMarbleGameState(nextState: GameState): MarbleHubSnapshot {
  const store = getStore();
  if (
    typeof nextState.revision === "number" &&
    typeof store.gameState.revision === "number" &&
    nextState.revision < store.gameState.revision
  ) {
    return getMarbleHubSnapshot();
  }
  clearServerTimers(store);
  store.gameState = nextState;
  notifySubscribers(store);
  return getMarbleHubSnapshot();
}

export function setMarbleSettings(patch: {
  autoTriggerEnabled?: boolean;
  sigRules?: SigRule[];
}): MarbleHubSnapshot {
  const store = getStore();
  if (typeof patch.autoTriggerEnabled === "boolean") {
    store.autoTriggerEnabled = patch.autoTriggerEnabled;
  }
  if (Array.isArray(patch.sigRules)) {
    store.sigRules = patch.sigRules;
  }
  notifySubscribers(store);
  return getMarbleHubSnapshot();
}

export function runServerDiceRoll(opts: {
  targetPlayerId?: string;
  mode?: "NORMAL" | "GOLDEN";
  forcedRoll?: number;
  sigPool?: SigItem[];
  baseState?: GameState;
}): MarbleHubSnapshot {
  const store = getStore();
  if (
    opts.baseState &&
    Array.isArray(opts.baseState.board) &&
    opts.baseState.board.length === BOARD_SIZE &&
    opts.baseState.revision >= store.gameState.revision
  ) {
    store.gameState = opts.baseState;
  }

  const current = store.gameState;
  const targetIdx = opts.targetPlayerId
    ? current.crew.findIndex((c) => c.id === opts.targetPlayerId && !c.excluded)
    : !current.crew[current.currentTurnIndex]?.excluded
    ? current.currentTurnIndex
    : current.crew.findIndex((c) => !c.excluded);
  const crewIdx = targetIdx >= 0 ? targetIdx : 0;
  const crew = current.crew[crewIdx];
  if (!crew || crew.excluded) return getMarbleHubSnapshot();

  clearServerTimers(store);

  const mode = opts.mode ?? "NORMAL";
  const pair: [number, number] =
    opts.forcedRoll !== undefined
      ? opts.forcedRoll >= 2
        ? [Math.floor(opts.forcedRoll / 2), Math.ceil(opts.forcedRoll / 2)]
        : [1, 0]
      : rollTwoDice(mode);
  const rolled = opts.forcedRoll ?? pair[0] + pair[1];
  const isDouble = pair[0] > 0 && pair[0] === pair[1];
  const prevPos = crew.position;
  const path = computeMovePath(prevPos, rolled);

  store.gameState = stampState(current, {
    currentTurnIndex: crewIdx,
    phase: "ROLLING",
    diceValue: rolled,
    dicePair: pair,
    diceMode: mode,
    movingPath: path,
    previousPosition: prevPos,
    openedSig: null,
    statusBanner: isDouble
      ? `더블! ${pair[0]} + ${pair[1]} = ${rolled}`
      : `${pair[0]} + ${pair[1]} = ${rolled}`,
    resultType: null,
    defenseDonorName: null,
    timerRunning: false,
    timerLastTickAt: null,
  });
  notifySubscribers(store);

  const rollDurationMs = 720;
  const stepDurationMs = 250;

  const startMoveTimer = setTimeout(() => {
    store.gameState = stampState(store.gameState, { phase: "MOVING" });
    notifySubscribers(store);

    const landDelayMs = Math.max(0, path.length - 1) * stepDurationMs + 120;
    const landTimer = setTimeout(() => {
      const cur = store.gameState;
      const target = cur.crew[cur.currentTurnIndex] ?? cur.crew[0];
      if (!target) return;
      const tileIdx = path[path.length - 1] ?? target.position;
      const passedStart = prevPos + rolled >= BOARD_SIZE;
      const nextCrew = cur.crew.map((c) =>
        c.id === target.id
          ? {
              ...c,
              position: tileIdx,
              laps: passedStart ? (c.laps || 0) + 1 : c.laps || 0,
            }
          : c
      );
      const landedTile = cur.board[tileIdx];
      const dur = landedTile?.defaultTimerSec ?? 30;
      const drawnKey =
        landedTile?.type === "CHANCE"
          ? GOLDEN_KEY_CARDS[Math.floor(Math.random() * GOLDEN_KEY_CARDS.length)]
          : null;
      const openedSig = pickSigForTile(landedTile, opts.sigPool);
      const suddenMission =
        landedTile?.type === "DOUBLE_OR_NOTHING" ? pickSuddenMission() : null;
      const baseBanner =
        landedTile?.type === "HELL"
          ? "해당 시그 판매 실패 시 출발지로 이동"
          : landedTile?.type === "MULTIPLIER_2X"
          ? "해당 시그 기여도 2배 획득!"
          : landedTile?.type === "MULTIPLIER_3X"
          ? "해당 시그 기여도 3배 획득!"
          : landedTile?.type === "DOUBLE_OR_NOTHING" && suddenMission
          ? `돌발 미션: ${suddenMission.title} (${suddenMission.description})`
          : landedTile?.type === "PRISON"
          ? "감옥 도착! 탈출 시그 필요"
          : landedTile?.type === "CHANCE"
          ? "행운의 찬스카드 오픈!"
          : openedSig
          ? "시그 판매 대기"
          : "";
      const banner =
        isDouble && !openedSig && landedTile?.type !== "DOUBLE_OR_NOTHING"
          ? baseBanner
            ? `${baseBanner} · 🎲 더블! 한 번 더 굴리세요!`
            : "🎲 더블! 한 번 더 굴리세요!"
          : baseBanner || null;
      const shouldAutoStartTimer =
        Boolean(openedSig) || landedTile?.type === "DOUBLE_OR_NOTHING";

      store.gameState = stampState(cur, {
        crew: nextCrew,
        phase: "CARD_POPUP",
        activeTileIndex: tileIdx,
        goldenKeyCard: drawnKey,
        openedSig,
        statusBanner: banner,
        timerSeconds: dur,
        timerDurationSeconds: dur,
        timerRunning: shouldAutoStartTimer,
        timerLastTickAt: shouldAutoStartTimer ? Date.now() : null,
      });
      notifySubscribers(store);

      if (isDouble && (landedTile?.type === "START" || landedTile?.type === "WORLD_TOUR")) {
        const doubleIdleTimer = setTimeout(() => {
          store.gameState = resetPhaseToIdle(store.gameState, true);
          notifySubscribers(store);
        }, 2200);
        store.pendingTimers.push(doubleIdleTimer);
      }
    }, landDelayMs);
    store.pendingTimers.push(landTimer);
  }, rollDurationMs);
  store.pendingTimers.push(startMoveTimer);

  return getMarbleHubSnapshot();
}

export function executeQueuedRoll(item: QueuedRoll): MarbleHubSnapshot {
  return runServerDiceRoll({
    targetPlayerId: item.targetPlayerId,
    mode: item.action === "GOLDEN_DICE" ? "GOLDEN" : "NORMAL",
  });
}

export function consumeRollQueueItem(donationId: string): MarbleHubSnapshot {
  const store = getStore();
  const idx = store.rollQueue.findIndex((q) => q.donationId === donationId);
  if (idx !== -1) {
    const [item] = store.rollQueue.splice(idx, 1);
    return executeQueuedRoll(item);
  }
  return getMarbleHubSnapshot();
}

export function removeRollQueueItem(donationId: string): MarbleHubSnapshot {
  const store = getStore();
  store.rollQueue = store.rollQueue.filter((q) => q.donationId !== donationId);
  notifySubscribers(store);
  return getMarbleHubSnapshot();
}

export function handleDonationWebhook(payload: DonationWebhookPayload): {
  status: "triggered" | "queued" | "ignored";
  action?: string;
  reason?: string;
  position?: number;
  snapshot: MarbleHubSnapshot;
} {
  const store = getStore();
  const now = Date.now();

  // Prune expired deduplication keys (>5 minutes)
  for (const [id, ts] of store.processedDonations.entries()) {
    if (now - ts > 5 * 60 * 1000) store.processedDonations.delete(id);
  }

  if (!payload.donationId || store.processedDonations.has(payload.donationId)) {
    return { status: "ignored", reason: "duplicate", snapshot: getMarbleHubSnapshot() };
  }
  store.processedDonations.set(payload.donationId, now);

  const rule = store.sigRules.find(
    (r) => r.sigCode.trim().toLowerCase() === String(payload.sigCode || "").trim().toLowerCase()
  );
  if (!rule) {
    return { status: "ignored", reason: "unmapped_sig", snapshot: getMarbleHubSnapshot() };
  }

  const state = store.gameState;

  // Case A: DEFENSE 시그 — CARD_POPUP 또는 ACTIVE_DOCKED 상태일 때만 즉시 방어 스탬프 + 타이머 정지
  if (rule.action === "DEFENSE") {
    if (state.phase === "CARD_POPUP" || state.phase === "ACTIVE_DOCKED") {
      clearServerTimers(store);
      const next = applyPhaseResult(state, "DEFENSE");
      store.gameState = { ...next, defenseDonorName: payload.donorName || null };
      notifySubscribers(store);

      const idleTimer = setTimeout(() => {
        store.gameState = resetPhaseToIdle(store.gameState, true);
        notifySubscribers(store);
      }, 1500);
      store.pendingTimers.push(idleTimer);

      return { status: "triggered", action: "DEFENSE", snapshot: getMarbleHubSnapshot() };
    }
    return { status: "ignored", reason: "no_active_mission", snapshot: getMarbleHubSnapshot() };
  }

  // Case B: ESCAPE_ISLAND — 감옥 탈출 (#07 감옥 -> #08 칸으로 이동 + IDLE)
  if (rule.action === "ESCAPE_ISLAND") {
    const targetId = payload.targetPlayerId ?? state.crew[state.currentTurnIndex]?.id;
    const nextCrew = state.crew.map((c) =>
      c.id === targetId && c.position === 7 ? { ...c, position: 8 } : c
    );
    store.gameState = stampState(state, {
      crew: nextCrew,
      phase: "IDLE",
      activeTileIndex: null,
      timerRunning: false,
      timerLastTickAt: null,
      defenseDonorName: payload.donorName || null,
    });
    notifySubscribers(store);
    return { status: "triggered", action: "ESCAPE_ISLAND", snapshot: getMarbleHubSnapshot() };
  }

  // Case C: ROLL_DICE / GOLDEN_DICE — IDLE + 자동 트리거 ON이면 즉시 실행, 아니면 대기열 적재
  const queueItem: QueuedRoll = {
    donationId: payload.donationId,
    donorName: payload.donorName || "후원자",
    targetPlayerId: payload.targetPlayerId,
    action: rule.action,
    createdAt: now,
  };

  if (store.autoTriggerEnabled && state.phase === "IDLE") {
    const snap = executeQueuedRoll(queueItem);
    return { status: "triggered", action: rule.action, snapshot: snap };
  }

  store.rollQueue.push(queueItem);
  notifySubscribers(store);
  return {
    status: "queued",
    position: store.rollQueue.length,
    snapshot: getMarbleHubSnapshot(),
  };
}

export function resetMarbleHubForTests() {
  const store = getStore();
  clearServerTimers(store);
  store.gameState = { ...INITIAL_GAME_STATE };
  store.rollQueue = [];
  store.autoTriggerEnabled = true;
  store.sigRules = [...DEFAULT_SIG_RULES];
  store.processedDonations.clear();
}
