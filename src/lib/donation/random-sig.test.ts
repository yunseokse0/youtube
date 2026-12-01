import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { defaultState } from "@/lib/state";
import { mapToonaSignaturesToSigItems } from "@/lib/toona-sig-import";
import { toonaHubDonationToEvent } from "@/lib/toona-hub-donation-map";
import { sanitizeDonationEventFromIngestBody } from "@/lib/donation/din-ingest";
import {
  matchSigByAmountAndMessage,
  parseToonationDonationPayload,
} from "@/lib/donation/toonation/parse-event";
import { enrichDonationEventWithSigMatchFromState } from "@/lib/donation/player-donation-alert";
import { foldIngestEventsIntoState } from "@/lib/din-ingest-batch-fold";
import { collectDay777SigContributionByMember } from "@/lib/overlay-donation-aggregate";
import { collectPongdangPopupAutoContributionByMember } from "@/lib/pongdang-popup-contribution";
import {
  isEligibleSigDonation,
  processZubzubDonationHook,
} from "@/lib/zubzub/zubzub-engine";
import {
  getInMemoryZubZubQueueForTests,
  resetInMemoryZubZubQueueForTests,
} from "@/lib/zubzub/zubzub-repo";
import type { AppState } from "@/types";

vi.mock("@/app/api/roulette/edge-state-store", () => ({
  saveAppStateForRoulette: vi.fn(async (_uid: string, state: AppState) => ({
    ok: true,
    state,
  })),
}));

vi.mock("@/lib/sse-clients-hub", () => ({
  publishSseEvent: vi.fn(async () => {}),
}));

