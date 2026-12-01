import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { defaultState } from "@/lib/state";
import { extractRandomTierSignatureRows, mapToonaSignaturesToSigItems } from "@/lib/toona-sig-import";
import { toonaHubDonationToEvent } from "@/lib/toona-hub-donation-map";
import { sanitizeDonationEventFromIngestBody } from "@/lib/donation/din-ingest";
import {
  matchSigByAmountAndMessage,
  parseToonationDonationPayload,
} from "@/lib/donation/toonation/parse-event";
import { enrichDonationEventWithSigMatchFromState } from "@/lib/donation/player-donation-alert";
import { foldIngestEventsIntoState } from "@/lib/din-ingest-batch-fold";
import { applyOverlayDonationDisplayTotals, collectDay777SigContributionByMember } from "@/lib/overlay-donation-aggregate";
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

  it("5. '777랜덤' 이름(77,700원)에 당첨 시그가 아직 없으면 sigPrice를 77,700으로 오적재하지 않고, 이후 동일 ID 재수신 시 당첨 시그 금액으로 보완된다", () => {
    const state = makeState();

    // 1) '777랜덤' 문구만으로 77,700원 유입 (sigPrice 미전달)
    const initialRaw = sanitizeDonationEventFromIngestBody({
      externalId: "rand_77700_delayed",
      donorName: "팬C",
      playerName: "이나",
      amount: 77_700,
      provider: "toonation",
      target: "toon",
      sigName: "777랜덤",
      message: "이나님 777랜덤신청!",
      at: "2026-12-01 18:00:00",
    })!;
    expect(initialRaw.isRandomSig).toBe(true);
    expect(initialRaw.matchedSigName).toBe("랜덤시그");
    expect(initialRaw.sigPrice).toBeUndefined();

    const firstFold = foldIngestEventsIntoState(state, [initialRaw]);
    expect(firstFold.applied).toHaveLength(1);
    // 77,700원 자체가 퐁당퐁당 시그 단가로 잘못 들어가지 않아야 함
    expect(firstFold.state.donors[0]?.sigPrice).toBeUndefined();
    expect(collectDay777SigContributionByMember(firstFold.state).get("m_ina") ?? 0).toBe(0);

    // 2) 동일 ID로 실제 당첨 시그(춤시그 50,000원)가 보완 재수신됨
    const updatedRaw = sanitizeDonationEventFromIngestBody({
      externalId: "rand_77700_delayed",
      donorName: "팬C",
      playerName: "이나",
      amount: 77_700,
      provider: "toonation",
      target: "toon",
      sigName: "777랜덤",
      actualSigName: "춤시그",
      sigPrice: 50_000,
      isRandomSig: true,
      at: "2026-12-01 18:00:00",
    })!;

    const secondFold = foldIngestEventsIntoState(firstFold.state, [updatedRaw]);
    // 후원 행은 중복 추가되지 않고(현금 77,700원 유지), sigPrice만 50,000으로 보완됨
    expect(secondFold.state.donors).toHaveLength(1);
    expect(secondFold.state.donors[0]).toMatchObject({
      amount: 77_700,
      sigPrice: 50_000,
      isRandomSig: true,
      matchedSigName: "랜덤시그",
      actualSigName: "춤시그",
    });
    expect(collectDay777SigContributionByMember(secondFold.state).get("m_ina")).toBe(50_000);
    expect(collectPongdangPopupAutoContributionByMember(secondFold.state).get("m_ina")).toBe(50_000);
  });

  it("6. Toona randomSignatureTiers(777랜덤 77,700원)를 시그 인벤토리로 추출한다", () => {
    const rows = extractRandomTierSignatureRows({
      randomSignatureEnabled: true,
      randomSignatureTiers: [{ id: "tier-1", name: "777랜덤", amount: 77_700 }],
    });
    const imported = mapToonaSignaturesToSigItems(rows, "https://sig.heyob.co.kr");
    expect(imported).toHaveLength(1);
    expect(imported[0]).toMatchObject({
      name: "랜덤시그",
      price: 77_700,
      isRandomSig: true,
    });
  });

  it("7. 로컬 종합 검증: 777랜덤(77,700원) 발생 시 기본 엑셀표는 랜덤시그 후원금액(77,700) + 줍줍 2배(+77,700)를, 퐁당퐁당 엑셀표는 당첨 시그 단가(50,000 / 30,000)만 각각 다르게 책정한다", async () => {
    const state = {
      ...makeState(),
      sigInventory: [
        ...makeState().sigInventory,
        {
          id: "sig_love30k",
          name: "러브시그",
          price: 30_000,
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
    };

    // (1) 대표(자키) 77,700원 777랜덤 후원 (당첨 시그: 춤시그 50,000원)
    const repIngest = sanitizeDonationEventFromIngestBody({
      externalId: "e2e_rand_rep_77700",
      donorName: "팬회장",
      playerName: "자키",
      amount: 77_700,
      provider: "toonation",
      target: "toon",
      matchedSigName: "랜덤시그",
      actualSigName: "춤시그",
      sigPrice: 50_000,
      isRandomSig: true,
      randomSignatureName: "777랜덤",
      at: "2026-12-01 20:40:00",
    })!;
    const repEnriched = enrichDonationEventWithSigMatchFromState(state, repIngest);
    const afterRepFold = foldIngestEventsIntoState(state, [repEnriched]);

    // 대표 건 줍줍 훅 → 대기열 적재 ('랜덤시그', 77,700원)
    const repHook = await processZubzubDonationHook(
      userId,
      { ...repEnriched, memberId: "m_rep" },
      afterRepFold.state
    );
    expect(repHook.action).toBe("enqueued_waiting");

    // (2) 일반 멤버(이나) 77,700원 777랜덤 후원 (당첨 시그: 러브시그 30,000원)
    const inaIngest = sanitizeDonationEventFromIngestBody({
      externalId: "e2e_rand_ina_77700",
      donorName: "이나팬",
      playerName: "이나",
      amount: 77_700,
      provider: "toonation",
      target: "toon",
      matchedSigName: "랜덤시그",
      actualSigName: "러브시그",
      sigPrice: 30_000,
      isRandomSig: true,
      randomSignatureName: "777랜덤",
      at: "2026-12-01 20:41:00",
    })!;
    const inaEnriched = enrichDonationEventWithSigMatchFromState(afterRepFold.state, inaIngest);
    const afterInaFold = foldIngestEventsIntoState(afterRepFold.state, [inaEnriched]);

    // 일반 멤버 건 줍줍 훅 → 대기 중이던 '랜덤시그' 획득(CLAIMED) + 2배 보너스(+77,700원) 적립
    const inaHook = await processZubzubDonationHook(
      userId,
      { ...inaEnriched, memberId: "m_ina" },
      afterInaFold.state
    );
    expect(inaHook.action).toBe("claimed");
    if (inaHook.action !== "claimed") return;

    const finalState: AppState = {
      ...afterInaFold.state,
      contributionLogs: [...(afterInaFold.state.contributionLogs || []), inaHook.contributionLog],
      donors: [...(afterInaFold.state.donors || [])],
      zubzubWaitingItems: [],
    };

    // 기본 엑셀표용 state 동기화 (syncMemberTotalsFromDonors 기준과 동일한 overlay main 계산)
    const mainExcelWhole = applyOverlayDonationDisplayTotals(finalState, {
      fromAt: 1,
      day777Calc: false,
    });
    const mainRep = mainExcelWhole.members.find((m) => m.id === "m_rep");
    const mainIna = mainExcelWhole.members.find((m) => m.id === "m_ina");

    // ✅ [검증 A] 기본 엑셀표: 일반 시그처럼 랜덤시그 후원금(77,700) 기준 기여도 + 줍줍 2배 보너스(+77,700) 정상 반영!
    expect(mainRep?.toon).toBe(77_700);
    expect(mainRep?.contribution).toBe(77_700);
    expect(mainIna?.toon).toBe(77_700);
    expect(mainIna?.contribution).toBe(155_400); // 77,700(본인 랜덤시그) + 77,700(줍줍 보너스)

    // ✅ [검증 B] 퐁당퐁당 엑셀표: 현금 원금(투네 77,700)은 유지되고, 기여도만 실제 당첨 시그 금액(50,000 / 30,000)으로 반영!
    const pongdangExcel = applyOverlayDonationDisplayTotals(finalState, {
      day777Calc: true,
    });
    const pdRep = pongdangExcel.members.find((m) => m.id === "m_rep");
    const pdIna = pongdangExcel.members.find((m) => m.id === "m_ina");
    expect(pdRep?.toon).toBe(77_700);
    expect(pdRep?.contribution).toBe(50_000);
    expect(pdIna?.toon).toBe(77_700);
    expect(pdIna?.contribution).toBe(30_000);

    // 퐁당퐁당 팝업창 집계에서도 동일한 시그 단가(50,000 / 30,000) 확인
    const popupMap = collectPongdangPopupAutoContributionByMember(finalState);
    expect(popupMap.get("m_rep")).toBe(50_000);
    expect(popupMap.get("m_ina")).toBe(30_000);
  });
});
