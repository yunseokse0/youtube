"use client";

import React, { useMemo, useState } from "react";
import type { SettlementRecord } from "@/types";
import { downloadBlobFile } from "@/lib/download";
import {
  FINAL_SETTLEMENT_COLORS,
  buildFinalSettlementWorkbookData,
  buildFinalSettlementXlsxBlob,
  formatSettlementRoundLabel,
  type FinalSettlementMemberPayoutRow,
  type FinalSettlementRoundSheetData,
  type FinalSettlementSheetData,
  type FinalSettlementTaxMode,
} from "@/lib/final-settlement-workbook";

type Props = {
  selectedRecords: SettlementRecord[];
  onRemoveRecord: (id: string) => void;
  onClearSelection: () => void;
};

function fmtWon(n: number): string {
  if (!n || Math.round(n) === 0) return "-";
  return Math.round(n).toLocaleString("ko-KR");
}

function SheetTable({
  sheet,
  title,
  payoutRatioPct,
  forPrint = false,
}: {
  sheet: FinalSettlementSheetData;
  title: string;
  payoutRatioPct: number;
  forPrint?: boolean;
}) {
  const isVat = sheet.taxMode === "vat";
  const borderClass = forPrint ? "border border-black" : "border border-neutral-500";
  const textBase = forPrint ? "text-[11px] text-black" : "text-[11px] text-neutral-950";
  const whDeductionTotal = sheet.totals.incomeTax + sheet.totals.localIncomeTax;

  return (
    <div
      className={forPrint ? "bg-white p-5 text-black" : "overflow-x-auto rounded bg-white p-3 text-black"}
      style={{ fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif" }}
    >
      <table className={`w-full border-collapse whitespace-nowrap ${textBase}`}>
        <thead>
          <tr>
            <th
              colSpan={10}
              className="py-3 text-center text-lg font-extrabold tracking-tight text-black"
              style={{ backgroundColor: "#FFFFFF" }}
            >
              {title}
              <span className="ml-2 text-xs font-semibold text-neutral-600">
                [{sheet.memberName || sheet.sheetName} ({isVat ? "부가세" : "원천세"}) · 지급비율 {payoutRatioPct}%]
              </span>
            </th>
          </tr>
          <tr>
            <th colSpan={8} />
            <th colSpan={2} className="py-1 text-center text-xs font-bold text-black" style={{ backgroundColor: "#FFFFFF" }}>
              유튜버명: {sheet.memberName || sheet.sheetName}
            </th>
          </tr>
          <tr className="font-bold text-black">
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>회차</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>계좌후원</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>투네이션</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>계좌 부가세</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>계좌정산금</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>투네수수료</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>투네부가세</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>투네정산금</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.combinedBlue}` }}>계좌+투네</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>정산금액</th>
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row) => (
            <tr key={`${sheet.sheetName}-${row.recordId}`}>
              <td className={`${borderClass} px-2 py-1 text-left`} style={{ backgroundColor: "#FFFFFF" }}>{row.label}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>{fmtWon(row.account)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>{fmtWon(row.toon)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(row.accountVat)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>{fmtWon(row.accountNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(row.toonFee)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(row.toonVat)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>{fmtWon(row.toonNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.combinedBlue}` }}>{fmtWon(row.combinedNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>{fmtWon(row.settlementAmount)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td colSpan={8} />
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>합계</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.settlementAmount)}</td>
          </tr>
          <tr>
            <td colSpan={10} className="h-3" />
          </tr>
          {/* 원천세 정산 */}
          <tr className="font-bold">
            <td />
            <td colSpan={2} rowSpan={2} className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>
              원천세 정산
            </td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>정산금액</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>소득세</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>지방소득세</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>공제총액</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>실지급액</td>
            <td colSpan={2} />
          </tr>
          <tr>
            <td />
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.settlementAmount)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.incomeTax)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.localIncomeTax)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(whDeductionTotal)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right font-bold tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.withholdingDepositAmount)}</td>
            <td colSpan={2} />
          </tr>
          <tr>
            <td colSpan={10} className="h-3" />
          </tr>
          {/* 부가세 정산 */}
          <tr className="font-bold">
            <td />
            <td colSpan={2} rowSpan={2} className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>
              부가세 정산
            </td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>정산금액</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>부가세</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.boxGray}` }}>실지급액</td>
            <td colSpan={4} />
          </tr>
          <tr>
            <td />
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.settlementAmount)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.vatAmount)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right font-bold tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.vatDepositAmount)}</td>
            <td colSpan={4} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function MemberPayoutTable({
  rows,
  title,
  payoutRatioPct,
  forPrint = false,
}: {
  rows: FinalSettlementMemberPayoutRow[];
  title: string;
  payoutRatioPct: number;
  forPrint?: boolean;
}) {
  const borderClass = forPrint ? "border border-black" : "border border-neutral-500";
  const textBase = forPrint ? "text-[11px] text-black" : "text-[11px] text-neutral-950";
  const totals = rows.reduce(
    (acc, r) => ({
      account: acc.account + r.account,
      toon: acc.toon + r.toon,
      accountNet: acc.accountNet + r.accountNet,
      toonNet: acc.toonNet + r.toonNet,
      combinedNet: acc.combinedNet + r.combinedNet,
      settlementAmount: acc.settlementAmount + r.settlementAmount,
      withholdingTax: acc.withholdingTax + r.withholdingTax,
      vatAmount: acc.vatAmount + r.vatAmount,
      depositAmount: acc.depositAmount + r.depositAmount,
    }),
    {
      account: 0,
      toon: 0,
      accountNet: 0,
      toonNet: 0,
      combinedNet: 0,
      settlementAmount: 0,
      withholdingTax: 0,
      vatAmount: 0,
      depositAmount: 0,
    }
  );

  return (
    <div
      className={forPrint ? "bg-white p-5 text-black" : "overflow-x-auto rounded bg-white p-3 text-black"}
      style={{ fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif" }}
    >
      <table className={`w-full border-collapse whitespace-nowrap ${textBase}`}>
        <thead>
          <tr>
            <th
              colSpan={11}
              className="py-3 text-center text-lg font-extrabold tracking-tight text-black"
              style={{ backgroundColor: "#FFFFFF" }}
            >
              {title}
              <span className="ml-2 text-xs font-semibold text-neutral-600">
                [멤버별 지급내역 · 지급비율 {payoutRatioPct}%]
              </span>
            </th>
          </tr>
          <tr className="font-bold text-black">
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>멤버명</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>과세구분</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>계좌후원</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>투네이션</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>계좌정산금</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>투네정산금</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.combinedBlue}` }}>계좌+투네</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>정산금액</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.taxCream}` }}>원천세</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.taxCream}` }}>부가세</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.depositGold}` }}>지급액(입금액)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`payout-${row.sheetName}`}>
              <td className={`${borderClass} px-2 py-1 text-left font-semibold`} style={{ backgroundColor: "#FFFFFF" }}>{row.memberName}</td>
              <td className={`${borderClass} px-2 py-1 text-center`} style={{ backgroundColor: "#FFFFFF" }}>{row.taxMode === "vat" ? "부가세" : "원천세"}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>{fmtWon(row.account)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>{fmtWon(row.toon)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>{fmtWon(row.accountNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>{fmtWon(row.toonNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.combinedBlue}` }}>{fmtWon(row.combinedNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>{fmtWon(row.settlementAmount)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.taxCream}` }}>{fmtWon(row.withholdingTax)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.taxCream}` }}>{fmtWon(row.vatAmount)}</td>
              <td className={`${borderClass} px-2 py-1 text-right font-bold tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.depositGold}` }}>{fmtWon(row.depositAmount)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>합계</td>
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>{rows.length}명</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>{fmtWon(totals.account)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>{fmtWon(totals.toon)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>{fmtWon(totals.accountNet)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>{fmtWon(totals.toonNet)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.headerGray}` }}>{fmtWon(totals.combinedNet)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>{fmtWon(totals.settlementAmount)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.taxCream}` }}>{fmtWon(totals.withholdingTax)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.taxCream}` }}>{fmtWon(totals.vatAmount)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.depositGold}` }}>{fmtWon(totals.depositAmount)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function RoundSummaryTable({
  sheet,
  title,
  payoutRatioPct,
  forPrint = false,
}: {
  sheet: FinalSettlementRoundSheetData;
  title: string;
  payoutRatioPct: number;
  forPrint?: boolean;
}) {
  const companyRatioPct = Math.max(0, 100 - payoutRatioPct);
  const borderClass = forPrint ? "border border-black" : "border border-neutral-500";
  const textBase = forPrint ? "text-[11px] text-black" : "text-[11px] text-neutral-950";

  return (
    <div
      className={forPrint ? "bg-white p-5 text-black" : "overflow-x-auto rounded bg-white p-3 text-black"}
      style={{ fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif" }}
    >
      <table className={`w-full border-collapse whitespace-nowrap ${textBase}`}>
        <thead>
          <tr>
            <th
              colSpan={11}
              className="py-3 text-center text-lg font-extrabold tracking-tight text-black"
              style={{ backgroundColor: "#FFFFFF" }}
            >
              {title}
              <span className="ml-2 text-xs font-semibold text-neutral-600">
                [회차별 · 배분 {payoutRatioPct}% / {companyRatioPct}%]
              </span>
            </th>
          </tr>
          <tr className="font-bold text-black">
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>회차</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>계좌후원</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>투네이션</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>계좌 부가세</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>계좌정산금</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>투네수수료</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>투네부가세</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>투네정산금</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.combinedBlue}` }}>정산금 총액</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>정산금의 {payoutRatioPct}%</th>
            <th className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.companyGreen}` }}>정산금의 {companyRatioPct}%</th>
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row) => (
            <tr key={`round-${row.recordId}`}>
              <td className={`${borderClass} px-2 py-1 text-left`} style={{ backgroundColor: "#FFFFFF" }}>{row.label}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>{fmtWon(row.account)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.inputBlue}` }}>{fmtWon(row.toon)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(row.accountVat)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>{fmtWon(row.accountNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(row.toonFee)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(row.toonVat)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.subNetBlue}` }}>{fmtWon(row.toonNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.combinedBlue}` }}>{fmtWon(row.combinedNet)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.settlementYellow}` }}>{fmtWon(row.payoutShare)}</td>
              <td className={`${borderClass} px-2 py-1 text-right tabular-nums`} style={{ backgroundColor: `#${FINAL_SETTLEMENT_COLORS.companyGreen}` }}>{fmtWon(row.companyShare)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className={`${borderClass} px-2 py-1.5 text-center`} style={{ backgroundColor: "#FFFFFF" }}>합계 금액</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.account)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.toon)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.accountVat)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.accountNet)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.toonFee)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.toonVat)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.toonNet)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.combinedNet)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.payoutShare)}</td>
            <td className={`${borderClass} px-2 py-1.5 text-right tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>{fmtWon(sheet.totals.companyShare)}</td>
          </tr>
          <tr className="font-bold">
            <td className="px-2 py-1.5" />
            <td colSpan={2} className={`${borderClass} px-2 py-1.5 text-center tabular-nums`} style={{ backgroundColor: "#FFFFFF" }}>
              {fmtWon(sheet.totals.grossTotal)}
            </td>
            <td colSpan={8} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function FinalSettlementBuilder({ selectedRecords, onRemoveRecord, onClearSelection }: Props) {
  const [title, setTitle] = useState("마에스트라 시즌 1 정산내역서");
  const [payoutRatioInput, setPayoutRatioInput] = useState("70");
  const [memberTaxOverrides, setMemberTaxOverrides] = useState<Record<string, FinalSettlementTaxMode>>({});
  const [activeSheetName, setActiveSheetName] = useState<string>("회차별");
  const [showSelectedList, setShowSelectedList] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);

  const payoutRatioPct = useMemo(() => {
    const n = Number(payoutRatioInput);
    if (!Number.isFinite(n)) return 70;
    return Math.max(0, Math.min(100, n));
  }, [payoutRatioInput]);

  const workbookData = useMemo(
    () =>
      buildFinalSettlementWorkbookData(selectedRecords, {
        title,
        payoutRatioPct,
        memberTaxModes: memberTaxOverrides,
      }),
    [selectedRecords, title, payoutRatioPct, memberTaxOverrides]
  );

  const activeMemberSheet = useMemo(
    () =>
      workbookData.memberSheets.find((s) => s.sheetName === activeSheetName) ??
      workbookData.memberSheets[0] ??
      null,
    [workbookData.memberSheets, activeSheetName]
  );

  const toggleMemberTaxMode = (memberName: string) => {
    const current = workbookData.defaultMemberTaxModes[memberName] ?? "withholding";
    setMemberTaxOverrides((prev) => ({
      ...prev,
      [memberName]: current === "vat" ? "withholding" : "vat",
    }));
  };

  const handleExportExcel = () => {
    if (selectedRecords.length === 0) return;
    const blob = buildFinalSettlementXlsxBlob(workbookData);
    const safeName = (workbookData.title || "최종정산내역서").replace(/[\\/:*?"<>|]/g, "_");
    downloadBlobFile(`${safeName}.xlsx`, blob);
  };

  const handleExportPdf = async () => {
    if (selectedRecords.length === 0 || exportingPdf) return;
    setExportingPdf(true);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import("html2canvas"),
        import("jspdf"),
      ]);
      const host = document.createElement("div");
      host.style.position = "fixed";
      host.style.left = "-10000px";
      host.style.top = "0";
      host.style.width = "1400px";
      host.style.background = "#ffffff";
      document.body.appendChild(host);

      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;

      const { createRoot } = await import("react-dom/client");
      const pdfPages: Array<{ key: string; node: React.ReactNode }> = [
        {
          key: workbookData.roundSummary.sheetName,
          node: (
            <RoundSummaryTable
              sheet={workbookData.roundSummary}
              title={workbookData.title}
              payoutRatioPct={workbookData.payoutRatioPct}
              forPrint
            />
          ),
        },
        {
          key: "멤버별 지급내역",
          node: (
            <MemberPayoutTable
              rows={workbookData.memberPayoutSummary}
              title={workbookData.title}
              payoutRatioPct={workbookData.payoutRatioPct}
              forPrint
            />
          ),
        },
        ...workbookData.memberSheets.map((ms) => ({
          key: ms.sheetName,
          node: (
            <SheetTable
              sheet={ms}
              title={workbookData.title}
              payoutRatioPct={workbookData.payoutRatioPct}
              forPrint
            />
          ),
        })),
      ];

      for (let i = 0; i < pdfPages.length; i++) {
        const page = pdfPages[i]!;
        const container = document.createElement("div");
        container.style.width = "1400px";
        container.style.background = "#ffffff";
        host.innerHTML = "";
        host.appendChild(container);
        const root = createRoot(container);
        root.render(page.node);
        await new Promise((r) => setTimeout(r, 80));
        const canvas = await html2canvas(container, {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
        });
        root.unmount();

        const imgData = canvas.toDataURL("image/png");
        const availW = pageW - margin * 2;
        const availH = pageH - margin * 2;
        const ratio = Math.min(availW / canvas.width, availH / canvas.height);
        const renderW = canvas.width * ratio;
        const renderH = canvas.height * ratio;
        const x = margin + (availW - renderW) / 2;
        const y = margin;

        if (i > 0) pdf.addPage("a4", "landscape");
        pdf.addImage(imgData, "PNG", x, y, renderW, renderH);
      }

      document.body.removeChild(host);
      const safeName = (workbookData.title || "최종정산내역서").replace(/[\\/:*?"<>|]/g, "_");
      pdf.save(`${safeName}.pdf`);
    } catch (err) {
      console.error("[FinalSettlementBuilder] PDF export error:", err);
      alert("PDF 생성 중 오류가 발생했습니다.");
    } finally {
      setExportingPdf(false);
    }
  };

  if (selectedRecords.length === 0) {
    return (
      <section className="rounded-lg border border-dashed border-amber-400/35 bg-amber-950/15 p-4 text-sm text-amber-100/90">
        <div className="font-semibold text-amber-300">📊 최종 정산 내역서 만들기</div>
        <p className="mt-1 text-xs text-neutral-300">
          아래 정산 기록 목록에서 합산할 회차들을 체크박스로 선택하면, <strong>회차별 / 멤버별 지급내역 / 멤버별 시트</strong> 엑셀(`.xlsx`) 및 PDF를 바로 생성할 수 있습니다.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-amber-400/40 bg-neutral-900/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-amber-300">
            📊 최종 정산 내역서 생성 ({selectedRecords.length}개 회차 선택됨)
          </h2>
          <p className="text-xs text-neutral-400">
            선택한 정산 내역을 모아 회차별 · 멤버별 지급내역 · 멤버별 시트 엑셀(수식 포함)과 가로 PDF로 출력합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="rounded bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-bold text-white cursor-pointer"
          >
            📥 최종 정산 엑셀 (.xlsx)
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
            className="rounded bg-rose-600 hover:bg-rose-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-60 cursor-pointer"
          >
            {exportingPdf ? "PDF 생성 중…" : "📄 최종 정산 PDF"}
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            className="rounded border border-white/15 bg-neutral-800 hover:bg-neutral-700 px-3 py-2 text-xs text-neutral-200 cursor-pointer"
          >
            선택 해제
          </button>
        </div>
      </div>

      {/* 문서 제목 / 지급 비율 */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_140px] gap-3">
        <label className="block space-y-1">
          <span className="text-[11px] text-neutral-400">정산서 제목 (엑셀/PDF 상단 표시)</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded border border-white/15 bg-neutral-950 px-3 py-1.5 text-sm text-white"
            placeholder="예: 마에스트라 시즌 1 정산내역서"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-neutral-400">지급 비율 (%)</span>
          <input
            type="number"
            min={0}
            max={100}
            value={payoutRatioInput}
            onChange={(e) => setPayoutRatioInput(e.target.value)}
            className="w-full rounded border border-white/15 bg-neutral-950 px-3 py-1.5 text-sm text-right text-amber-300 font-bold"
          />
        </label>
      </div>

      {/* 선택된 정산 내역 목록 */}
      <div className="rounded border border-white/10 bg-black/30">
        <button
          type="button"
          onClick={() => setShowSelectedList((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-neutral-200 hover:bg-white/5 cursor-pointer"
        >
          <span>선택된 정산 내역 ({selectedRecords.length}건)</span>
          <span className="text-neutral-400">{showSelectedList ? "접기 ▲" : "펼치기 ▼"}</span>
        </button>
        {showSelectedList && (
          <div className="max-h-48 overflow-y-auto border-t border-white/10 divide-y divide-white/5">
            {workbookData.selectedRecords.map((rec) => {
              const acc = (rec.members || []).reduce((s, m) => s + Number(m.accountSource ?? m.account ?? 0), 0);
              const toon = (rec.members || []).reduce((s, m) => s + Number(m.toonSource ?? m.toon ?? 0), 0);
              return (
                <div key={rec.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <div className="min-w-0 truncate text-neutral-200">
                    <span className="font-medium">{formatSettlementRoundLabel(rec)}</span>
                    <span className="ml-2 text-neutral-400">
                      계좌 {Math.round(acc).toLocaleString("ko-KR")} / 투네 {Math.round(toon).toLocaleString("ko-KR")} (멤버 {rec.members.length}명)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveRecord(rec.id)}
                    className="shrink-0 rounded bg-neutral-800 hover:bg-rose-800 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-white cursor-pointer"
                  >
                    제외
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 멤버별 과세 구분 토글 */}
      {workbookData.memberSheets.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] text-neutral-400">
            멤버별 시트 과세 방식 (클릭 시 원천세 ↔ 부가세 전환)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {workbookData.memberSheets.map((ms) => {
              const name = ms.memberName || ms.sheetName;
              const isVat = ms.taxMode === "vat";
              return (
                <button
                  key={`tax-toggle-${ms.sheetName}`}
                  type="button"
                  onClick={() => toggleMemberTaxMode(name)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                    isVat
                      ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                      : "border-amber-400/50 bg-amber-500/15 text-amber-200"
                  }`}
                >
                  {name}: {isVat ? "부가세" : "원천세"}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 시트 미리보기 탭 */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSheetName("회차별")}
            className={`rounded px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              activeSheetName === "회차별"
                ? "bg-amber-500 text-neutral-950"
                : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
            }`}
          >
            회차별
          </button>
          <button
            type="button"
            onClick={() => setActiveSheetName("멤버별 지급내역")}
            className={`rounded px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              activeSheetName === "멤버별 지급내역"
                ? "bg-amber-500 text-neutral-950"
                : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
            }`}
          >
            멤버별 지급내역
          </button>
          {workbookData.memberSheets.map((s) => (
            <button
              key={`preview-tab-${s.sheetName}`}
              type="button"
              onClick={() => setActiveSheetName(s.sheetName)}
              className={`rounded px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                activeSheetName === s.sheetName
                  ? "bg-amber-500 text-neutral-950"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              {s.sheetName} ({s.taxMode === "vat" ? "부가" : "원천"})
            </button>
          ))}
        </div>
        {activeSheetName === "회차별" ? (
          <RoundSummaryTable
            sheet={workbookData.roundSummary}
            title={workbookData.title}
            payoutRatioPct={workbookData.payoutRatioPct}
          />
        ) : activeSheetName === "멤버별 지급내역" || !activeMemberSheet ? (
          <MemberPayoutTable
            rows={workbookData.memberPayoutSummary}
            title={workbookData.title}
            payoutRatioPct={workbookData.payoutRatioPct}
          />
        ) : (
          <SheetTable
            sheet={activeMemberSheet}
            title={workbookData.title}
            payoutRatioPct={workbookData.payoutRatioPct}
          />
        )}
      </div>
    </section>
  );
}
