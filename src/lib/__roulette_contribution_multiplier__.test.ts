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

  it("handles full broadcast cumulative flow: R1(1~3x, zubzub OFF) -> R3(2x burning via TOONA or 200% formula + zubzub = 3x)", () => {
    const baseState = makeBaseState();

    // 1라운드: TOONA 1배, 2배, 3배 룰렛 (대표 줍줍 OFF)
    const r1Events = [
      sanitizeDonationEventFromIngestBody({
        id: "toon:r1:1",
        provider: "toon",
        externalId: "ext-r1-1",
        donorName: "팬A",
        playerName: "자키",
        amount: 10000,
        at: "2026-12-16T01:00:00.000Z",
        target: "toon",
        contributionPoints: 10000,
        rouletteContributionMultiplier: 1,
      })!,
      sanitizeDonationEventFromIngestBody({
        id: "toon:r1:2",
        provider: "toon",
        externalId: "ext-r1-2",
        donorName: "팬B",
        playerName: "자키",
        amount: 10000,
        at: "2026-12-16T01:01:00.000Z",
        target: "toon",
        contributionPoints: 20000,
        rouletteContributionMultiplier: 2,
      })!,
      sanitizeDonationEventFromIngestBody({
        id: "toon:r1:3",
        provider: "toon",
        externalId: "ext-r1-3",
        donorName: "팬C",
        playerName: "자키",
        amount: 10000,
        at: "2026-12-16T01:02:00.000Z",
        target: "toon",
        contributionPoints: 30000,
        rouletteContributionMultiplier: 3,
      })!,
    ];

    let st = baseState;
    for (const ev of r1Events) {
      const res = applyDonationToAppState(st, ev);
      expect(res.ok).toBe(true);
      if (res.ok) st = res.state;
    }
    // R1 누적: 실정산 30,000원, 기여도 60,000 (10k + 20k + 30k)
    expect(st.members[0]!.toon).toBe(30000);
    expect(st.members[0]!.contribution).toBe(60000);

    // 3라운드 케이스 A: TOONA 2배 버닝 + 줍줍 2배 설정(+1배 보너스) => 총 3배 확정
    const r3Toona = sanitizeDonationEventFromIngestBody({
      id: "toon:r3:a",
      provider: "toon",
      externalId: "ext-r3-a",
      donorName: "팬D",
      playerName: "자키",
      amount: 50000,
      at: "2026-12-16T03:00:00.000Z",
      target: "toon",
      contributionPoints: 100000, // TOONA 2배
      rouletteContributionMultiplier: 2,
    })!;
    const r3a = applyDonationToAppState(st, r3Toona);
    expect(r3a.ok).toBe(true);
    if (!r3a.ok) return;
    st = r3a.state;

    const r3aZub = createZubzubBonusContributionLog(
      "zq_r3a",
      "m1",
      50000, // multiplier 2 => +1배(50,000) 보너스
      "버닝시그",
      Date.now(),
      { doubleContribution: true, multiplier: 2, baseSigPrice: 50000 }
    );
    st = syncMemberTotalsFromDonors({ ...st, contributionLogs: [r3aZub] });
    // 누적 실정산 80,000원, 기여도 60,000 + 100,000 + 50,000 = 210,000 (R3 증가분 = 150,000 = 정확히 3배!)
    expect(st.members[0]!.toon).toBe(80000);
    expect(st.members[0]!.contribution).toBe(210000);

    // 3라운드 케이스 B: TOONA 1배 + 별도 가중치(200%) 버닝 + 줍줍 2배 설정(+1배 보너스) => 총 3배 확정
    const r3bState = {
      ...st,
      contributionFormula: { accountWeightPct: 200, toonWeightPct: 200 },
    };
    const r3FormulaEvent = sanitizeDonationEventFromIngestBody({
      id: "toon:r3:b",
      provider: "toon",
      externalId: "ext-r3-b",
      donorName: "팬E",
      playerName: "자키",
      amount: 50000,
      at: "2026-12-16T03:05:00.000Z",
      target: "toon",
    })!;
    const r3b = applyDonationToAppState(r3bState, r3FormulaEvent);
    expect(r3b.ok).toBe(true);
    if (!r3b.ok) return;
    const r3bZub = createZubzubBonusContributionLog(
      "zq_r3b",
      "m1",
      50000, // +1배 보너스
      "버닝시그2",
      Date.now(),
      { doubleContribution: true, multiplier: 2, baseSigPrice: 50000 }
    );
    const r3bDone = syncMemberTotalsFromDonors({
      ...r3b.state,
      contributionLogs: [r3aZub, r3bZub],
    });
    // 누적 실정산 130,000원, 기여도 210,000 + 100,000(200%) + 50,000(줍줍) = 360,000 (R3b 증가분 = 150,000 = 정확히 3배!)
    expect(r3bDone.members[0]!.toon).toBe(130000);
    expect(r3bDone.members[0]!.contribution).toBe(360000);
  });

  it("verifies 3x zubzub multiplier warning when TOONA already sends 2x (becomes 4x total)", () => {
    const state = makeBaseState();
    const toona2x = sanitizeDonationEventFromIngestBody({
      id: "toon:r3:warn",
      provider: "toon",
      externalId: "ext-r3-warn",
      donorName: "팬F",
      playerName: "자키",
      amount: 50000,
      at: "2026-12-16T03:10:00.000Z",
      target: "toon",
      contributionPoints: 100000, // TOONA 2배
      rouletteContributionMultiplier: 2,
    })!;
    const applied = applyDonationToAppState(state, toona2x);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    // 줍줍 배율 3배 설정 시 보너스는 +2배(100,000) => 총 4배(200,000)
    const zub3x = createZubzubBonusContributionLog(
      "zq_warn3",
      "m1",
      100000,
      "버닝시그3",
      Date.now(),
      { doubleContribution: true, multiplier: 3, baseSigPrice: 50000 }
    );
    const done = syncMemberTotalsFromDonors({ ...applied.state, contributionLogs: [zub3x] });
    expect(done.members[0]!.toon).toBe(50000);
    expect(done.members[0]!.contribution).toBe(200000);
  });
});
