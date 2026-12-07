import { describe, expect, it } from "vitest";
import { appendSettlementRecord } from "@/lib/settlement";
import {
  applyLastResetContributionToState,
  applyMultipleRoundsContributionToState,
  applyRoundContributionToState,
  loadLastResetContributionSnapshot,
  saveLastResetContributionSnapshot,
} from "@/lib/settlement-contribution-restore";
import { applySettlementResetToState } from "@/lib/settlement-reset-apply";
import { applyDonationToAppState } from "@/domain/contribution/apply-donation.usecases";
import { mergeStatePreservingDonorsUntilSettlementReset } from "@/domain/merge/apply-6branches.all";
import { resolveMemberContributionTotal } from "@/domain/sync/sync-repair-1pass";
import {
  applyOverlayDonationDisplayTotals,
  isRestoredContributionLog,
} from "@/lib/overlay-donation-aggregate";
import { projectStateForGetPick, STATE_PICK_OVERLAY_DONORS } from "@/lib/state-api-pick";
import { buildOverlayRankedMembers } from "@/lib/utils";
import { defaultState } from "@/lib/state";
import type { AppState, Member } from "@/types";

describe("누적 기여도 복원 및 생방송 합산 검증", () => {
  it("정산 리셋 → 회차 누적 기여도 복원 → 서버 병합 → 생방송 후원 유입 시 복원분+세션분이 정확히 합산되고 누적/세션 순위가 분리된다", () => {
    const baseState: AppState = {
      ...defaultState(),
      members: [
        { id: "m1", name: "자키", account: 1_000_000, toon: 0, contribution: 460_000 },
        { id: "m2", name: "열음", account: 200_000, toon: 0, contribution: 20_000 },
        { id: "m3", name: "초화", account: 0, toon: 0, contribution: 0 },
      ],
      donors: [],
      contributionLogs: [],
      contributionFormula: {
        accountWeightPct: 10,
        toonWeightPct: 10,
      },
      updatedAt: 1_000,
    };

    const round1Record = appendSettlementRecord(
      "1회차 정산",
      baseState.members,
      0.7,
      0.6,
      0.033,
      undefined,
      undefined,
      "test_user",
      undefined,
      { saveRoundContribution: true }
    );
    expect(round1Record.roundContributionSnapshot?.["m1"]).toBe(460_000);
    expect(round1Record.roundContributionSnapshot?.["m2"]).toBe(20_000);

    // 1. 정산 리셋
    const afterReset = applySettlementResetToState(baseState, {
      mode: "keep",
      resetAt: 10_000,
    });
    expect(afterReset.members.every((m) => m.contribution === 0)).toBe(true);

    // 2. 지난 회차 누적 기여도 복원 + 서버 저장 병합 시뮬레이션
    const restored = applyRoundContributionToState(afterReset, round1Record, {
      applyToStandardExcel: true,
      applyToPongdangExcel: false,
    });
    const afterServerPersist = mergeStatePreservingDonorsUntilSettlementReset(
      restored.nextState,
      afterReset
    );
    expect(afterServerPersist.members.find((m) => m.id === "m1")?.contribution).toBe(460_000);
    expect(afterServerPersist.members.find((m) => m.id === "m2")?.contribution).toBe(20_000);
    expect(afterServerPersist.members.find((m) => m.id === "m3")?.contribution).toBe(0);

    // 3. 생방송 중 실시간 후원 유입 (10% 공식: m1 100,000원→10,000점 / m3 500,000원→50,000점)
    const d1 = applyDonationToAppState(afterServerPersist, {
      id: "live_d1",
      provider: "toonation",
      externalId: "ext_live_d1",
      donorName: "팬1",
      amount: 100_000,
      target: "toon",
      memberId: "m1",
      manualAssignMemberId: "m1",
      at: new Date(Date.now() + 1_000).toISOString(),
      status: "processed",
    });
    expect(d1.ok).toBe(true);
    if (!d1.ok) return;

    const d2 = applyDonationToAppState(d1.state, {
      id: "live_d2",
      provider: "bank",
      externalId: "ext_live_d2",
      donorName: "팬2",
      amount: 500_000,
      target: "account",
      memberId: "m3",
      manualAssignMemberId: "m3",
      at: new Date(Date.now() + 2_000).toISOString(),
      status: "processed",
    });
    expect(d2.ok).toBe(true);
    if (!d2.ok) return;

    const liveState = d2.state;
    // 누적 기여도 = 복원분 + 이번 방송 실시간 후원 기여도 (복원분에 10% 중복 계산 없음)
    expect(liveState.members.find((m) => m.id === "m1")?.contribution).toBe(470_000);
    expect(liveState.members.find((m) => m.id === "m2")?.contribution).toBe(20_000);
    expect(liveState.members.find((m) => m.id === "m3")?.contribution).toBe(50_000);

    // 4. 오버레이 GET pick 전달 후 누적 vs 이번 방송 분리 검증
    const overlayWire = projectStateForGetPick(liveState, STATE_PICK_OVERLAY_DONORS) as AppState;
    const sessionLogs = (overlayWire.contributionLogs || []).filter(
      (l) => !isRestoredContributionLog(l)
    );
    const getCumulative = (m: Member) =>
      resolveMemberContributionTotal(m.id, {
        donors: overlayWire.donors || [],
        contributionLogs: overlayWire.contributionLogs || [],
        contributionFormula: overlayWire.contributionFormula,
      });
    const getSessionOnly = (m: Member) =>
      resolveMemberContributionTotal(m.id, {
        donors: overlayWire.donors || [],
        contributionLogs: sessionLogs,
        contributionFormula: overlayWire.contributionFormula,
      });

    expect(getCumulative(liveState.members[0]!)).toBe(470_000);
    expect(getSessionOnly(liveState.members[0]!)).toBe(10_000);
    expect(getCumulative(liveState.members[2]!)).toBe(50_000);
    expect(getSessionOnly(liveState.members[2]!)).toBe(50_000);

    // 누적 기여도 순위: m1(47만) > m3(5만) > m2(2만)
    const rankedCumulative = buildOverlayRankedMembers(
      overlayWire.members,
      {},
      undefined,
      overlayWire.members,
      getCumulative,
      "contribution"
    );
    expect(rankedCumulative.map((r) => r.m.id)).toEqual(["m1", "m3", "m2"]);

    // 이번 방송 기여도 순위: m3(5만) > m1(1만) > m2(0)
    const rankedSession = buildOverlayRankedMembers(
      overlayWire.members,
      {},
      undefined,
      overlayWire.members,
      getSessionOnly,
      "sessionContribution"
    );
    expect(rankedSession.map((r) => r.m.id)).toEqual(["m3", "m1", "m2"]);
  });

  it("직전 리셋 스냅샷 복원 후 일반 엑셀표·퐁당퐁당 엑셀표 모두 생방송 시그/후원이 합산된다", () => {
    const now = Date.now();
    const preReset: AppState = {
      ...defaultState(),
      members: [
        { id: "m1", name: "자키", account: 0, toon: 0, contribution: 460_000 },
        { id: "m2", name: "열음", account: 0, toon: 0, contribution: 80_000 },
      ],
    };

    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storage[k] ?? null,
        setItem: (k: string, v: string) => {
          storage[k] = v;
        },
        removeItem: (k: string) => {
          delete storage[k];
        },
      },
    };

    try {
      saveLastResetContributionSnapshot(preReset, "u_live");
      const snap = loadLastResetContributionSnapshot("u_live");
      expect(snap?.contributions["m1"]).toBe(460_000);

      const resetState = applySettlementResetToState(preReset, {
        mode: "keep",
        resetAt: now - 5_000,
      });

      const restored = applyLastResetContributionToState(resetState, snap!, {
        applyToStandardExcel: true,
        applyToPongdangExcel: true,
      });

      const withLiveSigState: AppState = {
        ...restored.nextState,
        donors: [
          {
            id: "pd_live_1",
            name: "팬A",
            amount: 77_000,
            memberId: "m1",
            at: now + 100,
            target: "toon",
            sigPrice: 77_000,
            isSigCredit: true,
            contributionPoints: 77_000,
          },
        ],
        rouletteState: {
          ...restored.nextState.rouletteState,
          isRolling: false,
          phase: "CONFIRMED",
          selectedSigs: [
            {
              id: "sig_77",
              name: "시그77",
              price: 77_000,
              imageUrl: "",
              maxCount: 10,
              soldCount: 1,
              isRolling: false,
              isActive: true,
            },
          ],
          historyLogs: [
            {
              id: "rl_log_1",
              sessionId: "s1",
              timestamp: now + 100,
              phase: "CONFIRMED",
              selectedSigIds: ["sig_77"],
              oneShotPrice: 77_000,
              totalPrice: 77_000,
              selectedSigs: [
                {
                  id: "sig_77",
                  name: "시그77",
                  price: 77_000,
                  imageUrl: "",
                  maxCount: 10,
                  soldCount: 1,
                  isRolling: false,
                  isActive: true,
                },
              ],
            },
          ],
        },
      };

      // 일반 엑셀표: 복원 460,000 + 생방송 77,000 = 537,000
      const stdCumulative = resolveMemberContributionTotal("m1", withLiveSigState);
      expect(stdCumulative).toBe(537_000);

      // 퐁당퐁당 엑셀표: 복원 수동보정 460,000 + 생방송 777시그 77,000 = 537,000
      const pongdangDisplay = applyOverlayDonationDisplayTotals(withLiveSigState, {
        day777Calc: true,
        pongdangManualMode: true,
      });
      expect(pongdangDisplay.members.find((m) => m.id === "m1")?.contribution).toBe(537_000);
    } finally {
      (globalThis as unknown as { window: unknown }).window = origWindow;
    }
  });

  it("여러 과거 정산 회차(1화+2화+3화)를 동시에 선택해 불러오면 멤버별 기여도가 합산 복원된다", () => {
    const baseState: AppState = {
      ...defaultState(),
      members: [
        { id: "m1", name: "진아", account: 0, toon: 0, contribution: 0, operating: false },
        { id: "m2", name: "수린", account: 0, toon: 0, contribution: 0, operating: false },
      ],
    };

    const rounds = [
      {
        id: "r1",
        title: "1화",
        createdAt: 1000,
        members: [],
        roundContributionSnapshot: { m1: 100_000, m2: 200_000 },
      },
      {
        id: "r2",
        title: "2화",
        createdAt: 2000,
        members: [],
        roundContributionSnapshot: { m1: 50_000 },
      },
      {
        id: "r3",
        title: "3화",
        createdAt: 3000,
        members: [],
        roundContributionSnapshot: { m1: 25_000, m2: 300_000 },
      },
    ] as unknown as Parameters<typeof applyMultipleRoundsContributionToState>[1];

    const restored = applyMultipleRoundsContributionToState(baseState, rounds, {
      applyToStandardExcel: true,
      applyToPongdangExcel: false,
    });

    expect(restored.restoredCount).toBe(2);
    expect(restored.restoredTotal).toBe(675_000);
    expect(restored.nextState.members.find((m) => m.id === "m1")?.contribution).toBe(175_000);
    expect(restored.nextState.members.find((m) => m.id === "m2")?.contribution).toBe(500_000);
    expect(resolveMemberContributionTotal("m1", restored.nextState)).toBe(175_000);
    expect(resolveMemberContributionTotal("m2", restored.nextState)).toBe(500_000);
  });
});
