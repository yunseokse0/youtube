import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import type { SettlementMemberResult, SettlementRecord } from "@/types";
import {
  buildFullSettlementHtml,
  buildMemberPaymentStatementHtml,
  computeExcelWithholding,
  computeFullSettlementSummary,
  computeMemberPaymentStatement,
  formatBroadcastDateLabel,
  listPayableMembers,
  recordToFullSettlementXlsxBlob,
} from "@/lib/settlement-payment-statement";

const member = (overrides: Partial<SettlementMemberResult> = {}): SettlementMemberResult => ({
  memberId: "m1",
  name: "테스트",
  realName: "홍길동",
  account: 1_000_000,
  toon: 1_000_000,
  accountRatio: 0.7,
  toonRatio: 0.7,
  accountApplied: 0,
  toonApplied: 0,
  gross: 0,
  fee: 0,
  net: 0,
  ...overrides,
});

const record = (overrides: Partial<SettlementRecord> = {}): SettlementRecord => ({
  id: "st_1",
  title: "2026.08.02. 매출 정산서",
  createdAt: new Date("2026-08-02T12:00:00+09:00").getTime(),
  accountRatio: 0.7,
  toonRatio: 0.7,
  feeRate: 0.033,
  members: [member()],
  totalGross: 0,
  totalFee: 0,
  totalNet: 0,
  ...overrides,
});

describe("computeMemberPaymentStatement (정산서.xlsx)", () => {
  it("matches sample: account 1M + toon 1M → payout 1,150,730", () => {
    const stmt = computeMemberPaymentStatement(record(), member());
    expect(stmt.accountGross).toBe(1_000_000);
    expect(stmt.accountPlatformFee).toBe(0);
    expect(stmt.accountVat).toBe(100_000);
    expect(stmt.accountNet).toBe(900_000);
    expect(stmt.accountStreamerShare).toBe(630_000);

    expect(stmt.toonGross).toBe(1_000_000);
    expect(stmt.toonPlatformFee).toBe(100_000);
    expect(stmt.toonVat).toBe(100_000);
    expect(stmt.toonNet).toBe(800_000);
    expect(stmt.toonStreamerShare).toBe(560_000);

    expect(stmt.pretaxTotal).toBe(1_190_000);
    expect(stmt.withholding).toBe(39_270);
    expect(stmt.payout).toBe(1_150_730);
    expect(stmt.outputVat).toBe(0);
    expect(stmt.finalPayout).toBe(1_150_730);
  });

  it("tax invoice member: no withholding, tax = vat 10%, 입금액 = 지급액 + vat", () => {
    const stmt = computeMemberPaymentStatement(record({ taxInvoiceIssued: true }), member());
    expect(stmt.taxInvoiceIssued).toBe(true);
    expect(stmt.pretaxTotal).toBe(1_190_000);
    expect(stmt.withholding).toBe(0);
    expect(stmt.payout).toBe(1_190_000);
    expect(stmt.outputVat).toBe(119_000);
    expect(stmt.tax).toBe(119_000);
    expect(stmt.finalPayout).toBe(1_309_000);
  });

  it("withholding member: tax = withholding", () => {
    const stmt = computeMemberPaymentStatement(record(), member());
    expect(stmt.taxInvoiceIssued).toBe(false);
    expect(stmt.tax).toBe(39_270);
  });

  it("prefers per-member taxInvoiceIssued over record default", () => {
    const withMemberOn = computeMemberPaymentStatement(
      record({ taxInvoiceIssued: false }),
      member({ taxInvoiceIssued: true })
    );
    expect(withMemberOn.withholding).toBe(0);
    expect(withMemberOn.outputVat).toBe(119_000);
    expect(withMemberOn.finalPayout).toBe(1_309_000);

    const withMemberOff = computeMemberPaymentStatement(
      record({ taxInvoiceIssued: true }),
      member({ taxInvoiceIssued: false })
    );
    expect(withMemberOff.outputVat).toBe(0);
    expect(withMemberOff.finalPayout).toBe(1_150_730);
  });

  it("uses accountSource/toonSource as gross when vat-included snapshot exists", () => {
    const stmt = computeMemberPaymentStatement(
      record(),
      member({
        account: 909_000,
        toon: 909_000,
        accountSource: 1_000_000,
        toonSource: 1_000_000,
      })
    );
    expect(stmt.accountGross).toBe(1_000_000);
    expect(stmt.toonGross).toBe(1_000_000);
    expect(stmt.payout).toBe(1_150_730);
  });

  it("formats broadcast date like 2026.08.02(일)", () => {
    expect(formatBroadcastDateLabel(new Date("2026-08-02T12:00:00+09:00").getTime())).toBe(
      "2026.08.02(일)"
    );
  });

  it("listPayableMembers skips empty rows", () => {
    const rec = record({
      members: [
        member({ memberId: "m1" }),
        member({
          memberId: "m2",
          name: "빈행",
          account: 0,
          toon: 0,
          accountApplied: 0,
          toonApplied: 0,
          gross: 0,
          fee: 0,
          net: 0,
        }),
      ],
    });
    expect(listPayableMembers(rec).map((m) => m.memberId)).toEqual(["m1"]);
  });
});

