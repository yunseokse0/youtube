import { describe, expect, it } from "vitest";
import type { AppState, ContributionLog, Donor, MealBattleState, Member, SigMatchSettings } from "@/types";
import { defaultState } from "@/lib/state";
import { normalizeMealBattleState } from "@/presentation/gauge-normalizer.presentation";
import {
  applyMealBattleDonationsFromTime,
  recalculateMealParticipantScoresFromDonors,
  resetMealBattleDonationUi,
  setSigMatchDonationCountFrom,
} from "@/lib/battle-donation-sync";
import {
  formatSigMatchGapLabel,
  formatSigMatchScoreLabel,
  getSigMatchRankings,
  resolveSigMatchManualAdjustSteps,
} from "@/lib/settlement-utils";
import { applyDonationToAppState, revertDonationFromAppState } from "@/domain/contribution/apply-donation.usecases";

const baseMembers: Member[] = [
  { id: "m_jaki", name: "자키", account: 0, toon: 0, contribution: 0 },
  { id: "m_surin", name: "수린", account: 0, toon: 0, contribution: 0 },
];

function makeMealBattle(overrides: Partial<MealBattleState> = {}): MealBattleState {
  return {
    ...defaultState().mealBattle,
    teamBattleEnabled: true,
    scoreUsesRawDonationAmount: true,
    participants: [
      {
        memberId: "m_surin",
        name: "수린",
        score: 0,
        goal: 500_000,
        color: "#22c55e",
        donationLinkActive: true,
        donationLinkStartedAt: 1000,
      },
    ],
    ...overrides,
  };
}

function makeSigMatchSettings(overrides: Partial<SigMatchSettings> = {}): SigMatchSettings {
  return {
    ...defaultState().sigMatchSettings,
    isActive: true,
    scoringMode: "amount",
    donationLinks: {
      m_surin: { active: true, startedAt: 1000 },
    },
    ...overrides,
  };
}

