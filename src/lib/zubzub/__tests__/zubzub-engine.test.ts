import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { AppState, Member } from "@/types";
import type { DonationEvent } from "@/lib/donation/types";
import {
  isZubzubEnabled,
  findRepresentativeMember,
  isEligibleSigDonation,
  processZubzubDonationHook,
  revertOrCancelZubzubQueue,
} from "../zubzub-engine";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import {
  getRecentZubzubClaimEvent,
  recordRecentZubzubClaimEvent,
  resetInMemoryZubzubLastClaimForTests,
  resetInMemoryZubZubQueueForTests,
  getInMemoryZubZubQueueForTests,
  updateWaitingZubzubMultiplier,
} from "../zubzub-repo";
import { syncMemberTotalsFromDonors } from "@/domain/sync/sync-repair-1pass";
import { publishSseEvent } from "@/lib/sse-clients-hub";

// Mock saveAppStateForRoulette and publishSseEvent
vi.mock("@/app/api/roulette/edge-state-store", () => ({
  saveAppStateForRoulette: vi.fn(async (_uid, state) => ({ ok: true, state })),
}));

vi.mock("@/lib/sse-clients-hub", () => ({
  publishSseEvent: vi.fn(async () => {}),
}));

describe("대표 시그 줍줍(ZubZub) 엔진 및 원장 격리 테스트", () => {
  const userId = "test_user";

  const repMember: Member = {
    id: "m_rep",
    name: "자키(대표)",
    account: 100000,
    toon: 0,
    contribution: 100000,
  };

  const memberA: Member = {
    id: "m_jina",
    name: "진아",
    account: 50000,
    toon: 0,
    contribution: 50000,
  };

  const memberB: Member = {
    id: "m_surin",
    name: "수린",
    account: 30000,
    toon: 0,
    contribution: 30000,
  };

  let baseState: AppState;

  beforeEach(() => {
    vi.clearAllMocks();
    resetInMemoryZubZubQueueForTests();
    resetInMemoryZubzubLastClaimForTests();
    baseState = {
      members: [repMember, memberA, memberB],
      memberPositions: {
        m_rep: "대표",
        m_jina: "부장",
        m_surin: "과장",
      },
      memberPositionMode: "fixed",
      donors: [],
      contributionLogs: [],
      sigInventory: [
        { id: "sig_1", name: "NO BATIDÃO", price: 130000 },
        { id: "sig_2", name: "러브다이브", price: 50000 },
      ] as any,
      zubzubSettings: {
        enabled: true,
        minSigPrice: 50000,
        priorityMode: "fifo",
        representativeMemberId: "m_rep",
      },
      zubzubWaitingItems: [],
    };
  });

  it("1. 줍줍 활성화 및 대표 식별이 정상 작동한다", () => {
    expect(isZubzubEnabled(baseState)).toBe(true);
    const rep = findRepresentativeMember(baseState);
    expect(rep?.id).toBe("m_rep");
    expect(rep?.name).toBe("자키(대표)");
  });

  it("2. 대표 시그니처 후원 발생 시 줍줍 큐에 WAITING으로 적재된다", async () => {
    const repSigEvent = {
      id: "evt_rep_1",
      donorName: "팬클럽회장",
      amount: 130000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "NO BATIDÃO",
    } as any as DonationEvent;

    const result = await processZubzubDonationHook(userId, repSigEvent, baseState);
    expect(result.action).toBe("enqueued_waiting");

    if (result.action === "enqueued_waiting") {
      expect(result.queueItem.status).toBe("WAITING");
      expect(result.queueItem.bonusAmount).toBe(130000);
      expect(result.queueItem.sigName).toBe("NO BATIDÃO");
    }

    const waitings = getInMemoryZubZubQueueForTests(userId);
    expect(waitings.length).toBe(1);
    expect(waitings[0]?.status).toBe("WAITING");
  });

  it("3. 일반 멤버가 대표와 동일 금액(동일 시그) 후원 시 대기 중인 줍줍 큐를 획득한다", async () => {
    // 1) 먼저 대표 시그로 큐에 적재
    const repSigEvent = {
      id: "evt_rep_1",
      donorName: "팬클럽회장",
      amount: 130000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "NO BATIDÃO",
    } as any as DonationEvent;
    await processZubzubDonationHook(userId, repSigEvent, baseState);

    // 2) 진아(memberA)에게 동일 금액 130,000원 시그 후원 발생
    const memberSigEvent = {
      id: "evt_jina_1",
      donorName: "진아팬",
      amount: 130000,
      memberId: "m_jina",
      at: new Date().toISOString(),
      matchedSigName: "NO BATIDÃO",
    } as any as DonationEvent;

    const claimState: AppState = {
      ...baseState,
      donors: [
        {
          id: memberSigEvent.id,
          name: "진아팬",
          donorName: "진아팬",
          amount: 130000,
          memberId: "m_jina",
          target: "account",
          contributionPoints: 130000,
          at: Date.now(),
        },
      ],
    };
    const claimResult = await processZubzubDonationHook(userId, memberSigEvent, claimState);
    expect(claimResult.action).toBe("claimed");

    if (claimResult.action === "claimed") {
      expect(claimResult.queueItem.status).toBe("CLAIMED");
      expect(claimResult.queueItem.claimedByMemberId).toBe("m_jina");
      expect(claimResult.bonusDonor.amount).toBe(130000); // 대표 시그 금액 복제
      expect(claimResult.bonusDonor.donationExcluded).toBe(true); // 실정산 현금 제외!
      expect(claimResult.bonusDonor.contributionPoints).toBe(130000); // 2배 배율: 본인 1배 + 보너스 1배 = 총 2배
      expect(claimResult.contributionLog).toMatchObject({
        memberId: "m_jina",
        amount: 130000,
        isZubzubBonus: true,
      });
    }
    const savedState = vi.mocked(saveAppStateForRoulette).mock.lastCall?.[1];
    expect(savedState?.donors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "evt_jina_1",
          memberId: "m_jina",
          amount: 130000,
        }),
      ])
    );
    expect(savedState?.contributionLogs).toEqual(
      expect.arrayContaining([expect.objectContaining({ isZubzubBonus: true, amount: 130000 })])
    );
    expect(savedState?.members.find((member) => member.id === "m_jina")?.contribution).toBe(260000); // 130000 + 130000 = 총 2배!
    expect(vi.mocked(publishSseEvent)).toHaveBeenCalledWith(
      expect.objectContaining({ type: "state_updated", userId })
    );

    // 3) 대기 큐 확인: 이제 WAITING 큐가 0개여야 함
    const remainingWaitings = getInMemoryZubZubQueueForTests(userId).filter(
      (x) => x.status === "WAITING"
    );
    expect(remainingWaitings.length).toBe(0);
  });

  it("3-1. 금액이 다른 일반 멤버 시그는 대기 건을 획득하지 못하고 그대로 남는다", async () => {
    // 대표 130,000원 대기 적재
    await processZubzubDonationHook(
      userId,
      {
        id: "evt_rep_x",
        donorName: "팬클럽회장",
        amount: 130000,
        memberId: "m_rep",
        at: new Date().toISOString(),
        matchedSigName: "NO BATIDÃO",
      } as any as DonationEvent,
      baseState
    );

    // 진아가 50,000원 시그 후원 → 금액 불일치로 미획득
    const mismatch = await processZubzubDonationHook(
      userId,
      {
        id: "evt_jina_x",
        donorName: "진아팬",
        amount: 50000,
        memberId: "m_jina",
        at: new Date().toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      baseState
    );
    expect(mismatch.action).toBe("skipped");
    if (mismatch.action === "skipped") expect(mismatch.reason).toBe("no_waiting_queue");

    // 대기 건은 그대로 WAITING 유지
    const waitings = getInMemoryZubZubQueueForTests(userId).filter(
      (x) => x.status === "WAITING"
    );
    expect(waitings.length).toBe(1);
    expect(waitings[0]?.bonusAmount).toBe(130000);
  });

  it("4. ⭐️ 중요: 복제 보너스는 현금 정산(account, toon)에 0원이며, 랭킹 기여도(contribution)에만 가산된다", () => {
    // 진아에게 130,000원의 ZUBZUB_BONUS Donor 수동 주입
    const bonusDonor: any = {
      id: "zubzub_bonus_test",
      name: "[대표 줍줍] NO BATIDÃO",
      amount: 130000,
      memberId: "m_jina",
      at: Date.now(),
      donationExcluded: true, // 현금 제외 플래그
      contributionPoints: 130000, // 기여도 점수
      isZubzubBonus: true,
    };

    const stateWithBonus = {
      ...baseState,
      donors: [bonusDonor],
    };

    const synced = syncMemberTotalsFromDonors(stateWithBonus);
    const jinaSynced = synced.members.find((m) => m.id === "m_jina");

    // 진아의 기존 account는 0원이어야 함 (bonusDonor가 현금 계좌 정산에 더해지지 않음)
    expect(jinaSynced?.account).toBe(0);
    expect(jinaSynced?.toon).toBe(0);

    // 진아의 기여도 점수에는 130,000점이 정확히 반영되어야 함!
    expect(jinaSynced?.contribution).toBe(130000);
  });

  it("5. 큐에 대기 중인 대표 시그가 없을 때 일반 멤버 시그는 줍줍 스킵된다", async () => {
    const memberSigEvent = {
      id: "evt_jina_2",
      donorName: "진아팬",
      amount: 50000,
      memberId: "m_jina",
      at: new Date().toISOString(),
      matchedSigName: "러브다이브",
    } as any as DonationEvent;

    const result = await processZubzubDonationHook(userId, memberSigEvent, baseState);
    expect(result.action).toBe("skipped");
    if (result.action === "skipped") {
      expect(result.reason).toBe("no_waiting_queue");
    }
  });

  it("6. 수동 취소(Rollback) 시 큐 상태가 CANCELED로 바뀌고 가상 도너가 제거된다", async () => {
    // 1) 큐 추가 및 획득
    const repSigEvent = {
      id: "evt_rep_1",
      donorName: "팬클럽회장",
      amount: 130000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "NO BATIDÃO",
    } as any as DonationEvent;
    const enq = await processZubzubDonationHook(userId, repSigEvent, baseState);
    const queueId = (enq as any).queueItem.id;

    const memberSigEvent = {
      id: "evt_jina_1",
      donorName: "진아팬",
      amount: 130000,
      memberId: "m_jina",
      at: new Date().toISOString(),
      matchedSigName: "NO BATIDÃO",
    } as any as DonationEvent;
    const claimedRes = await processZubzubDonationHook(userId, memberSigEvent, baseState);
    const bonusDonor = (claimedRes as any).bonusDonor;

    const stateAfterClaim = {
      ...baseState,
      donors: [bonusDonor],
    };

    // 2) 관리자가 해당 건 취소(Revert)
    const revertRes = await revertOrCancelZubzubQueue(userId, queueId, stateAfterClaim);
    expect(revertRes.ok).toBe(true);
    expect(revertRes.newState?.donors?.length).toBe(0); // bonus donor 제거됨!

    const q = getInMemoryZubZubQueueForTests(userId).find((x) => x.id === queueId);
    expect(q?.status).toBe("CANCELED");
  });

  it("7. 줍줍 성공 시 SSE 외에도 폴링 보조용 최근 성공 이벤트(getRecentZubzubClaimEvent)가 기록된다", async () => {
    await processZubzubDonationHook(
      userId,
      {
        id: "evt_rep_lastclaim",
        donorName: "대표후원자",
        amount: 130000,
        memberId: "m_rep",
        at: new Date().toISOString(),
        matchedSigName: "NO BATIDÃO",
      } as any as DonationEvent,
      baseState
    );

    const claimed = await processZubzubDonationHook(
      userId,
      {
        id: "evt_jina_lastclaim",
        donorName: "진아후원자",
        amount: 130000,
        memberId: "m_jina",
        at: new Date().toISOString(),
        matchedSigName: "NO BATIDÃO",
      } as any as DonationEvent,
      baseState
    );
    expect(claimed.action).toBe("claimed");

    const recent = await getRecentZubzubClaimEvent(userId);
    expect(recent).not.toBeNull();
    expect(recent?.type).toBe("zubzub_claimed");
    expect(recent?.memberName).toBe("진아");
    expect(recent?.bonusAmount).toBe(130000);
    expect(recent?.queueItem.sigName).toBe("NO BATIDÃO");

    // 오래된(만료된) 테스트 이벤트는 폴링에서 재발동되지 않아야 함
    await recordRecentZubzubClaimEvent(userId, {
      queueItem: recent!.queueItem,
      memberId: "m_jina",
      memberName: "진아",
      bonusAmount: 130000,
      timestamp: Date.now() - 20_000,
    });
    expect(await getRecentZubzubClaimEvent(userId, 15_000)).toBeNull();
  });

  it("8. 기존 설정에 minSigPrice=50000이 남아 있어도 최소 금액 제한 없이 대표에게 터진 소액 시그(10,000원)가 적재·획득된다", async () => {
    const lowSigState: AppState = {
      ...baseState,
      sigInventory: [
        ...(baseState.sigInventory || []),
        { id: "sig_low", name: "미니시그", price: 10000 },
      ] as any,
      zubzubSettings: {
        enabled: true,
        minSigPrice: 50000,
        priorityMode: "fifo",
        representativeMemberId: "m_rep",
      },
    };

    const repLowSig = {
      id: "evt_rep_low_10k",
      donorName: "소액대표팬",
      amount: 10000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "미니시그",
    } as any as DonationEvent;

    const enq = await processZubzubDonationHook(userId, repLowSig, lowSigState);
    expect(enq.action).toBe("enqueued_waiting");
    if (enq.action === "enqueued_waiting") {
      expect(enq.queueItem.sigName).toBe("미니시그");
      expect(enq.queueItem.bonusAmount).toBe(10000);
    }

    const memberLowSig = {
      id: "evt_jina_low_10k",
      donorName: "소액진아팬",
      amount: 10000,
      memberId: "m_jina",
      at: new Date().toISOString(),
      matchedSigName: "미니시그",
    } as any as DonationEvent;

    const claimed = await processZubzubDonationHook(userId, memberLowSig, lowSigState);
    expect(claimed.action).toBe("claimed");
    if (claimed.action === "claimed") {
      expect(claimed.queueItem.bonusAmount).toBe(10000);
      expect(claimed.contributionLog.amount).toBe(10000);
    }
  });

  it("9. 대표에게 시그 단가와 무관한 일반 소액 채팅(1,000원)이 오거나 비대표 멤버에게 단독 시그가 터져도 줍줍에 적재되지 않는다", async () => {
    const stateWithLoveSig: AppState = {
      ...baseState,
      sigInventory: [
        { id: "sig_love", name: "사랑해시그", price: 50000 },
      ] as any,
    };

    // 1) 대표에게 1,000원 일반 텍스트에 '사랑해'가 들어가도 50,000원 시그로 오인 적재 금지
    const fakeSmallTextRep = {
      id: "evt_rep_fake_small_text",
      donorName: "일반후원자",
      amount: 1000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      message: "자키 대표님 사랑해",
    } as any as DonationEvent;
    const fakeRes = await processZubzubDonationHook(userId, fakeSmallTextRep, stateWithLoveSig);
    expect(fakeRes).toEqual({ action: "skipped", reason: "not_a_sig_donation" });

    // 2) 대기열 없이 비대표 멤버(진아)에게 시그가 터져도 줍줍 대기열에 적재되지 않음
    const nonRepSig = {
      id: "evt_jina_only_sig",
      donorName: "진아팬",
      amount: 50000,
      memberId: "m_jina",
      at: new Date().toISOString(),
      matchedSigName: "사랑해시그",
    } as any as DonationEvent;
    const nonRepRes = await processZubzubDonationHook(userId, nonRepSig, stateWithLoveSig);
    expect(nonRepRes).toEqual({ action: "skipped", reason: "no_waiting_queue" });
    expect(getInMemoryZubZubQueueForTests(userId)).toHaveLength(0);
  });

  it("10. 최소 시그가 11,000원일 때 10,000원 일반 텍스트 후원은 어떤 경로로도 줍줍에 책정되지 않고 11,000원 실제 시그만 반영된다", async () => {
    const stateWith11kMin: AppState = {
      ...baseState,
      sigInventory: [
        { id: "sig_zero_broken", name: "사랑시그", price: 0 },
        { id: "sig_11k", name: "미니시그11", price: 11000 },
        { id: "sig_50k", name: "러브다이브", price: 50000 },
      ] as any,
    };

    // 1) 10,000원 일반 텍스트 후원 (채팅에 시그명/랜덤시그 단어 포함 또는 오매칭 플래그가 있어도 차단)
    const text10kPlain = {
      id: "evt_10k_plain",
      donorName: "텍스트팬1",
      amount: 10000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      message: "자키 대표님 사랑해요",
    } as any as DonationEvent;
    expect(await processZubzubDonationHook(userId, text10kPlain, stateWith11kMin)).toEqual({
      action: "skipped",
      reason: "not_a_sig_donation",
    });

    const text10kDirty = {
      id: "evt_10k_dirty",
      donorName: "텍스트팬2",
      amount: 10000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "미니시그11",
      isSignature: true,
      message: "미니시그11 1만원 텍스트 테스트",
    } as any as DonationEvent;
    expect(await processZubzubDonationHook(userId, text10kDirty, stateWith11kMin)).toEqual({
      action: "skipped",
      reason: "not_a_sig_donation",
    });

    const text10kRandomWord = {
      id: "evt_10k_random_word",
      donorName: "텍스트팬3",
      amount: 10000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      message: "대표님 랜덤시그 가즈아",
    } as any as DonationEvent;
    expect(await processZubzubDonationHook(userId, text10kRandomWord, stateWith11kMin)).toEqual({
      action: "skipped",
      reason: "not_a_sig_donation",
    });

    // 2) 실제 최소 시그 11,000원은 대표에게 정상 적재됨
    const realSig11k = {
      id: "evt_11k_sig",
      donorName: "시그팬",
      amount: 11000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "미니시그11",
      message: "자키 미니시그11",
    } as any as DonationEvent;
    const enq11k = await processZubzubDonationHook(userId, realSig11k, stateWith11kMin);
    expect(enq11k.action).toBe("enqueued_waiting");
    if (enq11k.action === "enqueued_waiting") {
      expect(enq11k.queueItem.sigName).toBe("미니시그11");
      expect(enq11k.queueItem.bonusAmount).toBe(11000);
    }
  });

  it("11. 배수 변경 시 updateWaitingZubzubMultiplier로 대기열 전체 리스트의 배수가 일괄 변경된다", async () => {
    const stateAt2x: AppState = {
      ...baseState,
      zubzubSettings: {
        enabled: true,
        minSigPrice: 0,
        priorityMode: "fifo",
        representativeMemberId: "m_rep",
        multiplier: 2,
        doubleContribution: true,
      },
    };

    const repSig1 = {
      id: "evt_rep_2x_1",
      donorName: "대표팬1",
      amount: 50000,
      memberId: "m_rep",
      at: new Date().toISOString(),
      matchedSigName: "러브다이브",
    } as any as DonationEvent;

    const enq1 = await processZubzubDonationHook(userId, repSig1, stateAt2x);
    expect(enq1.action).toBe("enqueued_waiting");
    if (enq1.action === "enqueued_waiting") {
      expect(enq1.queueItem.multiplier).toBe(2);
    }

    // 배수를 4배로 변경하면 대기열 전체 리스트도 4배로 일괄 변경됨
    await updateWaitingZubzubMultiplier(userId, 4);
    const stateAt4x: AppState = {
      ...stateAt2x,
      zubzubSettings: {
        ...stateAt2x.zubzubSettings!,
        multiplier: 4,
        doubleContribution: true,
      },
    };

    const repSig2 = {
      id: "evt_rep_4x_2",
      donorName: "대표팬2",
      amount: 50000,
      memberId: "m_rep",
      at: new Date(Date.now() + 1000).toISOString(),
      matchedSigName: "러브다이브",
    } as any as DonationEvent;

    const enq2 = await processZubzubDonationHook(userId, repSig2, stateAt4x);
    expect(enq2.action).toBe("enqueued_waiting");
    if (enq2.action === "enqueued_waiting") {
      expect(enq2.queueItem.multiplier).toBe(4);
    }

    // 기존 대기 건 + 신규 대기 건 모두 4배(+150,000)로 획득됨
    const claim1 = await processZubzubDonationHook(
      userId,
      {
        id: "evt_jina_claim_1",
        donorName: "진아팬1",
        amount: 50000,
        memberId: "m_jina",
        at: new Date(Date.now() + 2000).toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      stateAt4x
    );
    expect(claim1.action).toBe("claimed");
    if (claim1.action === "claimed") {
      expect(claim1.contributionLog.multiplier).toBe(4);
      expect(claim1.contributionLog.amount).toBe(150000);
    }

    const claim2 = await processZubzubDonationHook(
      userId,
      {
        id: "evt_jina_claim_2",
        donorName: "진아팬2",
        amount: 50000,
        memberId: "m_jina",
        at: new Date(Date.now() + 3000).toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      stateAt4x
    );
    expect(claim2.action).toBe("claimed");
    if (claim2.action === "claimed") {
      expect(claim2.contributionLog.multiplier).toBe(4);
      expect(claim2.contributionLog.amount).toBe(150000);
      const recent = await getRecentZubzubClaimEvent(userId);
      expect(recent?.bonusAmount).toBe(150000);
    }
  });

  it("12. offMode='queue_only' 일 때는 대표 시그가 대기열 리스트에만 쌓이고, 일반 멤버 획득은 차단되며 ON 전환 후 획득된다", async () => {
    const queueOnlyState: AppState = {
      ...baseState,
      zubzubSettings: {
        enabled: false,
        offMode: "queue_only",
        minSigPrice: 0,
        priorityMode: "fifo",
        representativeMemberId: "m_rep",
        multiplier: 2,
        doubleContribution: true,
      },
    };

    // 1) 대표 시그는 OFF(리스트만 쌓임) 상태에서도 대기열에 정상 적재됨
    const enqRes = await processZubzubDonationHook(
      userId,
      {
        id: "evt_rep_queue_only",
        donorName: "대표팬",
        amount: 50000,
        memberId: "m_rep",
        at: new Date().toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      queueOnlyState
    );
    expect(enqRes.action).toBe("enqueued_waiting");
    expect(getInMemoryZubZubQueueForTests(userId).filter((q) => q.status === "WAITING")).toHaveLength(1);

    // 2) 일반 멤버 시그는 OFF(리스트만 쌓임) 상태에서는 획득하지 못하고 스킵됨
    const skipClaimRes = await processZubzubDonationHook(
      userId,
      {
        id: "evt_jina_queue_only_skip",
        donorName: "진아팬",
        amount: 50000,
        memberId: "m_jina",
        at: new Date().toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      queueOnlyState
    );
    expect(skipClaimRes).toEqual({ action: "skipped", reason: "zubzub_queue_only" });
    expect(getInMemoryZubZubQueueForTests(userId).filter((q) => q.status === "WAITING")).toHaveLength(1);

    // 3) 줍줍을 ON으로 켜면 쌓여있던 대기 건을 일반 멤버가 정상 획득함
    const enabledState: AppState = {
      ...queueOnlyState,
      zubzubSettings: {
        ...queueOnlyState.zubzubSettings!,
        enabled: true,
      },
    };
    const claimRes = await processZubzubDonationHook(
      userId,
      {
        id: "evt_jina_after_enable",
        donorName: "진아팬2",
        amount: 50000,
        memberId: "m_jina",
        at: new Date().toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      enabledState
    );
    expect(claimRes.action).toBe("claimed");
    expect(getInMemoryZubZubQueueForTests(userId).filter((q) => q.status === "WAITING")).toHaveLength(0);

    // 4) 완전 OFF(offMode='full_off')에서는 대표 시그도 적재되지 않음
    const fullOffState: AppState = {
      ...baseState,
      zubzubSettings: {
        enabled: false,
        offMode: "full_off",
        minSigPrice: 0,
        representativeMemberId: "m_rep",
      },
    };
    const fullOffRes = await processZubzubDonationHook(
      userId,
      {
        id: "evt_rep_full_off",
        donorName: "대표팬",
        amount: 50000,
        memberId: "m_rep",
        at: new Date().toISOString(),
        matchedSigName: "러브다이브",
      } as any as DonationEvent,
      fullOffState
    );
    expect(fullOffRes).toEqual({ action: "skipped", reason: "zubzub_disabled" });
  });
});
