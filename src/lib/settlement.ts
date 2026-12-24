import { donorAtEpochMs, formatManThousand } from "@/lib/state";
import { computeSettlement, isOperatingSettlementMember, isTreasurySettlementMember, type SigMatchRankingItem } from "@/lib/settlement-utils";
import { computeMemberPaymentStatement } from "@/lib/settlement-payment-statement";
import { resolveMemberTaxInvoiceIssued } from "@/lib/settlement-payment-math";
import {
  enrichSettlementRecordsDonorsFromDailyLog,
  recoverSettlementRecordsFromDailyLog,
} from "@/lib/settlement-recovery";
import {
  filterSettlementRecordsByDeleteLogs,
} from "@/lib/settlement-delete-tombstone";
import type { Donor, Member, SettlementDeleteLog, SettlementMemberRatioOverrides, SettlementMemberResult, SettlementRecord } from "@/types";
import { isDonorExcludedFromDonationTotals } from "@/domain/dedupe/donation-dedupe.rules";

export const SETTLEMENT_RECORDS_KEY = "excel-broadcast-settlement-records-v1";
export const SETTLEMENT_DELETE_LOGS_KEY = "excel-broadcast-settlement-delete-logs-v1";

export function settlementRecordsKey(userId?: string | null): string {
  return userId ? `${SETTLEMENT_RECORDS_KEY}:${userId}` : SETTLEMENT_RECORDS_KEY;
}
export function settlementDeleteLogsKey(userId?: string | null): string {
  return userId ? `${SETTLEMENT_DELETE_LOGS_KEY}:${userId}` : SETTLEMENT_DELETE_LOGS_KEY;
}

export type {
  SettlementDeleteLog,
  SettlementMemberRatioOverrides,
  SettlementMemberResult,
  SettlementRecord,
};
export { computeSettlement, isOperatingSettlementMember, isTreasurySettlementMember };

export type SettlementCreateOptions = {
  vatIncluded?: boolean;
  vatRate?: number;
  omitTreasuryFromSettlement?: boolean;
  includeTreasuryInFullStatement?: boolean;
  taxInvoiceIssued?: boolean;
  taxInvoiceVatRate?: number;
  /** 정산 시점 기여도 스냅샷을 정산 기록에 저장할지 여부 (기본 true) */
  saveRoundContribution?: boolean;
  /** 멤버별 실시간 기여도 스냅샷 (memberId -> contribution) */
  roundContributionSnapshot?: Record<string, number>;
};

function pruneOlderThan3Years(records: SettlementRecord[]): SettlementRecord[] {
  const now = Date.now();
  const threeYearsMs = 365 * 3 * 24 * 60 * 60 * 1000;
  const minAt = now - threeYearsMs;
  return records.filter((r) => (r.createdAt || 0) >= minAt);
}

function sortLatest(records: SettlementRecord[]): SettlementRecord[] {
  return [...records].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function settlementRowIsOperating(
  m: Pick<SettlementMemberResult, "name" | "operating" | "memberId" | "realName">,
  positions?: Record<string, string> | null
): boolean {
  return isOperatingSettlementMember(
    { id: m.memberId, name: m.name, operating: m.operating, realName: m.realName },
    positions
  );
}

function normalizeOperatingMember(
  m: SettlementMemberResult,
  positions?: Record<string, string> | null
): SettlementMemberResult {
  if (!settlementRowIsOperating(m, positions)) return m;
  const account = Math.max(0, m.account || 0);
  const toon = Math.max(0, m.toon || 0);
  const gross = account + toon;
  return {
    ...m,
    accountRatio: 1,
    toonRatio: 1,
    accountApplied: account,
    toonApplied: toon,
    gross,
    fee: 0,
    net: gross,
  };
}

function migrateSettlementRecord(record: SettlementRecord): SettlementRecord {
  const positions = record.memberPositionsAtSettlement;
  const members = (record.members || []).map((m) =>
    normalizeOperatingMember(
      {
        ...m,
        operating: isOperatingSettlementMember(
          { id: m.memberId, name: m.name, operating: m.operating, realName: m.realName },
          positions
        ),
      },
      positions
    )
  );
  const totalGross = members.reduce((s, r) => s + (r.gross || 0), 0);
  const totalFee = members.reduce((s, r) => s + (r.fee || 0), 0);
  const totalNet = members.reduce((s, r) => s + (r.net || 0), 0);
  return {
    ...record,
    members,
    totalGross,
    totalFee,
    totalNet,
  };
}

export function normalizeSettlementRecords(records: SettlementRecord[]): SettlementRecord[] {
  const base = Array.isArray(records) ? records : [];
  const migrated = base.map(migrateSettlementRecord);
  return sortLatest(pruneOlderThan3Years(migrated));
}

function normalizeDeleteLogs(logs: SettlementDeleteLog[]): SettlementDeleteLog[] {
  const now = Date.now();
  const threeYearsMs = 365 * 3 * 24 * 60 * 60 * 1000;
  const minAt = now - threeYearsMs;
  return (Array.isArray(logs) ? logs : [])
    .filter((x) => (x.deletedAt || 0) >= minAt)
    .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}

/** 서버·로컬·다중 탭 저장을 id 기준 union — 한쪽에만 있는 기록은 보존 */
export function mergeSettlementRecords(local: SettlementRecord[], remote: SettlementRecord[]): SettlementRecord[] {
  const byId = new Map<string, SettlementRecord>();
  for (const r of [...(remote || []), ...(local || [])]) {
    const id = String(r?.id || "").trim();
    if (!id) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, r);
      continue;
    }
    const prevAt = Number(prev.updatedAt || prev.createdAt || 0);
    const nextAt = Number(r.updatedAt || r.createdAt || 0);
    if (nextAt >= prevAt) byId.set(id, r);
  }
  return normalizeSettlementRecords(Array.from(byId.values()));
}

export function loadSettlementRecords(userId?: string | null): SettlementRecord[] {
  if (typeof window === "undefined") return [];
  try {
    let raw = window.localStorage.getItem(settlementRecordsKey(userId));
    if (!raw && userId) {
      const legacyRaw = window.localStorage.getItem(SETTLEMENT_RECORDS_KEY);
      if (legacyRaw) {
        const arr = JSON.parse(legacyRaw) as SettlementRecord[];
        if (Array.isArray(arr) && arr.length > 0) {
          const normalized = normalizeSettlementRecords(arr);
          saveSettlementRecords(normalized, userId);
          return normalized;
        }
      }
    }
    if (!raw) return [];
    const arr = JSON.parse(raw) as SettlementRecord[];
    return normalizeSettlementRecords(arr);
  } catch {
    return [];
  }
}

