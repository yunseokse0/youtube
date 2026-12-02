import { describe, expect, it } from "vitest";
import type { AppState, Donor, Member, RouletteState, SigItem } from "@/types";
import {
  MANUAL_SIG_BROADCAST_STATE_KEY,
} from "./manual-sig-broadcast-state";
import {
  buildManualSigSalesConfirmState,
  buildManualSigSoldPersistState,
} from "./manual-sig-broadcast";
import {
  MANUAL_SIG_DRAFT_STATE_KEY,
} from "./manual-sig-workbench";
import {
  applyOverlayDonationDisplayTotals,
  collectAppearedSigPrices,
  collectDay777SigContributionByMember,
  filterDonorsForDay777Calc,
  filterDonorsFromAggregateAt,
  isRestoredContributionLog,
  membersWithOverlayDonationAggregate,
  normalizeDonationAggregateFromAt,
  parseOverlayContributionNumber,
} from "./overlay-donation-aggregate";

function member(partial: Partial<Member> & { id: string; name: string }): Member {
  return {
    account: 0,
    toon: 0,
    contribution: 0,
    goal: 0,
    operating: false,
    ...partial,
  };
}

function donor(partial: Partial<Donor> & { id: string; memberId: string; amount: number; at: number }): Donor {
  return {
    name: "d",
    target: "account",
    ...partial,
  };
}

describe("normalizeDonationAggregateFromAt", () => {
  it("treats empty as full period", () => {
    expect(normalizeDonationAggregateFromAt(undefined)).toBeNull();
    expect(normalizeDonationAggregateFromAt("")).toBeNull();
    expect(normalizeDonationAggregateFromAt(0)).toBeNull();
  });

  it("parses epoch ms", () => {
    expect(normalizeDonationAggregateFromAt("1700000000000")).toBe(1_700_000_000_000);
    expect(normalizeDonationAggregateFromAt(1_700_000_000_000.9)).toBe(1_700_000_000_000);
  });

  it("parses off / -1 as -1 for calculation OFF", () => {
    expect(normalizeDonationAggregateFromAt("off")).toBe(-1);
    expect(normalizeDonationAggregateFromAt("-1")).toBe(-1);
    expect(normalizeDonationAggregateFromAt(-1)).toBe(-1);
    expect(normalizeDonationAggregateFromAt("none")).toBe(-1);
  });
});

describe("overlay contribution parsing", () => {
  it("parses negative amounts with commas and unicode minus signs", () => {
    expect(parseOverlayContributionNumber("-12,345")).toBe(-12_345);
    expect(parseOverlayContributionNumber("−12，345")).toBe(-12_345);
    expect(parseOverlayContributionNumber("—250")).toBe(-250);
    expect(parseOverlayContributionNumber("not-a-number")).toBe(0);
  });

  it("recognizes only contribution restore logs", () => {
    expect(isRestoredContributionLog({ note: "[회차 기여도 불러오기: 1회차]" })).toBe(true);
    expect(isRestoredContributionLog({ note: "[정산 리셋 기여도 복원]" })).toBe(true);
    expect(isRestoredContributionLog({ note: "일반 기여도 조정" })).toBe(false);
  });
});

