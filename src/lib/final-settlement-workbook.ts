import type { SettlementRecord } from "@/types";
import * as XLSX from "xlsx-js-style";

export type FinalSettlementTaxMode = "withholding" | "vat";

export type FinalSettlementOptions = {
  title?: string;
  /** 지급 비율 (%) — 첨부 양식 기본 70% */
  payoutRatioPct?: number;
  /** 계좌 부가세 (%) — 첨부 양식 기본 10% */
  accountVatPct?: number;
  /** 투네 수수료 (%) — 첨부 양식 기본 10% */
  toonFeePct?: number;
  /** 투네 부가세 (%) — 첨부 양식 기본 10% */
  toonVatPct?: number;
  /** 부가세 시트/세금계산서 발행 시 부가세 (%) — 첨부 양식 기본 10% */
  vatPct?: number;
  /** 멤버 이름별 과세 구분 오버라이드 (미지정 시 기록의 taxInvoiceIssued 반영, 기본 withholding) */
  memberTaxModes?: Record<string, FinalSettlementTaxMode>;
};

export type FinalSettlementRow = {
  recordId: string;
  label: string;
  createdAt: number;
  account: number;
  toon: number;
  accountVat: number;
  accountNet: number;
  toonFee: number;
  toonVat: number;
  toonNet: number;
  combinedNet: number;
  settlementAmount: number;
  /** 원천세 합계(=소득세+지방소득세) 또는 부가세 금액 */
  taxAmount: number;
  /** 실입금액: 원천세=정산금액-원천세, 부가세=정산금액+부가세 */
  depositAmount: number;
  /** 원천세 모드 전용 */
  incomeTax: number;
  localIncomeTax: number;
};

export type FinalSettlementSheetData = {
  sheetName: string;
  taxMode: FinalSettlementTaxMode;
  isSummary: boolean;
  memberName?: string;
  rows: FinalSettlementRow[];
  totals: {
    account: number;
    toon: number;
    accountVat: number;
    accountNet: number;
    toonFee: number;
    toonVat: number;
    toonNet: number;
    combinedNet: number;
    settlementAmount: number;
    taxAmount: number;
    depositAmount: number;
    incomeTax: number;
    localIncomeTax: number;
  };
};

export type FinalSettlementMemberPayoutRow = {
  memberName: string;
  sheetName: string;
  taxMode: FinalSettlementTaxMode;
  account: number;
  toon: number;
  accountNet: number;
  toonNet: number;
  combinedNet: number;
  settlementAmount: number;
  withholdingTax: number;
  vatAmount: number;
  depositAmount: number;
};

export type FinalSettlementRoundRow = {
  recordId: string;
  label: string;
  createdAt: number;
  account: number;
  toon: number;
  accountVat: number;
  accountNet: number;
  toonFee: number;
  toonVat: number;
  toonNet: number;
  combinedNet: number;
  /** 정산금의 N% (기본 70%) */
  payoutShare: number;
  /** 정산금의 (100-N)% (기본 30%) */
  companyShare: number;
};

export type FinalSettlementRoundSheetData = {
  sheetName: "회차별";
  rows: FinalSettlementRoundRow[];
  totals: {
    account: number;
    toon: number;
    accountVat: number;
    accountNet: number;
    toonFee: number;
    toonVat: number;
    toonNet: number;
    combinedNet: number;
    payoutShare: number;
    companyShare: number;
    grossTotal: number;
  };
};

export type FinalSettlementWorkbookData = {
  title: string;
  payoutRatioPct: number;
  accountVatPct: number;
  toonFeePct: number;
  toonVatPct: number;
  vatPct: number;
  selectedRecords: SettlementRecord[];
  roundSummary: FinalSettlementRoundSheetData;
  memberPayoutSummary: FinalSettlementMemberPayoutRow[];
  memberSheets: FinalSettlementSheetData[];
  defaultMemberTaxModes: Record<string, FinalSettlementTaxMode>;
};

export const FINAL_SETTLEMENT_COLORS = {
  inputBlue: "B4C6E7", // B, C (계좌후원, 투네이션)
  subNetBlue: "DDEBF7", // E, H (계좌정산금, 투네정산금)
  combinedBlue: "9BC2E6", // I (정산금 총액 / 계좌+투네)
  settlementYellow: "FFE699", // J (정산금액 / 정산금의 70%)
  companyGreen: "E2EFDA", // K (회차별 정산금의 30%)
  taxCream: "FFF2CC", // K (멤버별 원천세 / 부가세)
  depositGold: "FFD966", // L (멤버별 입금액)
  headerGray: "F2F2F2",
  titleBg: "FFFFFF",
} as const;

export const FINAL_SETTLEMENT_NUM_FMT = '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-';

function roundDown10(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n / 10) * 10;
}