export function saveSettlementRecords(records: SettlementRecord[], userId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    const next = normalizeSettlementRecords(records || []);
    window.localStorage.setItem(settlementRecordsKey(userId), JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function loadSettlementDeleteLogs(userId?: string | null): SettlementDeleteLog[] {
  if (typeof window === "undefined") return [];
  try {
    let raw = window.localStorage.getItem(settlementDeleteLogsKey(userId));
    if (!raw && userId) {
      raw = window.localStorage.getItem(SETTLEMENT_DELETE_LOGS_KEY);
      if (raw) {
        const arr = JSON.parse(raw) as SettlementDeleteLog[];
        if (Array.isArray(arr) && arr.length > 0) {
          const normalized = normalizeDeleteLogs(arr);
          saveSettlementDeleteLogs(normalized, userId);
          return normalized;
        }
      }
    }
    if (!raw) return [];
    return normalizeDeleteLogs(JSON.parse(raw) as SettlementDeleteLog[]);
  } catch {
    return [];
  }
}

export function saveSettlementDeleteLogs(logs: SettlementDeleteLog[], userId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(settlementDeleteLogsKey(userId), JSON.stringify(normalizeDeleteLogs(logs)));
  } catch {
    // ignore
  }
}

function mergeSettlementDeleteLogs(
  local: SettlementDeleteLog[],
  remote: SettlementDeleteLog[]
): SettlementDeleteLog[] {
  const byId = new Map<string, SettlementDeleteLog>();
  for (const log of [...remote, ...local]) {
    const id = String(log.recordId || "").trim();
    if (!id) continue;
    const prev = byId.get(id);
    if (!prev || (log.deletedAt || 0) >= (prev.deletedAt || 0)) byId.set(id, log);
  }
  return normalizeDeleteLogs(Array.from(byId.values()));
}

export async function loadSettlementDeleteLogsFromApi(
  userId?: string | null
): Promise<SettlementDeleteLog[] | null> {
  if (typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams({ _t: String(Date.now()) });
    if (userId) q.set("user", userId);
    const res = await fetch(`/api/settlements/delete-logs?${q.toString()}`, {
      cache: "no-store",
      credentials: "include",
    });
    if (!res.ok) return null;
    const data = await res.json();
    return normalizeDeleteLogs(Array.isArray(data) ? data : []);
  } catch {
    return null;
  }
}

export async function saveSettlementDeleteLogsToApi(
  logs: SettlementDeleteLog[],
  userId?: string | null
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const q = new URLSearchParams();
    if (userId) q.set("user", userId);
    const url = q.toString() ? `/api/settlements/delete-logs?${q.toString()}` : "/api/settlements/delete-logs";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(normalizeDeleteLogs(logs)),
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loadSettlementDeleteLogsPreferApi(
  userId?: string | null
): Promise<SettlementDeleteLog[]> {
  const local = loadSettlementDeleteLogs(userId);
  const fromApi = await loadSettlementDeleteLogsFromApi(userId);
  if (!fromApi) return local;
  saveSettlementDeleteLogs(fromApi, userId);
  return fromApi;
}

export function applySettlementDeleteTombstones(
  records: SettlementRecord[],
  deleteLogs: SettlementDeleteLog[] | null | undefined
): SettlementRecord[] {
  return filterSettlementRecordsByDeleteLogs(normalizeSettlementRecords(records), deleteLogs);
}

export function appendSettlementDeleteLog(record: SettlementRecord, reason = "manual", userId?: string | null): SettlementDeleteLog {
  const snapshot = normalizeSettlementRecords([record])[0] ?? record;
  const log: SettlementDeleteLog = {
    recordId: record.id,
    title: record.title,
    createdAt: record.createdAt,
    deletedAt: Date.now(),
    totalNet: record.totalNet,
    reason,
    recordSnapshot: snapshot,
  };
  const prev = loadSettlementDeleteLogs(userId);
  saveSettlementDeleteLogs([log, ...prev], userId);
  return log;
}

export function appendSettlementRecord(
  title: string,
  members: Member[],
  accountRatio: number,
  toonRatio: number,
  feeRate = 0.033,
  memberRatioOverrides?: SettlementMemberRatioOverrides,
  donors?: Donor[],
  userId?: string | null,
  memberPositions?: Record<string, string> | null,
  settlementOptions?: SettlementCreateOptions
): SettlementRecord {
  /** ✅ Fix ⑮-2 dual-truth guard:
   *  /admin 대시보드의 멤버 totals (account/toon/contribution) 은 이미 dedup, excluded 제외,
   *  수동 리셋 입력, 기여도 직접 반영 등이 모두 적용된 진리의 최종 집계 값임.
   *  recomputeSettlementFromDonors 는 donors 출처만 보므로 수동 입력 금액이 누락될 위험이 있음.
   *  → computeSettlement로 멤버 totals 기준 1차 계산 (멤버 account/toon 절대 우선)
   *  → donors가 있으면 recompute 후 멤버별로 MAX(멤버원본, donor재계산) 으로 병합 (어느 한쪽 정보 누락 보완)
   *  → 최종 applyPaymentStatementAmounts 로 세금/fee/net 재계산하여 불일치 방지 */
  const origMembersById = new Map<string, Member>();
  for (const m of members || []) origMembersById.set(String(m.id || m.name || "").trim(), m);

  const body = computeSettlement(
    members,
    accountRatio,
    toonRatio,
    feeRate,
    memberRatioOverrides,
    memberPositions,
    settlementOptions
  );
  const membersWithTax = body.members.map((m) => {
    const tax = memberRatioOverrides?.[m.memberId]?.taxInvoiceIssued;
    if (typeof tax !== "boolean") return m;
    return { ...m, taxInvoiceIssued: tax };
  });
  const rec: SettlementRecord = {
    id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || "정산",
    createdAt: Date.now(),
    ...body,
    members: membersWithTax,
    memberPositionsAtSettlement: memberPositions && typeof memberPositions === "object" ? { ...memberPositions } : {},
    ...(donors && donors.length > 0 ? { donors } : {}),
    ...(settlementOptions?.omitTreasuryFromSettlement ? { omitTreasuryFromSettlement: true } : {}),
    ...(settlementOptions?.includeTreasuryInFullStatement ? { includeTreasuryInFullStatement: true } : {}),
    ...(settlementOptions?.taxInvoiceIssued ? { taxInvoiceIssued: true } : {}),
    ...(settlementOptions?.taxInvoiceVatRate != null
      ? { taxInvoiceVatRate: settlementOptions.taxInvoiceVatRate }
      : {}),
  };
  let finalRec: SettlementRecord = rec;
  if (donors && donors.length > 0) {
    const donorRec = recomputeSettlementFromDonors(rec, donors);
    const mergedMembers = donorRec.members.map<SettlementMemberResult>((dm) => {
      const key = String(dm.memberId || dm.name || "").trim();
      const origM = origMembersById.get(key);
      const origAcc = origM ? Math.max(0, Number(origM.account || 0)) : 0;
      const origToon = origM ? Math.max(0, Number(origM.toon || 0)) : 0;
      const donorAcc = Math.max(0, Number(dm.account || 0));
      const donorToon = Math.max(0, Number(dm.toon || 0));
      /** ✅ Fix ⑮-3: 멤버 totals (admin 대시보드 진리값) 절대 우선 — computeSettlement 이 account/toon 변환해도 원본 멤버 값으로 override.
       *  donors 집계와 원본 멤버 값중 더 큰 쪽을 최종 선택으로 MAX 병합.
       *  computeSettlement → SettlementMemberResult 의 account/toon 은 원본 멤버 account/toon을 보장하지 않으므로 강제 주입! */
      const finalAcc = Math.max(origAcc, donorAcc);
      const finalToon = Math.max(origToon, donorToon);
      const baseRow: SettlementMemberResult = {
        ...dm,
        account: finalAcc,
        toon: finalToon,
        gross: finalAcc + finalToon,
      };
      return applyPaymentStatementAmounts(rec, baseRow);
    });
    /** 개별 세금/fee 계산 후 총합 집계 → finalRec 에 반영 */
    const totalGross = mergedMembers.reduce((s, m) => s + Number(m.gross || 0), 0);
    const totalFee = mergedMembers.reduce((s, m) => s + Number(m.fee || 0), 0);
    const totalNet = mergedMembers.reduce((s, m) => s + Number(m.net || 0), 0);
    finalRec = {
      ...donorRec,
      members: mergedMembers,
      totalGross,
      totalFee,
      totalNet,
    };
  } else {
    /** donors 없음 = 멤버 totals 그대로 유지해야 함 → computeSettlement body 결과 account/toon 변형됐을 수 있으므로 원본 멤버 값으로 override 후 applyPaymentStatementAmounts 재적용! */
    const ensuredMembers = body.members.map<SettlementMemberResult>((bm) => {
      const key = String(bm.memberId || bm.name || "").trim();
      const origM = origMembersById.get(key);
      const finalAcc = origM ? Math.max(0, Number(origM.account || 0)) : Number(bm.account || 0);
      const finalToon = origM ? Math.max(0, Number(origM.toon || 0)) : Number(bm.toon || 0);
      const baseRow: SettlementMemberResult = {
        ...bm,
        account: finalAcc,
        toon: finalToon,
        gross: finalAcc + finalToon,
      };
      return applyPaymentStatementAmounts({ ...rec, members: body.members }, baseRow);
    });
    const totalGross = ensuredMembers.reduce((s, m) => s + Number(m.gross || 0), 0);
    const totalFee = ensuredMembers.reduce((s, m) => s + Number(m.fee || 0), 0);
    const totalNet = ensuredMembers.reduce((s, m) => s + Number(m.net || 0), 0);
    finalRec = {
      ...rec,
      members: ensuredMembers,
      totalGross,
      totalFee,
      totalNet,
    };
  }

  /** 회차 기여도 저장: saveRoundContribution !== false 일 때 당시 기여도 스냅샷 보존 */
  const shouldSaveContribution = settlementOptions?.saveRoundContribution !== false;
  let roundContributionSnapshot: Record<string, number> | undefined = undefined;
  if (shouldSaveContribution) {
    roundContributionSnapshot = {};
    if (settlementOptions?.roundContributionSnapshot) {
      for (const [k, v] of Object.entries(settlementOptions.roundContributionSnapshot)) {
        roundContributionSnapshot[k] = Math.max(0, Number(v) || 0);
      }
    } else {
      for (const m of members || []) {
        const id = String(m.id || m.name || "").trim();
        if (id) {
          roundContributionSnapshot[id] = Math.max(0, Number(m.contribution) || 0);
        }
      }
    }
  }

  const finalMembersWithContrib = finalRec.members.map((m) => {
    const key = String(m.memberId || m.name || "").trim();
    const origM = origMembersById.get(key);
    const snapVal = roundContributionSnapshot
      ? (roundContributionSnapshot[key] ?? roundContributionSnapshot[m.name] ?? (origM ? Number(origM.contribution || 0) : 0))
      : undefined;
    return {
      ...m,
      ...(shouldSaveContribution && snapVal !== undefined ? { contribution: snapVal } : {}),
    };
  });

  finalRec = {
    ...finalRec,
    members: finalMembersWithContrib,
    saveRoundContribution: shouldSaveContribution,
    ...(shouldSaveContribution && roundContributionSnapshot ? { roundContributionSnapshot } : {}),
  };

  const prev = loadSettlementRecords(userId);
  saveSettlementRecords([finalRec, ...prev], userId);
  return finalRec;
}

const settlementLoadInflight = new Map<string, Promise<SettlementRecord[] | null>>();

export async function loadSettlementRecordsFromApi(
  userId?: string | null,
  opts?: { full?: boolean }
): Promise<SettlementRecord[] | null> {
  if (typeof window === "undefined") return null;
  const dedupeKey = `${userId ?? "__cookie__"}:${opts?.full ? "full" : "recent"}`;
  const existing = settlementLoadInflight.get(dedupeKey);
  if (existing) return existing;
  const created = doLoadSettlementRecordsFromApi(userId, opts);
  settlementLoadInflight.set(dedupeKey, created);
  created.finally(() => {
    if (settlementLoadInflight.get(dedupeKey) === created) settlementLoadInflight.delete(dedupeKey);
  });
  return created;
}

async function doLoadSettlementRecordsFromApi(
  userId?: string | null,
  opts?: { full?: boolean }
): Promise<SettlementRecord[] | null> {
  try {
    const q = new URLSearchParams({ _t: String(Date.now()) });
    if (userId) q.set("user", userId);
    if (opts?.full) q.set("full", "1");
    else q.set("recent", "50");
    const signal =
      typeof AbortSignal !== "undefined" &&
      typeof (AbortSignal as unknown as { timeout?: (ms: number) => AbortSignal }).timeout ===
        "function"
        ? (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout(20_000)
        : undefined;
    const res = await fetch(`/api/settlements?${q.toString()}`, {
      cache: "no-store",
      credentials: "include",
      signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return normalizeSettlementRecords(data as SettlementRecord[]);
  } catch {
    return null;
  }
}

type SettlementSaveJob = {
  records: SettlementRecord[];
  userId: string | null | undefined;
  replace?: boolean;
  resolveAll: Array<(ok: boolean) => void>;
};

let settlementSaveInFlight = false;
let settlementSavePending: SettlementSaveJob | null = null;

async function runSettlementSaveQueue(): Promise<void> {
  if (settlementSaveInFlight || !settlementSavePending) return;
  settlementSaveInFlight = true;
  const job = settlementSavePending;
  settlementSavePending = null;
  try {
    const normalized = normalizeSettlementRecords(job.records);
    const q = new URLSearchParams();
    if (job.userId) q.set("user", job.userId);
    if (job.replace) q.set("mode", "replace");
    const url = q.toString() ? `/api/settlements?${q.toString()}` : "/api/settlements";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(normalized),
      credentials: "include",
    });
    const ok = res.ok;
    for (const fn of job.resolveAll) fn(ok);
  } catch {
    for (const fn of job.resolveAll) fn(false);
  } finally {
    settlementSaveInFlight = false;
    if (settlementSavePending) void runSettlementSaveQueue();
  }
}

export async function saveSettlementRecordsToApi(
  records: SettlementRecord[],
  userId?: string | null,
  opts?: { replace?: boolean }
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const replace = Boolean(opts?.replace);
  return new Promise((resolve) => {
    if (!settlementSavePending) {
      settlementSavePending = { records, userId, replace, resolveAll: [resolve] };
    } else {
      if (replace) {
        settlementSavePending.records = records;
        settlementSavePending.replace = true;
      } else if (!settlementSavePending.replace) {
        settlementSavePending.records = mergeSettlementRecords(settlementSavePending.records, records);
      }
      settlementSavePending.userId = userId ?? settlementSavePending.userId;
      settlementSavePending.resolveAll.push(resolve);
    }
    void runSettlementSaveQueue();
  });
}

export async function loadSettlementRecordsPreferApi(
  userId?: string | null,
  opts?: { full?: boolean }
): Promise<SettlementRecord[]> {
  const deleteLogs = await loadSettlementDeleteLogsPreferApi(userId);
  const userLocal = applySettlementDeleteTombstones(loadSettlementRecords(userId), deleteLogs);
  const legacyLocal = applySettlementDeleteTombstones(loadSettlementRecords(null), deleteLogs);
  /** 동기화마다 레거시 LS를 union 하면 삭제·서버 정리 후에도 예전 기록이 다시 합쳐짐 */
  let local = userLocal.length > 0 ? userLocal : legacyLocal;
  const fromApi = await loadSettlementRecordsFromApi(userId, { full: opts?.full });
  if (fromApi) {
    const apiFiltered = applySettlementDeleteTombstones(fromApi, deleteLogs);
    const mergedRaw =
      apiFiltered.length === 0 && local.length > 0
        ? local
        : mergeSettlementRecords(local, apiFiltered);
    const merged = applySettlementDeleteTombstones(mergedRaw, deleteLogs);
    saveSettlementRecords(merged, userId);
    if (merged.length !== apiFiltered.length || (apiFiltered.length === 0 && merged.length > 0)) {
      saveSettlementRecordsToApi(merged, userId, { replace: true }).catch(() => {});
    }
    return merged;
  }
  if (local.length === 0 && userId && legacyLocal.length > 0) {
    saveSettlementRecords(legacyLocal, userId);
    saveSettlementRecordsToApi(legacyLocal, userId).catch(() => {});
    return legacyLocal;
  }
  return local;
}

export type SettlementRecoveryReport = {
  merged: SettlementRecord[];
  counts: {
    legacy: number;
    userLocal: number;
    api: number;
    dailyLog: number;
    merged: number;
  };
  titles: string[];
  hasKkang?: boolean;
  dailyLogStats?: { totalEntries: number; uncoveredEntries: number };
};

/** 레거시 LS·사용자 LS·서버 API·일일로그 고아 스냅샷을 id union 병합 후 로컬·서버에 반영 */
export async function recoverSettlementRecordsFromAllSources(
  userId?: string | null,
  opts?: { titleHint?: string }
): Promise<SettlementRecoveryReport> {
  const deleteLogs = await loadSettlementDeleteLogsPreferApi(userId);
  const legacy = applySettlementDeleteTombstones(loadSettlementRecords(null), deleteLogs);
  const userLocal = userId
    ? applySettlementDeleteTombstones(loadSettlementRecords(userId), deleteLogs)
    : [];
  let merged = mergeSettlementRecords(legacy, userLocal);
  let apiCount = 0;
  let dailyLogAdded = 0;

  try {
    const q = new URLSearchParams();
    if (userId) q.set("user", userId);
    const res = await fetch(`/api/settlements/recover?${q.toString()}`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titleHint: opts?.titleHint || "" }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        records?: SettlementRecord[];
        counts?: { merged?: number; dailyLogOrphans?: number };
        hasKkang?: boolean;
        titles?: string[];
        dailyLogStats?: { totalEntries: number; uncoveredEntries: number };
      };
      if (Array.isArray(data.records)) {
        merged = applySettlementDeleteTombstones(
          mergeSettlementRecords(merged, data.records),
          deleteLogs
        );
        apiCount = data.records.length;
        dailyLogAdded = Number(data.counts?.dailyLogOrphans || 0);
        saveSettlementRecords(merged, userId);
        await saveSettlementRecordsToApi(merged, userId, { replace: true }).catch(() => {});
        return {
          merged,
          counts: {
            legacy: legacy.length,
            userLocal: userLocal.length,
            api: apiCount,
            dailyLog: dailyLogAdded,
            merged: merged.length,
          },
          titles: merged.map((r) => r.title),
          hasKkang: Boolean(data.hasKkang) || merged.some((r) => r.title.includes("깡깡")),
          dailyLogStats: data.dailyLogStats,
        };
      }
    }
  } catch {
    /* fallback 아래 로컬 경로 */
  }

  const fromApi = await loadSettlementRecordsFromApi(userId, { full: true });
  apiCount = fromApi?.length ?? 0;
  if (fromApi) merged = applySettlementDeleteTombstones(mergeSettlementRecords(merged, fromApi), deleteLogs);

  try {
    const { loadDailyLog, loadDailyLogFromApi } = await import("@/lib/state");
    const localLog = loadDailyLog(userId);
    const apiLog = await loadDailyLogFromApi(userId, { full: true });
    const dailyLog = { ...localLog, ...apiLog };
    const before = merged.length;
    merged = recoverSettlementRecordsFromDailyLog(dailyLog, merged, {
      titleHint: opts?.titleHint,
      deletedLogs: deleteLogs,
    });
    merged = enrichSettlementRecordsDonorsFromDailyLog(merged, dailyLog);
    merged = applySettlementDeleteTombstones(merged, deleteLogs);
    dailyLogAdded = Math.max(0, merged.length - before);
  } catch {
    /* noop */
  }

  saveSettlementRecords(merged, userId);
  if (merged.length > 0) await saveSettlementRecordsToApi(merged, userId, { replace: true });
  return {
    merged,
    counts: {
      legacy: legacy.length,
      userLocal: userLocal.length,
      api: apiCount,
      dailyLog: dailyLogAdded,
      merged: merged.length,
    },
    titles: merged.map((r) => r.title),
    hasKkang: merged.some((r) => r.title.includes("깡깡")),
  };
}

export async function appendSettlementRecordAndSync(
  title: string,
  members: Member[],
  accountRatio: number,
  toonRatio: number,
  feeRate = 0.033,
  memberRatioOverrides?: SettlementMemberRatioOverrides,
  donors?: Donor[],
  userId?: string | null,
  memberPositions?: Record<string, string> | null,
  settlementOptions?: SettlementCreateOptions
): Promise<SettlementRecord> {
  /** ✅ Fix ⑮: 정산 0원 Bug 봉쇄 — lightweightMembers에서 금액 숫자 필드 절대 보존.
   *  OOM/502 방지 목적이었으나, account/toon/contribution은 long 숫자 3개 (24바이트/멤버) 로
   *  100멤버 기준 2.4KB로 OOM과 무관. 오히려 이 필드들을 제거하면 computeSettlement에서
   *  0원으로 계산 → donors에 출처가 없는 수동입력/기여도 금액이 전부 날아가 0원 Bug 발생!
   *  대용량 message 필드만 donors에서 제거하고 멤버 숫자 필드는 전부 유지. */
  const lightweightMembers = (members || []).map((m) => {
    const copy: Partial<Member> & Pick<Member, "id" | "name"> = {
      id: m.id,
      name: m.name,
      account: Number(m.account || 0),
      toon: Number(m.toon || 0),
      contribution: Number(m.contribution || 0),
    };
    if (typeof m.operating === "boolean") copy.operating = m.operating;
    if (m.realName) copy.realName = m.realName;
    return copy as Member;
  });
  const validDonors = (donors || []).filter((d) => !isDonorExcludedFromDonationTotals(d));
  const rec = appendSettlementRecord(
    title,
    lightweightMembers,
    accountRatio,
    toonRatio,
    feeRate,
    memberRatioOverrides,
    validDonors,
    userId,
    memberPositions,
    settlementOptions
  );
  /** ✅ OOM / 502 방지 2/2: 신규 rec 1개만 POST → 서버 페이로드 크기 1~30 KB 수준 (이전 2~8MB 대비 99% 감소) */
  await saveSettlementRecordsToApi([rec], userId, { replace: false });
  /** 저장 후 local → 서버 동기화는 1.5초 지연 debounced로 백그라운드에서 full replace 한번 실행 (user block 없음) */
  void Promise.resolve().then(async () => {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const latest = loadSettlementRecords(userId);
      await saveSettlementRecordsToApi(latest, userId, { replace: false });
    } catch {}
  });
  return rec;
}

