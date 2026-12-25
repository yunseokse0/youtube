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
  resetPhaseToIdle,
  resolveEffectiveTimerSeconds,
  stampState,
} from "@/lib/marble-sync";

describe("marble board & state sync helpers", () => {
  it("defines 20 vertical 9:16 tiles (top 4, right 6, bottom 4, left 6) with 840x1680 transparent center and safeMargin", () => {
    expect(DEFAULT_BOARD).toHaveLength(BOARD_SIZE);
    const fullRects = getVerticalBoardTileRects(0, 0);
    expect(fullRects).toHaveLength(BOARD_SIZE);

    // Corners: 0 (START), 3 (ISLAND), 10 (WARP), 13 (TARGET)
    expect(fullRects[0]).toMatchObject({ x: 0, y: 0, w: 270, h: 120, isCorner: true });
    expect(fullRects[3]).toMatchObject({ x: 810, y: 0, w: 270, h: 120, isCorner: true });
    expect(fullRects[10]).toMatchObject({ x: 810, y: 1800, w: 270, h: 120, isCorner: true });
    expect(fullRects[13]).toMatchObject({ x: 0, y: 1800, w: 270, h: 120, isCorner: true });

    // No tile overlaps the central 840x1680 transparent region (120..960 x 120..1800)
    for (const r of fullRects) {
      const overlapsCenterX = r.x < 960 && r.x + r.w > 120;
      const overlapsCenterY = r.y < 1800 && r.y + r.h > 120;
      expect(overlapsCenterX && overlapsCenterY).toBe(false);
    }

    // SafeMargin (top 120, bottom 320) shifts top/bottom bars inward
    const safeRects = getVerticalBoardTileRects(120, 320);
    expect(safeRects[0].y).toBe(120);
    expect(safeRects[10].y).toBe(1920 - 320 - 120);
  });

  it("computes clockwise step-by-step path with wrap-around past tile 19", () => {
    expect(normalizeTileIndex(-1)).toBe(19);
    expect(normalizeTileIndex(20)).toBe(0);
    expect(computeMovePath(18, 5)).toEqual([19, 0, 1, 2, 3]);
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

  it("draws a random studio penalty on FAIL without shield and auto-consumes shield when held", () => {
    const noShieldFail = applyPhaseResult(INITIAL_GAME_STATE, "FAIL");
    expect(noShieldFail.phase).toBe("RESULT");
    expect(noShieldFail.failPenalty?.autoShieldUsed).toBe(false);
    expect(noShieldFail.failPenalty?.title.length).toBeGreaterThan(0);

    const withShield = {
      ...INITIAL_GAME_STATE,
      crew: [
        { ...INITIAL_GAME_STATE.crew[0], shields: 1 },
        ...INITIAL_GAME_STATE.crew.slice(1),
      ],
    };
    const shieldFail = applyPhaseResult(withShield, "FAIL");
    expect(shieldFail.crew[0].shields).toBe(0);
    expect(shieldFail.failPenalty?.autoShieldUsed).toBe(true);
  });
});
