import { describe, expect, it } from "vitest";
import { defaultState, totalCombined } from "@/lib/state";
import type { AppState, Member } from "@/types";
import {
  enrichStateBeforeAuthoritativeDonationSave,
  mergeDonationApplyBase,
} from "./merge-donation-apply-base";

function members(names: string[]): Member[] {
  return names.map((name, idx) => ({
    id: `m${idx + 1}`,
    name,
    account: 0,
    toon: 0,
    contribution: 0,
  }));
}

describe("mergeDonationApplyBase", () => {
  it("keeps hint donors when server GET returns empty donors", () => {
    const hint: AppState = {
      ...defaultState(),
      members: members(["BT태호", "홍쓰"]),
      donors: [
        {
          id: "toonation:keep-1",
          name: "엔젤",
          amount: 50000,
          memberId: "m1",
          at: Date.now(),
          target: "toon",
        },
      ],
    };
    const fresh: AppState = {
      ...defaultState(),
      members: members(["멤버1", "멤버2", "멤버3"]),
      donors: [],
      updatedAt: Date.now() + 9999,
    };
    const merged = mergeDonationApplyBase(fresh, hint);
    expect(merged?.donors).toHaveLength(1);
    expect(merged?.donors[0]?.id).toBe("toonation:keep-1");
    expect(merged?.members.map((m) => m.name)).toEqual(["BT태호", "홍쓰"]);
  });

  it("keeps newer settlementResetAt from server when hint has stale stamp", () => {
    const hint: AppState = {
      ...defaultState(),
      members: members(["A"]),
      donors: [
        {
          id: "d1",
          name: "후원",
          amount: 10000,
          memberId: "m1",
          at: 1000,
          target: "account",
        },
      ],
      settlementResetAt: 5_000,
    };
    const fresh: AppState = {
      ...defaultState(),
      members: members(["A"]),
      donors: [],
      settlementResetAt: 20_000,
      updatedAt: 20_000,
    };
    const merged = mergeDonationApplyBase(fresh, hint);
    expect(merged?.settlementResetAt).toBe(20_000);
    expect(merged?.donors).toHaveLength(1);
  });

  it("unions donors from both snapshots with hint winning same id", () => {
    const hint: AppState = {
      ...defaultState(),
      members: members(["A"]),
      donors: [
        {
          id: "d1",
          name: "hint",
          amount: 1000,
          memberId: "m1",
          at: 2000,
          target: "toon",
        },
      ],
    };
    const fresh: AppState = {
      ...defaultState(),
      members: members(["A"]),
      donors: [
        {
          id: "d2",
          name: "fresh",
          amount: 2000,
          memberId: "m1",
          at: 3000,
          target: "toon",
        },
      ],
    };
    const merged = mergeDonationApplyBase(fresh, hint);
    expect(merged?.donors.map((d) => d.id).sort()).toEqual(["d1", "d2"]);
    /** 힌트 멤버 금액이 0이어도 병합 donors 합계로 엑셀 금액 반영 */
    expect(merged?.members.find((m) => m.id === "m1")?.toon).toBe(3000);
  });

  it("keeps hint overlay theme when server snapshot is default", () => {
    const hint: AppState = {
      ...defaultState(),
      members: members(["A"]),
      overlayPresets: [
        {
          id: "ov1",
          name: "방송",
          theme: "excelLive",
          membersTheme: "excelLive",
          totalTheme: "excelLive",
        } as AppState["overlayPresets"][number],
      ],
    };
    const fresh: AppState = {
      ...defaultState(),
      members: members(["A"]),
      overlayPresets: [{ id: "ov0", name: "기본", theme: "default" } as AppState["overlayPresets"][number]],
      updatedAt: Date.now() + 5000,
    };
    const merged = mergeDonationApplyBase(fresh, hint);
    expect(merged?.overlayPresets?.[0]?.theme).toBe("excelLive");
  });

  it("preserves donor message when hint row overwrites fresh without message", () => {
    const fresh: AppState = {
      ...defaultState(),
      members: [{ id: "m1", name: "BT태호", account: 0, toon: 10000, contribution: 10000 }],
      donors: [
        {
          id: "d1",
          name: "익명",
          amount: 10000,
          memberId: "m1",
          at: 1,
          target: "toon",
          message: "익명 BT태호",
        },
      ],
    };
    const hint: AppState = {
      ...fresh,
      donors: [
        {
          id: "d1",
          name: "익명",
          amount: 10000,
          memberId: "m1",
          at: 2,
          target: "toon",
        },
      ],
    };
    const merged = mergeDonationApplyBase(fresh, hint);
    expect(merged?.donors?.[0]?.message).toBe("익명 BT태호");
  });
});