export async function appendSigMatchIncentiveSettlementAndSync(
  title: string,
  rankings: SigMatchRankingItem[],
  incentivePerPoint: number,
  userId?: string | null
): Promise<SettlementRecord | null> {
  const unit = Math.max(0, Math.floor(incentivePerPoint || 0));
  const rows = (rankings || [])
    .filter((x) => x.score > 0)
    .map<SettlementMemberResult>((x) => {
      const gross = unit > 0 ? x.score * unit : x.score;
      return {
        memberId: x.memberId,
        name: x.name,
        realName: "",
        bankName: "",
        bankAccount: "",
        accountHolder: "",
        account: gross,
        toon: 0,
        accountRatio: 1,
        toonRatio: 0,
        accountApplied: gross,
        toonApplied: 0,
        gross,
        fee: 0,
        net: gross,
      };
    });
  if (rows.length === 0) return null;
  const total = rows.reduce((s, r) => s + r.net, 0);
  const rec: SettlementRecord = {
    id: `st_sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || "시그 인센티브 정산",
    createdAt: Date.now(),
    accountRatio: 1,
    toonRatio: 0,
    feeRate: 0,
    members: rows,
    memberPositionsAtSettlement: {},
    totalGross: total,
    totalFee: 0,
    totalNet: total,
  };
  const prev = loadSettlementRecords(userId);
  const next = normalizeSettlementRecords([rec, ...prev]);
  saveSettlementRecords(next, userId);
  await saveSettlementRecordsToApi(next, userId);
  return rec;
}

function donorAmountSums(donors: Donor[]): Map<string, { account: number; toon: number }> {
  const map = new Map<string, { account: number; toon: number }>();
  for (const d of donors || []) {
    if (d.donationExcluded === true) continue;
    const memberId = String(d.memberId || "").trim();
    if (!memberId) continue;
    const amount = Math.max(0, Math.round(Number(d.amount) || 0));
    if (amount <= 0) continue;
    const cur = map.get(memberId) || { account: 0, toon: 0 };
    if ((d.target || "account") === "toon") cur.toon += amount;
    else cur.account += amount;
    map.set(memberId, cur);
  }
  return map;
}

/**
 * 정산 기록의 후원 목록을 바꾼 뒤 computeSettlement 로 멤버·합계를 재계산.
 * 은행/예금주·비율·부가세 옵션은 유지한다.
 */
export function recomputeSettlementFromDonors(
  record: SettlementRecord,
  donors: Donor[]
): SettlementRecord {
  const positions = record.memberPositionsAtSettlement || {};
  const sums = donorAmountSums(donors);
  const snapshot = record.roundContributionSnapshot || {};
  const membersInput: Member[] = (record.members || []).map((m) => {
    const s = sums.get(m.memberId) || { account: 0, toon: 0 };
    const prevContrib = typeof m.contribution === "number" ? m.contribution : (snapshot[m.memberId] ?? snapshot[m.name] ?? 0);
    return {
      id: m.memberId,
      name: m.name,
      realName: m.realName || "",
      operating: m.operating,
      account: s.account,
      toon: s.toon,
      contribution: prevContrib,
    };
  });

  const overrides: SettlementMemberRatioOverrides = {};
  for (const m of record.members || []) {
    const accDiff =
      typeof m.accountRatio === "number" &&
      Math.abs(m.accountRatio - record.accountRatio) > 1e-9;
    const toonDiff =
      typeof m.toonRatio === "number" && Math.abs(m.toonRatio - record.toonRatio) > 1e-9;
    const taxDiff = typeof m.taxInvoiceIssued === "boolean";
    if (accDiff || toonDiff || taxDiff || m.operating) {
      overrides[m.memberId] = {
        ...(accDiff ? { accountRatio: m.accountRatio } : {}),
        ...(toonDiff ? { toonRatio: m.toonRatio } : {}),
        ...(taxDiff ? { taxInvoiceIssued: m.taxInvoiceIssued } : {}),
      };
    }
  }

  const body = computeSettlement(
    membersInput,
    record.accountRatio,
    record.toonRatio,
    record.feeRate,
    Object.keys(overrides).length > 0 ? overrides : undefined,
    positions,
    { vatIncluded: record.vatIncluded, vatRate: record.vatRate }
  );

  const prevById = new Map((record.members || []).map((m) => [m.memberId, m]));
  const members = body.members.map((m) => {
    const prev = prevById.get(m.memberId);
    const prevContrib = typeof prev?.contribution === "number" ? prev.contribution : (snapshot[m.memberId] ?? snapshot[m.name] ?? 0);
    if (!prev) return { ...m, ...(typeof prevContrib === "number" ? { contribution: prevContrib } : {}) };
    return {
      ...m,
      contribution: prevContrib,
      bankName: prev.bankName || m.bankName,
      bankAccount: prev.bankAccount || m.bankAccount,
      accountHolder: prev.accountHolder || m.accountHolder,
      ...(typeof prev.taxInvoiceIssued === "boolean"
        ? { taxInvoiceIssued: prev.taxInvoiceIssued }
        : {}),
    };
  });

  return {
    ...record,
    ...body,
    members,
    memberPositionsAtSettlement: positions,
    updatedAt: Math.max(Date.now(), Number(record.updatedAt || 0) + 1),
    donorsAdjusted: true,
    ...(typeof record.saveRoundContribution === "boolean"
      ? { saveRoundContribution: record.saveRoundContribution }
      : {}),
    ...(record.roundContributionSnapshot
      ? { roundContributionSnapshot: record.roundContributionSnapshot }
      : {}),
    donors: (donors || []).map((d) => {
      const message = String(d.message || "").trim();
      const ms = donorAtEpochMs(d);
      return {
        ...d,
        id: String(d.id || "").trim() || `d_adj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: String(d.name || "무명").replace(/\s+/g, "") || "무명",
        amount: Math.max(0, Math.round(Number(d.amount) || 0)),
        memberId: String(d.memberId || "").trim(),
        at: ms > 0 ? ms : record.createdAt,
        target: d.target === "toon" ? "toon" : "account",
        ...(message
          ? { message }
          : d.message === "" || Number(d.donorMessageEditAt || 0) > 0
            ? { message: "" }
            : { message: undefined }),
      };
    }),
  };
}

