import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { sanitizeDonationEventFromIngestBody } from "@/lib/donation/din-ingest";
import {
  applyDonationToAppState,
  syncMemberTotalsFromDonors,
  updateDonorTargetInAppState,
} from "@/lib/donation/apply-donation-state";
import { createZubzubBonusContributionLog } from "@/lib/zubzub/zubzub-engine";
import type { AppState } from "@/types";

function makeBaseState(): AppState {
  return {
    version: 1,
    updatedAt: Date.now(),
    members: [
      { id: "m1", name: "자키", account: 0, toon: 0, contribution: 0 },
    ],
    donors: [],
    contributionFormula: { accountWeightPct: 100, toonWeightPct: 100 },
  } as unknown as AppState;
}

describe("roulette contribution multiplier integration", () => {
  it("preserves contributionPoints and roulette metadata in sanitizeDonationEventFromIngestBody", () => {
    const event = sanitizeDonationEventFromIngestBody({
      id: "bank:sms:d1",
      provider: "bank",
      externalId: "ext-1",
      donorName: "홍길동",
      playerName: "자키",
      amount: 10000,
      at: "2026-12-11T03:40:00.000Z",
      target: "account",
      sigPrice: 20000,
      isSigCredit: true,
      contributionPoints: 20000,
      rouletteLabel: "기여도 2배",
      rouletteTierName: "1만원대 룰렛",
      rouletteContributionMultiplier: 2,
    });

    expect(event).not.toBeNull();
    expect(event?.contributionPoints).toBe(20000);
    expect(event?.rouletteLabel).toBe("기여도 2배");
    expect(event?.rouletteTierName).toBe("1만원대 룰렛");
    expect(event?.rouletteContributionMultiplier).toBe(2);
  });

  it("applies multiplied contribution to member.contribution while keeping member.account raw amount", () => {
    const state = makeBaseState();
    const event = sanitizeDonationEventFromIngestBody({
      id: "bank:sms:d2",
      provider: "bank",
      externalId: "ext-2",
      donorName: "김철수",
      playerName: "자키",
      amount: 10000,
      at: "2026-12-11T03:45:00.000Z",
      target: "account",
      contributionPoints: 30000,
      rouletteLabel: "기여도 3배",
      rouletteContributionMultiplier: 3,
    })!;

    const applied = applyDonationToAppState(state, event);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const member = applied.state.members.find((m) => m.id === "m1")!;
    expect(member.account).toBe(10000);
    expect(member.contribution).toBe(30000);

    // 계좌 -> 투네 전환 시에도 배수(3배) 유지 + formula 반영
    const withCustomFormula = {
      ...applied.state,
      contributionFormula: { accountWeightPct: 100, toonWeightPct: 50 },
    };
    const switched = updateDonorTargetInAppState(withCustomFormula, applied.state.donors[0].id, "toon");
    expect(switched).not.toBeNull();
    const updatedMember = switched!.members.find((m) => m.id === "m1")!;
    expect(updatedMember.toon).toBe(10000);
    expect(updatedMember.contribution).toBe(15000); // 10000 * 50% * 3배
  });

  it("adds zubzub bonus contribution on top of toona roulette multiplier", () => {
    const state = makeBaseState();
    const event = sanitizeDonationEventFromIngestBody({
      id: "toon:roulette:z1",
      provider: "toon",
      externalId: "ext-z1",
      donorName: "마에스트라",
      playerName: "자키",
      amount: 31000,
      at: "2026-12-15T04:30:00.000Z",
      target: "toon",
      contributionPoints: 62000, // toona 2배
      rouletteLabel: "기여도 2배 UP!",
      rouletteContributionMultiplier: 2,
    })!;

    const applied = applyDonationToAppState(state, event);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    // 줍줍 2배 보너스(+1배 = +31,000) 추가
    const zubLog = createZubzubBonusContributionLog(
      "zq_1",
      "m1",
      31000,
      "띠띠빵빵",
      Date.now(),
      { doubleContribution: true, multiplier: 2, baseSigPrice: 31000 }
    );
    const withZub = syncMemberTotalsFromDonors({
      ...applied.state,
      contributionLogs: [zubLog],
    });
    const member = withZub.members.find((m) => m.id === "m1")!;
    expect(member.toon).toBe(31000);
    // toona 2배(62,000) + 줍줍 보너스(+31,000) = 93,000
    expect(member.contribution).toBe(93000);
  });
});
