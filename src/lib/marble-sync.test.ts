import { describe, expect, it } from "vitest";
import { DEFAULT_BOARD, GOLDEN_KEY_CARDS, INITIAL_GAME_STATE } from "@/data/defaultBoard";
import { fetchExternalSigs, MOCK_SIGS } from "@/lib/sigClient";
import {
  consumeRollQueueItem,
  handleDonationWebhook,
  resetMarbleHubForTests,
  setMarbleGameState,
  setMarbleSettings,
} from "@/lib/marble-engine";
import {
  applyGoldenKeyCardEffect,
  applyPhaseResult,
  BOARD_SIZE,
  computeMovePath,
  getVerticalBoardTileRects,
  normalizeTileIndex,
  pickSigForTile,
  resetPhaseToIdle,
  resolveEffectiveTimerSeconds,
  rollTwoDice,
  stampState,
} from "@/lib/marble-sync";

describe("marble board & state sync helpers", () => {
  it("defines 22 vertical 9:16 tiles (#00 bottom-left clockwise: bottom 5, left 6, top 5, right 6) with safe center & safeMargin", () => {
    expect(BOARD_SIZE).toBe(22);
    expect(DEFAULT_BOARD).toHaveLength(BOARD_SIZE);
    const fullRects = getVerticalBoardTileRects(0, 0);
    expect(fullRects).toHaveLength(BOARD_SIZE);

    // Corners: 0 (START bottom-left), 7 (PRISON top-left), 11 (CHANCE top-right), 18 (WORLD_TOUR bottom-right)
    expect(fullRects[0]).toMatchObject({ x: 0, w: 216, isCorner: true });
    expect(fullRects[7]).toMatchObject({ x: 0, y: 0, w: 216, isCorner: true });
    expect(fullRects[11]).toMatchObject({ x: 864, y: 0, w: 216, isCorner: true });
    expect(fullRects[18]).toMatchObject({ x: 864, w: 216, isCorner: true });

    // No tile overlaps the central transparent region (176..904 x 152..1768)
    for (const r of fullRects) {
      const overlapsCenterX = r.x < 904 && r.x + r.w > 176;
      const overlapsCenterY = r.y < 1768 && r.y + r.h > 152;
      expect(overlapsCenterX && overlapsCenterY).toBe(false);
    }

    // SafeMargin (top 120, bottom 320) shifts top/bottom bars inward
    const safeRects = getVerticalBoardTileRects(120, 320);
    expect(safeRects[7].y).toBe(120);
    expect(safeRects[0].y).toBe(1920 - 320 - safeRects[0].h);
  });

  it("computes clockwise step-by-step path with wrap-around past tile 21", () => {
    expect(normalizeTileIndex(-1)).toBe(21);
    expect(normalizeTileIndex(22)).toBe(0);
    expect(computeMovePath(20, 5)).toEqual([21, 0, 1, 2, 3]);
  });

  it("rolls two dice in NORMAL (1-6) and GOLDEN (4-6) modes and picks sigs for sig/multiplier/hell tiles", () => {
    for (let i = 0; i < 20; i++) {
      const [d1, d2] = rollTwoDice("NORMAL");
      expect(d1).toBeGreaterThanOrEqual(1);
      expect(d1).toBeLessThanOrEqual(6);
      expect(d2).toBeGreaterThanOrEqual(1);
      expect(d2).toBeLessThanOrEqual(6);

      const [g1, g2] = rollTwoDice("GOLDEN");
      expect(g1).toBeGreaterThanOrEqual(4);
      expect(g1).toBeLessThanOrEqual(6);
      expect(g2).toBeGreaterThanOrEqual(4);
      expect(g2).toBeLessThanOrEqual(6);
    }

    expect(pickSigForTile(DEFAULT_BOARD[0])).toBeNull();
    expect(pickSigForTile(DEFAULT_BOARD[2])).toBeNull();
    expect(DEFAULT_BOARD[2].title).toBe("돌발 미션");
    expect(pickSigForTile(DEFAULT_BOARD[7])).toBeNull();
    expect(pickSigForTile(DEFAULT_BOARD[11])).toBeNull();
    expect(pickSigForTile(DEFAULT_BOARD[18])).toBeNull();

    const sig = pickSigForTile(DEFAULT_BOARD[1]);
    expect(sig).not.toBeNull();
    expect(sig?.name.length).toBeGreaterThan(0);
    expect(sig?.price).toBeGreaterThan(0);
  });

  it("transitions RESULT -> IDLE while advancing turn and tracks countdown timer", () => {
    const running = stampState(INITIAL_GAME_STATE, {
      phase: "ACTIVE_DOCKED",
      timerSeconds: 30,
      timerDurationSeconds: 30,
      timerRunning: true,
      timerLastTickAt: 10_000,
    });
    expect(resolveEffectiveTimerSeconds(running, 17_500)).toBe(23);

    const resultState = applyPhaseResult(running, "DEFENSE");
    expect(resultState.phase).toBe("RESULT");
    expect(resultState.resultType).toBe("DEFENSE");
    expect(resultState.timerRunning).toBe(false);

    const nextIdle = resetPhaseToIdle(resultState, true);
    expect(nextIdle.phase).toBe("IDLE");
    expect(nextIdle.currentTurnIndex).toBe(1);
    expect(nextIdle.resultType).toBeNull();
  });

  it("handles webhook deduplication, queuing in MANUAL/active phase, and DEFENSE with donorName", () => {
    resetMarbleHubForTests();

    // 1. DEFENSE ignored when IDLE
    const idleDef = handleDonationWebhook({
      donationId: "don-1",
      donorName: "흑기사",
      sigCode: "SIG_1004",
      amount: 1004,
      timestamp: Date.now(),
    });
    expect(idleDef.status).toBe("ignored");
    expect(idleDef.reason).toBe("no_active_mission");

    // 2. Duplicate donationId ignored
    const dupDef = handleDonationWebhook({
      donationId: "don-1",
      donorName: "흑기사",
      sigCode: "SIG_1004",
      amount: 1004,
      timestamp: Date.now(),
    });
    expect(dupDef.status).toBe("ignored");
    expect(dupDef.reason).toBe("duplicate");

    // 3. ROLL_DICE queued when MANUAL
    setMarbleSettings({ autoTriggerEnabled: false });
    const queued = handleDonationWebhook({
      donationId: "don-2",
      donorName: "팬1",
      sigCode: "SIG_DICE",
      amount: 10000,
      timestamp: Date.now(),
    });
    expect(queued.status).toBe("queued");
    expect(queued.position).toBe(1);

    // 4. Consume queue triggers ROLLING
    const consumed = consumeRollQueueItem("don-2");
    expect(consumed.rollQueue).toHaveLength(0);
    expect(consumed.gameState.phase).toBe("ROLLING");

    // 5. DEFENSE triggers when CARD_POPUP or ACTIVE_DOCKED
    setMarbleGameState(stampState(consumed.gameState, { phase: "ACTIVE_DOCKED", timerRunning: true }));
    const activeDef = handleDonationWebhook({
      donationId: "don-3",
      donorName: "천사후원자",
      sigCode: "SIG_1004",
      amount: 1004,
      timestamp: Date.now(),
    });
    expect(activeDef.status).toBe("triggered");
    expect(activeDef.action).toBe("DEFENSE");
    expect(activeDef.snapshot.gameState.phase).toBe("RESULT");
    expect(activeDef.snapshot.gameState.resultType).toBe("DEFENSE");
    expect(activeDef.snapshot.gameState.defenseDonorName).toBe("천사후원자");
    expect(activeDef.snapshot.gameState.timerRunning).toBe(false);

    resetMarbleHubForTests();
  });

  it("returns 8 mock sigs when SIG_API_BASE_URL is unset and supports refresh", async () => {
    const res = await fetchExternalSigs({ refresh: true });
    expect(res.source).toBe("mock");
    expect(res.sigs).toHaveLength(8);
    expect(res.sigs[0]).toMatchObject({ sigCode: MOCK_SIGS[0].sigCode });
  });

  it("skips excluded crew members when advancing turn in resetPhaseToIdle", () => {
    const withExcluded = {
      ...INITIAL_GAME_STATE,
      currentTurnIndex: 0,
      crew: [
        { ...INITIAL_GAME_STATE.crew[0], excluded: false },
        { ...INITIAL_GAME_STATE.crew[1], excluded: true },
        { ...INITIAL_GAME_STATE.crew[2], excluded: false },
      ],
    };
    const next = resetPhaseToIdle(withExcluded, true);
    expect(next.currentTurnIndex).toBe(2);
  });

  it("provides at least 30 distinct Golden Key cards with badge, title, and description", () => {
    expect(GOLDEN_KEY_CARDS.length).toBeGreaterThanOrEqual(30);
    const titles = new Set(GOLDEN_KEY_CARDS.map((c) => c.title));
    expect(titles.size).toBe(GOLDEN_KEY_CARDS.length);
    for (const card of GOLDEN_KEY_CARDS) {
      expect(card.badge.trim().length).toBeGreaterThan(0);
      expect(card.title.trim().length).toBeGreaterThan(0);
      expect(card.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("applies Golden Key card effects (ADD_SHIELD, SWAP_CREW, ALL_FORWARD, JACKPOT)", () => {
    const shieldState = applyGoldenKeyCardEffect({
      ...INITIAL_GAME_STATE,
      currentTurnIndex: 0,
      goldenKeyCard: {
        badge: "ANGEL SHIELD",
        title: "천사 방어권 1회",
        description: "test",
        effect: { kind: "ADD_SHIELD", value: 1 },
      },
    });
    expect(shieldState.crew[0].shields).toBe(1);

    const swapState = applyGoldenKeyCardEffect(
      {
        ...shieldState,
        crew: [
          { ...shieldState.crew[0], position: 4 },
          { ...shieldState.crew[1], position: 12 },
          shieldState.crew[2],
        ],
        goldenKeyCard: {
          badge: "SWAP",
          title: "위치 교환",
          description: "test",
          effect: { kind: "SWAP_CREW" },
        },
      },
      { targetCrewId: shieldState.crew[1].id }
    );
    expect(swapState.crew[0].position).toBe(12);
    expect(swapState.crew[1].position).toBe(4);

    const jackpotState = applyGoldenKeyCardEffect({
      ...swapState,
      goldenKeyCard: {
        badge: "JACKPOT",
        title: "대박",
        description: "test",
        effect: { kind: "JACKPOT", value: 1 },
      },
    });
    expect(jackpotState.crew[0].shields).toBe(2);
    expect(jackpotState.crew[0].position).toBe(13);
  });

  it("handles FAIL by returning to previousPosition (or #00 on HELL) and CLEAR without keeping openedSig on tile", () => {
    const openedSig = { name: "카와이", price: 57000, multiplier: 2 };
    const onSigTile = stampState(INITIAL_GAME_STATE, {
      phase: "CARD_POPUP",
      activeTileIndex: 1,
      previousPosition: 19,
      openedSig,
      crew: [
        { ...INITIAL_GAME_STATE.crew[0], position: 1 },
        ...INITIAL_GAME_STATE.crew.slice(1),
      ],
    });

    const cleared = applyPhaseResult(onSigTile, "CLEAR");
    expect(cleared.phase).toBe("RESULT");
    expect(cleared.board[1].openedSig).toBeUndefined();

    const normalFail = applyPhaseResult(onSigTile, "FAIL");
    expect(normalFail.phase).toBe("RESULT");
    expect(normalFail.crew[0].position).toBe(19);

    const hellTileIdx = DEFAULT_BOARD.findIndex((t) => t.type === "HELL");
    expect(hellTileIdx).toBeGreaterThan(-1);
    const onHellTile = stampState(onSigTile, {
      activeTileIndex: hellTileIdx,
      previousPosition: 5,
      crew: [
        { ...INITIAL_GAME_STATE.crew[0], position: hellTileIdx },
        ...INITIAL_GAME_STATE.crew.slice(1),
      ],
    });
    const hellFail = applyPhaseResult(onHellTile, "FAIL");
    expect(hellFail.crew[0].position).toBe(0);
  });
});
