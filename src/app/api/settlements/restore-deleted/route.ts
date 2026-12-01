export const runtime = "nodejs";
export const revalidate = 0;

import { resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import {
  ensureMysqlKvBackend,
  isPersistentKvConfigured,
  isRedisConfigured,
  upstashGetJson,
  upstashSetJsonWithSetPath,
} from "@/app/api/_shared/upstash";
import type { DailyLogEntry } from "@/lib/state";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { getServerMemoryAppState } from "@/lib/server-memory-app-state";
import { loadDailyLogForUserId } from "@/lib/daily-log-server-load";
import { dailyLogFromMonolith } from "@/lib/daily-log-shard";
import {
  collectAllDailyLogEntries,
  dailyLogEntryAtMs,
  reconstructSettlementFromDailyLogEntry,
} from "@/lib/settlement-recovery";
import {
  applySettlementDeleteTombstones,
  mergeSettlementRecords,
  normalizeSettlementRecords,
  settlementDeleteLogsKey,
  settlementRecordsKey,
} from "@/lib/settlement";
import { normalizeSettlementUiOptions } from "@/lib/admin-client-settings";
import {
  invalidateSettlementRecordsCache,
  loadSettlementRecordsForUserId,
} from "@/lib/settlement-server-load";
import {
  saveSettlementRecordsMonolith,
  saveSettlementRecordsSharded,
} from "@/lib/settlement-server-save";
import { isSettlementMonolithMigratedStub } from "@/lib/settlement-records-shard";
import type { SettlementDeleteLog, SettlementRecord } from "@/types";

const SETTLEMENT_KEY_LEGACY = "excel-broadcast-settlement-records-v1";
const DAILY_LOG_KEY_LEGACY = "excel-broadcast-daily-log-v1";

function normalizeDeleteLogs(logs: unknown): SettlementDeleteLog[] {
  if (!Array.isArray(logs)) return [];
  const byId = new Map<string, SettlementDeleteLog>();
  for (const raw of logs) {
    if (!raw || typeof raw !== "object") continue;
    const log = raw as SettlementDeleteLog;
    const recordId = String(log.recordId || "").trim();
    if (!recordId) continue;
    const prev = byId.get(recordId);
    if (!prev || (log.deletedAt || 0) >= (prev.deletedAt || 0)) byId.set(recordId, log);
  }
  return Array.from(byId.values()).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}

function pickBestDailyLogEntryForDeletedRecord(
  dailyLog: Record<string, DailyLogEntry[] | unknown[]>,
  targetLog: SettlementDeleteLog
): DailyLogEntry | null {
  const createdAt = Number(targetLog.createdAt || 0);
  const targetNet = Math.max(0, Number(targetLog.totalNet || 0));
  const candidates = collectAllDailyLogEntries(dailyLog).filter((entry) => {
    const members = Array.isArray(entry.members) ? entry.members : [];
    const donors = Array.isArray(entry.donors) ? entry.donors : [];
    const memSum = members.reduce(
      (s, m) => s + Math.max(0, Number(m?.account || 0)) + Math.max(0, Number(m?.toon || 0)),
      0
    );
    return donors.length > 0 || Number(entry.total || 0) > 0 || memSum > 0;
  });
  if (candidates.length === 0) return null;

  const MAX_DIFF_MS = 12 * 60 * 60 * 1000;
  const scored = candidates
    .map((entry) => {
      const atMs = dailyLogEntryAtMs(entry);
      const dt = createdAt > 0 && atMs > 0 ? Math.abs(atMs - createdAt) : Number.MAX_SAFE_INTEGER;
      const donorsLen = Array.isArray(entry.donors) ? entry.donors.length : 0;
      const members = Array.isArray(entry.members) ? entry.members : [];
      const memTotal = members.reduce(
        (s, m) => s + Math.max(0, Number(m?.account || 0)) + Math.max(0, Number(m?.toon || 0)),
        0
      );
      const grossEst = Math.max(memTotal, Number(entry.total || 0));
      const netRatioDiff =
        targetNet > 0 && grossEst > 0 ? Math.abs(grossEst * 0.65 - targetNet) / Math.max(1, targetNet) : 1;
      const beforeBonus = atMs > 0 && createdAt > 0 && atMs <= createdAt + 120_000 ? 0 : 10 * 60 * 1000;
      const donorBonus = donorsLen > 0 ? 0 : 30 * 60 * 1000;
      const score = dt + beforeBonus + donorBonus + netRatioDiff * 5 * 60 * 1000;
      return { entry, dt, score };
    })
    .filter((x) => createdAt <= 0 || x.dt <= MAX_DIFF_MS)
    .sort((a, b) => a.score - b.score);

  return scored[0]?.entry ?? null;
}

type RestoreDeletedBody = {
  recordId?: string;
  localDailyLog?: Record<string, DailyLogEntry[]>;
  localRecordsFallback?: SettlementRecord[];
};

export async function POST(req: Request) {
  try {
    if (!isRedisConfigured()) {
      await ensureMysqlKvBackend();
    }
    const writeUid = resolveWriteUserId(req);
    if (!writeUid.ok) return writeUserIdErrorResponse(writeUid);
    const userId = writeUid.userId;

    const body = (await req.json().catch(() => ({}))) as RestoreDeletedBody;
    const recordId = String(body.recordId || "").trim();
    if (!recordId) {
      return new Response(JSON.stringify({ ok: false, error: "missing_record_id" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const deleteLogsRaw = await upstashGetJson<SettlementDeleteLog[]>(settlementDeleteLogsKey(userId));
    const deleteLogs = normalizeDeleteLogs(deleteLogsRaw);
    const targetLog = deleteLogs.find((l) => l.recordId === recordId);
    if (!targetLog) {
      return new Response(JSON.stringify({ ok: false, error: "not_found_in_delete_logs" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    let restoredRecord: SettlementRecord | null = null;
    let source: "snapshot" | "server_records" | "daily_log" | "live_state" | null = null;

    // 1. 삭제 로그 자체에 원본 스냅샷이 보관된 경우 (100% 원본 복원)
    if (
      targetLog.recordSnapshot &&
      Array.isArray(targetLog.recordSnapshot.members) &&
      targetLog.recordSnapshot.members.length > 0
    ) {
      const normalized = normalizeSettlementRecords([targetLog.recordSnapshot])[0];
      if (normalized) {
        restoredRecord = normalized;
        source = "snapshot";
      }
    }

    // 2. 서버 모놀리스 / 레거시 / 클라이언트 전달 목록에서 동일 ID 탐색
    if (!restoredRecord) {
      const monoRaw = await upstashGetJson<unknown>(settlementRecordsKey(userId));
      const legacyRaw = await upstashGetJson<unknown>(SETTLEMENT_KEY_LEGACY);
      const rawPool: SettlementRecord[] = [
        ...(Array.isArray(monoRaw) && !isSettlementMonolithMigratedStub(monoRaw) ? (monoRaw as SettlementRecord[]) : []),
        ...(Array.isArray(legacyRaw) ? (legacyRaw as SettlementRecord[]) : []),
        ...(Array.isArray(body.localRecordsFallback) ? body.localRecordsFallback : []),
      ];
      const exact = rawPool.find((r) => String(r?.id || "").trim() === recordId && Array.isArray(r.members) && r.members.length > 0);
      if (exact) {
        restoredRecord = normalizeSettlementRecords([exact])[0] ?? null;
        if (restoredRecord) source = "server_records";
      }
    }

    const appState = (await loadAppStateForUserId(userId)) || getServerMemoryAppState(userId);
    const uiOpts = appState?.settlementUiOptions
      ? normalizeSettlementUiOptions(appState.settlementUiOptions)
      : null;
    const rawAccRatio = uiOpts ? Number(uiOpts.accountRatioInput) : 70;
    const rawToonRatio = uiOpts ? Number(uiOpts.toonRatioInput) : 60;
    const accountRatio = Number.isFinite(rawAccRatio) && rawAccRatio > 0 ? (rawAccRatio > 1 ? rawAccRatio / 100 : rawAccRatio) : 0.7;
    const toonRatio = Number.isFinite(rawToonRatio) && rawToonRatio > 0 ? (rawToonRatio > 1 ? rawToonRatio / 100 : rawToonRatio) : 0.6;
    const feeRate = uiOpts ? (Number(uiOpts.taxRateInput) || 3.3) / 100 : 0.033;
    const vatIncluded = Boolean(uiOpts?.vatIncluded);

    // 3. 일일 로그(서버 + 레거시 + 브라우저 전달본)에서 정산 생성 시점 스냅샷 복원
    if (!restoredRecord) {
      const dailyLogUser = await loadDailyLogForUserId(userId, { full: true });
      const dailyLogLegacyRaw = await upstashGetJson<unknown>(DAILY_LOG_KEY_LEGACY);
      const dailyLogLegacy = dailyLogFromMonolith(dailyLogLegacyRaw) || {};
      const combinedDailyLog: Record<string, DailyLogEntry[]> = {};
      for (const src of [dailyLogLegacy, body.localDailyLog || {}, dailyLogUser]) {
        for (const [dk, arr] of Object.entries(src || {})) {
          if (!Array.isArray(arr) || arr.length === 0) continue;
          combinedDailyLog[dk] = [...(combinedDailyLog[dk] || []), ...(arr as DailyLogEntry[])];
        }
      }

      const bestEntry = pickBestDailyLogEntryForDeletedRecord(combinedDailyLog, targetLog);
      if (bestEntry) {
        const reconstructed = reconstructSettlementFromDailyLogEntry(bestEntry, targetLog.title, {
          id: targetLog.recordId,
          createdAt: targetLog.createdAt,
          accountRatio,
          toonRatio,
          feeRate,
          vatIncluded,
          memberPositions: appState?.memberPositions ?? null,
        });
        if (reconstructed) {
          restoredRecord = reconstructed;
          source = "daily_log";
        }
      }
    }

    // 4. 현재 방송 라이브 상태(아직 정산 리셋 전이고 금액이 남아있는 경우)에서 복원 시도
    if (!restoredRecord && appState && Array.isArray(appState.members) && appState.members.length > 0) {
      const hasLiveAmounts =
        appState.members.some((m) => (Number(m.account) || 0) + (Number(m.toon) || 0) > 0) ||
        (Array.isArray(appState.donors) && appState.donors.length > 0);
      if (hasLiveAmounts) {
        const totalAcc = appState.members.reduce((s, m) => s + Math.max(0, Number(m.account) || 0), 0);
        const reconstructed = reconstructSettlementFromDailyLogEntry(
          {
            at: new Date(targetLog.createdAt || Date.now()).toISOString(),
            total: totalAcc,
            members: appState.members,
            donors: appState.donors || [],
          },
          targetLog.title,
          {
            id: targetLog.recordId,
            createdAt: targetLog.createdAt,
            accountRatio,
            toonRatio,
            feeRate,
            vatIncluded,
            memberPositions: appState.memberPositions ?? null,
          }
        );
        if (reconstructed) {
          restoredRecord = reconstructed;
          source = "live_state";
        }
      }
    }

    if (!restoredRecord || !source) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "no_recoverable_snapshot",
          message: "서버 일일 로그 및 백업에서 복원 가능한 멤버·후원 데이터를 찾지 못했습니다.",
        }),
        {
          status: 404,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        }
      );
    }

    // tombstone 해제 먼저 저장
    const nextDeleteLogs = deleteLogs.filter((l) => l.recordId !== recordId);
    await upstashSetJsonWithSetPath(settlementDeleteLogsKey(userId), nextDeleteLogs);

    if (isPersistentKvConfigured()) {
      const sharded = await saveSettlementRecordsSharded(userId, [restoredRecord], { replace: false });
      if (!sharded.ok) {
        const existingRaw = await upstashGetJson<SettlementRecord[]>(settlementRecordsKey(userId));
        const existing = Array.isArray(existingRaw) ? existingRaw : [];
        const mergedMono = mergeSettlementRecords(existing, [restoredRecord]);
        await saveSettlementRecordsMonolith(userId, mergedMono);
      }
      invalidateSettlementRecordsCache(userId);
    }

    const updatedRecords = isPersistentKvConfigured()
      ? await loadSettlementRecordsForUserId(userId, { full: true, bypassCache: true })
      : [restoredRecord];
    const filteredRecords = applySettlementDeleteTombstones(updatedRecords, nextDeleteLogs);

    return new Response(
      JSON.stringify({
        ok: true,
        source,
        restored: restoredRecord,
        records: filteredRecords,
        deleteLogs: nextDeleteLogs,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error("[settlements/restore-deleted] error:", err);
    return new Response(JSON.stringify({ ok: false, error: "internal_error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