describe("applyOverlayDonationDisplayTotals", () => {
  it("sets all amounts and contributions to 0 when calculation is OFF (fromAt: -1)", () => {
    const donors: Donor[] = [
      donor({ id: "a", memberId: "m1", amount: 10_000, at: 500, target: "account" }),
      donor({ id: "b", memberId: "m1", amount: 20_000, at: 1_500, target: "account" }),
    ];
    const state = {
      members: [member({ id: "m1", name: "A", account: 30_000, toon: 10_000, contribution: 40_000 })],
      donors,
      contributionLogs: [],
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { fromAt: -1 as any });
    expect(next.members[0]?.account).toBe(0);
    expect(next.members[0]?.toon).toBe(0);
    expect(next.members[0]?.contribution).toBe(0);
  });
  it("does not mutate original donors and only sums after fromAt", () => {
    const fromAt = 1_000;
    const donors: Donor[] = [
      donor({ id: "a", memberId: "m1", amount: 10_000, at: 500, target: "account" }),
      donor({ id: "b", memberId: "m1", amount: 20_000, at: 1_500, target: "account" }),
      donor({ id: "c", memberId: "m1", amount: 5_000, at: 2_000, target: "toon" }),
    ];
    const state = {
      members: [member({ id: "m1", name: "A", account: 99_999, toon: 99_999 })],
      donors,
      contributionLogs: [],
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { fromAt });
    expect(state.donors).toHaveLength(3);
    expect(next.members[0]?.account).toBe(20_000);
    expect(next.members[0]?.toon).toBe(5_000);
  });

  it("filterDonorsFromAggregateAt keeps at >= fromAt", () => {
    const rows = filterDonorsFromAggregateAt(
      [
        donor({ id: "a", memberId: "m1", amount: 1, at: 10 }),
        donor({ id: "b", memberId: "m1", amount: 1, at: 20 }),
      ],
      15
    );
    expect(rows.map((d) => d.id)).toEqual(["b"]);
  });

  it("keeps signed stored contribution on Pongdang tables, including when no time filter is set", () => {
    const state = {
      members: [member({ id: "m1", name: "A", contribution: "−12,345" as any })],
      donors: [],
      contributionLogs: [],
    } as unknown as AppState;

    const pongdang = membersWithOverlayDonationAggregate(state, state.members, null, {
      isPongdangPopup: true,
    });
    const standard = membersWithOverlayDonationAggregate(state, state.members, null);

    expect(pongdang[0]?.contribution).toBe(-12_345);
    expect(standard[0]?.contribution).toBe(0);
  });
});