describe("computeFullSettlementSummary (정산서.xlsx 전체 정산서)", () => {
  it("matches Excel sample row and remittance footer", () => {
    const summary = computeFullSettlementSummary(record());
    expect(summary.rows).toHaveLength(1);
    const row = summary.rows[0]!;
    expect(row.accountVat).toBe(100_000);
    expect(row.accountNet).toBe(900_000);
    expect(row.toonPlatformFee).toBe(100_000);
    expect(row.toonVat).toBe(100_000);
    expect(row.toonNet).toBe(800_000);
    expect(row.settlementTotal).toBe(1_700_000);
    expect(row.streamerShare70).toBe(1_190_000);
    expect(row.studioShare30).toBe(510_000);
    expect(row.incomeTax).toBe(35_700);
    expect(row.localIncomeTax).toBe(3_570);
    expect(row.withholding).toBe(39_270);
    expect(row.payout).toBe(1_150_730);

    expect(summary.sumVatTotal).toBe(200_000);
    expect(summary.sumWithholding).toBe(39_270);
    expect(summary.sumPayout).toBe(1_150_730);
    expect(summary.sumStudioShare).toBe(510_000);
    expect(summary.totalGrossDonation).toBe(2_000_000);
    expect(summary.taxGrandTotal).toBe(239_270);
    expect(summary.productionShare).toBe(255_000);
    expect(summary.treasuryShare).toBe(0);
    expect(summary.remittanceSubtotal).toBe(255_000);
    expect(summary.productionVat).toBe(25_500);
    expect(summary.productionTransfer).toBe(280_500);
  });

  it("studio and production share are 0 when member ratios are 100%", () => {
    const summary = computeFullSettlementSummary(
      record({
        accountRatio: 1,
        toonRatio: 1,
        members: [member({ accountRatio: 1, toonRatio: 1 })],
      })
    );
    const row = summary.rows[0]!;
    expect(row.settlementTotal).toBe(1_700_000);
    expect(row.streamerShare70).toBe(1_700_000);
    expect(row.studioShare30).toBe(0);
    expect(summary.sumStudioShare).toBe(0);
    expect(summary.productionShare).toBe(0);
    expect(summary.productionVat).toBe(0);
    expect(summary.productionTransfer).toBe(0);
  });

  it("includes treasury 50% when includeTreasuryInFullStatement is set", () => {
    const summary = computeFullSettlementSummary(
      record({ includeTreasuryInFullStatement: true })
    );
    expect(summary.productionShare).toBe(255_000);
    expect(summary.treasuryShare).toBe(255_000);
    expect(summary.remittanceSubtotal).toBe(510_000);
    expect(summary.productionVat).toBe(51_000);
    expect(summary.productionTransfer).toBe(561_000);
  });

  it("omits treasury member rows when omitTreasuryFromSettlement", () => {
    const rec = record({
      omitTreasuryFromSettlement: true,
      members: [
        member({ memberId: "m1" }),
        member({ memberId: "tr", name: "국고", account: 500_000, toon: 0 }),
      ],
    });
    expect(computeFullSettlementSummary(rec).rows.map((r) => r.memberId)).toEqual(["m1"]);
  });

  it("tax invoice row: 세금=부가세, 입금액=지급액+부가세, 원천세 총 합계에서 제외", () => {
    const rec = record({
      members: [
        member({ memberId: "m1" }),
        member({ memberId: "m2", name: "발행", taxInvoiceIssued: true }),
      ],
    });
    const summary = computeFullSettlementSummary(rec);
    const inv = summary.rows.find((r) => r.memberId === "m2")!;
    expect(inv.withholding).toBe(0);
    expect(inv.tax).toBe(119_000);
    expect(inv.payout).toBe(1_309_000);
    const wh = summary.rows.find((r) => r.memberId === "m1")!;
    expect(wh.tax).toBe(39_270);
    expect(wh.payout).toBe(1_150_730);
    expect(summary.sumWithholding).toBe(39_270);
    expect(summary.sumPayout).toBe(1_150_730 + 1_309_000);
  });

  it("computeExcelWithholding uses ROUNDDOWN to tens", () => {
    expect(computeExcelWithholding(1_190_000)).toEqual({
      incomeTax: 35_700,
      localIncomeTax: 3_570,
      withholding: 39_270,
    });
  });
});

