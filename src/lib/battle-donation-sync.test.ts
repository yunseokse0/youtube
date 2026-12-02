import { describe, expect, it } from "vitest";
import {
  applyMealBattleDonationsFromTime,
  enableMealBattleDonationSync,
  formatMealBattleFromAtInput,
  parseMealBattleFromAtInput,
  recalculateMealParticipantScoresFromDonors,
  resetMealBattleDonationUi,
} from "./battle-donation-sync";
import type { AppState, Donor, MealBattleState } from "@/types";
import { defaultState } from "@/lib/state";
import {
  assignMealBattleMemberTeamState,
  getMealBattleMemberTeam,
  getMealBattleTeamRosterSummary,
} from "./meal-battle-donation";

describe("recalculateMealParticipantScoresFromDonors", () => {
  it("sums raw donation amounts when team battle uses raw score", () => {
    const mealBattle: MealBattleState = {
      participants: [
        {
          memberId: "m1",
          name: "A",
          score: 0,
          goal: 100,
          color: "#f00",
          donationLinkActive: true,
          donationLinkStartedAt: 1,
        },
      ],
      memberGaugeColors: {},
      overlayTitle: "식사 대전",
      currentMission: "",
      totalGoal: 100,
      timerTheme: "default",
      timerSize: 36,
      missionBubbleBg: "#9333ea",
      missionBubbleTextColor: "#ffffff",
      gaugeTrackBg: "#111",
      gaugeTrackBorderColor: "#333",
      gaugeFillColor: "#22c55e",
      scoreTextColor: "#fff",
      nameTagBg: "#ff0",
      nameTagTextColor: "#000",
      showPanelBorder: false,
      panelBorderColor: "#fff",
      showGaugeTrackBorder: false,
      teamBattleEnabled: true,
      teamAName: "A",
      teamBName: "B",
      teamAGoal: 0,
      teamBGoal: 0,
      teamAMemberIds: [],
      teamBMemberIds: [],
      teamAColor: "#2563eb",
      teamBColor: "#dc2626",
      gaugeEffects: {
        critical: true,
        floatingScore: true,
        rankUp: true,
        timerTension: true,
        gaugeMotion: true,
      },
    };
    const donors: Donor[] = [
      { id: "d1", name: "x", amount: 50_000, memberId: "m1", at: 2_000, target: "toon" },
      { id: "d2", name: "y", amount: 141_000, memberId: "m1", at: 3_000, target: "account" },
    ];
    const out = recalculateMealParticipantScoresFromDonors(mealBattle, donors);
    expect(out[0]?.score).toBe(191_000);
  });

  it("reset ignores donations before the stamp and keeps later ones", () => {
    const mealBattle: MealBattleState = {
      participants: [
        {
          memberId: "m1",
          name: "A",
          score: 191_000,
          goal: 100,
          color: "#f00",
          donationLinkActive: true,
          donationLinkStartedAt: 1,
        },
        {
          memberId: "m2",
          name: "B",
          score: 40_000,
          goal: 100,
          color: "#00f",
          donationLinkActive: false,
          donationLinkStartedAt: 1,
        },
      ],
      memberGaugeColors: {},
      overlayTitle: "식사 대전",
      currentMission: "",
      totalGoal: 100,
      timerTheme: "default",
      timerSize: 36,
      missionBubbleBg: "#9333ea",
      missionBubbleTextColor: "#ffffff",
      gaugeTrackBg: "#111",
      gaugeTrackBorderColor: "#333",
      gaugeFillColor: "#22c55e",
      scoreTextColor: "#fff",
      nameTagBg: "#ff0",
      nameTagTextColor: "#000",
      showPanelBorder: false,
      panelBorderColor: "#fff",
      showGaugeTrackBorder: false,
      teamBattleEnabled: true,
      teamAName: "A",
      teamBName: "B",
      teamAGoal: 0,
      teamBGoal: 0,
      teamAMemberIds: ["m1"],
      teamBMemberIds: ["m2"],
      teamAColor: "#2563eb",
      teamBColor: "#dc2626",
      gaugeEffects: {
        critical: true,
        floatingScore: true,
        rankUp: true,
        timerTension: true,
        gaugeMotion: true,
      },
    };
    const resetAt = 10_000;
    const reset = resetMealBattleDonationUi(mealBattle, resetAt);
    expect(reset.participants[0]?.score).toBe(0);
    expect(reset.participants[0]?.donationLinkStartedAt).toBe(resetAt);
    expect(reset.participants[1]?.score).toBe(0);
    expect(reset.participants[1]?.donationLinkStartedAt).toBe(1);
    const donors: Donor[] = [
      { id: "old", name: "x", amount: 191_000, memberId: "m1", at: 5_000, target: "toon" },
      { id: "next", name: "y", amount: 3_000, memberId: "m1", at: 11_000, target: "account" },
    ];
    const out = recalculateMealParticipantScoresFromDonors(reset, donors);
    expect(out[0]?.score).toBe(3_000);
    expect(out[1]?.score).toBe(0);
  });

  it("applies only later donations for the chosen members", () => {
    const fromAt = 10_000;
    const applied = applyMealBattleDonationsFromTime(
      {
        participants: [
          {
            memberId: "m1",
            name: "A",
            score: 191_000,
            goal: 100,
            color: "#f00",
            donationLinkActive: false,
            donationLinkStartedAt: 1,
          },
          {
            memberId: "m2",
            name: "B",
            score: 40_000,
            goal: 100,
            color: "#00f",
            donationLinkActive: false,
            donationLinkStartedAt: 1,
          },
        ],
        memberGaugeColors: {},
        overlayTitle: "식사 대전",
        currentMission: "",
        totalGoal: 100,
        timerTheme: "default",
        timerSize: 36,
        missionBubbleBg: "#9333ea",
        missionBubbleTextColor: "#ffffff",
        gaugeTrackBg: "#111",
        gaugeTrackBorderColor: "#333",
        gaugeFillColor: "#22c55e",
        scoreTextColor: "#fff",
        nameTagBg: "#ff0",
        nameTagTextColor: "#000",
        showPanelBorder: false,
        panelBorderColor: "#fff",
        showGaugeTrackBorder: false,
        teamBattleEnabled: true,
        teamAName: "A",
        teamBName: "B",
        teamAGoal: 0,
        teamBGoal: 0,
        teamAMemberIds: ["m1"],
        teamBMemberIds: ["m2"],
        teamAColor: "#2563eb",
        teamBColor: "#dc2626",
        gaugeEffects: {
          critical: true,
          floatingScore: true,
          rankUp: true,
          timerTension: true,
          gaugeMotion: true,
        },
      },
      [
        { id: "old", name: "x", amount: 191_000, memberId: "m1", at: 5_000, target: "toon" },
        { id: "next", name: "y", amount: 3_000, memberId: "m1", at: 11_000, target: "account" },
        { id: "b", name: "z", amount: 50_000, memberId: "m2", at: 12_000, target: "toon" },
      ],
      { fromAt, memberIds: ["m1"] }
    );
    expect(applied.participants[0]?.donationLinkActive).toBe(true);
    expect(applied.participants[0]?.donationLinkStartedAt).toBe(fromAt);
    expect(applied.participants[0]?.score).toBe(3_000);
    expect(applied.participants[1]?.score).toBe(40_000);
    expect(applied.participants[1]?.donationLinkActive).toBe(false);
  });

  it("round-trips the datetime-local input", () => {
    const ms = Date.parse("2026-10-07T09:26:00.000Z");
    expect(parseMealBattleFromAtInput(formatMealBattleFromAtInput(ms))).toBe(ms);
  });
});

