import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  filterSettlementRecordsByDeleteLogs,
  isDailyLogEntryBlockedByDeleteLog,
  isSettlementRecordRevivedFromDeleteLog,
} from "./settlement-delete-tombstone";
import { appendSettlementDeleteLog } from "./settlement";
import { reconstructSettlementFromDailyLogEntry } from "./settlement-recovery";
import type { SettlementDeleteLog, SettlementRecord } from "@/types";

const stubRecord = (id: string, title: string, createdAt: number, totalNet: number): SettlementRecord =>
  ({
    id,
    title,
    createdAt,
    totalNet,
    accountRatio: 0.7,
    toonRatio: 0.6,
    feeRate: 0.033,
    members: [],
    totalGross: totalNet,
    totalFee: 0,
    memberPositionsAtSettlement: {},
  }) as SettlementRecord;

describe("settlement delete tombstone", () => {
  it("filters deleted record id from list", () => {
    const logs: SettlementDeleteLog[] = [
      {
        recordId: "st_del_1",
        title: "테스트 정산",
        createdAt: 1000,
        deletedAt: 2000,
        totalNet: 50000,
      },
    ];
    const records = [
      stubRecord("st_del_1", "테스트 정산", 1000, 50000),
      stubRecord("st_keep", "유지", 1000, 10000),
    ];
    const filtered = filterSettlementRecordsByDeleteLogs(records, logs);
    expect(filtered.map((r) => r.id)).toEqual(["st_keep"]);
  });

  it("blocks daily log orphan that matches deleted settlement time", () => {
    const logs: SettlementDeleteLog[] = [
      {
        recordId: "st_old",
        title: "2026-08-20 방송",
        createdAt: 1_755_686_400_000,
        deletedAt: Date.now(),
        totalNet: 100000,
      },
    ];
    expect(
      isDailyLogEntryBlockedByDeleteLog(
        { at: new Date(1_755_686_400_000).toISOString(), total: 100000, members: [], donors: [] },
        logs
      )
    ).toBe(true);
  });

  it("detects revived record with new id but same title and createdAt", () => {
    const logs: SettlementDeleteLog[] = [
      {
        recordId: "st_old",
        title: "깡깡대전 2화",
        createdAt: 1_786_794_263_000,
        deletedAt: Date.now(),
        totalNet: 566000,
      },
    ];
    expect(
      isSettlementRecordRevivedFromDeleteLog(
        stubRecord("st_recovered_new", "깡깡대전 2화", 1_786_794_263_000, 566000),
        logs
      )
    ).toBe(true);
  });

  it("does not hide a distinct kept settlement created nearby with the same totalNet", () => {
    const t0 = 1_796_107_347_000; // 15:42:27
    const logs: SettlementDeleteLog[] = [
      {
        recordId: "st_auto_1201",
        title: "2026-12-01 정산",
        createdAt: t0,
        deletedAt: t0 + 180_000,
        totalNet: 3_521_839,
      },
    ];
    const kept = stubRecord("st_kept_2", "20261130마에스트라2회", t0 + 42_000, 3_521_839);
    const deleted = stubRecord("st_auto_1201", "2026-12-01 정산", t0, 3_521_839);
    const filtered = filterSettlementRecordsByDeleteLogs([kept, deleted], logs);
    expect(filtered.map((r) => r.id)).toEqual(["st_kept_2"]);
  });

  it("reconstructs settlement from daily log with original id, title, and createdAt", () => {
    const rec = reconstructSettlementFromDailyLogEntry(
      {
        at: new Date(1_796_107_347_000).toISOString(),
        total: 5_000_000,
        members: [
          { id: "m1", name: "자키", account: 3_000_000, toon: 2_000_000, contribution: 5_000_000 },
        ],
        donors: [{ id: "d1", name: "팬", amount: 3_000_000, memberId: "m1", at: 1_796_107_000_000, target: "account" }],
      },
      "2026 12 01 정산",
      {
        id: "st_orig_1201",
        createdAt: 1_796_107_347_000,
        accountRatio: 0.7,
        toonRatio: 0.6,
        feeRate: 0.033,
      }
    );
    expect(rec).not.toBeNull();
    expect(rec?.id).toBe("st_orig_1201");
    expect(rec?.title).toBe("2026 12 01 정산");
    expect(rec?.createdAt).toBe(1_796_107_347_000);
    expect(rec?.members).toHaveLength(1);
    expect(rec?.totalNet).toBeGreaterThan(0);
  });

  describe("appendSettlementDeleteLog snapshot", () => {
    const mem = new Map<string, string>();
    beforeEach(() => {
      mem.clear();
      const ls = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mem.set(k, String(v));
        },
        removeItem: (k: string) => {
          mem.delete(k);
        },
        clear: () => mem.clear(),
        key: () => null,
        length: 0,
      };
      vi.stubGlobal("localStorage", ls);
      vi.stubGlobal("window", { localStorage: ls });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("stores recordSnapshot on delete log for one-click exact restore", () => {
      const rec: SettlementRecord = {
        ...stubRecord("st_snap_1", "2026 12 01 정산", 1_796_107_347_000, 3_521_839),
        members: [
          {
            memberId: "m1",
            name: "자키",
            account: 1_000_000,
            toon: 0,
            contribution: 1_000_000,
            accountRatio: 0.7,
            toonRatio: 0.6,
            accountApplied: 700_000,
            toonApplied: 0,
            gross: 700_000,
            fee: 23_100,
            net: 676_900,
          },
        ],
      };
      const log = appendSettlementDeleteLog(rec, "user-delete-from-list", "zakiexcel");
      expect(log.recordSnapshot).toBeDefined();
      expect(log.recordSnapshot?.id).toBe("st_snap_1");
      expect(log.recordSnapshot?.members).toHaveLength(1);
    });
  });
});