describe("buildMemberPaymentStatementHtml layout", () => {
  it("uses bordered centered pay-table with Excel column ratios", () => {
    const html = buildMemberPaymentStatementHtml(record(), member());
    expect(html).toContain('class="pay-table"');
    expect(html).toContain('class="total-table"');
    expect(html).toContain('class="deduct-inner"');
    expect(html).not.toContain('class="pay-block"');
    expect(html).not.toContain('class="vbox"');
    expect(html).toContain('style="width:20%"');
    expect(html).toContain("기본 공제");
    expect(html).toContain("플랫폼 수수료");
    expect(html).toContain('colspan="2"');
    expect(html).toContain('rowspan="2"');
    expect(html).toContain("width: 680px");
    expect(html).toMatch(/table\.pay-table tbody td\.n\s*\{[^}]*line-height:\s*1\.25/s);
    expect(html).toMatch(/table\.pay-table thead th\.h\s*\{[^}]*line-height:\s*1\.25/s);
    expect(html).toMatch(/table\.pay-table tbody td\.n\s*\{[^}]*vertical-align:\s*middle/s);
    expect(html).toMatch(/text-align:\s*left/);
    expect(html).toContain("1,150,730");
  });

  it("embeds uploaded logo in header when provided", () => {
    const html = buildMemberPaymentStatementHtml(record(), member(), {
      logoDataUrl: "data:image/png;base64,abc",
    });
    expect(html).toContain('class="logo-img"');
    expect(html).toContain("data:image/png;base64,abc");
    expect(html).toContain('class="header-row"');
  });
});

describe("buildFullSettlementHtml", () => {
  it("omits income/local tax columns and keeps table borders on blank footer cells", () => {
    const html = buildFullSettlementHtml(record());
    expect(html).toContain("<th>지급액</th><th>세금</th><th>입금액</th>");
    expect(html).toContain("<th>수익</th>");
    expect(html).not.toContain("정산금의 70%");
    expect(html).not.toContain("정산금의 30%");
    expect(html).not.toContain(">매출<");
    expect(html).toContain("원천세 총 합계");
    expect(html).not.toContain(">소득세<");
    expect(html).not.toContain(">지방소득세<");
    expect(html).toContain('class="foot-mini"');
    expect(html).toContain("empty-cells:show");
    expect(html).toContain('class="blank"');
    expect(html).not.toContain('colspan="4"');
    expect(html).toContain("line-height: 1.25");
    expect(html).toContain("vertical-align: middle");
  });

  it("recordToFullSettlementXlsxBlob matches PDF table structure, merges, and 3-column bottom summary", async () => {
    const blob = recordToFullSettlementXlsxBlob(record());
    const buf = new Uint8Array(await blob.arrayBuffer());
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets["전체정산서"]!;
    const aoa = XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1, defval: "" });

    // Row 0: title, Row 1: date, Row 2: header, Row 3: member 1, Row 4: tfoot labels (no blank gap)
    expect(aoa[0]?.[0]).toBe("2026.08.02. 매출 정산서");
    expect(aoa[2]).toEqual([
      "#",
      "이름",
      "계좌후원",
      "투네이션",
      "계좌 부가세",
      "계좌정산금",
      "투네수수료",
      "투네부가세",
      "투네정산금",
      "정산금 총액",
      "지급액",
      "세금",
      "입금액",
      "수익",
    ]);
    expect(aoa[3]?.[1]).toBe("테스트");
    expect(aoa[4]?.[4]).toBe("계좌 부가세 합계");
    expect(aoa[5]?.[12]).toBeTypeOf("number");
    // Row 7: 3-column bottom summary on same row
    expect(aoa[7]?.[0]).toBe("총매출");
    expect(aoa[7]?.[5]).toBe("세금합계");
    expect(aoa[7]?.[10]).toBe("제작진");
    expect(aoa[8]?.[10]).toBe("국고 50%");
    expect(aoa[8]?.[12]).toBe("");
    expect(aoa[11]?.[10]).toBe("총 송금금액");
    expect((ws["!merges"] ?? []).length).toBeGreaterThanOrEqual(16);
  });
});
