import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { Donor, SettlementRecord } from "@/types";
import {
  aggregateDonorsByName,
  aggregateMemberDonors,
  buildDailyLogMinAtByDonorId,
  buildDonorMessageFallbackMaps,
  formatExportDateTime,
  recordToMemberDonorsCsv,
  recordToMemberDonorsXlsxBlob,
  repairSettlementDonorTimestamps,
  resolveDonorMessageFromMaps,
  resolveSettlementDonors,
} from "@/lib/settlement-donor-export";
import { buildSettlementRecordFromDonorExportXlsx } from "@/lib/settlement-donor-import";

const baseRecord: SettlementRecord = {
  id: "st_test",
  title: "테스트 정산",
  createdAt: new Date("2026-07-29T12:00:00.000Z").getTime(),
  accountRatio: 0.7,
  toonRatio: 0.6,
  feeRate: 0.033,
  members: [
    {
      memberId: "m1",
      name: "A",
      realName: "",
      account: 0,
      toon: 0,
      accountRatio: 0.7,
      toonRatio: 0.6,
      accountApplied: 0,
      toonApplied: 0,
      gross: 0,
      fee: 0,
      net: 0,
    },
    {
      memberId: "m2",
      name: "B",
      realName: "",
      account: 0,
      toon: 0,
      accountRatio: 0.7,
      toonRatio: 0.6,
      accountApplied: 0,
      toonApplied: 0,
      gross: 0,
      fee: 0,
      net: 0,
    },
  ],
  totalGross: 0,
  totalFee: 0,
  totalNet: 0,
};

describe("repairSettlementDonorTimestamps", () => {
  it("uses earliest at from daily log snapshots when settlement batch-stamped same time", () => {
    const batchAt = Date.parse("2026-08-19T22:15:32.000Z");
    const earlyAt = Date.parse("2026-08-19T19:05:00.000Z");
    const donors: Donor[] = [
      {
        id: "toonation:toon-abc-1",
        name: "후원자A",
        amount: 1000,
        memberId: "m1",
        at: batchAt,
        target: "toon",
      },
    ];
    const log = {
      "2026-08-19": [
        {
          at: "2026-08-19T20:00:00.000Z",
          total: 1000,
          members: [],
          donors: [{ ...donors[0]!, at: earlyAt }],
        },
        {
          at: "2026-08-19T22:16:00.000Z",
          total: 1000,
          members: [],
          donors: [{ ...donors[0]!, at: batchAt }],
        },
      ],
    };
    const repaired = repairSettlementDonorTimestamps(donors, {
      dailyLog: log,
      settlementCreatedAt: batchAt + 60_000,
    });
    expect(repaired[0]?.at).toBe(earlyAt);
  });

  it("prefers live donor list (referenceDonors) at over settlement snapshot and daily log", () => {
    const batchAt = Date.parse("2026-08-19T22:15:32.000Z");
    const listAt = Date.parse("2026-08-19T20:30:00.000Z");
    const logAt = Date.parse("2026-08-19T19:05:00.000Z");
    const donors: Donor[] = [
      {
        id: "d-live-1",
        name: "후원자A",
        amount: 5000,
        memberId: "m1",
        at: batchAt,
        target: "toon",
      },
    ];
    const repaired = repairSettlementDonorTimestamps(donors, {
      referenceDonors: [{ ...donors[0]!, at: listAt }],
      dailyLog: {
        "2026-08-19": [
          {
            at: "2026-08-19T21:00:00.000Z",
            total: 5000,
            members: [],
            donors: [{ ...donors[0]!, at: logAt }],
          },
        ],
      },
    });
    expect(repaired[0]?.at).toBe(listAt);
  });

  it("parses embedded ISO timestamp from toonation fallback id", () => {
    const iso = "2026-06-04T10:00:00.000Z";
    const wrongAt = Date.parse("2026-08-19T22:15:32.000Z");
    const donors: Donor[] = [
      {
        id: `toonation:fp-${iso}-5000-abc-xyz`,
        name: "후원자",
        amount: 5000,
        memberId: "m1",
        at: wrongAt,
        target: "toon",
      },
    ];
    const repaired = repairSettlementDonorTimestamps(donors, {});
    expect(repaired[0]?.at).toBe(Date.parse(iso));
  });
});

describe("buildDailyLogMinAtByDonorId", () => {
  it("returns minimum at per donor id across log entries", () => {
    const map = buildDailyLogMinAtByDonorId({
      "2026-08-19": [
        {
          at: "2026-08-19T21:00:00.000Z",
          total: 0,
          members: [],
          donors: [{ id: "d1", name: "a", amount: 1, memberId: "m1", at: 3000 }],
        },
        {
          at: "2026-08-19T22:00:00.000Z",
          total: 0,
          members: [],
          donors: [{ id: "d1", name: "a", amount: 1, memberId: "m1", at: 1000 }],
        },
      ],
    });
    expect(map.get("d1")).toBe(1000);
  });
});

