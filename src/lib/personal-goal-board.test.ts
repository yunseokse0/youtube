import { describe, expect, it } from "vitest";
import type { AppState, Member } from "@/types";
import {
  PERSONAL_GOAL_BOARD_STATE_KEY,
  buildPersonalGoalBoardModel,
  buildPersonalGoalBoardPatch,
  formatPersonalGoalProgressLabel,
  normalizePersonalGoalBoardConfig,
  readPersonalGoalBoardConfigFromState,
  resolvePersonalGoalColumnCount,
} from "./personal-goal-board";

function makeMember(partial: Partial<Member> & { id: string; name: string }): Member {
  return {
    account: 0,
    toon: 0,
    contribution: 0,
    goal: 0,
    operating: false,
    ...partial,
  };
}

describe("personal-goal-board", () => {
  it("formats current/target(percent) accurately in full and short modes", () => {
    expect(formatPersonalGoalProgressLabel(1_709_300, 2_000_000, "full")).toBe(
      "1,709,300/2,000,000(85%)"
    );
    expect(formatPersonalGoalProgressLabel(2_500_000, 2_000_000, "full")).toBe(
      "2,500,000/2,000,000(125%)"
    );
    expect(formatPersonalGoalProgressLabel(1_700_000, 2_000_000, "short")).toBe(
      "170만/200만(85%)"
    );
    expect(formatPersonalGoalProgressLabel(30_000, 0, "full")).toBe("30,000/0(0%)");
  });

  it("persists and normalizes personalGoalBoardV1 in overlaySettings", () => {
    const base = {
      members: [],
      donors: [],
      overlaySettings: {},
    } as unknown as AppState;

    const patched = buildPersonalGoalBoardPatch(base, {
      theme: "neon",
      animationMode: "sweep",
      titleText: "1등 : 식사대전 순서결정 & 추가 기여도 +3000",
      defaultGoalAmount: 1_500_000,
      columns: 6,
      metric: "total",
      titlePosition: "bottom",
      titleSize: "lg",
    });

    const loaded = readPersonalGoalBoardConfigFromState(patched);
    expect(loaded.theme).toBe("neon");
    expect(loaded.animationMode).toBe("sweep");
    expect(loaded.titleText).toBe("1등 : 식사대전 순서결정 & 추가 기여도 +3000");
    expect(loaded.defaultGoalAmount).toBe(1_500_000);
    expect(loaded.columns).toBe(6);
    expect(loaded.titlePosition).toBe("bottom");
    expect(loaded.titleSize).toBe("lg");
    expect(
      (patched.overlaySettings as Record<string, unknown>)[PERSONAL_GOAL_BOARD_STATE_KEY]
    ).toBeDefined();

    const clamped = normalizePersonalGoalBoardConfig({
      theme: "invalid-theme" as any,
      animationMode: "invalid" as any,
      columns: 99,
      widthPx: 100,
    });
    expect(clamped.theme).toBe("classic");
    expect(clamped.animationMode).toBe("both");
    expect(clamped.columns).toBe(12);
    expect(clamped.widthPx).toBe(320);
  });

  it("uses individual member.goal when set and falls back to defaultGoalAmount when 0", () => {
    const state = {
      members: [
        makeMember({ id: "m1", name: "시엘", account: 1_709_300, goal: 1_500_000 }),
        makeMember({ id: "m2", name: "박지유", account: 862_300, toon: 0, goal: 0 }),
        makeMember({ id: "m_op", name: "운영비", account: 500_000, operating: true, goal: 1_000_000 }),
      ],
      overlaySettings: {
        [PERSONAL_GOAL_BOARD_STATE_KEY]: {
          defaultGoalAmount: 1_000_000,
          excludeOperating: true,
        },
      },
    } as unknown as AppState;

    const model = buildPersonalGoalBoardModel(state);
    expect(model.rows).toHaveLength(2);
    expect(model.rows[0].name).toBe("시엘");
    expect(model.rows[0].goal).toBe(1_500_000);
    expect(model.rows[0].fillPct).toBe(100);
    expect(Math.round(model.rows[0].rawPct)).toBe(114);
    expect(model.rows[0].achieved).toBe(true);

    expect(model.rows[1].name).toBe("박지유");
    expect(model.rows[1].goal).toBe(1_000_000);
    expect(model.rows[1].fillPct).toBeCloseTo(86.23, 2);
    expect(model.rows[1].achieved).toBe(false);

    expect(model.totalCurrent).toBe(2_571_600);
    expect(model.totalGoal).toBe(2_500_000);
    expect(model.totalPct).toBe(103);
  });

  it("supports fromAt time window filtering and metric switching", () => {
    const state = {
      members: [
        makeMember({ id: "m1", name: "멤버A", account: 100_000, toon: 200_000, contribution: 50_000, goal: 500_000 }),
      ],
      donors: [
        { id: "d1", memberId: "m1", name: "팬1", amount: 100_000, target: "account", at: 1_000 },
        { id: "d2", memberId: "m1", name: "팬2", amount: 200_000, target: "toon", at: 3_000 },
      ],
    } as unknown as AppState;

    const afterCutoff = buildPersonalGoalBoardModel(state, {
      configOverride: { fromAt: 2_000, metric: "total" },
    });
    expect(afterCutoff.rows[0].current).toBe(200_000);

    const toonOnly = buildPersonalGoalBoardModel(state, {
      configOverride: { metric: "toon" },
    });
    expect(toonOnly.rows[0].current).toBe(200_000);

    const contribOnly = buildPersonalGoalBoardModel(state, {
      configOverride: { metric: "contribution" },
    });
    expect(contribOnly.rows[0].current).toBe(50_000);

    // 0원 초기화 (현재 시간 이후만 누적: 이전 후원 1,000 / 3,000 모두 제외)
    const resetFromNow = buildPersonalGoalBoardModel(state, {
      configOverride: { fromAt: 5_000, metric: "total" },
    });
    expect(resetFromNow.rows[0].current).toBe(0);
    expect(resetFromNow.rows[0].fillPct).toBe(0);
    expect(resetFromNow.totalCurrent).toBe(0);

    // 연동 OFF (-1): 무조건 0원 고정
    const turnedOff = buildPersonalGoalBoardModel(state, {
      configOverride: { fromAt: -1, metric: "total" },
    });
    expect(turnedOff.rows[0].current).toBe(0);
    expect(turnedOff.totalCurrent).toBe(0);

    // 전체 기간 복원 (fromAt: 0)
    const fullRestored = buildPersonalGoalBoardModel(state, {
      configOverride: { fromAt: 0, metric: "total" },
    });
    expect(fullRestored.rows[0].current).toBe(300_000);
  });

  it("changes overlay sync signature when member goal or personalGoalBoardV1 fromAt updates", async () => {
    const { buildOverlaySyncSignature } = await import("./overlay-sync-signature");
    const base = {
      members: [makeMember({ id: "m1", name: "시엘", account: 100_000, goal: 500_000 })],
      donors: [],
      overlaySettings: {},
    } as unknown as AppState;

    const sig1 = buildOverlaySyncSignature(base);
    const sigGoalChanged = buildOverlaySyncSignature({
      ...base,
      members: [makeMember({ id: "m1", name: "시엘", account: 100_000, goal: 1_000_000 })],
    });
    expect(sigGoalChanged).not.toBe(sig1);

    const patchedFromAt = buildPersonalGoalBoardPatch(base, { fromAt: 123_456 });
    const sigFromAtChanged = buildOverlaySyncSignature(patchedFromAt);
    expect(sigFromAtChanged).not.toBe(sig1);
  });

  it("continues tracking current amount and percentage past 100% after goal achievement", () => {
    const state = {
      members: [
        makeMember({ id: "m1", name: "시엘", account: 1_000_000, toon: 500_000, goal: 1_000_000 }),
      ],
      donors: [
        { id: "d1", memberId: "m1", name: "팬A", amount: 1_000_000, target: "account", at: 2_000 },
        { id: "d2", memberId: "m1", name: "팬B", amount: 500_000, target: "toon", at: 3_000 },
        { id: "d3", memberId: "m1", name: "팬C", amount: 500_000, target: "account", at: 4_000 },
      ],
    } as unknown as AppState;

    const modelAfterExtra = buildPersonalGoalBoardModel(state, {
      configOverride: { fromAt: 1_500, metric: "total" },
    });
    expect(modelAfterExtra.rows[0].current).toBe(2_000_000);
    expect(modelAfterExtra.rows[0].goal).toBe(1_000_000);
    expect(modelAfterExtra.rows[0].rawPct).toBe(200);
    expect(modelAfterExtra.rows[0].fillPct).toBe(100);
    expect(modelAfterExtra.rows[0].achieved).toBe(true);
    expect(
      formatPersonalGoalProgressLabel(
        modelAfterExtra.rows[0].current,
        modelAfterExtra.rows[0].goal,
        "full"
      )
    ).toBe("2,000,000/1,000,000(200%)");
  });

  it("excludes members listed in personalGoalBoardV1.excludedMemberIds", () => {
    const state = {
      members: [
        makeMember({ id: "m1", name: "자키", account: 500_000, goal: 1_000_000 }),
        makeMember({ id: "m2", name: "수린", account: 800_000, goal: 1_000_000 }),
        makeMember({ id: "m3", name: "서유하", account: 300_000, goal: 1_000_000 }),
      ],
      overlaySettings: {
        [PERSONAL_GOAL_BOARD_STATE_KEY]: {
          excludedMemberIds: ["m1"],
        },
      },
    } as unknown as AppState;

    const model = buildPersonalGoalBoardModel(state);
    expect(model.rows.map((r) => r.name)).toEqual(["수린", "서유하"]);
    expect(model.totalCurrent).toBe(1_100_000);
    expect(model.totalGoal).toBe(2_000_000);
    expect(model.totalPct).toBe(55);
  });

  it("computes column count for 1/2/3 layoutRows presets and auto mode", () => {
    expect(resolvePersonalGoalColumnCount(6, { columns: 6, layoutRows: 0 })).toBe(6);
    expect(resolvePersonalGoalColumnCount(6, { columns: 6, layoutRows: 2 })).toBe(3);
    expect(resolvePersonalGoalColumnCount(6, { columns: 6, layoutRows: 3 })).toBe(2);
    expect(resolvePersonalGoalColumnCount(10, { columns: 6, layoutRows: 2 })).toBe(5);
    expect(resolvePersonalGoalColumnCount(10, { columns: 6, layoutRows: 3 })).toBe(4);
    expect(resolvePersonalGoalColumnCount(12, { columns: 6, layoutRows: 1 })).toBe(12);
    expect(resolvePersonalGoalColumnCount(12, { columns: 6, layoutRows: 2 })).toBe(6);
    expect(resolvePersonalGoalColumnCount(12, { columns: 6, layoutRows: 3 })).toBe(4);
  });

  it("normalizes and applies per-member gauge colors over defaults", () => {
    const base = {
      members: [
        makeMember({ id: "m1", name: "진아", account: 500_000, goal: 1_000_000 }),
        makeMember({ id: "m2", name: "수겸", account: 300_000, goal: 1_000_000 }),
      ],
      mealBattle: {
        memberGaugeColors: { m1: "#112233", m2: "#445566" },
      },
      overlaySettings: {},
    } as unknown as AppState;

    const patched = buildPersonalGoalBoardPatch(base, {
      layoutRows: 2,
      memberColors: {
        m1: "#F0A",
        m2: "not-a-color",
      },
    });

    const loaded = readPersonalGoalBoardConfigFromState(patched);
    expect(loaded.layoutRows).toBe(2);
    expect(loaded.memberColors).toEqual({ m1: "#ff00aa" });

    const model = buildPersonalGoalBoardModel(patched);
    expect(model.rows.find((r) => r.id === "m1")?.color).toBe("#ff00aa");
    expect(model.rows.find((r) => r.id === "m2")?.color).toBe("#445566");
  });

  it("supports vertical layoutDirection column resolution and customEntries add/exclude", () => {
    expect(
      resolvePersonalGoalColumnCount(6, { columns: 6, layoutRows: 1, layoutDirection: "vertical" })
    ).toBe(1);
    expect(
      resolvePersonalGoalColumnCount(6, { columns: 6, layoutRows: 2, layoutDirection: "vertical" })
    ).toBe(2);
    expect(
      resolvePersonalGoalColumnCount(6, { columns: 3, layoutRows: 0, layoutDirection: "vertical" })
    ).toBe(3);

    const state = {
      members: [
        makeMember({ id: "m1", name: "진아", account: 500_000, goal: 1_000_000 }),
      ],
      overlaySettings: {
        [PERSONAL_GOAL_BOARD_STATE_KEY]: {
          layoutDirection: "vertical",
          layoutRows: 1,
          widthPx: 360,
          customEntries: [
            { id: "custom-1", name: "단체 목표", current: 750_000, goal: 1_500_000, color: "#10b981" },
            { id: "custom-2", name: "숨김 목표", current: 100_000, goal: 500_000, excluded: true },
          ],
        },
      },
    } as unknown as AppState;

    const model = buildPersonalGoalBoardModel(state);
    expect(model.config.layoutDirection).toBe("vertical");
    expect(model.rows.map((r) => r.name)).toEqual(["단체 목표", "진아"]);
    expect(model.totalCurrent).toBe(1_250_000);
    expect(model.totalGoal).toBe(2_500_000);
    expect(model.totalPct).toBe(50);
  });

  it("ignores excel preset excludedMemberIds even if saved respectExcludedMembers was true", () => {
    const state = {
      members: [
        makeMember({ id: "m_rep", name: "자키", account: 0, goal: 1_000_000 }),
        makeMember({ id: "m_2", name: "진아", account: 0, goal: 4_000_000 }),
      ],
      overlayPresets: [
        { id: "p1", name: "기본", excludedMemberIds: ["m_rep"] },
      ],
      overlaySettings: {
        [PERSONAL_GOAL_BOARD_STATE_KEY]: {
          excludedMemberIds: [],
          respectExcludedMembers: true,
        },
      },
    } as unknown as AppState;

    const model = buildPersonalGoalBoardModel(state);
    expect(model.rows.map((r) => r.name)).toEqual(["자키", "진아"]);
  });

  it("sorts by goal_desc (highest target goal first)", () => {
    const state = {
      members: [
        makeMember({ id: "m1", name: "제킹", account: 0, goal: 2_000_000 }),
        makeMember({ id: "m2", name: "수린", account: 0, goal: 6_000_000 }),
        makeMember({ id: "m3", name: "진아", account: 0, goal: 4_000_000 }),
      ],
      overlaySettings: {
        [PERSONAL_GOAL_BOARD_STATE_KEY]: {
          sortMode: "goal_desc",
        },
      },
    } as unknown as AppState;

    const model = buildPersonalGoalBoardModel(state);
    expect(model.rows.map((r) => r.name)).toEqual(["수린", "진아", "제킹"]);
  });
});