function roundInt(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

export function formatSettlementRoundLabel(record: Pick<SettlementRecord, "createdAt" | "title">): string {
  const d = new Date(record.createdAt || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const title = String(record.title || "").trim();
  const datePrefix = `${y}.${m}.${day}.`;
  if (title.startsWith(datePrefix) || /^\d{4}[.\-/]\d{2}[.\-/]\d{2}/.test(title)) {
    return title;
  }
  return title ? `${datePrefix} ${title}` : datePrefix;
}

export function sanitizeExcelSheetName(name: string, usedNames: Set<string>): string {
  const cleaned = String(name || "시트")
    .replace(/[\\/?*\[\]:]/g, "_")
    .trim()
    .slice(0, 31) || "시트";
  let candidate = cleaned;
  let seq = 2;
  while (usedNames.has(candidate)) {
    const suffix = `_${seq++}`;
    candidate = cleaned.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
  }
  usedNames.add(candidate);
  return candidate;
}

export function computeFinalSettlementRoundRow(
  recordId: string,
  label: string,
  createdAt: number,
  accountRaw: number,
  toonRaw: number,
  opts?: {
    payoutRatioPct?: number;
    accountVatPct?: number;
    toonFeePct?: number;
    toonVatPct?: number;
  }
): FinalSettlementRoundRow {
  const payoutRatioPct = opts?.payoutRatioPct ?? 70;
  const companyRatioPct = Math.max(0, 100 - payoutRatioPct);
  const accountVatPct = opts?.accountVatPct ?? 10;
  const toonFeePct = opts?.toonFeePct ?? 10;
  const toonVatPct = opts?.toonVatPct ?? 10;

  const account = Math.max(0, roundInt(accountRaw));
  const toon = Math.max(0, roundInt(toonRaw));
  const accountVat = roundInt((account * accountVatPct) / 100);
  const accountNet = account - accountVat;
  const toonFee = roundInt((toon * toonFeePct) / 100);
  const toonVat = roundInt((toon * toonVatPct) / 100);
  const toonNet = toon - toonFee - toonVat;
  const combinedNet = accountNet + toonNet;
  const payoutShare = roundInt((combinedNet * payoutRatioPct) / 100);
  const companyShare = roundInt((combinedNet * companyRatioPct) / 100);

  return {
    recordId,
    label,
    createdAt,
    account,
    toon,
    accountVat,
    accountNet,
    toonFee,
    toonVat,
    toonNet,
    combinedNet,
    payoutShare,
    companyShare,
  };
}

export function computeFinalSettlementRow(
  recordId: string,
  label: string,
  createdAt: number,
  accountRaw: number,
  toonRaw: number,
  taxMode: FinalSettlementTaxMode,
  opts?: {
    payoutRatioPct?: number;
    accountVatPct?: number;
    toonFeePct?: number;
    toonVatPct?: number;
    vatPct?: number;
  }
): FinalSettlementRow {
  const payoutRatioPct = opts?.payoutRatioPct ?? 70;
  const accountVatPct = opts?.accountVatPct ?? 10;
  const toonFeePct = opts?.toonFeePct ?? 10;
  const toonVatPct = opts?.toonVatPct ?? 10;
  const vatPct = opts?.vatPct ?? 10;

  const account = Math.max(0, roundInt(accountRaw));
  const toon = Math.max(0, roundInt(toonRaw));
  const accountVat = roundInt((account * accountVatPct) / 100);
  const accountNet = account - accountVat;
  const toonFee = roundInt((toon * toonFeePct) / 100);
  const toonVat = roundInt((toon * toonVatPct) / 100);
  const toonNet = toon - toonFee - toonVat;
  const combinedNet = accountNet + toonNet;
  const settlementAmount = roundInt((combinedNet * payoutRatioPct) / 100);

  if (taxMode === "vat") {
    const vatAmount = roundInt((settlementAmount * vatPct) / 100);
    return {
      recordId,
      label,
      createdAt,
      account,
      toon,
      accountVat,
      accountNet,
      toonFee,
      toonVat,
      toonNet,
      combinedNet,
      settlementAmount,
      taxAmount: vatAmount,
      depositAmount: settlementAmount + vatAmount,
      incomeTax: 0,
      localIncomeTax: 0,
    };
  }

  const incomeTax = roundDown10(settlementAmount * 0.03);
  const localIncomeTax = roundDown10(incomeTax * 0.1);
  const taxAmount = incomeTax + localIncomeTax;
  return {
    recordId,
    label,
    createdAt,
    account,
    toon,
    accountVat,
    accountNet,
    toonFee,
    toonVat,
    toonNet,
    combinedNet,
    settlementAmount,
    taxAmount,
    depositAmount: settlementAmount - taxAmount,
    incomeTax,
    localIncomeTax,
  };
}

function summarizeRows(rows: FinalSettlementRow[], taxMode: FinalSettlementTaxMode) {
  const totals = rows.reduce(
    (acc, r) => ({
      account: acc.account + r.account,
      toon: acc.toon + r.toon,
      accountVat: acc.accountVat + r.accountVat,
      accountNet: acc.accountNet + r.accountNet,
      toonFee: acc.toonFee + r.toonFee,
      toonVat: acc.toonVat + r.toonVat,
      toonNet: acc.toonNet + r.toonNet,
      combinedNet: acc.combinedNet + r.combinedNet,
      settlementAmount: acc.settlementAmount + r.settlementAmount,
      taxAmount: acc.taxAmount + r.taxAmount,
      depositAmount: acc.depositAmount + r.depositAmount,
      incomeTax: acc.incomeTax + r.incomeTax,
      localIncomeTax: acc.localIncomeTax + r.localIncomeTax,
    }),
    {
      account: 0,
      toon: 0,
      accountVat: 0,
      accountNet: 0,
      toonFee: 0,
      toonVat: 0,
      toonNet: 0,
      combinedNet: 0,
      settlementAmount: 0,
      taxAmount: 0,
      depositAmount: 0,
      incomeTax: 0,
      localIncomeTax: 0,
    }
  );
  if (taxMode === "withholding") {
    totals.incomeTax = roundDown10(totals.settlementAmount * 0.03);
    totals.localIncomeTax = roundDown10(totals.incomeTax * 0.1);
  }
  return totals;
}

export function buildFinalSettlementWorkbookData(
  records: SettlementRecord[],
  options?: FinalSettlementOptions
): FinalSettlementWorkbookData {
  const title = (options?.title || "마에스트라 시즌 1 정산내역서").trim() || "최종 정산내역서";
  const payoutRatioPct = Number.isFinite(Number(options?.payoutRatioPct))
    ? Math.max(0, Math.min(100, Number(options?.payoutRatioPct)))
    : 70;
  const accountVatPct = Number.isFinite(Number(options?.accountVatPct))
    ? Math.max(0, Math.min(50, Number(options?.accountVatPct)))
    : 10;
  const toonFeePct = Number.isFinite(Number(options?.toonFeePct))
    ? Math.max(0, Math.min(50, Number(options?.toonFeePct)))
    : 10;
  const toonVatPct = Number.isFinite(Number(options?.toonVatPct))
    ? Math.max(0, Math.min(50, Number(options?.toonVatPct)))
    : 10;
  const vatPct = Number.isFinite(Number(options?.vatPct))
    ? Math.max(0, Math.min(50, Number(options?.vatPct)))
    : 10;

  const calcOpts = { payoutRatioPct, accountVatPct, toonFeePct, toonVatPct, vatPct };
  const selectedRecords = [...records].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const memberOrder: string[] = [];
  const memberTaxSeen = new Map<string, FinalSettlementTaxMode>();

  for (const rec of selectedRecords) {
    for (const m of rec.members || []) {
      const mName = String(m.name || "").trim();
      if (!mName) continue;
      if (!memberOrder.includes(mName)) memberOrder.push(mName);
      const isVat =
        m.taxInvoiceIssued !== undefined
          ? Boolean(m.taxInvoiceIssued)
          : Boolean(rec.taxInvoiceIssued);
      memberTaxSeen.set(mName, isVat ? "vat" : "withholding");
    }
  }

  const defaultMemberTaxModes: Record<string, FinalSettlementTaxMode> = {};
  for (const mName of memberOrder) {
    defaultMemberTaxModes[mName] =
      options?.memberTaxModes?.[mName] ?? memberTaxSeen.get(mName) ?? "withholding";
  }

  // 회차별 시트: 각 회차의 전체 계좌후원·투네이션 합계 기준 정산금 총액 및 배분(70% / 30%)
  const roundRows: FinalSettlementRoundRow[] = [];

  for (const rec of selectedRecords) {
    const label = formatSettlementRoundLabel(rec);
    let roundAccount = 0;
    let roundToon = 0;
    for (const m of rec.members || []) {
      roundAccount += Math.max(0, Number(m.accountSource ?? m.account ?? 0));
      roundToon += Math.max(0, Number(m.toonSource ?? m.toon ?? 0));
    }
    roundRows.push(
      computeFinalSettlementRoundRow(rec.id, label, rec.createdAt, roundAccount, roundToon, calcOpts)
    );
  }

  const roundTotalsBase = roundRows.reduce(
    (acc, r) => ({
      account: acc.account + r.account,
      toon: acc.toon + r.toon,
      accountVat: acc.accountVat + r.accountVat,
      accountNet: acc.accountNet + r.accountNet,
      toonFee: acc.toonFee + r.toonFee,
      toonVat: acc.toonVat + r.toonVat,
      toonNet: acc.toonNet + r.toonNet,
      combinedNet: acc.combinedNet + r.combinedNet,
      payoutShare: acc.payoutShare + r.payoutShare,
      companyShare: acc.companyShare + r.companyShare,
    }),
    {
      account: 0,
      toon: 0,
      accountVat: 0,
      accountNet: 0,
      toonFee: 0,
      toonVat: 0,
      toonNet: 0,
      combinedNet: 0,
      payoutShare: 0,
      companyShare: 0,
    }
  );
  const roundSummary: FinalSettlementRoundSheetData = {
    sheetName: "회차별",
    rows: roundRows,
    totals: {
      ...roundTotalsBase,
      grossTotal: roundTotalsBase.account + roundTotalsBase.toon,
    },
  };

  const usedNames = new Set<string>(["회차별", "멤버별 지급내역"]);
  const memberSheets: FinalSettlementSheetData[] = memberOrder.map((mName) => {
    const taxMode = defaultMemberTaxModes[mName] ?? "withholding";
    const rows = selectedRecords.map((rec) => {
      const label = formatSettlementRoundLabel(rec);
      let acc = 0;
      let toon = 0;
      for (const m of rec.members || []) {
        if (String(m.name || "").trim() === mName) {
          acc += Math.max(0, Number(m.accountSource ?? m.account ?? 0));
          toon += Math.max(0, Number(m.toonSource ?? m.toon ?? 0));
        }
      }
      return computeFinalSettlementRow(rec.id, label, rec.createdAt, acc, toon, taxMode, calcOpts);
    });
    return {
      sheetName: sanitizeExcelSheetName(mName, usedNames),
      taxMode,
      isSummary: false,
      memberName: mName,
      rows,
      totals: summarizeRows(rows, taxMode),
    };
  });

  const memberPayoutSummary: FinalSettlementMemberPayoutRow[] = memberSheets.map((ms) => ({
    memberName: ms.memberName || ms.sheetName,
    sheetName: ms.sheetName,
    taxMode: ms.taxMode,
    account: ms.totals.account,
    toon: ms.totals.toon,
    accountNet: ms.totals.accountNet,
    toonNet: ms.totals.toonNet,
    combinedNet: ms.totals.combinedNet,
    settlementAmount: ms.totals.settlementAmount,
    withholdingTax: ms.taxMode === "withholding" ? ms.totals.taxAmount : 0,
    vatAmount: ms.taxMode === "vat" ? ms.totals.taxAmount : 0,
    depositAmount: ms.totals.depositAmount,
  }));

  return {
    title,
    payoutRatioPct,
    accountVatPct,
    toonFeePct,
    toonVatPct,
    vatPct,
    selectedRecords,
    roundSummary,
    memberPayoutSummary,
    memberSheets,
    defaultMemberTaxModes,
  };
}

const THIN_BORDER = {
  top: { style: "thin", color: { rgb: "000000" } },
  bottom: { style: "thin", color: { rgb: "000000" } },
  left: { style: "thin", color: { rgb: "000000" } },
  right: { style: "thin", color: { rgb: "000000" } },
};

function makeCellStyle(fillRgb: string | null, opts?: { bold?: boolean; align?: "left" | "center" | "right"; fontSize?: number; border?: boolean }) {
  return {
    font: {
      name: "Malgun Gothic",
      sz: opts?.fontSize ?? 10,
      bold: Boolean(opts?.bold),
      color: { rgb: "000000" },
    },
    alignment: {
      horizontal: opts?.align ?? "right",
      vertical: "center",
    },
    ...(fillRgb ? { fill: { fgColor: { rgb: fillRgb } } } : {}),
    ...(opts?.border !== false ? { border: THIN_BORDER } : {}),
  };
}

function buildWorksheetForSheet(
  sheet: FinalSettlementSheetData,
  data: FinalSettlementWorkbookData
): XLSX.WorkSheet {
  const isVat = sheet.taxMode === "vat";
  const colCount = 12;
  const ws: XLSX.WorkSheet = {};

  const setCell = (r: number, c: number, cell: XLSX.CellObject) => {
    const addr = XLSX.utils.encode_cell({ r, c });
    ws[addr] = cell;
  };

  // Title merged A2:L4 (0-indexed: r=1..3, c=0..11)
  setCell(1, 0, {
    t: "s",
    v: data.title,
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.titleBg, { bold: true, align: "center", fontSize: 18, border: false }),
  });

  // Headers row 6 (r=5) — 소득세/지방소득세 열 제거 (12열 통일)
  const headers = [
    "회차",
    "계좌후원",
    "투네이션",
    "계좌 부가세",
    "계좌정산금",
    "투네수수료",
    "투네부가세",
    "투네정산금",
    "계좌+투네",
    "정산금액",
    isVat ? "부가세" : "원천세",
    "입금액",
  ];

  const headerFills: (string | null)[] = [
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.inputBlue,
    FINAL_SETTLEMENT_COLORS.inputBlue,
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.subNetBlue,
    "FFFFFF",
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.subNetBlue,
    FINAL_SETTLEMENT_COLORS.combinedBlue,
    FINAL_SETTLEMENT_COLORS.settlementYellow,
    FINAL_SETTLEMENT_COLORS.taxCream,
    FINAL_SETTLEMENT_COLORS.depositGold,
  ];

  for (let c = 0; c < headers.length; c++) {
    setCell(5, c, {
      t: "s",
      v: headers[c]!,
      s: makeCellStyle(headerFills[c] ?? null, { bold: true, align: "center", fontSize: 10 }),
    });
  }

  // Data rows start at row 7 (r=6)
  const startR = 6;
  const payoutPct = data.payoutRatioPct;
  const accVatPct = data.accountVatPct;
  const toonFeePct = data.toonFeePct;
  const toonVatPct = data.toonVatPct;
  const vatPct = data.vatPct;

  sheet.rows.forEach((row, idx) => {
    const r = startR + idx;
    const rn = r + 1; // 1-based Excel row

    setCell(r, 0, { t: "s", v: row.label, s: makeCellStyle("FFFFFF", { align: "left" }) });
    setCell(r, 1, {
      t: "n",
      v: row.account,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.inputBlue),
    });
    setCell(r, 2, {
      t: "n",
      v: row.toon,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.inputBlue),
    });
    setCell(r, 3, {
      t: "n",
      v: row.accountVat,
      f: `B${rn}*${accVatPct}%`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle("FFFFFF"),
    });
    setCell(r, 4, {
      t: "n",
      v: row.accountNet,
      f: `B${rn}-D${rn}`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.subNetBlue),
    });
    setCell(r, 5, {
      t: "n",
      v: row.toonFee,
      f: `C${rn}*${toonFeePct}%`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle("FFFFFF"),
    });
    setCell(r, 6, {
      t: "n",
      v: row.toonVat,
      f: `C${rn}*${toonVatPct}%`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle("FFFFFF"),
    });
    setCell(r, 7, {
      t: "n",
      v: row.toonNet,
      f: `C${rn}-F${rn}-G${rn}`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.subNetBlue),
    });
    setCell(r, 8, {
      t: "n",
      v: row.combinedNet,
      f: `E${rn}+H${rn}`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.combinedBlue),
    });
    setCell(r, 9, {
      t: "n",
      v: row.settlementAmount,
      f: `I${rn}*${payoutPct}%`,
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.settlementYellow),
    });

    if (isVat) {
      setCell(r, 10, {
        t: "n",
        v: row.taxAmount,
        f: `J${rn}*${vatPct}%`,
        z: FINAL_SETTLEMENT_NUM_FMT,
        s: makeCellStyle(FINAL_SETTLEMENT_COLORS.taxCream),
      });
      setCell(r, 11, {
        t: "n",
        v: row.depositAmount,
        f: `J${rn}+K${rn}`,
        z: FINAL_SETTLEMENT_NUM_FMT,
        s: makeCellStyle(FINAL_SETTLEMENT_COLORS.depositGold, { bold: true }),
      });
    } else {
      setCell(r, 10, {
        t: "n",
        v: row.taxAmount,
        f: `ROUNDDOWN((J${rn}*3%),-1)+ROUNDDOWN((ROUNDDOWN((J${rn}*3%),-1)*10%),-1)`,
        z: FINAL_SETTLEMENT_NUM_FMT,
        s: makeCellStyle(FINAL_SETTLEMENT_COLORS.taxCream),
      });
      setCell(r, 11, {
        t: "n",
        v: row.depositAmount,
        f: `J${rn}-K${rn}`,
        z: FINAL_SETTLEMENT_NUM_FMT,
        s: makeCellStyle(FINAL_SETTLEMENT_COLORS.depositGold, { bold: true }),
      });
    }
  });

  // Total row
  const endDataR = startR + sheet.rows.length - 1;
  const totalR = startR + sheet.rows.length;
  const totalRn = totalR + 1;
  const firstRn = startR + 1;
  const lastRn = Math.max(firstRn, endDataR + 1);

  setCell(totalR, 0, {
    t: "s",
    v: "합계",
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.headerGray, { bold: true, align: "center" }),
  });
  for (let c = 1; c <= 8; c++) {
    const col = XLSX.utils.encode_col(c);
    const valKey =
      c === 1 ? "account"
        : c === 2 ? "toon"
          : c === 3 ? "accountVat"
            : c === 4 ? "accountNet"
              : c === 5 ? "toonFee"
                : c === 6 ? "toonVat"
                  : c === 7 ? "toonNet"
                    : "combinedNet";
    setCell(totalR, c, {
      t: "n",
      v: sheet.totals[valKey],
      f: sheet.rows.length > 0 ? `SUM(${col}${firstRn}:${col}${lastRn})` : "0",
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(FINAL_SETTLEMENT_COLORS.headerGray, { bold: true }),
    });
  }
  setCell(totalR, 9, {
    t: "n",
    v: sheet.totals.settlementAmount,
    f: sheet.rows.length > 0 ? `SUM(J${firstRn}:J${lastRn})` : "0",
    z: FINAL_SETTLEMENT_NUM_FMT,
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.settlementYellow, { bold: true }),
  });
  setCell(totalR, 10, {
    t: "n",
    v: sheet.totals.taxAmount,
    f: sheet.rows.length > 0 ? `SUM(K${firstRn}:K${lastRn})` : "0",
    z: FINAL_SETTLEMENT_NUM_FMT,
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.taxCream, { bold: true }),
  });
  setCell(totalR, 11, {
    t: "n",
    v: sheet.totals.depositAmount,
    f: sheet.rows.length > 0 ? `SUM(L${firstRn}:L${lastRn})` : "0",
    z: FINAL_SETTLEMENT_NUM_FMT,
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.depositGold, { bold: true }),
  });

  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalR, c: colCount - 1 } });
  ws["!merges"] = [
    { s: { r: 1, c: 0 }, e: { r: 3, c: 11 } }, // A2:L4
    { s: { r: 4, c: 0 }, e: { r: 4, c: 2 } }, // A5:C5
  ];
  ws["!cols"] = [
    { wch: 28 },
    { wch: 15 },
    { wch: 15 },
    { wch: 13 },
    { wch: 15 },
    { wch: 13 },
    { wch: 13 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 13 },
    { wch: 15 },
  ];
  ws["!rows"] = [
    { hpt: 10 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 12 },
    { hpt: 24 },
    ...sheet.rows.map(() => ({ hpt: 20 })),
    { hpt: 22 },
  ];
  return ws;
}