/** records 배열에서 정산 옵션(국고·세금계산서 등) 패치 — 금액 재계산 포함 */
export type SettlementRecomputePatch = Partial<
  Pick<
    SettlementRecord,
    | "accountRatio"
    | "toonRatio"
    | "feeRate"
    | "vatIncluded"
    | "vatRate"
    | "taxInvoiceIssued"
    | "taxInvoiceVatRate"
    | "omitTreasuryFromSettlement"
    | "includeTreasuryInFullStatement"
  >
> & {
  memberRatioOverrides?: SettlementMemberRatioOverrides;
};

function memberRatioOverridesFromRecord(record: SettlementRecord): SettlementMemberRatioOverrides {
  const overrides: SettlementMemberRatioOverrides = {};
  for (const m of record.members || []) {
    const accDiff =
      typeof m.accountRatio === "number" &&
      Math.abs(m.accountRatio - record.accountRatio) > 1e-9;
    const toonDiff =
      typeof m.toonRatio === "number" && Math.abs(m.toonRatio - record.toonRatio) > 1e-9;
    const taxDiff = typeof m.taxInvoiceIssued === "boolean";
    if (accDiff || toonDiff || taxDiff || m.operating) {
      overrides[m.memberId] = {
        ...(accDiff ? { accountRatio: m.accountRatio } : {}),
        ...(toonDiff ? { toonRatio: m.toonRatio } : {}),
        ...(taxDiff ? { taxInvoiceIssued: m.taxInvoiceIssued } : {}),
      };
    }
  }
  return overrides;
}