describe("resolveSettlementDonors", () => {
  it("uses donors snapshot on record when present", () => {
    const donors: Donor[] = [
      { id: "d1", name: "후원자1", amount: 1000, memberId: "m1", at: 1 },
    ];
    expect(resolveSettlementDonors({ ...baseRecord, donors }, {})).toEqual(donors);
  });

  it("falls back to daily log entry before settlement time", () => {
    const donors: Donor[] = [
      { id: "d1", name: "후원자1", amount: 5000, memberId: "m1", at: 1, target: "toon" },
    ];
    const log = {
      "2026-07-29": [
        {
          at: "2026-07-29T11:00:00.000Z",
          total: 5000,
          members: [],
          donors,
        },
      ],
    };
    expect(resolveSettlementDonors(baseRecord, log)).toEqual(donors);
  });
});

describe("aggregateMemberDonors", () => {
  it("groups by member and donor name with channel split", () => {
    const donors: Donor[] = [
      { id: "d1", name: "철수", amount: 10000, memberId: "m1", at: 1, target: "account" },
      { id: "d2", name: "철수", amount: 5000, memberId: "m1", at: 2, target: "toon" },
      { id: "d3", name: "영희", amount: 3000, memberId: "m2", at: 3, target: "toon" },
    ];
    const rows = aggregateMemberDonors(baseRecord, donors);
    expect(rows).toHaveLength(2);
    const a = rows.find((r) => r.memberId === "m1" && r.donorName === "철수");
    expect(a?.totalAmount).toBe(15000);
    expect(a?.count).toBe(2);
    expect(a?.accountAmount).toBe(10000);
    expect(a?.toonAmount).toBe(5000);
  });
});

describe("formatExportDateTime", () => {
  it("formats local time without trailing Z", () => {
    const s = formatExportDateTime(Date.parse("2026-08-05T11:21:41.433Z"));
    expect(s).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(s).not.toContain("Z");
    expect(s).not.toContain("T");
  });
});

describe("resolveDonorMessageFromMaps", () => {
  it("does not copy toon message onto empty account row with same name+amount", () => {
    const maps = buildDonorMessageFallbackMaps(undefined, [
      {
        id: "toon-1",
        name: "박승우",
        amount: 14_100,
        memberId: "m1",
        at: 1_700_000_000_000,
        target: "toon",
        message: "영실",
      },
    ]);
    const accountEmpty: Donor = {
      id: "acc-1",
      name: "박승우",
      amount: 14_100,
      memberId: "m1",
      at: 1_700_000_100_000,
      target: "account",
    };
    expect(resolveDonorMessageFromMaps(accountEmpty, maps)).toBe("");
  });

  it("restores empty message only from same-target name+amount+timestamp reference, not different-time donations", () => {
    const maps = buildDonorMessageFallbackMaps(undefined, [
      {
        id: "acc-ref",
        name: "박승우",
        amount: 14_100,
        memberId: "m1",
        at: 1_700_000_000_000,
        target: "account",
        message: "계좌메모",
      },
      {
        id: "toon-earlier",
        name: "여zl",
        amount: 15_100,
        memberId: "m2",
        at: 1_700_000_000_000,
        target: "toon",
        message: "유하 개구리 벗어라",
      },
    ]);
    const sameTimeEmpty: Donor = {
      id: "acc-other",
      name: "박승우",
      amount: 14_100,
      memberId: "m1",
      at: 1_700_000_000_000,
      target: "account",
    };
    expect(resolveDonorMessageFromMaps(sameTimeEmpty, maps)).toBe("계좌메모");

    // 14 minutes later, same donor & amount with NO message must stay empty
    const laterEmpty: Donor = {
      id: "toon-later",
      name: "여zl",
      amount: 15_100,
      memberId: "m2",
      at: 1_700_000_855_000,
      target: "toon",
    };
    expect(resolveDonorMessageFromMaps(laterEmpty, maps)).toBe("");
  });

  it("keeps explicitly cleared message empty instead of restoring from dailyLog/reference", () => {
    const maps = buildDonorMessageFallbackMaps(undefined, [
      {
        id: "toon-cleared",
        name: "여zl",
        amount: 15_100,
        memberId: "m1",
        at: 1_700_000_000_000,
        target: "toon",
        message: "유하 개구리 벗어라",
      },
    ]);
    const clearedByEmptyStr: Donor = {
      id: "toon-cleared",
      name: "여zl",
      amount: 15_100,
      memberId: "m1",
      at: 1_700_000_000_000,
      target: "toon",
      message: "",
    };
    expect(resolveDonorMessageFromMaps(clearedByEmptyStr, maps)).toBe("");

    const clearedByEditAt: Donor = {
      id: "toon-cleared",
      name: "여zl",
      amount: 15_100,
      memberId: "m1",
      at: 1_700_000_000_000,
      target: "toon",
      donorMessageEditAt: 1_700_000_100_000,
    };
    expect(resolveDonorMessageFromMaps(clearedByEditAt, maps)).toBe("");
  });
});

