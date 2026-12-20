import { describe, expect, it } from "vitest";
import type { AppState } from "@/types";
import {
  MAX_PLAYER_STATUS_COUNT,
  applyAdminAdjustCount,
  applyAdminStatusMaxCount,
  applyAdminStatusPolicy,
  applyAdminStatusTheme,
  applyPlayerStatusAdd,
  getPlayerStatusCounts,
  normalizePlayerStatusState,
  resetAllPlayerStatusCounts,
} from "./player-status";

function makeState(): AppState {
  return {
    version: 1,
    updatedAt: Date.now(),
    members: [
      { id: "m1", name: "진아", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "수린", account: 0, toon: 0, contribution: 0 },
    ],
    donors: [],
  } as unknown as AppState;
}

describe("player-status", () => {
  it("normalizes defaults with all 5 keys enabled and empty counts", () => {
    const norm = normalizePlayerStatusState(undefined);
    expect(norm.policy).toEqual({
      restroom: true,
      eat: true,
      noEat: true,
      smoke: true,
      noSmoke: true,
    });
    expect(norm.counts).toEqual({});
  });

  it("increments +1 on player:add when policy is enabled and rejects when locked", () => {
    let state = makeState();
    const res1 = applyPlayerStatusAdd(state, "m1", "restroom");
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    state = res1.state;
    expect(getPlayerStatusCounts(state.playerStatus, "m1").restroom).toBe(1);

    // Lock restroom
    state = applyAdminStatusPolicy(state, "restroom", false).state;
    const lockedRes = applyPlayerStatusAdd(state, "m1", "restroom");
    expect(lockedRes.ok).toBe(false);
    if (!lockedRes.ok) {
      expect(lockedRes.error).toContain("제한");
    }

    // Other keys remain unlocked
    const eatRes = applyPlayerStatusAdd(state, "m1", "eat");
    expect(eatRes.ok).toBe(true);
  });

  it("adjusts counts with delta and direct value, clamping at 0, and supports resetAll", () => {
    let state = makeState();
    state = applyPlayerStatusAdd(state, "m1", "smoke").ok
      ? (applyPlayerStatusAdd(state, "m1", "smoke") as { ok: true; state: AppState }).state
      : state;

    const adjDelta = applyAdminAdjustCount(state, "m1", "smoke", { delta: -5 });
    expect(adjDelta.ok).toBe(true);
    if (!adjDelta.ok) return;
    expect(getPlayerStatusCounts(adjDelta.playerStatus, "m1").smoke).toBe(0);

    const adjVal = applyAdminAdjustCount(adjDelta.state, "m1", "noEat", { value: 4 });
    expect(adjVal.ok).toBe(true);
    if (!adjVal.ok) return;
    expect(getPlayerStatusCounts(adjVal.playerStatus, "m1").noEat).toBe(4);

    const reset = resetAllPlayerStatusCounts(adjVal.state);
    expect(getPlayerStatusCounts(reset.playerStatus, "m1").noEat).toBe(0);
    expect(reset.playerStatus.policy.restroom).toBe(true);
  });

  it("persists and normalizes overlay theme across updates", () => {
    let state = makeState();
    expect(normalizePlayerStatusState(state.playerStatus).theme).toBe("dark-glass");

    state = applyAdminStatusTheme(state, "neon-arcade").state;
    expect(normalizePlayerStatusState(state.playerStatus).theme).toBe("neon-arcade");

    const addRes = applyPlayerStatusAdd(state, "m1", "eat");
    expect(addRes.ok).toBe(true);
    if (addRes.ok) {
      expect(addRes.playerStatus.theme).toBe("neon-arcade");
    }

    const reset = resetAllPlayerStatusCounts(state);
    expect(reset.playerStatus.theme).toBe("neon-arcade");
  });

  it("enforces per-item maxCounts and hard MAX_PLAYER_STATUS_COUNT cap", () => {
    let state = makeState();
    // Set restroom max to 2
    state = applyAdminStatusMaxCount(state, "restroom", 2).state;
    expect(state.playerStatus?.maxCounts?.restroom).toBe(2);

    const r1 = applyPlayerStatusAdd(state, "m1", "restroom");
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const r2 = applyPlayerStatusAdd(r1.state, "m1", "restroom");
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    // 3rd add rejected at max
    const r3 = applyPlayerStatusAdd(r2.state, "m1", "restroom");
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error).toContain("최대 2회");

    // Admin adjust also clamps to max 2
    const adj = applyAdminAdjustCount(r2.state, "m1", "restroom", { value: 50 });
    expect(adj.ok).toBe(true);
    if (adj.ok) expect(getPlayerStatusCounts(adj.playerStatus, "m1").restroom).toBe(2);

    // Unlimited item still clamps at hard cap MAX_PLAYER_STATUS_COUNT (999)
    const adjHard = applyAdminAdjustCount(r2.state, "m1", "eat", { value: 50000 });
    expect(adjHard.ok).toBe(true);
    if (adjHard.ok) {
      expect(getPlayerStatusCounts(adjHard.playerStatus, "m1").eat).toBe(MAX_PLAYER_STATUS_COUNT);
    }

    // Setting maxCount = 0 caps at 0 (not unlimited) and clamps existing counts to 0
    const zeroMaxState = applyAdminStatusMaxCount(r2.state, "restroom", 0).state;
    expect(zeroMaxState.playerStatus?.maxCounts?.restroom).toBe(0);
    expect(getPlayerStatusCounts(zeroMaxState.playerStatus, "m1").restroom).toBe(0);
    const addAtZero = applyPlayerStatusAdd(zeroMaxState, "m1", "restroom");
    expect(addAtZero.ok).toBe(false);
    if (!addAtZero.ok) expect(addAtZero.error).toContain("최대 0회");

    // Setting maxCount = null restores unlimited
    const unlimState = applyAdminStatusMaxCount(zeroMaxState, "restroom", null).state;
    expect(unlimState.playerStatus?.maxCounts?.restroom).toBeUndefined();
    expect(applyPlayerStatusAdd(unlimState, "m1", "restroom").ok).toBe(true);
  });
});
