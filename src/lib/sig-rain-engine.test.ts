import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSigRainItems,
  completeSigRainItem,
  expireSigRainItem,
  getSigRainSnapshot,
  pickWeightedMultiplier,
  playSigRainRound,
  registerSigRainSoldAdapter,
  resetSigRainForTests,
  sanitizeMultiplierWeights,
  spawnSigRainItem,
  updateSigRainConfig,
} from "@/lib/sig-rain-engine";

describe("sig-rain engine", () => {
  beforeEach(() => {
    resetSigRainForTests();
  });

  it("guards against zero or negative multiplier weights and picks weighted multipliers", () => {
    expect(sanitizeMultiplierWeights({ x1: 0, x2: 0, x3: 0, x4: 0, x5: 0 })).toEqual({
      x1: 50,
      x2: 25,
      x3: 15,
      x4: 5,
      x5: 5,
    });
    expect(pickWeightedMultiplier({ x1: 50, x2: 25, x3: 15, x4: 5, x5: 5 }, 0.1)).toBe(1);
    expect(pickWeightedMultiplier({ x1: 50, x2: 25, x3: 15, x4: 5, x5: 5 }, 0.6)).toBe(2);
    expect(pickWeightedMultiplier({ x1: 50, x2: 25, x3: 15, x4: 5, x5: 5 }, 0.8)).toBe(3);
    expect(pickWeightedMultiplier({ x1: 50, x2: 25, x3: 15, x4: 5, x5: 5 }, 0.92)).toBe(4);
    expect(pickWeightedMultiplier({ x1: 50, x2: 25, x3: 15, x4: 5, x5: 5 }, 0.98)).toBe(5);
  });

  it("prevents duplicate completion and blocks completing expired items", () => {
    const adapter = vi.fn();
    registerSigRainSoldAdapter(adapter);

    const { item } = spawnSigRainItem("room-a", {
      id: "sig-1",
      name: "제로투",
      price: 100,
    });

    const first = completeSigRainItem("room-a", item.id, "홍길동");
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.item.status).toBe("SOLD");
      expect(first.log.finalContribution).toBe(100 * first.item.multiplier);
      expect(first.log.soldBy).toBe("홍길동");
    }
    expect(adapter).toHaveBeenCalledTimes(1);

    const duplicate = completeSigRainItem("room-a", item.id);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.reason).toBe("already_completed");
    }

    const { item: item2 } = spawnSigRainItem("room-a", {
      id: "sig-2",
      name: "삐끼삐끼",
      price: 200,
    });
    expect(expireSigRainItem("room-a", item2.id).ok).toBe(true);

    const afterExpire = completeSigRainItem("room-a", item2.id);
    expect(afterExpire.ok).toBe(false);
    if (!afterExpire.ok) {
      expect(afterExpire.reason).toBe("already_expired");
    }
  });

  it("isolates rooms, updates config, and clears falling items", () => {
    updateSigRainConfig("room-1", {
      fallDurationSec: 5,
      spawnIntervalSec: 2,
      weights: { x1: 0, x2: 100, x3: 0, x5: 0 },
    });
    const spawned = spawnSigRainItem("room-1", { id: "s1", name: "테스트", price: 50 });
    expect(spawned.item.multiplier).toBe(2);
    expect(spawned.item.speedPxPerSec).toBeGreaterThanOrEqual(170);
    expect(spawned.item.speedPxPerSec).toBeLessThanOrEqual(290);

    expect(getSigRainSnapshot("room-2").items).toHaveLength(0);

    clearSigRainItems("room-1");
    expect(getSigRainSnapshot("room-1").items).toHaveLength(0);
  });

  it("spawns a PLAY round filtered by price range, count, staggered delays, and multiplier toggle", () => {
    const catalog = [
      { id: "s1", sigCode: "S1", name: "저가", price: 50 },
      { id: "s2", sigCode: "S2", name: "중가1", price: 200 },
      { id: "s3", sigCode: "S3", name: "중가2", price: 500 },
      { id: "s4", sigCode: "S4", name: "고가", price: 2000 },
    ];

    updateSigRainConfig("room-play", {
      usePresetSequence: false,
      spawnCount: 4,
      minPrice: 100,
      maxPrice: 1000,
      fallDurationSec: 8,
      spreadSec: 5,
      randomMultiplierEnabled: false,
    });

    const round = playSigRainRound("room-play", catalog);
    expect(round.ok).toBe(true);
    if (round.ok) {
      expect(round.items).toHaveLength(4);
      for (const it of round.items) {
        expect(it.price).toBeGreaterThanOrEqual(100);
        expect(it.price).toBeLessThanOrEqual(1000);
        expect(it.multiplier).toBe(1);
      }
    }

    updateSigRainConfig("room-play", { minPrice: 99999, maxPrice: 0 });
    const emptyRound = playSigRainRound("room-play", catalog);
    expect(emptyRound.ok).toBe(false);
    if (!emptyRound.ok) {
      expect(emptyRound.reason).toBe("no_matching_sigs");
    }
  });

  it("advances to the next preset stage on each PLAY and wraps around", () => {
    const catalog = [
      { id: "s1", sigCode: "S1", name: "저가", price: 100 },
      { id: "s2", sigCode: "S2", name: "고가", price: 1000 },
    ];
    updateSigRainConfig("room-seq", {
      usePresetSequence: true,
      currentPresetIndex: 0,
      presets: [
        {
          id: "p1",
          name: "1단계",
          spawnCount: 2,
          minPrice: 0,
          maxPrice: 500,
          fallDurationSec: 10,
          spreadSec: 2,
          randomMultiplierEnabled: false,
        },
        {
          id: "p2",
          name: "2단계",
          spawnCount: 3,
          minPrice: 500,
          maxPrice: 2000,
          fallDurationSec: 8,
          spreadSec: 2,
          randomMultiplierEnabled: false,
        },
      ],
    });

    const r1 = playSigRainRound("room-seq", catalog);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.playedPreset?.id).toBe("p1");
      expect(r1.items).toHaveLength(2);
      expect(r1.items.every((it) => it.price === 100)).toBe(true);
      expect(r1.nextPresetIndex).toBe(1);
    }

    const r2 = playSigRainRound("room-seq", catalog);
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.playedPreset?.id).toBe("p2");
      expect(r2.items).toHaveLength(3);
      expect(r2.items.every((it) => it.price === 1000)).toBe(true);
      expect(r2.nextPresetIndex).toBe(0);
    }
  });

  it("schedules falling items across 4 lanes without vertical or overtake overlap", () => {
    const catalog = [
      { id: "s1", sigCode: "S1", name: "시그1", price: 100 },
      { id: "s2", sigCode: "S2", name: "시그2", price: 200 },
    ];
    updateSigRainConfig("room-no-overlap", {
      usePresetSequence: false,
      spawnCount: 8,
      minPrice: 0,
      maxPrice: 0,
      fallDurationSec: 8,
      spreadSec: 0,
    });

    const round = playSigRainRound("room-no-overlap", catalog);
    expect(round.ok).toBe(true);
    if (round.ok) {
      expect(round.items).toHaveLength(8);
      // Group by laneX and verify at t=startedAt and t=bottom they stay >= 240px apart
      const byLane = new Map<number, typeof round.items>();
      for (const it of round.items) {
        const list = byLane.get(it.laneX) ?? [];
        list.push(it);
        byLane.set(it.laneX, list);
      }
      for (const list of byLane.values()) {
        const sorted = [...list].sort((a, b) => a.startedAt - b.startedAt);
        for (let i = 1; i < sorted.length; i++) {
          const prev = sorted[i - 1]!;
          const curr = sorted[i]!;
          const yPrevAtCurrStart =
            ((curr.startedAt - prev.startedAt) / 1000) * prev.speedPxPerSec;
          expect(yPrevAtCurrStart).toBeGreaterThanOrEqual(245);
        }
      }
    }
  });
});