describe("enableMealBattleDonationSync", () => {
  it("preserves existing donationLinkStartedAt on re-enable", () => {
    const base = defaultState() as AppState;
    const state: AppState = {
      ...base,
      mealBattle: {
        ...base.mealBattle,
        participants: [
          {
            memberId: "m1",
            name: "A",
            score: 10,
            goal: 100,
            color: "#f00",
            donationLinkActive: true,
            donationLinkStartedAt: 1_000,
          },
        ],
      },
      donors: [],
    };
    const out = enableMealBattleDonationSync(state, {
      recalculateFromDonors: false,
      startedAt: 9_999,
    });
    expect(out.mealBattle.participants[0]?.donationLinkStartedAt).toBe(1_000);
  });
});

describe("meal battle Team A / B assignment helpers", () => {
  it("assigns ON member to team A or B, auto-enables teamBattleEnabled, and moves cleanly between teams", () => {
    const base: MealBattleState = {
      ...defaultState().mealBattle,
      teamBattleEnabled: false,
      participants: [
        { memberId: "m1", name: "수린", score: 0, goal: 100, color: "#60a5fa", donationLinkActive: true },
        { memberId: "m2", name: "진아", score: 0, goal: 100, color: "#f87171", donationLinkActive: true },
        { memberId: "m3", name: "제킹", score: 0, goal: 100, color: "#34d399", donationLinkActive: true },
      ],
      teamAMemberIds: [],
      teamBMemberIds: [],
    };

    // m1 → A팀 지정 시 teamBattleEnabled 자동 활성화
    const step1 = assignMealBattleMemberTeamState(base, "m1", "A");
    expect(step1.teamBattleEnabled).toBe(true);
    expect(getMealBattleMemberTeam(step1, "m1")).toBe("A");
    expect(step1.teamAMemberIds).toEqual(["m1"]);
    expect(step1.teamBMemberIds).toEqual([]);

    // m1을 B팀으로 이동 시 A팀에서 제거되고 B팀에 추가
    const step2 = assignMealBattleMemberTeamState(step1, "m1", "B");
    expect(getMealBattleMemberTeam(step2, "m1")).toBe("B");
    expect(step2.teamAMemberIds).toEqual([]);
    expect(step2.teamBMemberIds).toEqual(["m1"]);

    // m2 → A팀 추가 후 인원 요약 확인 (A=1명, B=1명, 미배정=1명)
    const step3 = assignMealBattleMemberTeamState(step2, "m2", "A");
    expect(getMealBattleTeamRosterSummary(step3)).toMatchObject({
      teamACount: 1,
      teamBCount: 1,
      unassignedCount: 1,
    });

    // 참가 OFF 시 teamBattleEnabled를 강제 변경하지 않고 양 팀에서 제거
    const step4 = assignMealBattleMemberTeamState(
      { ...step3, teamBattleEnabled: false },
      "m1",
      "",
      { autoEnableTeamBattle: false }
    );
    expect(step4.teamBattleEnabled).toBe(false);
    expect(getMealBattleMemberTeam(step4, "m1")).toBe("");
    expect(step4.teamBMemberIds).toEqual([]);
  });
});
