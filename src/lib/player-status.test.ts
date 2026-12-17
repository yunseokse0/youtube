import { describe, expect, it } from "vitest";
import type { AppState } from "@/types";
import {
  applyAdminAdjustCount,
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
});
