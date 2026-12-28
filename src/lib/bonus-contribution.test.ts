import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { AppState } from "@/types";
import {
  appendBonusContributionToState,
  computeMultiplierBonusAmount,
} from "@/lib/bonus-contribution";

describe("bonus-contribution helper", () => {
  it("computes price * (multiplier - 1) so 1x adds 0, 2x adds +1x, 3x adds +2x, 5x adds +4x", () => {
    expect(computeMultiplierBonusAmount(1000, 1)).toBe(0);
    expect(computeMultiplierBonusAmount(1000, 2)).toBe(1000);
    expect(computeMultiplierBonusAmount(1000, 3)).toBe(2000);
    expect(computeMultiplierBonusAmount(1000, 5)).toBe(4000);
  });

  it("appends bonus to contributionLogs and updates member.contribution without changing donors or account/toon", () => {
    const withDonor = {
      members: [
        { id: "m1", name: "채영", account: 0, toon: 0, contribution: 0 },
      ],
      donors: [
        {
          id: "d-1",
          name: "팬A",
          amount: 1000,
          memberId: "m1",
          target: "toon" as const,
          at: 1000,
        },
      ],
      contributionLogs: [],
      restroomLogs: [],
      forbiddenWords: [],
      sigInventory: [],
      sigSoldOutStampUrl: "",
      sigSalesMemberPresets: {},
      rouletteState: {},
      updatedAt: 1000,
    } as unknown as AppState;

    const { nextState, bonusAmount } = appendBonusContributionToState(withDonor, {
      logId: "sigrain_bonus_1",
      memberId: "m1",
      baseSigPrice: 1000,
      multiplier: 2,
      sigName: "제로투",
      sourceLabel: "시그 산성비",
      donorName: "팬A",
      at: 2000,
    });

    expect(bonusAmount).toBe(1000);
    expect(nextState.donors).toHaveLength(1);
    expect(nextState.donors[0]!.amount).toBe(1000);
    expect(nextState.contributionLogs).toHaveLength(1);
    expect(nextState.contributionLogs[0]!.amount).toBe(1000);

    const updatedMember = nextState.members.find((x) => x.id === "m1")!;
    expect(updatedMember.toon).toBe(1000);
    expect(updatedMember.account).toBe(0);
    expect(updatedMember.contribution).toBe(2000);
  });
});