function applyMemberRatioOverridesToRecord(
  record: SettlementRecord,
  overrides: SettlementMemberRatioOverrides | undefined,
  accountRatio: number,
  toonRatio: number
): SettlementRecord {
  if (!overrides || Object.keys(overrides).length === 0) return record;
  return {
    ...record,
    members: (record.members || []).map((m) => {
      const o = overrides[m.memberId];
      if (!o) return m;
      return {
        ...m,
        ...(typeof o.accountRatio === "number" ? { accountRatio: o.accountRatio } : {}),
        ...(typeof o.toonRatio === "number" ? { toonRatio: o.toonRatio } : {}),
        ...(typeof o.taxInvoiceIssued === "boolean"
          ? { taxInvoiceIssued: o.taxInvoiceIssued }
          : {}),
      };
    }),
    accountRatio,
    toonRatio,
  };
}

function clearMemberTaxInvoiceFlags(members: SettlementMemberResult[]): SettlementMemberResult[] {
  return (members || []).map((m) => {
    if (typeof m.taxInvoiceIssued !== "boolean") return m;
    const { taxInvoiceIssued: _omit, ...rest } = m;
    return rest;
  });
}

/** 후원 스냅샷 또는 멤버 원금 기준으로 비율·옵션 변경 후 재계산 */
export function recomputeSettlementRecord(
  record: SettlementRecord,
  patch: SettlementRecomputePatch = {}
): SettlementRecord {
  const accountRatio = patch.accountRatio ?? record.accountRatio;
  const toonRatio = patch.toonRatio ?? record.toonRatio;
  const feeRate = patch.feeRate ?? record.feeRate;
  const merged: SettlementRecord = {
    ...record,
    ...patch,
    accountRatio,
    toonRatio,
    feeRate,
  };
  let overrides =
    patch.memberRatioOverrides !== undefined
      ? patch.memberRatioOverrides
      : memberRatioOverridesFromRecord(merged);
  let withRatios = applyMemberRatioOverridesToRecord(
    merged,
    overrides,
    accountRatio,
    toonRatio
  );
  if (patch.memberRatioOverrides !== undefined && Object.keys(patch.memberRatioOverrides).length === 0) {
    withRatios = {
      ...withRatios,
      members: clearMemberTaxInvoiceFlags(
        (withRatios.members || []).map((m) => ({
          ...m,
          accountRatio,
          toonRatio,
        }))
      ),
    };
    overrides = {};
  } else if (
    patch.memberRatioOverrides === undefined &&
    (patch.accountRatio != null || patch.toonRatio != null)
  ) {
    withRatios = {
      ...withRatios,
      members: (withRatios.members || []).map((m) => ({
        ...m,
        accountRatio,
        toonRatio,
      })),
    };
    overrides = {};
  }

  const donors = withRatios.donors || [];
  if (donors.length > 0) {
    return recomputeSettlementFromDonors(withRatios, donors);
  }

  const snapshot = withRatios.roundContributionSnapshot || {};
  const positions = withRatios.memberPositionsAtSettlement || {};
  const membersInput: Member[] = (withRatios.members || []).map((m) => {
    const prevContrib = typeof m.contribution === "number" ? m.contribution : (snapshot[m.memberId] ?? snapshot[m.name] ?? 0);
    return {
      id: m.memberId,
      name: m.name,
      realName: m.realName || "",
      operating: m.operating,
      account: m.account,
      toon: m.toon,
      contribution: prevContrib,
    };
  });
  const body = computeSettlement(
    membersInput,
    accountRatio,
    toonRatio,
    feeRate,
    Object.keys(overrides).length > 0 ? overrides : undefined,
    positions,
    { vatIncluded: withRatios.vatIncluded, vatRate: withRatios.vatRate }
  );
  const prevById = new Map((withRatios.members || []).map((m) => [m.memberId, m]));
  const members = body.members.map((m) => {
    const prev = prevById.get(m.memberId);
    const prevContrib = typeof prev?.contribution === "number" ? prev.contribution : (snapshot[m.memberId] ?? snapshot[m.name] ?? 0);
    if (!prev) return { ...m, ...(typeof prevContrib === "number" ? { contribution: prevContrib } : {}) };
    return {
      ...m,
      contribution: prevContrib,
      bankName: prev.bankName || m.bankName,
      bankAccount: prev.bankAccount || m.bankAccount,
      accountHolder: prev.accountHolder || m.accountHolder,
      ...(typeof prev.taxInvoiceIssued === "boolean"
        ? { taxInvoiceIssued: prev.taxInvoiceIssued }
        : {}),
    };
  });
  return {
    ...withRatios,
    ...body,
    members,
    memberPositionsAtSettlement: positions,
    ...(typeof withRatios.saveRoundContribution === "boolean"
      ? { saveRoundContribution: withRatios.saveRoundContribution }
      : {}),
    ...(withRatios.roundContributionSnapshot
      ? { roundContributionSnapshot: withRatios.roundContributionSnapshot }
      : {}),
  };
}

