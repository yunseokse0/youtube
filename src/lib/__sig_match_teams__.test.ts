import { describe, expect, it } from "vitest";
import {
  getSigMatchMemberTeam,
  getSigMatchTeamSummary,
  resolveSigMatchOverlayTeamPools,
  setSigMatchPoolMemberTeam,
  SIG_TEAM_A_POOL_ID,
  SIG_TEAM_B_POOL_ID,
  SIG_TEAM_C_POOL_ID,
} from "@/lib/sig-match-teams";

describe("Sig Match inline A팀 / B팀 / C팀 assignment", () => {
  const valid = new Set(["m1", "m2", "m3", "m4", "m5", "m6"]);

  it("allows picking B팀 first before any A팀 member without flipping B팀 into A팀", () => {
    let pools = setSigMatchPoolMemberTeam([], valid, "m2", "B");
    expect(pools).toEqual([{ id: SIG_TEAM_B_POOL_ID, memberIds: ["m2"] }]);
    expect(getSigMatchMemberTeam(pools, "m2")).toBe("B");
    expect(getSigMatchMemberTeam(pools, "m1")).toBe("");
    expect(getSigMatchTeamSummary(pools)).toEqual({
      teamACount: 0,
      teamBCount: 1,
      teamCCount: 0,
      teamDCount: 0,
      otherPoolCount: 0,
    });

    const overlayBeforeA = resolveSigMatchOverlayTeamPools(pools);
    expect(overlayBeforeA).toMatchObject({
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

  it("supports 1:1:1 and 2:2:2 explicit three-team pool assignment and triple overlay mode", () => {
    let pools = setSigMatchPoolMemberTeam([], valid, "m3", "C");
    expect(pools).toEqual([{ id: SIG_TEAM_C_POOL_ID, memberIds: ["m3"] }]);
    expect(getSigMatchMemberTeam(pools, "m3")).toBe("C");
    expect(resolveSigMatchOverlayTeamPools(pools)).toMatchObject({
      mode: "triple",
      teamAMemberIds: [],
      teamBMemberIds: [],
      teamCMemberIds: ["m3"],
      teamPools: [
        { label: "A팀", memberIds: [] },
        { label: "B팀", memberIds: [] },
        { label: "C팀", memberIds: ["m3"] },
      ],
    });

    // 1:1:1
    pools = setSigMatchPoolMemberTeam(pools, valid, "m1", "A");
    pools = setSigMatchPoolMemberTeam(pools, valid, "m2", "B");
    expect(getSigMatchTeamSummary(pools)).toEqual({
      teamACount: 1,
      teamBCount: 1,
      teamCCount: 1,
      teamDCount: 0,
      otherPoolCount: 0,
    });
    expect(resolveSigMatchOverlayTeamPools(pools)).toMatchObject({
      mode: "triple",
      teamAMemberIds: ["m1"],
      teamBMemberIds: ["m2"],
      teamCMemberIds: ["m3"],
    });

    // 2:2:2
    pools = setSigMatchPoolMemberTeam(pools, valid, "m4", "A");
    pools = setSigMatchPoolMemberTeam(pools, valid, "m5", "B");
    pools = setSigMatchPoolMemberTeam(pools, valid, "m6", "C");
    expect(getSigMatchTeamSummary(pools)).toEqual({
      teamACount: 2,
      teamBCount: 2,
      teamCCount: 2,
      teamDCount: 0,
      otherPoolCount: 0,
    });
    expect(resolveSigMatchOverlayTeamPools(pools)).toMatchObject({
      mode: "triple",
      teamAMemberIds: ["m1", "m4"],
      teamBMemberIds: ["m2", "m5"],
      teamCMemberIds: ["m3", "m6"],
    });

    // Moving m6 from C to A updates counts cleanly
    pools = setSigMatchPoolMemberTeam(pools, valid, "m6", "A");
    expect(getSigMatchMemberTeam(pools, "m6")).toBe("A");
    expect(getSigMatchTeamSummary(pools)).toEqual({
      teamACount: 3,
      teamBCount: 2,
      teamCCount: 1,
      teamDCount: 0,
      otherPoolCount: 0,
    });
  });

  it("preserves explicit A/B/C identity even when pools array is out of order", () => {
    const shuffled = [
      { id: SIG_TEAM_C_POOL_ID, memberIds: ["m5", "m6"] },
      { id: SIG_TEAM_A_POOL_ID, memberIds: ["m1", "m2"] },
      { id: SIG_TEAM_B_POOL_ID, memberIds: ["m3", "m4"] },
    ];
    expect(resolveSigMatchOverlayTeamPools(shuffled)).toMatchObject({
      mode: "triple",
      teamAMemberIds: ["m1", "m2"],
      teamBMemberIds: ["m3", "m4"],
      teamCMemberIds: ["m5", "m6"],
      teamPools: [
        { label: "A팀", memberIds: ["m1", "m2"] },
        { label: "B팀", memberIds: ["m3", "m4"] },
        { label: "C팀", memberIds: ["m5", "m6"] },
      ],
    });
  });
});
