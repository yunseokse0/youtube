import { describe, expect, it } from "vitest";
import type { SettlementRecord } from "@/types";
import {
  buildFinalSettlementWorkbookData,
  buildFinalSettlementXlsxWorkbook,
  computeFinalSettlementRow,
} from "./final-settlement-workbook";

describe("final-settlement-workbook", () => {
  it("matches attached 원천세 row math exactly (10M / 20M)", () => {
    const row = computeFinalSettlementRow(
      "r1",
      "2026.11.18. 마에스트라 0화",
      Date.UTC(2026, 10, 18),
      10_000_000,
      20_000_000,
      "withholding"
    );
    expect(row.accountVat).toBe(1_000_000);
    expect(row.accountNet).toBe(9_000_000);
    expect(row.toonFee).toBe(2_000_000);
    expect(row.toonVat).toBe(2_000_000);
    expect(row.toonNet).toBe(16_000_000);
    expect(row.combinedNet).toBe(25_000_000);
    expect(row.settlementAmount).toBe(17_500_000);
    expect(row.incomeTax).toBe(525_000);
    expect(row.localIncomeTax).toBe(52_500);
    expect(row.taxAmount).toBe(577_500);
    expect(row.depositAmount).toBe(16_922_500);
  });

  it("matches attached 부가세 row math exactly (10M / 20M)", () => {
    const row = computeFinalSettlementRow(
      "r1",
      "2026.11.18. 마에스트라 0화",
      Date.UTC(2026, 10, 18),
      10_000_000,
      20_000_000,
      "vat"
    );
    expect(row.combinedNet).toBe(25_000_000);
    expect(row.settlementAmount).toBe(17_500_000);
    expect(row.taxAmount).toBe(1_750_000);
    expect(row.depositAmount).toBe(19_250_000);
  });

  it("matches 수린 1화 row from attached workbook (3,749,500 / 8,293,900)", () => {
    const row = computeFinalSettlementRow(
      "ep1",
      "2026.11.25. 마에스트라 1화",
      Date.UTC(2026, 10, 25),
      3_749_500,
      8_293_900,
      "withholding"
    );
    expect(row.accountVat).toBe(374_950);
    expect(row.accountNet).toBe(3_374_550);
    expect(row.toonFee).toBe(829_390);
    expect(row.toonVat).toBe(829_390);
    expect(row.toonNet).toBe(6_635_120);
    expect(row.combinedNet).toBe(10_009_670);
    expect(row.settlementAmount).toBe(7_006_769);
    expect(row.incomeTax).toBe(210_200);
    expect(row.localIncomeTax).toBe(21_020);
    expect(row.taxAmount).toBe(231_220);
    expect(row.depositAmount).toBe(6_775_549);
  });

  it("builds workbook with 원천세, 부가세, and per-member sheets with live Excel formulas", () => {
    const records: SettlementRecord[] = [
      {
        id: "rec1",
        title: "2026.11.18. 마에스트라 0화",
        createdAt: Date.UTC(2026, 10, 18),
        accountRatio: 70,
        toonRatio: 70,
        feeRate: 3.3,
        totalGross: 30_000_000,
        totalFee: 0,
        totalNet: 0,
        members: [
          {
            memberId: "m1",
            name: "수린",
            account: 0,
            toon: 1_400_900,
            accountRatio: 70,
            toonRatio: 70,
            accountApplied: 0,
            toonApplied: 0,
            gross: 1_400_900,
            fee: 0,
            net: 0,
            taxInvoiceIssued: false,
          },
          {
            memberId: "m2",
            name: "채영",
            account: 0,
            toon: 210_500,
            accountRatio: 70,
            toonRatio: 70,
            accountApplied: 0,
            toonApplied: 0,
            gross: 210_500,
            fee: 0,
            net: 0,
            taxInvoiceIssued: true,
          },
        ],
      },
    ];

    const data = buildFinalSettlementWorkbookData(records, { title: "마에스트라 시즌 1 정산내역서" });
    expect(data.withholdingSummary.sheetName).toBe("원천세");
    expect(data.vatSummary.sheetName).toBe("부가세");
    expect(data.memberSheets.map((s) => s.sheetName)).toEqual(["수린", "채영"]);
    expect(data.memberSheets[0]!.taxMode).toBe("withholding");
    expect(data.memberSheets[1]!.taxMode).toBe("vat");
    // 원천세 합산에는 원천세 인원(수린 1,400,900)만 포함되고 부가세 인원(채영)은 제외됨
    expect(data.withholdingSummary.rows[0]!.toon).toBe(1_400_900);
    // 부가세 합산에는 부가세 인원(채영 210,500)만 포함됨
    expect(data.vatSummary.rows[0]!.toon).toBe(210_500);
    expect(data.memberPayoutSummary).toHaveLength(2);
    expect(data.memberPayoutSummary[0]!.vatAmount).toBe(0);
    expect(data.memberPayoutSummary[1]!.withholdingTax).toBe(0);

    const wb = buildFinalSettlementXlsxWorkbook(data);
    expect(wb.SheetNames).toEqual(["원천세", "부가세", "멤버별 지급내역", "수린", "채영"]);
    expect(wb.Sheets["원천세"]!["J7"]?.f).toBe("I7*70%");
    expect(wb.Sheets["원천세"]!["K7"]?.f).toBe("ROUNDDOWN((J7*3%),-1)+ROUNDDOWN((ROUNDDOWN((J7*3%),-1)*10%),-1)");
    expect(wb.Sheets["원천세"]!["M7"]).toBeUndefined();
    expect(wb.Sheets["원천세"]!["N7"]).toBeUndefined();
    expect(wb.Sheets["부가세"]!["K7"]?.f).toBe("J7*10%");
    expect(wb.Sheets["부가세"]!["L7"]?.f).toBe("J7+K7");
    expect(wb.Sheets["수린"]!["L7"]?.v).toBe(758_624);
    expect(wb.Sheets["채영"]!["L7"]?.v).toBe(129_668);
    expect(wb.Sheets["멤버별 지급내역"]!["K7"]?.v).toBe(758_624);
    expect(wb.Sheets["멤버별 지급내역"]!["K8"]?.v).toBe(129_668);
  });
});