export function updateSettlementRecordAndRecompute(
  records: SettlementRecord[],
  recordId: string,
  patch: SettlementRecomputePatch
): SettlementRecord[] {
  return (records || []).map((r) =>
    r.id === recordId ? recomputeSettlementRecord(r, patch) : r
  );
}

/** @deprecated updateSettlementRecordAndRecompute 사용 */
export function updateSettlementRecordOptions(
  records: SettlementRecord[],
  recordId: string,
  patch: Pick<
    SettlementRecord,
    "omitTreasuryFromSettlement" | "includeTreasuryInFullStatement" | "taxInvoiceIssued" | "taxInvoiceVatRate"
  >
): SettlementRecord[] {
  return updateSettlementRecordAndRecompute(records, recordId, patch);
}

/** records 배열에서 해당 정산의 donors 를 교체·재계산 */
export function updateSettlementRecordDonors(
  records: SettlementRecord[],
  recordId: string,
  donors: Donor[]
): SettlementRecord[] {
  return (records || []).map((r) => {
    if (r.id !== recordId) return r;
    return recomputeSettlementFromDonors(r, donors);
  });
}

export async function deleteSettlementRecordAndSync(recordId: string, reason = "manual", userId?: string | null): Promise<{ ok: boolean; deleted?: SettlementRecord }> {
  const deleteLogs = await loadSettlementDeleteLogsPreferApi(userId);
  const localRaw = loadSettlementRecords(userId);
  const apiRaw = await loadSettlementRecordsFromApi(userId, { full: true }).catch(() => null);
  const base = applySettlementDeleteTombstones(
    apiRaw && apiRaw.length > 0 ? mergeSettlementRecords(localRaw, apiRaw) : localRaw,
    deleteLogs
  );
  const target = base.find((r) => r.id === recordId);
  if (!target) return { ok: false };
  const next = base.filter((r) => r.id !== recordId);
  saveSettlementRecords(next, userId);
  const log = appendSettlementDeleteLog(target, reason, userId);
  const nextLogs = mergeSettlementDeleteLogs(deleteLogs, [log]);
  saveSettlementDeleteLogs(nextLogs, userId);
  await saveSettlementDeleteLogsToApi(nextLogs, userId);
  const ok = await saveSettlementRecordsToApi(next, userId, { replace: true });
  return { ok, deleted: target };
}