describe("day777Calc", () => {
  it("preserves negative contributionPoints and contribution-log amounts", () => {
    const state = {
      members: [member({ id: "m1", name: "A" })],
      donors: [
        donor({
          id: "negative-donor",
          memberId: "m1",
          amount: 50_000,
          at: 1_500,
          target: "account",
          contributionPoints: "−12,000" as any,
        }),
      ],
      contributionLogs: [
        {
          id: "cl_pd_manual-negative", isPongdang: true,
          memberId: "m1",
          delta: 1,
          amount: "-345",
          note: "negative adjustment",
          at: 1_600,
        } as any,
      ],
    } as unknown as AppState;

    expect(collectDay777SigContributionByMember(state).get("m1")).toBe(-12_345);
    expect(
      membersWithOverlayDonationAggregate(state, state.members, null, {
        day777Calc: true,
        isPongdangPopup: true,
      })[0]?.contribution
    ).toBe(-12_345);
  });

  it("collects appeared sig prices from history and current, skips one-shot", () => {
    const rs: RouletteState = {
      isRolling: false,
      result: null,
      spinCount: 0,
      startedAt: 0,
      phase: "LANDED",
      selectedSigs: [
        { id: "s1", name: "A", price: 77_000, imageUrl: "", maxCount: 1, soldCount: 0, isRolling: false, isActive: true },
        {
          id: "sig_one_shot",
          name: "한방 시그",
          price: 154_000,
          imageUrl: "",
          maxCount: 1,
          soldCount: 0,
          isRolling: false,
          isActive: true,
        },
      ],
      historyLogs: [
        {
          id: "h1",
          sessionId: "sess",
          phase: "CONFIRMED",
          selectedSigs: [
            {
              id: "s2",
              name: "B",
              price: 100_000,
              imageUrl: "",
              maxCount: 1,
              soldCount: 0,
              isRolling: false,
              isActive: true,
            },
          ],
          selectedSigIds: ["s2"],
          oneShotPrice: 100_000,
          totalPrice: 100_000,
          timestamp: 2_000,
        },
        {
          id: "h0",
          sessionId: "old",
          phase: "CONFIRMED",
          selectedSigs: [
            {
              id: "s0",
              name: "old",
              price: 50_000,
              imageUrl: "",
              maxCount: 1,
              soldCount: 0,
              isRolling: false,
              isActive: true,
            },
          ],
          selectedSigIds: ["s0"],
          oneShotPrice: 50_000,
          totalPrice: 50_000,
          timestamp: 500,
        },
      ],
    };
    const prices = collectAppearedSigPrices({ rouletteState: rs, fromAt: 1_000 });
    expect([...prices].sort((a, b) => a - b)).toEqual([77_000, 100_000]);
  });

  it("contribution only counts donations matching appeared sig prices", () => {
    const fromAt = 1_000;
    const donors: Donor[] = [
      donor({ id: "a", memberId: "m1", amount: 77_000, at: 1_500, target: "account", contributionPoints: 77_000 }),
      donor({ id: "b", memberId: "m1", amount: 12_000, at: 1_600, target: "account", contributionPoints: 12_000 }),
      donor({ id: "c", memberId: "m1", amount: 100_000, at: 1_700, target: "toon", contributionPoints: 100_000 }),
    ];
    const state = {
      members: [member({ id: "m1", name: "A" })],
      donors,
      contributionLogs: [],
      rouletteState: {
        isRolling: false,
        result: null,
        spinCount: 0,
        startedAt: 0,
        phase: "LANDED",
        selectedSigs: [
          {
            id: "s1",
            name: "A",
            price: 77_000,
            imageUrl: "",
            maxCount: 1,
            soldCount: 0,
            isRolling: false,
            isActive: true,
          },
          {
            id: "s2",
            name: "B",
            price: 100_000,
            imageUrl: "",
            maxCount: 1,
            soldCount: 0,
            isRolling: false,
            isActive: true,
          },
        ],
        historyLogs: [],
      },
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { fromAt, day777Calc: true });
    expect(next.members[0]?.account).toBe(77_000 + 12_000);
    expect(next.members[0]?.toon).toBe(100_000);
    expect(next.members[0]?.contribution).toBe(77_000 + 100_000);
  });

  it("existing excel (day777 off) credits contribution from the donation amount including 777000", () => {
    const state = {
      members: [member({ id: "m1", name: "A" })],
      donors: [donor({ id: "shot", memberId: "m1", amount: 777_000, at: 1_500, target: "account" })],
      contributionLogs: [],
      rouletteState: {
        isRolling: false,
        result: null,
        spinCount: 0,
        startedAt: 0,
        phase: "LANDED",
        selectedSigs: [
          {
            id: "s1",
            name: "A",
            price: 77_000,
            imageUrl: "",
            maxCount: 1,
            soldCount: 0,
            isRolling: false,
            isActive: true,
          },
        ],
        historyLogs: [],
      },
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { fromAt: 1, day777Calc: false });
    expect(next.members[0]?.account).toBe(777_000);
    expect(next.members[0]?.contribution).toBe(777_000);
  });

  it("777000 donation stays on account/toon; contribution is appeared sig prices only", () => {
    const donors: Donor[] = [
      donor({ id: "shot", memberId: "m1", amount: 777_000, at: 1_500, target: "account" }),
    ];
    const state = {
      members: [member({ id: "m1", name: "A" }), member({ id: "m2", name: "B" })],
      donors,
      contributionLogs: [],
      rouletteState: {
        isRolling: false,
        result: null,
        spinCount: 0,
        startedAt: 0,
        phase: "LANDED",
        selectedSigs: [
          {
            id: "s1",
            name: "A",
            price: 77_000,
            imageUrl: "",
            maxCount: 1,
            soldCount: 0,
            isRolling: false,
            isActive: true,
          },
        ],
        historyLogs: [],
      },
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { day777Calc: true });
    expect(next.members[0]?.account).toBe(777_000);
    expect(next.members[0]?.contribution).toBe(77_000);
    expect(next.members[1]?.account).toBe(0);
    expect(next.members[1]?.contribution).toBe(0);
  });

  it("credits appeared sig to the 777000 recipient when sig has no buyer", () => {
    const donors: Donor[] = [
      donor({ id: "shot", memberId: "m2", amount: 777_000, at: 2_000, target: "toon" }),
    ];
    const state = {
      members: [member({ id: "m1", name: "A" }), member({ id: "m2", name: "B" })],
      donors,
      contributionLogs: [],
      rouletteState: {
        isRolling: false,
        result: null,
        spinCount: 0,
        startedAt: 0,
        phase: "LANDED",
        selectedSigs: [
          {
            id: "s1",
            name: "A",
            price: 50_000,
            imageUrl: "",
            maxCount: 1,
            soldCount: 0,
            isRolling: false,
            isActive: true,
          },
        ],
        historyLogs: [],
      },
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { day777Calc: true });
    expect(next.members[0]?.toon).toBe(0);
    expect(next.members[1]?.toon).toBe(777_000);
    expect(next.members[0]?.contribution).toBe(0);
    expect(next.members[1]?.contribution).toBe(50_000);
  });

  it("credits external toona sig credit with different random amount to member contribution in day777Calc", () => {
    const state = {
      members: [member({ id: "m1", name: "수린" })],
      donors: [
        donor({
          id: "toona_random_draw",
          memberId: "m1",
          amount: 10_000,
          at: 1_500,
          target: "toon",
          contributionPoints: 50_000,
          sigPrice: 50_000,
          isSigCredit: true,
        }),
      ],
      contributionLogs: [],
      rouletteState: null,
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { day777Calc: true });
    expect(next.members[0]?.toon).toBe(10_000);
    expect(next.members[0]?.contribution).toBe(50_000);
  });

  it("ignores donationExcluded rows when calculating external sig contribution in day777Calc", () => {
    const state = {
      members: [member({ id: "m1", name: "수린" })],
      donors: [
        donor({
          id: "toona_excluded",
          memberId: "m1",
          amount: 777_000,
          at: 1_500,
          target: "account",
          sigPrice: 50_000,
          isSigCredit: true,
          donationExcluded: true,
        }),
      ],
      contributionLogs: [],
      rouletteState: null,
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { day777Calc: true });
    expect(next.members[0]?.account).toBe(0);
    expect(next.members[0]?.contribution).toBe(0);
  });

  it("when day777Calc is false (main excel table), contribution uses donation amount, not sigPrice", () => {
    const state = {
      members: [member({ id: "m1", name: "수린" })],
      donors: [
        donor({
          id: "toona_random_draw",
          memberId: "m1",
          amount: 10_000,
          at: 1_500,
          target: "toon",
          contributionPoints: 10_000,
          sigPrice: 50_000,
          isSigCredit: true,
        }),
      ],
      contributionLogs: [],
      rouletteState: null,
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { fromAt: 1, day777Calc: false });
    expect(next.members[0]?.toon).toBe(10_000);
    // 메인 엑셀표(day777Calc: false)에서는 나온 시그(50,000)가 아닌 후원금(10,000) 기준으로 기여도 유지
    expect(next.members[0]?.contribution).toBe(10_000);
  });

  it("credits external toona sig credit with contributionPoints only when cp !== amount", () => {
    const state = {
      members: [member({ id: "m1", name: "수린" }), member({ id: "m2", name: "초화" })],
      donors: [
        donor({
          id: "d1",
          memberId: "m1",
          amount: 10_000,
          at: 1_500,
          target: "toon",
          contributionPoints: 30_000,
        }),
        donor({
          id: "d2",
          memberId: "m2",
          amount: 10_000,
          at: 1_600,
          target: "toon",
          contributionPoints: 10_000,
        }),
      ],
      contributionLogs: [],
      rouletteState: null,
    } as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { day777Calc: true });
    expect(next.members[0]?.toon).toBe(10_000);
    expect(next.members[0]?.contribution).toBe(30_000);
    expect(next.members[1]?.toon).toBe(10_000);
    expect(next.members[1]?.contribution).toBe(0);
  });

  it("filterDonorsForDay777Calc matches floor amount", () => {
    const prices = new Set([77_000]);
    const rows = filterDonorsForDay777Calc(
      [
        donor({ id: "a", memberId: "m1", amount: 77_000, at: 10 }),
        donor({ id: "b", memberId: "m1", amount: 77001, at: 10 }),
      ],
      prices,
      null
    );
    expect(rows.map((d) => d.id)).toEqual(["a"]);
  });

  it("applies pongdangManualContributions when pongdangManualMode is true", () => {
    const state = {
      members: [member({ id: "m1", name: "자키" }), member({ id: "m2", name: "수린" })],
      donors: [
        donor({
          id: "d1",
          memberId: "m1",
          amount: 10_000,
          at: 1_500,
          target: "toon",
          sigPrice: 50_000,
          isSigCredit: true,
        }),
      ],
      contributionLogs: [],
      rouletteState: null,
      pongdangManualMode: true,
      pongdangManualContributions: {
        m1: 720_000,
        m2: 350_000,
      },
    } as unknown as AppState;

    const nextManual = applyOverlayDonationDisplayTotals(state, {
      fromAt: 1,
      day777Calc: true,
      pongdangManualMode: true,
    });
    expect(nextManual.members[0]?.contribution).toBe(770_000); // 50,000 (자동) + 720,000 (수동)
    expect(nextManual.members[1]?.contribution).toBe(350_000); // 0 (자동) + 350,000 (수동)

    const nextAuto = applyOverlayDonationDisplayTotals(state, {
      fromAt: 1,
      day777Calc: true,
      pongdangManualMode: false,
    });
    expect(nextAuto.members[0]?.contribution).toBe(50_000);
    expect(nextAuto.members[1]?.contribution).toBe(0);
  });

  it("includes contributionLogs in day777Calc when in auto mode", () => {
    const state = {
      members: [member({ id: "m1", name: "자키" })],
      donors: [
        donor({
          id: "d1",
          memberId: "m1",
          amount: 10_000,
          at: 1_500,
          target: "toon",
          sigPrice: 50_000,
          isSigCredit: true,
        }),
      ],
      contributionLogs: [
        {
          id: "cl_pd_1", isPongdang: true,
          memberId: "m1",
          amount: 20_000,
          delta: 1,
          at: 1_600,
        },
      ],
      rouletteState: null,
      pongdangManualMode: false,
    } as unknown as AppState;

    const next = applyOverlayDonationDisplayTotals(state, { fromAt: 1, day777Calc: true });
    expect(next.members[0]?.contribution).toBe(70_000);
  });

  it("퐁당퐁당 마이너스 기여도는 팝업 옵션 없이도 음수 그대로 유지", () => {
    const state = {
      members: [member({ id: "m1", name: "진아" })],
      donors: [
        donor({
          id: "d1",
          memberId: "m1",
          amount: 10_000,
          at: 1_500,
          target: "toon",
          sigPrice: 50_000,
          isSigCredit: true,
          pongdangMinus: true,
        }),
      ],
      contributionLogs: [],
      rouletteState: null,
    } as unknown as AppState;

    // day777Calc 자체가 퐁당 엑셀 표시이므로 별도 팝업 옵션 없이도 음수 유지
    const pongdangExcel = applyOverlayDonationDisplayTotals(state, { fromAt: 1, day777Calc: true });
    expect(pongdangExcel.members[0]?.contribution).toBe(-50_000);

    // 팝업 옵션을 켜도 같은 음수 값을 표시
    const pongdang = applyOverlayDonationDisplayTotals(state, {
      fromAt: 1,
      day777Calc: true,
      isPongdangPopup: true,
    });
    expect(pongdang.members[0]?.contribution).toBe(-50_000);
  });

  it("시그 판매완료(판매 체크·구매 멤버·판매 확정) 설정 시 퐁당퐁당 기여도가 올라가지 않는다", () => {
    const selected: SigItem[] = [
      {
        id: "sig_a",
        name: "시그A",
        price: 100_000,
        imageUrl: "",
        memberId: "m1",
        maxCount: 1,
        soldCount: 0,
        isRolling: false,
        isActive: true,
      },
      {
        id: "sig_b",
        name: "시그B",
        price: 200_000,
        imageUrl: "",
        memberId: "",
        maxCount: 1,
        soldCount: 0,
        isRolling: false,
        isActive: true,
      },
    ];
    const baseState = {
      members: [member({ id: "m1", name: "수린" }), member({ id: "m2", name: "초화" })],
      donors: [
        donor({
          id: "d1",
          memberId: "m1",
          amount: 777_000,
          at: 2_000,
          target: "account",
          sigPrice: 50_000,
          isSigCredit: true,
        }),
      ],
      contributionLogs: [],
      rouletteState: {
        isRolling: false,
        result: null,
        spinCount: 0,
        startedAt: 0,
        phase: "IDLE",
        selectedSigs: [],
        historyLogs: [],
      },
      overlaySettings: {
        [MANUAL_SIG_DRAFT_STATE_KEY]: {
          drafts: [
            { sourceSigId: "sig_a", name: "시그A", priceInput: "100000", imageUrl: "" },
            { sourceSigId: "sig_b", name: "시그B", priceInput: "200000", imageUrl: "" },
          ],
          oneShotName: "한방 시그",
          oneShotPriceInput: "",
          oneShotImageUrl: "",
          sigSoldFlags: [false, false],
          sigBuyerMemberIds: [null, null],
          oneShotMarkSold: false,
        },
        [MANUAL_SIG_BROADCAST_STATE_KEY]: {
          phase: "LANDED",
          startedAt: 1_500,
          selectedSigs: selected,
          oneShotResult: null,
          overlayReloadNonce: 1,
        },
      },
    } as unknown as AppState;

    const afterSoldCheck = buildManualSigSoldPersistState(baseState, {
      sigSoldFlags: [true, true],
      oneShotMarkSold: false,
      sigBuyerMemberIds: ["m1", "m2"],
      userId: "zakiexcel",
    });

    const contribAfterSold = collectDay777SigContributionByMember(afterSoldCheck);
    expect(contribAfterSold.get("m1")).toBe(50_000);
    expect(contribAfterSold.get("m2") || 0).toBe(0);

    const afterConfirm = buildManualSigSalesConfirmState(afterSoldCheck, {
      selected,
      sigSoldFlags: [true, true],
      oneShotMarkSold: false,
      sigBuyerMemberIds: ["m1", "m2"],
      userId: "zakiexcel",
      closeRound: true,
    });

    const overlayResult = applyOverlayDonationDisplayTotals(afterConfirm, {
      fromAt: 1_000,
      day777Calc: true,
    });
    expect(overlayResult.members.find((m) => m.id === "m1")?.contribution).toBe(50_000);
    expect(overlayResult.members.find((m) => m.id === "m2")?.contribution).toBe(0);
  });

  it("후원 내역 없이 시그 판매완료·룰렛 결과만 있을 때 퐁당퐁당 기여도는 0원으로 유지된다", () => {
    const state = {
      members: [member({ id: "m1", name: "수린" })],
      donors: [],
      contributionLogs: [],
      rouletteState: {
        isRolling: false,
        result: null,
        spinCount: 0,
        startedAt: 2_000,
        phase: "LANDED",
        selectedSigs: [
          {
            id: "s1",
            name: "개인시그",
            price: 100_000,
            imageUrl: "",
            memberId: "m1",
            maxCount: 1,
            soldCount: 1,
            isRolling: false,
            isActive: true,
          },
        ],
        historyLogs: [],
      },
    } as unknown as AppState;

    expect(collectDay777SigContributionByMember(state).get("m1") || 0).toBe(0);
    const overlayResult = applyOverlayDonationDisplayTotals(state, { day777Calc: true });
    expect(overlayResult.members[0]?.contribution).toBe(0);
  });
});