describe("대전 게이지 옵션 (금액 vs 기여도 · 줍줍 반영 · 777 반영)", () => {
  const sampleDonors: Donor[] = [
    // 일반 계좌 후원 100,000원 (계좌 2배 공식 적용 시 contributionPoints = 200,000)
    {
      id: "d_acc",
      name: "팬A",
      amount: 100_000,
      contributionPoints: 200_000,
      memberId: "m_surin",
      target: "account",
      at: 2000,
    },
    // 777랜덤 77,700원 (당첨 시그 '루니솔라' 단가 75,000원)
    {
      id: "d_777",
      name: "마에스트라",
      amount: 77_700,
      contributionPoints: 77_700,
      sigPrice: 75_000,
      actualSigName: "루니솔라",
      matchedSigName: "랜덤시그",
      isRandomSig: true,
      isSigCredit: true,
      memberId: "m_surin",
      target: "toon",
      at: 3000,
    },
    // 미추첨 대기중 777랜덤 (sigPrice 미정 -> includeDay777=true면 0원 처리)
    {
      id: "d_777_pending",
      name: "대기팬",
      amount: 77_700,
      contributionPoints: 77_700,
      matchedSigName: "랜덤시그",
      isRandomSig: true,
      memberId: "m_surin",
      target: "toon",
      at: 4000,
    },
  ];

  const sampleLogs: ContributionLog[] = [
    // 줍줍 2배 보너스 +77,700
    {
      id: "zubzub_bonus_q1",
      memberId: "m_surin",
      amount: 77_700,
      baseSigPrice: 77_700,
      multiplier: 2,
      delta: 1,
      donorName: "대표 시그 줍줍",
      note: "[대표 시그 줍줍] 랜덤시그 (+77,700점)",
      at: 3500,
      isZubzubBonus: true,
      zubzubQueueId: "q1",
    },
    // 일반 수동 기여도 +15,000
    {
      id: "cl_manual_1",
      memberId: "m_surin",
      amount: 15_000,
      delta: 1,
      donorName: "수동",
      note: "수동 기여도 추가",
      at: 3600,
    },
    // 퐁당퐁당 수동 기여도 +10,000 (cl_pd_ 접두사로 퐁당 전용 로그 식별)
    {
      id: "cl_pd_1",
      memberId: "m_surin",
      amount: 10_000,
      delta: 1,
      donorName: "퐁당수동",
      note: "[퐁당] 수동 보정",
      at: 3700,
    },
  ];

  it("1. 식사 대전: 기본(금액, 줍줍OFF, 777OFF) → 기여도 전환 → 줍줍 ON → 777 ON 조합별 계산이 정확하다", () => {
    // 1) 기본: 금액(100,000 + 77,700 + 77,700 = 255,400)
    const mbAmountOnly = makeMealBattle();
    expect(
      recalculateMealParticipantScoresFromDonors(mbAmountOnly, sampleDonors, {
        contributionLogs: sampleLogs,
      })[0]?.score
    ).toBe(255_400);

    // 2) 기여도 기준 (200,000 + 77,700 + 77,700 + 일반 수동 15,000 = 370,400)
    const mbContrib = makeMealBattle({ scoreMetric: "contribution" });
    expect(
      recalculateMealParticipantScoresFromDonors(mbContrib, sampleDonors, {
        contributionLogs: sampleLogs,
      })[0]?.score
    ).toBe(370_400);

    // 3) 기여도 + 줍줍 ON (370,400 + 줍줍 77,700 = 448,100)
    const mbContribZubzub = makeMealBattle({
      scoreMetric: "contribution",
      includeZubzub: true,
    });
    expect(
      recalculateMealParticipantScoresFromDonors(mbContribZubzub, sampleDonors, {
        contributionLogs: sampleLogs,
      })[0]?.score
    ).toBe(448_100);

    // 4) 기여도 + 줍줍 ON + 777 ON (계좌 200,000 + 당첨시그 75,000 + 미추첨 0 + 줍줍 77,700 + 일반수동 15,000 + 퐁당수동 10,000 = 377,700)
    const mbAllOn = makeMealBattle({
      scoreMetric: "contribution",
      includeZubzub: true,
      includeDay777: true,
    });
    expect(
      recalculateMealParticipantScoresFromDonors(mbAllOn, sampleDonors, {
        contributionLogs: sampleLogs,
      })[0]?.score
    ).toBe(377_700);

    // 5) 금액 + 777 ON (계좌 100,000 + 당첨시그 75,000 + 미추첨 0 + 퐁당수동 10,000 = 185,000)
    const mbAmount777 = makeMealBattle({
      scoreMetric: "amount",
      includeZubzub: false,
      includeDay777: true,
    });
    expect(
      recalculateMealParticipantScoresFromDonors(mbAmount777, sampleDonors, {
        contributionLogs: sampleLogs,
      })[0]?.score
    ).toBe(185_000);
  });

  it("2. 시그 대전: 금액 / 기여도 / 줍줍 반영 / 777 반영 옵션별 랭킹·포맷·스텝이 정확하다", () => {
    // 1) 기본 금액 모드 (100,000 + 77,700 + 77,700 = 255,400)
    expect(
      getSigMatchRankings(sampleDonors, baseMembers, makeSigMatchSettings(), {}, {}, {
        contributionLogs: sampleLogs,
      }).find((r) => r.memberId === "m_surin")?.score
    ).toBe(255_400);

    // 2) 기여도 모드 + 줍줍 ON + 777 ON (377,700)
    const sigContribAll = makeSigMatchSettings({
      scoringMode: "contribution",
      includeZubzub: true,
      includeDay777: true,
    });
    expect(
      getSigMatchRankings(sampleDonors, baseMembers, sigContribAll, {}, {}, {
        contributionLogs: sampleLogs,
      }).find((r) => r.memberId === "m_surin")?.score
    ).toBe(377_700);

    // 3) 건수 모드 + 줍줍 ON + 777 ON (미추첨 pending 제외 2건 + 줍줍 1건 = 3)
    const sigCountZubzub = makeSigMatchSettings({
      scoringMode: "count",
      countAllDonations: true,
      includeZubzub: true,
      includeDay777: true,
    });
    expect(
      getSigMatchRankings(sampleDonors, baseMembers, sigCountZubzub, {}, {}, {
        contributionLogs: sampleLogs,
      }).find((r) => r.memberId === "m_surin")?.score
    ).toBe(3);

    // 4) 라벨/수동 스텝은 기여도 모드에서도 금액과 동일하게 숫자 단위 적용
    expect(formatSigMatchScoreLabel(377_700, "contribution")).toBe("377,700");
    expect(formatSigMatchGapLabel(50_000, "contribution")).toBe("50,000");
    expect(resolveSigMatchManualAdjustSteps(sigContribAll)).toEqual({
      addStep: 10_000,
      deductStep: 10_000,
    });
  });

  it("3. 실시간 후원 반영/취소(applyDonationToAppState / revertDonationFromAppState)에도 식사 대전 옵션이 적용된다", () => {
    const baseState: AppState = {
      ...defaultState(),
      members: baseMembers,
      donors: [],
      donationSyncMode: "mealBattle",
      contributionFormula: { accountWeightPct: 200, toonWeightPct: 100 },
      mealBattle: makeMealBattle({
        scoreMetric: "contribution",
        includeDay777: true,
      }),
    };

    const applied = applyDonationToAppState(baseState, {
      id: "evt_acc_1",
      provider: "toonation",
      externalId: "ext_acc_1",
      donorName: "기여자",
      amount: 50_000,
      target: "account",
      memberId: "m_surin",
      at: new Date(5000).toISOString(),
      status: "processed",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    // 계좌 200% 가중치 공식 적용으로 contributionPoints=100,000 -> 식사 대전 점수 100,000
    expect(
      applied.state.mealBattle.participants.find((p) => p.memberId === "m_surin")?.score
    ).toBe(100_000);

    // 이어서 777랜덤(원금 77,700, 당첨 sigPrice 170,000) 반영 -> +170,000 = 270,000
    const applied777 = applyDonationToAppState(applied.state, {
      id: "evt_777_1",
      provider: "toonation",
      externalId: "ext_777_1",
      donorName: "랜덤팬",
      amount: 77_700,
      target: "toon",
      memberId: "m_surin",
      at: new Date(6000).toISOString(),
      status: "processed",
      isRandomSig: true,
      isSigCredit: true,
      matchedSigName: "랜덤시그",
      actualSigName: "HOTEL PARTY",
      sigPrice: 170_000,
    });
    expect(applied777.ok).toBe(true);
    if (!applied777.ok) return;
    expect(
      applied777.state.mealBattle.participants.find((p) => p.memberId === "m_surin")?.score
    ).toBe(270_000);

    // 777랜덤 건 취소 시 170,000 차감 -> 100,000 복원
    const reverted = revertDonationFromAppState(applied777.state, "evt_777_1");
    expect(
      reverted?.mealBattle.participants.find((p) => p.memberId === "m_surin")?.score
    ).toBe(100_000);
  });

  it("4. normalizeMealBattleState가 scoreMetric, includeZubzub, includeDay777 필드를 보존한다", () => {
    const normalized = normalizeMealBattleState({
      scoreMetric: "contribution",
      includeZubzub: true,
      includeDay777: true,
    });
    expect(normalized.scoreMetric).toBe("contribution");
    expect(normalized.includeZubzub).toBe(true);
    expect(normalized.includeDay777).toBe(true);

    const defaulted = normalizeMealBattleState({});
    expect(defaulted.scoreMetric).toBe("amount");
    expect(defaulted.includeZubzub).toBe(false);
    expect(defaulted.includeDay777).toBe(false);
  });

  it("5. 초기화 · 현재/특정 시각부터 책정 · 멤버 포함/배제(participantFilterActive, 라운드 컷오프 상속)가 정확히 동작한다", () => {
    const donors: Donor[] = [
      { id: "d_old", name: "옛팬", amount: 50_000, contributionPoints: 50_000, memberId: "m_jaki", target: "account", at: 1000 },
      { id: "d_new", name: "새팬", amount: 80_000, contributionPoints: 80_000, memberId: "m_surin", target: "toon", at: 5000 },
    ];
    const logs: ContributionLog[] = [
      { id: "zubzub_bonus_old", memberId: "m_surin", amount: 50_000, delta: 1, at: 1000, isZubzubBonus: true, zubzubQueueId: "q_old" },
      { id: "zubzub_bonus_new", memberId: "m_surin", amount: 80_000, delta: 1, at: 6000, isZubzubBonus: true, zubzubQueueId: "q_new" },
    ];

    // 1) 식사 대전 초기화 후 특정/현재 시각부터 책정 + 줍줍 반영
    const mb = makeMealBattle({ scoreMetric: "contribution", includeZubzub: true });
    const resetMb = resetMealBattleDonationUi(mb, 3000);
    expect(resetMb.participants[0]?.score).toBe(0);
    expect(resetMb.participants[0]?.donationLinkStartedAt).toBe(3000);

    const timedMb = applyMealBattleDonationsFromTime(mb, donors, {
      fromAt: 3000,
      contributionLogs: logs,
    });
    // 3000 이후 후원 80,000 + 줍줍 80,000 = 160,000 (1000 이전 줍줍 50,000 제외)
    expect(timedMb.participants[0]?.score).toBe(160_000);

    // 2) 시그 대전 전체 배제(participantFilterActive: true, participantMemberIds: []) 시 0명 표시
    const emptySigSettings = makeSigMatchSettings({
      participantMemberIds: [],
      participantFilterActive: true,
    });
    expect(getSigMatchRankings(donors, baseMembers, emptySigSettings, {}, {})).toEqual([]);

    // 3) 시그 대전 라운드 초기화(donationCountFromAt=3000) 후 m_jaki를 뒤늦게 참가시켜도 과거(at=1000) 후원이 유입되지 않는다
    const resetSig = setSigMatchDonationCountFrom(
      makeSigMatchSettings({ participantMemberIds: ["m_surin"], participantFilterActive: true }),
      ["m_surin"],
      3000
    );
    const afterAddingJaki: SigMatchSettings = {
      ...resetSig,
      participantMemberIds: ["m_surin", "m_jaki"],
      participantFilterActive: true,
    };
    const rankingsAfterAdd = getSigMatchRankings(donors, baseMembers, afterAddingJaki, {}, {}, {
      contributionLogs: logs,
    });
    expect(rankingsAfterAdd.find((r) => r.memberId === "m_jaki")?.score).toBe(0);
    expect(rankingsAfterAdd.find((r) => r.memberId === "m_surin")?.score).toBe(80_000);
  });
});
