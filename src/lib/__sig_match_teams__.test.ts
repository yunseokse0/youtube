import { describe, expect, it } from "vitest";
import {
  getSigMatchMemberTeam,
  getSigMatchTeamSummary,
  resolveSigMatchOverlayTeamPools,
  setSigMatchPoolMemberTeam,
  SIG_TEAM_A_POOL_ID,
  SIG_TEAM_B_POOL_ID,
} from "@/lib/sig-match-teams";

describe("Sig Match inline A팀 / B팀 assignment", () => {
  const valid = new Set(["m1", "m2", "m3", "m4"]);

  it("allows picking B팀 first before any A팀 member without flipping B팀 into A팀", () => {
    let pools = setSigMatchPoolMemberTeam([], valid, "m2", "B");
    expect(pools).toEqual([{ id: SIG_TEAM_B_POOL_ID, memberIds: ["m2"] }]);
    expect(getSigMatchMemberTeam(pools, "m2")).toBe("B");
    expect(getSigMatchMemberTeam(pools, "m1")).toBe("");
    expect(getSigMatchTeamSummary(pools)).toEqual({
      teamACount: 0,
      teamBCount: 1,
      otherPoolCount: 0,
    });

    const overlayBeforeA = resolveSigMatchOverlayTeamPools(pools);
    expect(overlayBeforeA).toEqual({
      mode: "dual",
      teamAMemberIds: [],
      teamBMemberIds: ["m2"],
      teamCMemberIds: [],
    });

    pools = setSigMatchPoolMemberTeam(pools, valid, "m1", "A");
    expect(pools).toEqual([
      { id: SIG_TEAM_A_POOL_ID, memberIds: ["m1"] },
      { id: SIG_TEAM_B_POOL_ID, memberIds: ["m2"] },
    ]);
    expect(getSigMatchMemberTeam(pools, "m1")).toBe("A");
    expect(getSigMatchMemberTeam(pools, "m2")).toBe("B");
  });

  it("moves member cleanly between teams and unassigns without affecting third pool", () => {
    let pools = [
      { id: "legacy_1", memberIds: ["m1"] },
      { id: "legacy_2", memberIds: ["m2"] },
      { id: "legacy_3", memberIds: ["m3"] },
    ];
    expect(getSigMatchMemberTeam(pools, "m1")).toBe("A");
    expect(getSigMatchMemberTeam(pools, "m2")).toBe("B");
    expect(getSigMatchMemberTeam(pools, "m3")).toBe("");

    // Moving m1 from A to B keeps m2 on B and preserves legacy_3
    pools = setSigMatchPoolMemberTeam(pools, valid, "m1", "B");
    expect(getSigMatchMemberTeam(pools, "m1")).toBe("B");
    expect(getSigMatchMemberTeam(pools, "m2")).toBe("B");
    expect(pools.find((p) => p.id === "legacy_3")?.memberIds).toEqual(["m3"]);

    // Unassigning m1 removes from B while leaving m2 on B
    pools = setSigMatchPoolMemberTeam(pools, valid, "m1", "");
    expect(getSigMatchMemberTeam(pools, "m1")).toBe("");
    expect(getSigMatchMemberTeam(pools, "m2")).toBe("B");
  });
});