describe("enrichStateBeforeAuthoritativeDonationSave", () => {
  it("prevents unmatched-apply wipe when API apply base lost prior donors", () => {
    const prior: AppState = {
      ...defaultState(),
      members: [
        { id: "m1", name: "BT태호", account: 0, toon: 120000, contribution: 120000 },
        { id: "m2", name: "연비서", account: 100000, toon: 0, contribution: 100000 },
      ],
      donors: [
        {
          id: "toonation:old-1",
          name: "철수",
          amount: 120000,
          memberId: "m1",
          at: 1,
          target: "toon",
        },
        {
          id: "toonation:old-2",
          name: "익명",
          amount: 100000,
          memberId: "m2",
          at: 2,
          target: "account",
        },
      ],
    };
    /** 미매칭 반영 직후 — GET 빈 스냅샷 위에 새 1건만 있는 상태 */
    const appliedOnlyNew: AppState = {
      ...defaultState(),
      members: [
        { id: "m1", name: "BT태호", account: 0, toon: 1000, contribution: 1000 },
        { id: "m2", name: "연비서", account: 0, toon: 0, contribution: 0 },
      ],
      donors: [
        {
          id: "toonation:new-unmatched",
          name: "후원",
          amount: 1000,
          memberId: "m1",
          at: 3,
          target: "toon",
        },
      ],
    };
    const emptyApi: AppState = { ...defaultState(), donors: [], members: members(["BT태호", "연비서"]) };
    const enriched = enrichStateBeforeAuthoritativeDonationSave(appliedOnlyNew, [prior, emptyApi]);
    expect(enriched.donors.map((d) => d.id).sort()).toEqual([
      "toonation:new-unmatched",
      "toonation:old-1",
      "toonation:old-2",
    ]);
    expect(enriched.members.find((m) => m.id === "m1")?.toon).toBe(121000);
    expect(enriched.members.find((m) => m.id === "m2")?.account).toBe(100000);
  });

  it("keeps applied roster when server members share names but different ids", () => {
    const applied: AppState = {
      ...defaultState(),
      members: [
        { id: "admin-bt", name: "BT태호", account: 0, toon: 100000, contribution: 100000 },
        { id: "admin-yb", name: "연비서", account: 100000, toon: 0, contribution: 100000 },
      ],
      donors: [
        {
          id: "d-toon",
          name: "철수",
          amount: 100000,
          memberId: "admin-bt",
          at: 10,
          target: "toon",
        },
        {
          id: "d-acc",
          name: "익명",
          amount: 100000,
          memberId: "admin-yb",
          at: 9,
          target: "account",
        },
      ],
    };
    /** 서버 GET — 이름은 같으나 id 가 m1/m2 (엑셀 0 버그의 원인) */
    const serverRoster: AppState = {
      ...defaultState(),
      members: [
        { id: "m1", name: "BT태호", account: 0, toon: 0, contribution: 0 },
        { id: "m2", name: "연비서", account: 0, toon: 0, contribution: 0 },
      ],
      donors: [],
      updatedAt: Date.now() + 99999,
    };
    const enriched = enrichStateBeforeAuthoritativeDonationSave(applied, [serverRoster]);
    expect(enriched.members.find((m) => m.id === "admin-bt")?.toon).toBe(100000);
    expect(enriched.members.find((m) => m.id === "admin-yb")?.account).toBe(100000);
    expect(enriched.members.some((m) => m.id === "m1")).toBe(false);
  });
});

