import { describe, expect, it } from "vitest";
import type { SettlementRecord } from "@/types";
import {
  buildFinalSettlementWorkbookData,
  buildFinalSettlementXlsxWorkbook,
  computeFinalSettlementRoundRow,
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

  it("matches attached 회차별 1화 math exactly (6,826,900 / 17,172,800)", () => {
    const row = computeFinalSettlementRoundRow(
      "ep1",
      "2026.11.25. 마에스트라 1화",
      Date.UTC(2026, 10, 25),
      6_826_900,
      17_172_800
    );
    expect(row.accountVat).toBe(682_690);
    expect(row.accountNet).toBe(6_144_210);
    expect(row.toonFee).toBe(1_717_280);
    expect(row.toonVat).toBe(1_717_280);
    expect(row.toonNet).toBe(13_738_240);
    expect(row.combinedNet).toBe(19_882_450);
    expect(row.payoutShare).toBe(13_917_715);
    expect(row.companyShare).toBe(5_964_735);
  });

  it("builds workbook with 회차별, 멤버별 지급내역, and per-member sheets (no 원천세/부가세 summary tabs)", () => {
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
    expect(data.roundSummary.sheetName).toBe("회차별");
    expect(data.memberSheets.map((s) => s.sheetName)).toEqual(["수린", "채영"]);
    expect(data.memberSheets[0]!.taxMode).toBe("withholding");
    expect(data.memberSheets[1]!.taxMode).toBe("vat");
    // 회차별 시트는 해당 회차 전체 멤버(수린 + 채영)의 계좌/투네 합계를 집계
    expect(data.roundSummary.rows[0]!.toon).toBe(1_611_400);
    expect(data.roundSummary.totals.grossTotal).toBe(1_611_400);
    expect(data.memberPayoutSummary).toHaveLength(2);
    expect(data.memberPayoutSummary[0]!.vatAmount).toBe(0);
    expect(data.memberPayoutSummary[1]!.withholdingTax).toBe(0);

    const wb = buildFinalSettlementXlsxWorkbook(data);
    expect(wb.SheetNames).toEqual(["회차별", "멤버별 지급내역", "수린", "채영"]);
    expect(wb.Sheets["회차별"]!["D6"]?.v).toBe(0);
    expect(wb.Sheets["회차별"]!["D6"]?.f).toBeUndefined();
    expect(wb.Sheets["회차별"]!["F6"]?.v).toBe(161_140);
    expect(wb.Sheets["회차별"]!["G6"]?.v).toBe(161_140);
    expect(wb.Sheets["회차별"]!["H6"]?.v).toBe(1_289_120);
    expect(wb.Sheets["회차별"]!["I6"]?.v).toBe(1_289_120);
    expect(wb.Sheets["회차별"]!["J6"]?.v).toBe(902_384);
    expect(wb.Sheets["회차별"]!["K6"]?.v).toBe(386_736);
    expect(wb.Sheets["회차별"]!["B8"]?.v).toBe(1_611_400);
    expect(wb.Sheets["회차별"]!["B8"]?.f).toBeUndefined();
    expect(wb.Sheets["회차별"]!["L6"]).toBeUndefined();
    expect(wb.Sheets["회차별"]!["M6"]).toBeUndefined();
    expect(wb.Sheets["수린"]!["I5"]?.v).toBe("유튜버명: 수린");
    expect(wb.Sheets["수린"]!["J8"]?.v).toBe(784_504);
    expect(wb.Sheets["수린"]!["J8"]?.f).toBeUndefined();
    expect(wb.Sheets["수린"]!["E11"]?.v).toBe(15_690);
    expect(wb.Sheets["수린"]!["E11"]?.f).toBeUndefined();
    expect(wb.Sheets["수린"]!["H11"]?.v).toBe(767_254);
    expect(wb.Sheets["채영"]!["E14"]?.v).toBe(11_788);
    expect(wb.Sheets["채영"]!["E14"]?.f).toBeUndefined();
    expect(wb.Sheets["채영"]!["F14"]?.v).toBe(129_668);
    expect(wb.Sheets["멤버별 지급내역"]!["K7"]?.v).toBe(767_254);
    expect(wb.Sheets["멤버별 지급내역"]!["K7"]?.f).toBeUndefined();
    expect(wb.Sheets["멤버별 지급내역"]!["K8"]?.v).toBe(129_668);
  });

  it("matches attached 유하 member sheet totals (5,243,259 -> 5,127,919 / 5,767,584)", () => {
    const records: SettlementRecord[] = [
      {
        id: "r1",
        title: "2026.11.25. 마에스트라 1화",
        createdAt: Date.UTC(2026, 10, 25),
        accountRatio: 70,
        toonRatio: 70,
        feeRate: 3.3,
        totalGross: 0,
        totalFee: 0,
        totalNet: 0,
        members: [
          {
            memberId: "m_yuha",
            name: "유하",
            account: 1_357_300,
            toon: 7_836_000,
            accountRatio: 70,
            toonRatio: 70,
            accountApplied: 0,
            toonApplied: 0,
            gross: 0,
            fee: 0,
            net: 0,
            taxInvoiceIssued: false,
          },
        ],
      },
    ];
    const data = buildFinalSettlementWorkbookData(records);
    const yuha = data.memberSheets[0]!;
    expect(yuha.totals.settlementAmount).toBe(5_243_259);
    expect(yuha.totals.incomeTax).toBe(104_860);
    expect(yuha.totals.localIncomeTax).toBe(10_480);
    expect(yuha.totals.taxAmount).toBe(115_340);
    expect(yuha.totals.withholdingDepositAmount).toBe(5_127_919);
    expect(yuha.totals.vatAmount).toBe(524_325);
    expect(yuha.totals.vatDepositAmount).toBe(5_767_584);
  });
});