describe("랜덤시그 표기 · 줍줍 적재/매칭 · 퐁당퐁당 실제 시그 금액 반영", () => {
  const userId = "test_random_sig";

  beforeEach(() => {
    resetInMemoryZubZubQueueForTests();
  });

  const makeState = (): AppState => ({
    ...defaultState(),
    members: [
      { id: "m_rep", name: "자키", account: 0, toon: 0, contribution: 0 },
      { id: "m_ina", name: "이나", account: 0, toon: 0, contribution: 0 },
    ],
    memberPositions: { m_rep: "대표", m_ina: "신입" },
    sigInventory: [
      {
        id: "sig_supi",
        name: "슈피 그럼요",
        price: 77_700,
        imageUrl: "",
        maxCount: 10,
        soldCount: 0,
        isActive: true,
        isRolling: true,
      },
      {
        id: "sig_dance",
        name: "춤시그",
        price: 50_000,
        imageUrl: "",
        maxCount: 10,
        soldCount: 0,
        isActive: true,
        isRolling: true,
      },
    ],
    zubzubSettings: {
      enabled: true,
      minSigPrice: 50_000,
      representativeMemberId: "m_rep",
      doubleContribution: true,
      multiplier: 2,
      applyContributionToPongdang: true,
      applyDoubleContributionToPongdang: false,
    },
    donors: [],
    contributionLogs: [],
  });

  it("1. Toona 시그 가져오기에서 랜덤시그 항목을 '랜덤시그'로 표현한다", () => {
    const items = mapToonaSignaturesToSigItems(
      [
        { id: "r1", name: "랜덤박스시그", triggerAmount: 77_700, isRandom: true },
        { id: "s1", name: "슈피 그럼요", triggerAmount: 77_700 },
      ],
      "https://example.com"
    );
    expect(items[0]).toMatchObject({
      name: "랜덤시그",
      price: 77_700,
      isRandomSig: true,
    });
    expect(items[1]).toMatchObject({
      name: "슈피 그럼요",
      price: 77_700,
    });
  });

  it("2. 77,700원 랜덤시그 메시지는 동일 단가의 '슈피 그럼요'로 오매칭하지 않고 '랜덤시그'로 반환한다", () => {
    const state = makeState();
    const matched = matchSigByAmountAndMessage(
      77_700,
      "시그니처 랜덤시그 - 자키님♡♡",
      state.sigInventory.map((s) => ({
        id: s.id,
        name: s.name,
        price: s.price,
        isActive: s.isActive,
      }))
    );
    expect(matched).toEqual({
      sigName: "랜덤시그",
      isAutoMatched: true,
      isRandomSig: true,
    });

    const parsedWs = parseToonationDonationPayload({
      id: "ws_rand_77700",
      nickname: "후원팬",
      amount: 77_700,
      message: "시그니처 랜덤시그 - 자키님♡♡",
      createdAt: "2026-12-01T06:00:00.000Z",
    });
    expect(parsedWs?.matchedSigName).toBe("랜덤시그");
    expect(parsedWs?.isRandomSig).toBe(true);
  });

  it("3. Toona Hub ingest/pull에서 랜덤시그(77,700원) + 실제 당첨 시그('춤시그', 50,000원)가 들어오면 줍줍은 '랜덤시그'로 쌓이고 퐁당퐁당은 50,000원으로 기록된다", async () => {
    const state = makeState();

    // 대표에게 77,700원 랜덤시그 (실제 당첨: 춤시그 50,000원)
    const repRaw = sanitizeDonationEventFromIngestBody({
      externalId: "rand_rep_1",
      donorName: "팬A",
      playerName: "자키",
      amount: 77_700,
      provider: "toonation",
      target: "toon",
      sigName: "춤시그",
      sigPrice: 50_000,
      isRandomSig: true,
      at: "2026-12-01 15:40:00",
    })!;
    expect(repRaw.matchedSigName).toBe("랜덤시그");
    expect(repRaw.isRandomSig).toBe(true);
    expect(repRaw.actualSigName).toBe("춤시그");
    expect(repRaw.sigPrice).toBe(50_000);

    const enrichedRep = enrichDonationEventWithSigMatchFromState(state, repRaw);
    expect(enrichedRep.matchedSigName).toBe("랜덤시그");
    expect(enrichedRep.sigPrice).toBe(50_000);

    const foldedRep = foldIngestEventsIntoState(state, [enrichedRep]);
    expect(foldedRep.applied).toHaveLength(1);
    expect(foldedRep.state.donors[0]).toMatchObject({
      amount: 77_700,
      sigPrice: 50_000,
      matchedSigName: "랜덤시그",
      isRandomSig: true,
      actualSigName: "춤시그",
    });

    // 퐁당퐁당 기여도는 실제 해당 시그 금액(50,000원)
    expect(collectDay777SigContributionByMember(foldedRep.state).get("m_rep")).toBe(50_000);
    expect(collectPongdangPopupAutoContributionByMember(foldedRep.state).get("m_rep")).toBe(50_000);

    // 줍줍 대기열은 '랜덤시그'로 적재됨 ('슈피 그럼요'나 '춤시그'로 표시되지 않음)
    const repEnq = await processZubzubDonationHook(
      userId,
      { ...enrichedRep, memberId: "m_rep" },
      foldedRep.state
    );
    expect(repEnq.action).toBe("enqueued_waiting");
    const waiting = getInMemoryZubZubQueueForTests(userId);
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({
      sigName: "랜덤시그",
      bonusAmount: 77_700,
      status: "WAITING",
    });

    // 일반 멤버(이나)에게도 77,700원 랜덤시그 (Toona pull 경로, 실제 당첨 시그 단가 미전달이지만 인벤토리 춤시그 50,000원 참조)
    const memberPull = toonaHubDonationToEvent(
      {
        id: "rand_ina_1",
        nickname: "팬B",
        amount: 77_700,
        playerName: "이나",
        channel: "toon",
        message: "랜덤시그 (춤시그)",
        isRandomSig: true,
        createdAt: "2026-12-01 15:42:00",
      },
      0
    )!;
    expect(memberPull.matchedSigName).toBe("랜덤시그");
    expect(memberPull.actualSigName).toBe("춤시그");

    const enrichedIna = enrichDonationEventWithSigMatchFromState(foldedRep.state, memberPull);
    expect(enrichedIna.matchedSigName).toBe("랜덤시그");
    expect(enrichedIna.sigPrice).toBe(50_000);

    const foldedBoth = foldIngestEventsIntoState(foldedRep.state, [enrichedIna]);
    const claimRes = await processZubzubDonationHook(
      userId,
      { ...enrichedIna, memberId: "m_ina" },
      foldedBoth.state
    );
    expect(claimRes.action).toBe("claimed");
    if (claimRes.action === "claimed") {
      expect(claimRes.queueItem.sigName).toBe("랜덤시그");
      expect(claimRes.bonusDonor.name).toBe("[대표 줍줍] 랜덤시그");
    }

    // 1배 적용 설정에서 이나의 퐁당퐁당 기여도는 실제 나온 시그 금액(50,000원)
    expect(collectDay777SigContributionByMember(foldedBoth.state).get("m_ina")).toBe(50_000);
    expect(collectPongdangPopupAutoContributionByMember(foldedBoth.state).get("m_ina")).toBe(50_000);
  });

  it("4. 줍줍에서 일반 고정 시그(77,700원 슈피 그럼요)가 대기 중인 '랜덤시그'를 잘못 가로채지 않는다", async () => {
    const state = makeState();

    const randEligibility = isEligibleSigDonation(
      {
        id: "e_rand",
        provider: "toonation",
        externalId: "e_rand",
        donorName: "팬1",
        amount: 77_700,
        at: new Date().toISOString(),
        status: "queued",
        memberId: "m_rep",
        message: "시그니처 랜덤시그 - 자키",
      },
      state,
      50_000
    );
    expect(randEligibility).toMatchObject({ isSig: true, sigName: "랜덤시그" });

    await processZubzubDonationHook(
      userId,
      {
        id: "e_rep_rand",
        provider: "toonation",
        externalId: "e_rep_rand",
        donorName: "팬1",
        amount: 77_700,
        at: new Date().toISOString(),
        status: "queued",
        memberId: "m_rep",
        message: "시그니처 랜덤시그 - 자키",
      },
      state
    );

    const normalClaimAttempt = await processZubzubDonationHook(
      userId,
      {
        id: "e_ina_normal",
        provider: "toonation",
        externalId: "e_ina_normal",
        donorName: "팬2",
        amount: 77_700,
        at: new Date().toISOString(),
        status: "queued",
        memberId: "m_ina",
        matchedSigName: "슈피 그럼요",
        message: "이나 슈피 그럼요",
      },
      state
    );
    expect(normalClaimAttempt).toEqual({ action: "skipped", reason: "no_waiting_queue" });
    expect(getInMemoryZubZubQueueForTests(userId).filter((q) => q.status === "WAITING")).toHaveLength(1);
  });
});
