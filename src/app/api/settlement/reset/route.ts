export const runtime = "nodejs";
export const revalidate = 0;

import { resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import { writeDonationQueue } from "@/app/api/donations/_shared/queue-store";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { invalidateAppStateKvCache, loadAppStateForUserId, seedAppStateKvCache } from "@/lib/app-state-server-load";
import { donorShardWipeForReset } from "@/lib/donor-store-shard";
import { resolveScopedOverlayUserId } from "@/lib/overlay-params";
import { clearDonationRosterBackup } from "@/lib/donation-roster-backup";
import { publishSseEvent } from "@/lib/sse-clients-hub";
import {
  applySettlementResetToState,
  type SettlementResetMode,
} from "@/lib/settlement-reset-apply";
import { isSettlementResetExplicitlyConfirmed } from "@/lib/settlement-reset-confirm";
import { createModuleLogger } from "@/lib/logger";
import {
  settlementResetSavedStateStillDirty,
  verifySettlementResetPersisted,
} from "@/lib/settlement-reset-persist-verify";
// ==================== FixB_settlement_reset_clear_bmode_logs (2026-09-08 hotfix-6-10-4) ====================
// 정산 리셋 직후 B모드(DIN 허브) 로그·마지막 ingest 시각이 남아있어
// 리셋 이전 과거 후원(쓰레기값 31.7 / 17건)이 다시 살아나는 Bug 원천 봉쇄.
// 세션(email/token) 자체는 유지하고 lastIngest 3필드만 reset 시각으로 갱신 + donationLogs 완전 삭제.
import {
  readToonaHubSession,
  writeToonaHubSession,
  clearToonaHubDonationLogs,
  resetToonaHubPullCursorAfterSettlement,
} from "@/lib/toona-hub-session";
// ==================== End FixB imports ====================

const logger = createModuleLogger("api.settlement.reset");

type ResetBody = {
  mode?: SettlementResetMode;
  memberSlotCount?: number;
  userConfirmed?: boolean;
  confirmPhrase?: string;
};

/**
 * 정산 리셋 전용 — /api/state 병합 큐·coalesce 우회.
 * keep: 멤버 유지 + 금액·후원 비움
 * init: 멤버 슬롯 초기화 + 금액·후원 비움
 */
export async function POST(req: Request) {
  const writeUid = resolveWriteUserId(req);
  if (!writeUid.ok) return writeUserIdErrorResponse(writeUid);
  const hubSessionUserId = writeUid.userId; // DIN 허브 세션·로그용 (원본 auth.userId)

  // ✅ v17.5 state-scoped settlement reset: 실제 donor/state 저장 bucket 은 finalent 스코프 사용
  const stateUserId = resolveScopedOverlayUserId(hubSessionUserId, "finalent");

  const body = (await req.json().catch(() => null)) as ResetBody | null;
  if (!isSettlementResetExplicitlyConfirmed(body)) {
    logger.warn("settlement reset rejected — missing explicit user confirmation", {
      hubSessionUserId,
      stateUserId,
    });
    return new Response(
      JSON.stringify({ ok: false, error: "confirm_required" }),
      {
        status: 403,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  }
  const mode: SettlementResetMode = body?.mode === "init" ? "init" : "keep";
  const memberSlotCount = body?.memberSlotCount;

  const current = await loadAppStateForUserId(stateUserId);
  if (!current) {
    return new Response(JSON.stringify({ ok: false, error: "state_unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const resetAt = Date.now();
  const next = applySettlementResetToState(current, {
    mode,
    memberSlotCount,
    resetAt,
  });

  // ✅ 백업 / 샤드 / 대기열 / 브로드캐스트 클리어를 stateUserId 및 hubSessionUserId 양쪽 기준으로 실행
  const resetTargetUserIds = Array.from(
    new Set([stateUserId, hubSessionUserId].map((v) => String(v || "").trim()).filter(Boolean))
  );
  await Promise.all(
    resetTargetUserIds.map(async (uid) => {
      await clearDonationRosterBackup(uid, resetAt).catch(() => {});
      await donorShardWipeForReset(uid).catch(() => {});
      await writeDonationQueue(uid, []).catch(() => {});
    })
  );

  // ==================== FixB_settlement_reset_clear_bmode_logs (L77-1) ====================
  // 정산 리셋 직후 B모드 로그·lastIngest·pull 커서만 갱신 — 세션(email/token/streamKey)은 유지.
  // 과거: 부활 때문에 클라이언트에서 hub DELETE(연결 해제)까지 했으나, 사용자는 끊지 않는 한 연결 유지가 원칙.
  // 부활 봉쇄는 아래 세 가지로 충분하다.
  //    - clearToonaHubDonationLogs: 허브 후원 로그 삭제
  //    - resetToonaHubPullCursorAfterSettlement: after 커서 폐기 + floor=resetAt
  //    - lastIngestAt=resetAt+1s: 리셋 이전 후원 재수집 금지
  try {
    for (const uid of resetTargetUserIds) {
      await clearToonaHubDonationLogs(uid);
      await resetToonaHubPullCursorAfterSettlement(uid, resetAt);
      const session = await readToonaHubSession(uid);
      if (session) {
        const FORWARD_RESET_MS = 1000; // 리셋 시각보다 1초 미래로 박아서 리셋 직후 들어온 후원(at=resetAt 정확히 같음)도 "리셋 이후" 로 안정적으로 필터
        const nextSession = {
          ...session,
          lastIngestAt: new Date(resetAt + FORWARD_RESET_MS).toISOString(),
          lastIngestOk: true,
          lastIngestError: null,
        } as const;
        /** clearToonaHubSession 금지 — 연결 유지 */
        await writeToonaHubSession(nextSession);
        logger.info("settlement reset → toona hub session lastIngestAt advanced + pull cursor cleared", {
          uid,
          hubSessionUserId,
          stateUserId,
          resetAt,
          newLastIngestAt: nextSession.lastIngestAt,
        });
      }
    }
  } catch (err) {
    logger.warn("settlement reset → toona hub logs/lastIngest/cursor clear failed (non-fatal, B모드 아닐시 스킵)", {
      hubSessionUserId,
      stateUserId,
      err: err instanceof Error ? err.message : String(err),
    });
  }
  // ==================== End FixB runtime ====================

  /** dual-write 미러 강제 비움: save 호출 전 선행 DELETE 하여 save 내 bypass flush 가 가장 늦게 적히도록 순서 고정
   *  ✅ v17.5 stateUserId(finalent) 로 지워야 오버레이에 보이는 broadcast 후원순위 팝업이 진짜 비워짐
   */
  try {
    const { clearBroadcastDonationsForUser } = await import(
      "@/lib/donation/broadcast-donations-mysql"
    );
    await clearBroadcastDonationsForUser(stateUserId);
  } catch (err) {
    logger.warn("broadcast_donations clear before reset persist failed", {
      hubSessionUserId,
      stateUserId,
      err: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const { cancelAllWaitingZubzub } = await import("@/lib/zubzub/zubzub-repo");
    await cancelAllWaitingZubzub(stateUserId);
    if (hubSessionUserId && hubSessionUserId !== stateUserId) {
      await cancelAllWaitingZubzub(hubSessionUserId);
    }
  } catch (err) {
    logger.warn("zubzub waiting queue clear on settlement reset failed", {
      hubSessionUserId,
      stateUserId,
      err: err instanceof Error ? err.message : String(err),
    });
  }

  const beforeResetAt = Math.max(0, Math.floor(Number(current.settlementResetAt) || 0));

  // ✅ save 도 stateUserId(finalent) 기준 — admin/overlay overlayUserId=finalent 와 100% 일치
  const saved = await saveAppStateForRoulette(stateUserId, next, {
    donorsMode: "replace",
    allowEmptyRosterWipe: true,
  });
  if (!saved.ok) {
    logger.error("settlement reset persist failed", { hubSessionUserId, stateUserId, mode });
    const rawSaved = saved as unknown as { error?: string };
    return new Response(JSON.stringify({
      ok: false,
      error: "persist_failed",
      detail: rawSaved.error ?? "saveAppStateForRoulette refused empty roster wipe or mysql/redis write failed — kv backend unavailable",
    }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  let finalState = saved.state;
  if (settlementResetSavedStateStillDirty(finalState)) {
    logger.warn("settlement reset first save did not clear roster — forcing fallback KV·memory overwrite", {
      hubSessionUserId,
      stateUserId,
      mode,
    });
    const forced = await saveAppStateForRoulette(stateUserId, next, {
      donorsMode: "replace",
      allowEmptyRosterWipe: true,
    });
    if (!forced.ok || settlementResetSavedStateStillDirty(forced.state)) {
      logger.error("settlement reset fallback overwrite still has donors/total — refusing fake ok", {
        hubSessionUserId,
        stateUserId,
        mode,
        forcedOk: forced.ok,
      });
      return new Response(
        JSON.stringify({
          ok: false,
          error: "persist_not_cleared",
          detail: "KV still has donors or member totals after settlement reset overwrite",
        }),
        {
          status: 503,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        }
      );
    }
    finalState = forced.state;
  }

  /** Redis + MySQL 동시 설정 환경에서도 MySQL app_kv 에 구 리셋 전 스냅샷이 남지 않도록 동기화 */
  try {
    const { isMysqlKvConfigured, mysqlKvSetJson } = await import("@/app/api/_shared/mysql-kv");
    if (isMysqlKvConfigured()) {
      await mysqlKvSetJson(`excel-broadcast-state-v1:${stateUserId}`, finalState);
    }
  } catch {
    /* non-fatal */
  }

  /** 저장 직후 KV 재조회 — stamp↑·donors=[]·금액 0 이 실제로 남았는지 확인 */
  invalidateAppStateKvCache(stateUserId);
  const reloaded = await loadAppStateForUserId(stateUserId, { bypassCache: true });
  const verified = verifySettlementResetPersisted({
    beforeResetAt,
    expectedResetAt: resetAt,
    reloaded,
  });
  if (!verified.ok || !reloaded) {
    logger.error("settlement reset reload verify failed — refusing fake ok", {
      hubSessionUserId,
      stateUserId,
      mode,
      reason: verified.reason,
      donorsCount: verified.donorsCount,
      total: verified.total,
      settlementResetAt: verified.settlementResetAt,
      expectedResetAt: resetAt,
      beforeResetAt,
    });
    return new Response(
      JSON.stringify({
        ok: false,
        error: "persist_verify_failed",
        detail: verified.reason || "reload_verify_failed",
        donorsCount: verified.donorsCount,
        total: verified.total,
        settlementResetAt: verified.settlementResetAt,
      }),
      {
        status: 503,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  }
  finalState = reloaded;
  seedAppStateKvCache(stateUserId, finalState);

  await publishSseEvent({
    type: "zubzub_canceled_all" as const,
    userId: stateUserId,
    canceledCount: 0,
    timestamp: Date.now(),
  });

  await publishSseEvent({
    type: "state_updated" as const,
    updatedAt: finalState.updatedAt,
    donorRankingsUpdatedAt: finalState.donorRankingsUpdatedAt,
  });

  logger.info("settlement reset applied", {
    hubSessionUserId,
    stateUserId,
    mode,
    settlementResetAt: finalState.settlementResetAt,
    members: (finalState.members || []).length,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      mode,
      updatedAt: finalState.updatedAt,
      settlementResetAt: finalState.settlementResetAt,
      donorRankingsUpdatedAt: finalState.donorRankingsUpdatedAt,
      state: finalState,
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