describe("mergeStatePreservingDonorsUntilSettlementReset", () => {
  it("unions manual account donors with incoming toon when reset is unchanged", async () => {
    const { mergeStatePreservingDonorsUntilSettlementReset } = await import(
      "./merge-donation-apply-base"
    );
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]),
      donors: [
        {
          id: "d_bulk_1",
          name: "계좌후원",
          amount: 50000,
          memberId: "m1",
          at: 2000,
          target: "account",
        },
      ],
      updatedAt: 2000,
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, toon: 10000, contribution: 10000 })),
      donors: [
        {
          id: "toonation:new-1",
          name: "투네",
          amount: 10000,
          memberId: "m1",
          at: 3000,
          target: "toon",
        },
      ],
      updatedAt: 3000,
    };
    const merged = mergeStatePreservingDonorsUntilSettlementReset(incoming, existing);
    expect(merged.donors.map((d) => d.id).sort()).toEqual(["d_bulk_1", "toonation:new-1"]);
    expect(merged.members.find((m) => m.id === "m1")?.account).toBe(50000);
    expect(merged.members.find((m) => m.id === "m1")?.toon).toBe(10000);
  });

  it("allows empty donors when settlementResetAt advances", async () => {
    const { mergeStatePreservingDonorsUntilSettlementReset } = await import(
      "./merge-donation-apply-base"
    );
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, account: 50000, contribution: 50000 })),
      donors: [
        {
          id: "d_bulk_1",
          name: "계좌후원",
          amount: 50000,
          memberId: "m1",
          at: 2000,
          target: "account",
        },
      ],
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 9000,
      members: members(["BT태호"]),
      donors: [],
      updatedAt: 9000,
    };
    const merged = mergeStatePreservingDonorsUntilSettlementReset(incoming, existing);
    expect(merged.donors).toHaveLength(0);
    expect(merged.settlementResetAt).toBe(9000);
  });

  it("allows intentional member-init wipe when settlementResetAt advances", async () => {
    const { mergeStatePreservingDonorsUntilSettlementReset } = await import(
      "./merge-donation-apply-base"
    );
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, account: 50000, contribution: 50000 })),
      donors: [
        {
          id: "d_bulk_1",
          name: "계좌후원",
          amount: 50000,
          memberId: "m1",
          at: 2000,
          target: "account",
        },
      ],
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 9000,
      donors: [],
      updatedAt: 9000,
    };
    const merged = mergeStatePreservingDonorsUntilSettlementReset(incoming, existing);
    expect(merged.donors).toHaveLength(0);
    expect(merged.settlementResetAt).toBe(9000);
  });

  it("blocks accidental placeholder wipe when settlementResetAt did not advance", async () => {
    const { mergeStatePreservingDonorsUntilSettlementReset } = await import(
      "./merge-donation-apply-base"
    );
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, account: 50000, contribution: 50000 })),
      donors: [
        {
          id: "d_bulk_1",
          name: "계좌후원",
          amount: 50000,
          memberId: "m1",
          at: 2000,
          target: "account",
        },
      ],
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      donors: [],
      updatedAt: 9000,
    };
    const merged = mergeStatePreservingDonorsUntilSettlementReset(incoming, existing);
    expect(merged.donors).toHaveLength(1);
    expect(merged.members[0]?.name).toBe("BT태호");
  });

  it("allows intentional empty wipe when allowEmptyRosterWipe is set", async () => {
    const { mergeDonationReplaceForPersist } = await import("./merge-donation-apply-base");
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, account: 50000, contribution: 50000 })),
      donors: [
        {
          id: "d_bulk_1",
          name: "계좌후원",
          amount: 50000,
          memberId: "m1",
          at: 2000,
          target: "account",
        },
      ],
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 9000,
      donors: [],
      members: existing.members.map((m) => ({ ...m, account: 0, toon: 0, contribution: 0 })),
      updatedAt: 9000,
    };
    const merged = mergeDonationReplaceForPersist(incoming, existing, {
      allowEmptyRosterWipe: true,
    });
    expect(merged.donors).toHaveLength(0);
    expect(merged.settlementResetAt).toBe(9000);
    expect(totalCombined(merged)).toBe(0);
  });

  it("preserves manual group-split rows when toonation account donation arrives", async () => {
    const { mergeStatePreservingDonorsUntilSettlementReset } = await import(
      "./merge-donation-apply-base"
    );
    const roster = members(["BT태호", "연비서", "국고"]);
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: roster.map((m, i) => ({
        ...m,
        account: i < 2 ? 25000 : 0,
        contribution: i < 2 ? 25000 : 0,
      })),
      donors: [
        {
          id: "manual-src",
          name: "익명 단체짠",
          amount: 50000,
          memberId: "m3",
          at: 2000,
          target: "account",
          donationExcluded: true,
          groupSplitSource: true,
        },
        {
          id: "manual-src:split:m1",
          name: "익명 단체짠",
          amount: 25000,
          memberId: "m1",
          at: 2001,
          target: "account",
          groupSplit: true,
        },
        {
          id: "manual-src:split:m2",
          name: "익명 단체짠",
          amount: 25000,
          memberId: "m2",
          at: 2001,
          target: "account",
          groupSplit: true,
        },
      ],
      updatedAt: 2001,
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: roster.map((m) => ({ ...m, account: 0, toon: 0, contribution: 0 })),
      donors: [
        {
          id: "toonation:acct-1",
          name: "투네계좌",
          amount: 10000,
          memberId: "m3",
          at: 3000,
          target: "account",
        },
      ],
      updatedAt: 3000,
    };
    const merged = mergeStatePreservingDonorsUntilSettlementReset(incoming, existing);
    expect(merged.donors.map((d) => d.id).sort()).toEqual([
      "manual-src",
      "manual-src:split:m1",
      "manual-src:split:m2",
      "toonation:acct-1",
    ]);
    expect(merged.donors.find((d) => d.id === "manual-src")?.groupSplitSource).toBe(true);
    expect(merged.members.find((m) => m.id === "m1")?.account).toBe(25000);
    expect(merged.members.find((m) => m.id === "m2")?.account).toBe(25000);
    expect(merged.members.find((m) => m.id === "m3")?.account).toBe(10000);
  });

  it("does not union deleted donors back when incoming is intentional shrink", async () => {
    const { mergeStatePreservingDonorsUntilSettlementReset } = await import(
      "./merge-donation-apply-base"
    );
    const existing: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, account: 1_000_000, contribution: 1_000_000 })),
      donors: [
        { id: "d1", name: "익명", amount: 500_000, memberId: "m1", at: 2000, target: "account" },
        { id: "d2", name: "익명", amount: 500_000, memberId: "m1", at: 2001, target: "account" },
      ],
      updatedAt: 2000,
    };
    const incoming: AppState = {
      ...defaultState(),
      settlementResetAt: 1000,
      members: members(["BT태호"]).map((m) => ({ ...m, account: 500_000, contribution: 500_000 })),
      donors: [
        { id: "d1", name: "익명", amount: 500_000, memberId: "m1", at: 2000, target: "account" },
      ],
      updatedAt: 3000,
    };
    const merged = mergeStatePreservingDonorsUntilSettlementReset(incoming, existing);
    expect(merged.donors.map((d) => d.id)).toEqual(["d1"]);
    expect(merged.members.find((m) => m.id === "m1")?.account).toBe(500_000);
  });
});