describe("recordToMemberDonorsCsv", () => {
  it("includes donation message in detail rows", () => {
    const donors: Donor[] = [
      {
        id: "d1",
        name: "익명",
        amount: 10000,
        memberId: "m1",
        at: Date.parse("2026-07-29T11:30:00.000Z"),
        target: "account",
        message: "계좌 응원합니다",
      },
    ];
    const csv = recordToMemberDonorsCsv(baseRecord, donors);
    expect(csv).toContain("메시지");
    expect(csv).toContain("계좌 응원합니다");
    expect(csv).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.*Z/);
  });

  it("sorts detail rows newest first across members and formats amounts with commas", () => {
    const donors: Donor[] = [
      { id: "a", name: "먼저", amount: 1000, memberId: "m1", at: Date.parse("2026-07-29T10:00:00.000Z"), target: "account" },
      { id: "b", name: "중간", amount: 25000, memberId: "m2", at: Date.parse("2026-07-29T11:00:00.000Z"), target: "toon" },
      { id: "c", name: "나중", amount: 1234567, memberId: "m1", at: Date.parse("2026-07-29T12:00:00.000Z"), target: "account" },
    ];
    const csv = recordToMemberDonorsCsv(baseRecord, donors);
    const detail = csv.split("\r\n").slice(2, 5).join("\n");
    expect(detail.indexOf("나중")).toBeLessThan(detail.indexOf("중간"));
    expect(detail.indexOf("중간")).toBeLessThan(detail.indexOf("먼저"));
    expect(csv).toContain('"1,234,567"');
    expect(csv).toContain('"25,000"');
  });

  it("includes overall per-donor totals section across all members", () => {
    const donors: Donor[] = [
      { id: "a", name: "2호", amount: 100_000, memberId: "m1", at: 1, target: "account" },
      { id: "b", name: "2호", amount: 680_500, memberId: "m2", at: 2, target: "toon" },
      { id: "c", name: "알마~", amount: 55_500, memberId: "m2", at: 3, target: "toon" },
    ];
    const csv = recordToMemberDonorsCsv(baseRecord, donors);
    expect(csv).toContain("후원자별 합계");
    expect(csv).toContain('"780,500"');
    expect(csv).toContain('"총합계"');
    expect(csv).toContain('"836,000"');
  });
});

describe("aggregateDonorsByName & recordToMemberDonorsXlsxBlob", () => {
  it("aggregates total donations per donor across all members and appends 후원자별합계 sheet", async () => {
    const donors: Donor[] = [
      { id: "d1", name: "2호", amount: 100_000, memberId: "m1", at: Date.parse("2026-07-29T10:00:00.000Z"), target: "account" },
      { id: "d2", name: "2호", amount: 680_500, memberId: "m2", at: Date.parse("2026-07-29T11:00:00.000Z"), target: "toon" },
      { id: "d3", name: "알마~", amount: 55_500, memberId: "m2", at: Date.parse("2026-07-29T12:00:00.000Z"), target: "toon" },
    ];

    const summary = aggregateDonorsByName(baseRecord, donors);
    expect(summary).toHaveLength(2);
    expect(summary[0]?.donorName).toBe("2호");
    expect(summary[0]?.totalAmount).toBe(780_500);
    expect(summary[0]?.count).toBe(2);
    expect(summary[0]?.accountAmount).toBe(100_000);
    expect(summary[0]?.toonAmount).toBe(680_500);
    expect(summary[0]?.memberNames).toEqual(["B", "A"]);

    const blob = recordToMemberDonorsXlsxBlob(baseRecord, donors);
    const buf = new Uint8Array(await blob.arrayBuffer());
    const wb = XLSX.read(buf, { type: "array" });

    expect(wb.SheetNames.slice(0, 3)).toEqual(["건별내역", "멤버별후원자합계", "후원자별합계"]);
    const detailAoA = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets["건별내역"]!, {
      header: 1,
      defval: "",
    });
    expect(detailAoA[0]).toEqual(["후원시각", "멤버", "멤버실명", "후원자", "금액", "채널", "메시지"]);
    expect(detailAoA[1]?.[1]).toBe("B");
    expect(detailAoA[1]?.[3]).toBe("알마~");

    const aoa = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets["후원자별합계"]!, {
      header: 1,
      defval: "",
    });
    expect(aoa[0]).toEqual(["순위", "후원자", "합계금액", "후원횟수", "계좌합", "투네합", "후원멤버"]);
    expect(aoa[1]).toEqual([1, "2호", 780_500, 2, 100_000, 680_500, "B, A"]);
    expect(aoa[2]).toEqual([2, "알마~", 55_500, 1, 0, 55_500, "B"]);
    expect(aoa[3]).toEqual(["", "총합계", 836_000, 3, 100_000, 736_000, "2명"]);

    // Re-importing via 건별내역 remains unaffected
    const reimported = buildSettlementRecordFromDonorExportXlsx(buf);
    expect(reimported?.donors).toHaveLength(3);
  });
});