export async function restoreDeletedSettlementAndSync(
  recordId: string,
  userId?: string | null
): Promise<{
  ok: boolean;
  restored?: SettlementRecord;
  records?: SettlementRecord[];
  deleteLogs?: SettlementDeleteLog[];
  source?: string;
  error?: string;
}> {
  if (!userId || !recordId) return { ok: false, error: "invalid_params" };
  try {
    const { loadDailyLog } = await import("@/lib/state");
    const localDailyLog = loadDailyLog(userId);
    const localRecordsFallback = loadSettlementRecords(userId);
    const q = new URLSearchParams();
    q.set("user", userId);
    const res = await fetch(`/api/settlements/restore-deleted?${q.toString()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        recordId,
        localDailyLog,
        localRecordsFallback,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: String(data?.message || data?.error || `http_${res.status}`),
      };
    }
    const nextRecords = Array.isArray(data.records)
      ? normalizeSettlementRecords(data.records as SettlementRecord[])
      : undefined;
    const nextLogs = Array.isArray(data.deleteLogs)
      ? normalizeDeleteLogs(data.deleteLogs as SettlementDeleteLog[])
      : undefined;
    if (nextRecords) saveSettlementRecords(nextRecords, userId);
    if (nextLogs) saveSettlementDeleteLogs(nextLogs, userId);
    return {
      ok: true,
      restored: data.restored as SettlementRecord | undefined,
      records: nextRecords,
      deleteLogs: nextLogs,
      source: data.source ? String(data.source) : undefined,
    };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export function toSettlementFormulaLine(record: SettlementRecord, m: SettlementMemberResult): string {
  const stmt = computeMemberPaymentStatement(record, m);
  const taxInvoiceIssued = resolveMemberTaxInvoiceIssued(record, m);
  const accSrc = formatManThousand(stmt.accountGross);
  const toonSrc = formatManThousand(stmt.toonGross);
  if (settlementRowIsOperating(m, record.memberPositionsAtSettlement)) {
    return `${m.name} 운영비 예외: 계좌${accSrc} + 투네${toonSrc} = ${stmt.pretaxTotal.toLocaleString()} (세금 미적용)`;
  }
  const accRatio = Number(stmt.accountRatio.toFixed(3));
  const toonRatio = Number(stmt.toonRatio.toFixed(3));
  const head = `${m.name} 계좌${accSrc}-공제→${stmt.accountNet.toLocaleString()}x${accRatio}=${stmt.accountStreamerShare.toLocaleString()} 투네${toonSrc}-공제→${stmt.toonNet.toLocaleString()}x${toonRatio}=${stmt.toonStreamerShare.toLocaleString()} A+B=${stmt.pretaxTotal.toLocaleString()}`;
  return taxInvoiceIssued
    ? `${head}+세금(부가세)${stmt.outputVat.toLocaleString()}=${stmt.finalPayout.toLocaleString()}`
    : `${head}-세금${stmt.withholding.toLocaleString()}=${stmt.payout.toLocaleString()}`;
}

/** 지급정산서 공식으로 반영·세금·최종액을 맞춘 멤버 행 */
export function applyPaymentStatementAmounts(
  record: SettlementRecord,
  m: SettlementMemberResult
): SettlementMemberResult {
  const stmt = computeMemberPaymentStatement(record, m);
  const taxInvoiceIssued = resolveMemberTaxInvoiceIssued(record, m);
  return {
    ...m,
    accountApplied: stmt.accountStreamerShare,
    toonApplied: stmt.toonStreamerShare,
    gross: stmt.pretaxTotal,
    fee: stmt.tax,
    net: taxInvoiceIssued ? stmt.finalPayout : stmt.payout,
  };
}

/** 정산 export/표시용 멤버 순서: 정산금액(net) 내림차순, 운영비는 맨 아래 — 금액은 지급정산서와 동일 */
export function getMembersForExport(record: SettlementRecord): SettlementMemberResult[] {
  const members = (record.members || []).map((m) => applyPaymentStatementAmounts(record, m));
  const pos = record.memberPositionsAtSettlement;
  const scoped = record.omitTreasuryFromSettlement
    ? members.filter((m) => !isTreasurySettlementMember(m, pos))
    : members;
  const operating = scoped.filter((m) => settlementRowIsOperating(m, pos));
  const nonOperating = scoped.filter((m) => !settlementRowIsOperating(m, pos));
  const sortByNet = (a: SettlementMemberResult, b: SettlementMemberResult) => (b.net || 0) - (a.net || 0);
  return [...nonOperating.sort(sortByNet), ...operating.sort(sortByNet)];
}

/** omitTreasury 시 정산에서 제외된 국고 멤버(참고용) */
export function getTreasuryMembersForExport(record: SettlementRecord): SettlementMemberResult[] {
  if (!record.omitTreasuryFromSettlement) return [];
  const pos = record.memberPositionsAtSettlement;
  return (record.members || [])
    .map((m) => applyPaymentStatementAmounts(record, m))
    .filter((m) => isTreasurySettlementMember(m, pos))
    .sort((a, b) => (b.net || 0) - (a.net || 0));
}

/** 세금 합계 = 원천세 인원 세금만 (세금계산서 부가세 제외) */
function sumWithholdingFee(record: SettlementRecord, members: SettlementMemberResult[]): number {
  return members.reduce(
    (s, m) => s + (resolveMemberTaxInvoiceIssued(record, m) ? 0 : Number(m.fee || 0)),
    0
  );
}

/** 화면·합계용: 멤버 금액을 지급정산서 기준으로 맞춘 레코드 뷰 */
export function toPaymentAlignedSettlement(record: SettlementRecord): SettlementRecord {
  const members = getMembersForExport(record);
  return {
    ...record,
    members,
    totalGross: members.reduce((s, m) => s + m.gross, 0),
    totalFee: sumWithholdingFee(record, members),
    totalNet: members.reduce((s, m) => s + m.net, 0),
  };
}

/**
 * Fix ⑭ + Fix ⑮: 정산 0원 Bug 자동 복구 — 과거 저장된 레코드에서 donors는 존재하는데
 * 멤버 계좌/투네 합계가 전부 0인 경우, donors 기준으로 재계산하여 정상 값으로 복구.
 * EC2 st_1788793262749_40b8b8o 와 같은 과거 피해 건 자동 복구용.
 * + Fix ⑮ dual guard: applyPaymentStatementAmounts 멤버별 개별 호출 적용 */
export function autoRepairSettlementZeroBug(record: SettlementRecord): SettlementRecord {
  const donors = record.donors || [];
  if (donors.length === 0) return record;
  const memTotalRaw = (record.members || []).reduce(
    (s, m) => s + Math.max(0, Number(m.account) || 0) + Math.max(0, Number(m.toon) || 0),
    0
  );
  if (memTotalRaw > 0) return record;
  const sums = donorAmountSums(donors);
  let donorTotal = 0;
  for (const v of sums.values()) donorTotal += Math.max(0, v.account) + Math.max(0, v.toon);
  if (donorTotal <= 0) return record;
  const donorRec = recomputeSettlementFromDonors(record, donors);
  /** applyPaymentStatementAmounts 개별 멤버마다 호출 → 세금/fee/net 정확 산출 */
  const paidMembers = donorRec.members.map<SettlementMemberResult>((m) =>
    applyPaymentStatementAmounts(donorRec, m)
  );
  const totalGross = paidMembers.reduce((s, m) => s + Number(m.gross || 0), 0);
  const totalFee = sumWithholdingFee(donorRec, paidMembers);
  const totalNet = paidMembers.reduce((s, m) => s + Number(m.net || 0), 0);
  return {
    ...donorRec,
    members: paidMembers,
    totalGross,
    totalFee,
    totalNet,
  };
}

/** CSV 금액 칸 — 천 단위 쉼표 */
function wonComma(v: number | undefined): string {
  return Math.round(Number(v) || 0).toLocaleString("ko-KR");
}

export function recordToCsv(record: SettlementRecord): string {
  const summaryHeader = ["요약", "닉네임", "실명", "최종정산"].join(",");
  const summaryRows = getMembersForExport(record).map((m) => {
    const cells = ["최종 정산", m.name, m.realName || "", wonComma(m.net)];
    return cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",");
  });
  const header = [
    "생성시각",
    "정산제목",
    "닉네임",
    "실명",
    "은행",
    "계좌번호",
    "예금주",
    "계좌원금",
    "투네원금",
    "계좌반영",
    "투네반영",
    "중간합",
    "세금",
    "최종정산",
    "계산식",
  ].join(",");
  const rows = getMembersForExport(record).map((m) => {
    const cells = [
      new Date(record.createdAt).toISOString(),
      record.title,
      m.name,
      m.realName || "",
      m.bankName || "",
      m.bankAccount || "",
      m.accountHolder || "",
      wonComma(m.account),
      wonComma(m.toon),
      wonComma(m.accountApplied),
      wonComma(m.toonApplied),
      wonComma(m.gross),
      wonComma(m.fee),
      wonComma(m.net),
      toSettlementFormulaLine(record, m),
    ];
    return cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",");
  });
  return `\uFEFF${[summaryHeader, ...summaryRows, "", header, ...rows].join("\r\n")}`;
}

export function recordToTxt(record: SettlementRecord): string {
  const base = recordToReadableTxt(record);
  const createdAt = `생성시각: ${new Date(record.createdAt).toLocaleString()}`;
  const inserted = base.replace(/(\[정산\] .+)\n\n/, `$1\n${createdAt}\n\n`);
  return inserted;
}

export type ReadableSettlementSource = {
  label: string;
  rawAmount: number;
  shareRate: number;
  /** 부가세 포함 원금 → 공급가 환산 후 배분 기준액 */
  baseAmount?: number;
};

export type ReadableSettlementMember = {
  name: string;
  realName?: string;
  rawAmount?: number;
  shareRate?: number;
  taxRate?: number;
  /** 세금계산서 발행 인원 — 원천세 대신 부가세 가산 */
  invoiceVatRate?: number;
  sources?: ReadableSettlementSource[];
};

export type ReadableSettlementInput = {
  title: string;
  defaultTaxRate?: number;
  vatIncluded?: boolean;
  vatRate?: number;
  members: ReadableSettlementMember[];
};

function fmtWon(n: number): string {
  return `${Math.max(0, Math.round(n)).toLocaleString("ko-KR")}원`;
}

function fmtPct(r: number): string {
  const v = Math.round(Math.max(0, r) * 1000) / 10;
  return `${v}%`;
}

/**
 * SettlementRecord를 ReadableSettlementInput으로 변환.
 * rawAmount(원금), shareRate(배분율), taxRate(세율)을 명시적으로 구분.
 */
export function recordToReadableInput(record: SettlementRecord): ReadableSettlementInput {
  const taxRate = record.feeRate ?? 0.033;
  const pos = record.memberPositionsAtSettlement;
  const vatIncluded = Boolean(record.vatIncluded);
  const vatRate = record.vatRate ?? 0.1;
  const members: ReadableSettlementMember[] = getMembersForExport(record).map((m) => {
    if (settlementRowIsOperating(m, pos)) {
      return {
        name: `${m.name}${m.realName ? ` (${m.realName})` : ""}`,
        sources: [
          { label: "계좌", rawAmount: m.account, shareRate: 1 },
          { label: "투네", rawAmount: m.toon, shareRate: 1 },
        ],
        taxRate: 0,
      };
    }
    const accountRaw = typeof m.accountSource === "number" ? m.accountSource : m.account;
    const toonRaw = typeof m.toonSource === "number" ? m.toonSource : m.toon;
    return {
      name: `${m.name}${m.realName ? ` (${m.realName})` : ""}`,
      sources: [
        {
          label: vatIncluded && accountRaw !== m.account ? "계좌(부가세포함→공급가)" : "계좌",
          rawAmount: vatIncluded && accountRaw !== m.account ? accountRaw : m.account,
          shareRate: m.accountRatio,
          ...(vatIncluded && accountRaw !== m.account ? { baseAmount: m.account } : {}),
        },
        {
          label: vatIncluded && toonRaw !== m.toon ? "투네(부가세포함→공급가)" : "투네",
          rawAmount: vatIncluded && toonRaw !== m.toon ? toonRaw : m.toon,
          shareRate: m.toonRatio,
          ...(vatIncluded && toonRaw !== m.toon ? { baseAmount: m.toon } : {}),
        },
      ],
      taxRate,
      ...(resolveMemberTaxInvoiceIssued(record, m)
        ? { invoiceVatRate: record.taxInvoiceVatRate ?? 0.1 }
        : {}),
    };
  });
  return { title: record.title, defaultTaxRate: taxRate, vatIncluded, vatRate, members };
}

/**
 * 구조화된 정산 텍스트 생성. 카카오톡 복사 시 줄바꿈 유지.
 * [1. 전체 요약] → [2. 개인별 상세 계산식] → [3. 총합 및 세금]
 */
export function generateReadableSettlement(data: ReadableSettlementInput): string {
  const title = data.title || "정산";
  const members = Array.isArray(data.members) ? data.members : [];
  const defaultTaxRate = typeof data.defaultTaxRate === "number" ? data.defaultTaxRate : 0.033;

  const blocks: string[] = [];
  const summary: { name: string; net: number }[] = [];
  let sumApplied = 0;
  let sumTax = 0;
  let sumInvoiceVat = 0;
  let sumNet = 0;

  for (const m of members) {
    const taxRate = typeof m.taxRate === "number" ? m.taxRate : defaultTaxRate;
    const sources: ReadableSettlementSource[] =
      Array.isArray(m.sources) && m.sources.length > 0
        ? m.sources
        : typeof m.rawAmount === "number" && typeof m.shareRate === "number"
          ? [{ label: "원금", rawAmount: m.rawAmount, shareRate: m.shareRate }]
          : [];

    const lines: string[] = [];
    let applied = 0;

    for (const s of sources) {
      const raw = Math.max(0, s.rawAmount || 0);
      const rate = Math.max(0, Math.min(1, s.shareRate || 0));
      const base = typeof s.baseAmount === "number" ? Math.max(0, s.baseAmount) : raw;
      const ap = Math.round(base * rate);
      applied += ap;
      if (typeof s.baseAmount === "number" && s.baseAmount !== raw) {
        lines.push(
          `${s.label}: ${fmtWon(raw)} → 공급가 ${fmtWon(base)} × ${fmtPct(rate)}(수익배분) ➔ ${fmtWon(ap)}`
        );
      } else {
        lines.push(`${s.label}: ${fmtWon(raw)} × ${fmtPct(rate)}(수익배분) ➔ ${fmtWon(ap)}`);
      }
    }

    let net: number;
    if (typeof m.invoiceVatRate === "number") {
      const vat = Math.round(applied * Math.max(0, m.invoiceVatRate));
      net = applied + vat;
      lines.push(`${fmtWon(applied)} + 세금(부가세) ${fmtWon(vat)}(${fmtPct(m.invoiceVatRate)}) = 최종 ${fmtWon(net)}`);
      sumInvoiceVat += vat;
    } else {
      const tax = Math.round(applied * Math.max(0, taxRate || 0));
      net = Math.max(0, applied - tax);
      lines.push(`${fmtWon(applied)} - 세금 ${fmtWon(tax)}(${fmtPct(Math.max(0, taxRate || 0))}) = 최종 ${fmtWon(net)}`);
      sumTax += tax;
    }

    blocks.push(`┌ ${m.name}\n${lines.map((l) => `│ ${l}`).join("\n")}\n└`);
    summary.push({ name: m.name, net });
    sumApplied += applied;
    sumNet += net;
  }

  const out = [
    `[정산] ${title}`,
    ...(data.vatIncluded
      ? [`※ 원금은 부가세 포함 금액 → 공급가(÷${1 + (data.vatRate ?? 0.1)}) 기준으로 수익배분`, ""]
      : []),
    "━━━ 1. 전체 요약 ━━━",
    ...summary.map((s) => `  • ${s.name}: ${fmtWon(s.net)}`),
    "",
    "━━━ 2. 개인별 상세 계산식 ━━━",
    ...blocks,
    "",
    "━━━ 3. 총합 및 세금 ━━━",
    `  수익배분 합계: ${fmtWon(sumApplied)}`,
    `  원천세 합계: -${fmtWon(sumTax)}`,
    ...(sumInvoiceVat > 0 ? [`  부가세(세금계산서) 합계: +${fmtWon(sumInvoiceVat)}`] : []),
    `  최종 정산 합계: ${fmtWon(sumNet)}`,
  ].join("\n");

  return `\uFEFF${out}`;
}

/** SettlementRecord → 구조화된 읽기 쉬운 텍스트 (카카오톡 복사용) */
export function recordToReadableTxt(record: SettlementRecord): string {
  return generateReadableSettlement(recordToReadableInput(record));
}