describe("mergeDonationReplaceForPersist", () => {
  it("keeps incoming donors only and does not union deleted rows from existing", async () => {
    const { mergeDonationReplaceForPersist } = await import("./merge-donation-apply-base");
    const existing: AppState = {
      ...defaultState(),
      members: members(["BT태호"]),
      donors: [
        { id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" },
        { id: "d2", name: "B", amount: 20000, memberId: "m1", at: 1001, target: "account" },
      ],
      updatedAt: 1000,
    };
    const incoming: AppState = {
      ...defaultState(),
      members: members(["BT태호"]).map((m) => ({ ...m, account: 10000, contribution: 10000 })),
      donors: [
        { id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" },
      ],
      updatedAt: 2000,
    };
    const merged = mergeDonationReplaceForPersist(incoming, existing);
    expect(merged.donors.map((d) => d.id)).toEqual(["d1"]);
    expect(merged.members.find((m) => m.id === "m1")?.account).toBe(10000);
  });

  it("does not let a shorter leftover territory book overwrite popup logs", async () => {
    const { mergeDonationReplaceForPersist } = await import("./merge-donation-apply-base");
    const logA = { id: "tl_a", memberId: "m1", amount: 20, delta: 1 as const, at: 1000 };
    const logB = { id: "tl_b", memberId: "m1", amount: 40, delta: 1 as const, at: 2000 };
    const existing: AppState = {
      ...defaultState(),
      members: members(["BT태호"]),
      donors: [{ id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" }],
      territoryLogs: [logA, logB] as AppState["territoryLogs"],
      highSocietySettings: { ...defaultState().highSocietySettings!, territoryLogsResetAt: 0 },
      updatedAt: 3000,
    };
    const incoming: AppState = {
      ...defaultState(),
      members: members(["BT태호"]),
      donors: [{ id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" }],
      territoryLogs: [logA] as AppState["territoryLogs"],
      highSocietySettings: { ...defaultState().highSocietySettings!, territoryLogsResetAt: 0 },
      updatedAt: 4000,
    };
    const merged = mergeDonationReplaceForPersist(incoming, existing);
    expect(merged.territoryLogs?.map((l) => l.id).sort()).toEqual(["tl_a", "tl_b"]);
  });

  it("keeps an empty territory book after a newer reset when leftover still has old rows", async () => {
    const { mergeDonationReplaceForPersist } = await import("./merge-donation-apply-base");
    const logA = { id: "tl_a", memberId: "m1", amount: 20, delta: 1 as const, at: 1000 };
    const existing: AppState = {
      ...defaultState(),
      members: members(["BT태호"]),
      donors: [{ id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" }],
      territoryLogs: [],
      highSocietySettings: { ...defaultState().highSocietySettings!, territoryLogsResetAt: 9_000 },
      updatedAt: 9000,
    };
    const incoming: AppState = {
      ...defaultState(),
      members: members(["BT태호"]),
      donors: [{ id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" }],
      territoryLogs: [logA] as AppState["territoryLogs"],
      highSocietySettings: { ...defaultState().highSocietySettings!, territoryLogsResetAt: 0 },
      updatedAt: 9100,
    };
    const merged = mergeDonationReplaceForPersist(incoming, existing);
    expect(merged.territoryLogs).toEqual([]);
    expect(Number(merged.highSocietySettings?.territoryLogsResetAt)).toBe(9_000);
  });

  it("does not let a donation persist payload overwrite pending territory snapshot", async () => {
    const { mergeDonationReplaceForPersist } = await import("./merge-donation-apply-base");
    const existing: AppState = {
      ...defaultState(),
      members: members(["레제", "유리"]),
      donors: [{ id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" }],
      highSocietySettings: {
        ...defaultState().highSocietySettings!,
        enabled: true,
        seatMemberIds: ["m1", "m2"],
        pendingEndEntryMemberIds: ["m2"],
        memberWidthCm: { m1: 55, m2: 5 },
        territoryLogsResetAt: 0,
      },
      updatedAt: 3000,
    };
    const incoming: AppState = {
      ...defaultState(),
      members: members(["레제", "유리"]).map((m, i) =>
        i === 0 ? { ...m, account: 10000, contribution: 10000 } : m
      ),
      donors: [{ id: "d1", name: "A", amount: 10000, memberId: "m1", at: 1000, target: "account" }],
      highSocietySettings: {
        ...defaultState().highSocietySettings!,
        enabled: true,
        seatMemberIds: ["m1", "m2"],
        memberWidthCm: { m1: 55, m2: 545 },
        territoryLogsResetAt: 0,
      },
      updatedAt: 4000,
    };
    const merged = mergeDonationReplaceForPersist(incoming, existing);
    expect(merged.highSocietySettings?.pendingEndEntryMemberIds).toEqual(["m2"]);
    expect(merged.highSocietySettings?.memberWidthCm).toEqual({ m1: 55, m2: 5 });
    expect(merged.donors.map((d) => d.id)).toEqual(["d1"]);
  });

  it("keeps updated mealBattle scores from fresh and recalculates linked participants over merged donors", () => {
    const startAt = 1_000;
    const hint: AppState = {
      ...defaultState(),
      members: members(["자키", "수린"]),
      donationSyncMode: "mealBattle",
      mealBattle: {
        ...defaultState().mealBattle,
        scoreUsesRawDonationAmount: true,
        participants: [
          {
            memberId: "m1",
            name: "자키",
            score: 0,
            goal: 500_000,
            color: "#ec4899",
            donationLinkActive: true,
            donationLinkStartedAt: startAt,
          },
        ],
      },
      donors: [],
    };
    const fresh: AppState = {
      ...hint,
      donors: [
        {
          id: "toonation:meal-1",
          name: "팬",
          amount: 120_000,
          memberId: "m1",
          at: 2_000,
          target: "toon",
        },
      ],
      mealBattle: {
        ...hint.mealBattle,
        participants: [
          {
            memberId: "m1",
            name: "자키",
            score: 120_000,
            goal: 500_000,
            color: "#ec4899",
            donationLinkActive: true,
            donationLinkStartedAt: startAt,
          },
        ],
      },
    };
    const merged = mergeDonationApplyBase(fresh, hint);
    expect(merged?.mealBattle?.participants?.[0]?.score).toBe(120_000);
  });
});