function buildMemberPayoutWorksheet(data: FinalSettlementWorkbookData): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  const setCell = (r: number, c: number, cell: XLSX.CellObject) => {
    const addr = XLSX.utils.encode_cell({ r, c });
    ws[addr] = cell;
  };

  setCell(1, 0, {
    t: "s",
    v: `${data.title} - 멤버별 지급내역`,
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.titleBg, { bold: true, align: "center", fontSize: 16, border: false }),
  });

  const headers = [
    "멤버명",
    "과세구분",
    "계좌후원",
    "투네이션",
    "계좌정산금",
    "투네정산금",
    "계좌+투네",
    "정산금액",
    "원천세",
    "부가세",
    "지급액(입금액)",
  ];
  const fills: (string | null)[] = [
    "FFFFFF",
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.inputBlue,
    FINAL_SETTLEMENT_COLORS.inputBlue,
    FINAL_SETTLEMENT_COLORS.subNetBlue,
    FINAL_SETTLEMENT_COLORS.subNetBlue,
    FINAL_SETTLEMENT_COLORS.combinedBlue,
    FINAL_SETTLEMENT_COLORS.settlementYellow,
    FINAL_SETTLEMENT_COLORS.taxCream,
    FINAL_SETTLEMENT_COLORS.taxCream,
    FINAL_SETTLEMENT_COLORS.depositGold,
  ];
  for (let c = 0; c < headers.length; c++) {
    setCell(5, c, {
      t: "s",
      v: headers[c]!,
      s: makeCellStyle(fills[c] ?? null, { bold: true, align: "center", fontSize: 10 }),
    });
  }

  const startR = 6;
  const rows = data.memberPayoutSummary;
  const memberTotalExcelRow = 6 + data.selectedRecords.length + 1;
  const quoteSheet = (name: string) => `'${name.replace(/'/g, "''")}'`;

  rows.forEach((row, idx) => {
    const r = startR + idx;
    const ref = quoteSheet(row.sheetName);
    const trn = memberTotalExcelRow;
    const isVat = row.taxMode === "vat";

    setCell(r, 0, { t: "s", v: row.memberName, s: makeCellStyle("FFFFFF", { bold: true, align: "left" }) });
    setCell(r, 1, { t: "s", v: isVat ? "부가세" : "원천세", s: makeCellStyle("FFFFFF", { align: "center" }) });
    setCell(r, 2, { t: "n", v: row.account, f: `${ref}!B${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.inputBlue) });
    setCell(r, 3, { t: "n", v: row.toon, f: `${ref}!C${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.inputBlue) });
    setCell(r, 4, { t: "n", v: row.accountNet, f: `${ref}!E${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.subNetBlue) });
    setCell(r, 5, { t: "n", v: row.toonNet, f: `${ref}!H${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.subNetBlue) });
    setCell(r, 6, { t: "n", v: row.combinedNet, f: `${ref}!I${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.combinedBlue) });
    setCell(r, 7, { t: "n", v: row.settlementAmount, f: `${ref}!J${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.settlementYellow) });
    setCell(r, 8, { t: "n", v: row.withholdingTax, ...(isVat ? {} : { f: `${ref}!K${trn}` }), z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.taxCream) });
    setCell(r, 9, { t: "n", v: row.vatAmount, ...(isVat ? { f: `${ref}!K${trn}` } : {}), z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.taxCream) });
    setCell(r, 10, { t: "n", v: row.depositAmount, f: `${ref}!L${trn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.depositGold, { bold: true }) });
  });

  const totalR = startR + rows.length;
  const firstRn = startR + 1;
  const lastRn = Math.max(firstRn, totalR);
  setCell(totalR, 0, { t: "s", v: "합계", s: makeCellStyle(FINAL_SETTLEMENT_COLORS.headerGray, { bold: true, align: "center" }) });
  setCell(totalR, 1, { t: "s", v: `${rows.length}명`, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.headerGray, { bold: true, align: "center" }) });
  const totalCols: Array<{ key: keyof FinalSettlementMemberPayoutRow; fill: string }> = [
    { key: "account", fill: FINAL_SETTLEMENT_COLORS.headerGray },
    { key: "toon", fill: FINAL_SETTLEMENT_COLORS.headerGray },
    { key: "accountNet", fill: FINAL_SETTLEMENT_COLORS.headerGray },
    { key: "toonNet", fill: FINAL_SETTLEMENT_COLORS.headerGray },
    { key: "combinedNet", fill: FINAL_SETTLEMENT_COLORS.headerGray },
    { key: "settlementAmount", fill: FINAL_SETTLEMENT_COLORS.settlementYellow },
    { key: "withholdingTax", fill: FINAL_SETTLEMENT_COLORS.taxCream },
    { key: "vatAmount", fill: FINAL_SETTLEMENT_COLORS.taxCream },
    { key: "depositAmount", fill: FINAL_SETTLEMENT_COLORS.depositGold },
  ];
  totalCols.forEach((colInfo, i) => {
    const c = 2 + i;
    const colLetter = XLSX.utils.encode_col(c);
    const val = rows.reduce((sum, r) => sum + Number(r[colInfo.key] || 0), 0);
    setCell(totalR, c, {
      t: "n",
      v: val,
      f: rows.length > 0 ? `SUM(${colLetter}${firstRn}:${colLetter}${lastRn})` : "0",
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle(colInfo.fill, { bold: true }),
    });
  });

  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalR, c: headers.length - 1 } });
  ws["!merges"] = [{ s: { r: 1, c: 0 }, e: { r: 3, c: headers.length - 1 } }];
  ws["!cols"] = [
    { wch: 18 },
    { wch: 11 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 13 },
    { wch: 13 },
    { wch: 16 },
  ];
  ws["!rows"] = [
    { hpt: 10 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 12 },
    { hpt: 24 },
    ...rows.map(() => ({ hpt: 20 })),
    { hpt: 22 },
  ];
  return ws;
}

function buildRoundSummaryWorksheet(data: FinalSettlementWorkbookData): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  const colCount = 11;
  const setCell = (r: number, c: number, cell: XLSX.CellObject) => {
    const addr = XLSX.utils.encode_cell({ r, c });
    ws[addr] = cell;
  };

  setCell(1, 0, {
    t: "s",
    v: data.title,
    s: makeCellStyle(FINAL_SETTLEMENT_COLORS.titleBg, { bold: true, align: "center", fontSize: 18, border: false }),
  });

  const payoutPct = data.payoutRatioPct;
  const companyPct = Math.max(0, 100 - payoutPct);
  const accVatPct = data.accountVatPct;
  const toonFeePct = data.toonFeePct;
  const toonVatPct = data.toonVatPct;

  const headers = [
    "회차",
    "계좌후원",
    "투네이션",
    "계좌 부가세",
    "계좌정산금",
    "투네수수료",
    "투네부가세",
    "투네정산금",
    "정산금 총액",
    `정산금의 ${payoutPct}%`,
    `정산금의 ${companyPct}%`,
  ];
  const headerFills: (string | null)[] = [
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.inputBlue,
    FINAL_SETTLEMENT_COLORS.inputBlue,
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.subNetBlue,
    "FFFFFF",
    "FFFFFF",
    FINAL_SETTLEMENT_COLORS.subNetBlue,
    FINAL_SETTLEMENT_COLORS.combinedBlue,
    FINAL_SETTLEMENT_COLORS.settlementYellow,
    FINAL_SETTLEMENT_COLORS.companyGreen,
  ];
  for (let c = 0; c < headers.length; c++) {
    setCell(4, c, {
      t: "s",
      v: headers[c]!,
      s: makeCellStyle(headerFills[c] ?? null, { bold: true, align: "center", fontSize: 10 }),
    });
  }

  const startR = 5;
  const rows = data.roundSummary.rows;
  rows.forEach((row, idx) => {
    const r = startR + idx;
    const rn = r + 1;
    setCell(r, 0, { t: "s", v: row.label, s: makeCellStyle("FFFFFF", { align: "left" }) });
    setCell(r, 1, { t: "n", v: row.account, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.inputBlue) });
    setCell(r, 2, { t: "n", v: row.toon, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.inputBlue) });
    setCell(r, 3, { t: "n", v: row.accountVat, f: `B${rn}*${accVatPct}%`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle("FFFFFF") });
    setCell(r, 4, { t: "n", v: row.accountNet, f: `B${rn}-D${rn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.subNetBlue) });
    setCell(r, 5, { t: "n", v: row.toonFee, f: `C${rn}*${toonFeePct}%`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle("FFFFFF") });
    setCell(r, 6, { t: "n", v: row.toonVat, f: `C${rn}*${toonVatPct}%`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle("FFFFFF") });
    setCell(r, 7, { t: "n", v: row.toonNet, f: `C${rn}-F${rn}-G${rn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.subNetBlue) });
    setCell(r, 8, { t: "n", v: row.combinedNet, f: `E${rn}+H${rn}`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.combinedBlue) });
    setCell(r, 9, { t: "n", v: row.payoutShare, f: `I${rn}*${payoutPct}%`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.settlementYellow) });
    setCell(r, 10, { t: "n", v: row.companyShare, f: `I${rn}*${companyPct}%`, z: FINAL_SETTLEMENT_NUM_FMT, s: makeCellStyle(FINAL_SETTLEMENT_COLORS.companyGreen) });
  });

  const totalR = startR + rows.length;
  const totalRn = totalR + 1;
  const firstRn = startR + 1;
  const lastRn = Math.max(firstRn, totalR);
  const totals = data.roundSummary.totals;

  setCell(totalR, 0, {
    t: "s",
    v: "합계 금액",
    s: makeCellStyle("FFFFFF", { bold: true, align: "center" }),
  });
  const totalKeys: Array<keyof FinalSettlementRoundSheetData["totals"]> = [
    "account",
    "toon",
    "accountVat",
    "accountNet",
    "toonFee",
    "toonVat",
    "toonNet",
    "combinedNet",
    "payoutShare",
    "companyShare",
  ];
  totalKeys.forEach((key, i) => {
    const c = 1 + i;
    const col = XLSX.utils.encode_col(c);
    setCell(totalR, c, {
      t: "n",
      v: totals[key],
      f: rows.length > 0 ? `SUM(${col}${firstRn}:${col}${lastRn})` : "0",
      z: FINAL_SETTLEMENT_NUM_FMT,
      s: makeCellStyle("FFFFFF", { bold: true }),
    });
  });

  const grossR = totalR + 1;
  setCell(grossR, 1, {
    t: "n",
    v: totals.grossTotal,
    f: `B${totalRn}+C${totalRn}`,
    z: FINAL_SETTLEMENT_NUM_FMT,
    s: makeCellStyle("FFFFFF", { bold: true, align: "center" }),
  });
  setCell(grossR, 2, {
    t: "s",
    v: "",
    s: makeCellStyle("FFFFFF", { bold: true, align: "center" }),
  });

  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: grossR, c: colCount - 1 } });
  ws["!merges"] = [
    { s: { r: 1, c: 0 }, e: { r: 3, c: colCount - 1 } },
    { s: { r: grossR, c: 1 }, e: { r: grossR, c: 2 } },
  ];
  ws["!cols"] = [
    { wch: 28 },
    { wch: 15 },
    { wch: 15 },
    { wch: 13 },
    { wch: 15 },
    { wch: 13 },
    { wch: 13 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
  ];
  ws["!rows"] = [
    { hpt: 10 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 24 },
    ...rows.map(() => ({ hpt: 20 })),
    { hpt: 22 },
    { hpt: 22 },
  ];
  return ws;
}

export function buildFinalSettlementXlsxWorkbook(data: FinalSettlementWorkbookData): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildRoundSummaryWorksheet(data), data.roundSummary.sheetName);
  XLSX.utils.book_append_sheet(wb, buildMemberPayoutWorksheet(data), "멤버별 지급내역");
  for (const ms of data.memberSheets) {
    XLSX.utils.book_append_sheet(wb, buildWorksheetForSheet(ms, data), ms.sheetName);
  }
  return wb;
}

export function buildFinalSettlementXlsxBlob(data: FinalSettlementWorkbookData): Blob {
  const wb = buildFinalSettlementXlsxWorkbook(data);
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  return new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
