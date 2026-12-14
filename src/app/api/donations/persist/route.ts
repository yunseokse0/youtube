export const runtime = "nodejs";
export const revalidate = 0;

import { resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import type { DonorsPersistMode } from "@/app/api/roulette/edge-state-store";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { persistDonationStateToServer } from "@/lib/donation/persist-donation-like-toon";
import { normalizeDonationEventId, syncAndRepairMemberTotals } from "@/lib/donation/apply-donation-state";
import { assembleStateAfterDonationEvent } from "@/shell/state-assembler";
import { isOk } from "@/domain/types/result";
import { markIntentionalDonationEmptySession } from "@/lib/intentional-donation-clear";
import {
  buildDonationRosterBackupPayload,
  clearDonationRosterBackup,
  saveDonationRosterBackup,
} from "@/lib/donation-roster-backup";
import { normalizeDonorsArray, totalCombined } from "@/lib/state";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { dropRebumpedPreResetDonors } from "@/lib/settlement-rebump-guard";
import { sanitizeRemovedDonorIds } from "@/lib/donation-replace-keep";
import { runExclusivePerUser } from "@/lib/per-user-mutex";
import { createModuleLogger } from "@/lib/logger";
import { updateZubzubQueueClaimedMember } from "@/lib/zubzub/zubzub-repo";
import { normalizeNansaDayState, reconcileNansaDayFromDonorEdits } from "@/lib/nansa-day";
import { publishSseEvent } from "@/lib/sse-clients-hub";
import type { AppState } from "@/types";

const logger = createModuleLogger("api.donations.persist");

type PersistBody = {
  state?: AppState;
  mode?: DonorsPersistMode;
  /** false 면 응답에 state 생략 — 삭제 UX 가속 */
  returnState?: boolean;
  /** 사용자가 직접 실행한 일일 로그 복구 — 리셋 이후로 rebump 된 구 후원을 허용 */
  allowSettlementRestore?: boolean;
  /** 멤버 카드 편집(운영비·이름·목표·화장실) — 요청 멤버 값 우선 */
  memberFieldsAuthoritative?: boolean;
  /** replace 저장에서 탭이 실제로 지운 후원 ID — 없으면 예전처럼 요청 목록으로 통째 교체 */
  removedDonorIds?: unknown;
};

/**
 * 삭제·단체짠·재배치 등 donorsReplace 저장 — 투네 apply 와 동일 Redis 파이프라인.
 */
export async function POST(req: Request) {
  const writeUid = resolveWriteUserId(req);
  if (!writeUid.ok) return writeUserIdErrorResponse(writeUid);
  const userId = writeUid.userId;

  const body = (await req.json().catch(() => null)) as PersistBody | null;
  if (!body?.state || typeof body.state !== "object") {
    return new Response(JSON.stringify({ error: "invalid_body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  /** ✅ Per-User Mutex 직렬화: 수집 drain(din-ingest-batch-queue) 과 같은 사용자 락을 공유한다.
   *  이게 없으면 브라우저 replace 저장(삭제)이 drain 의 load→persist 사이에 끼어들어
   *  drain 이 stale 로드본에 배치를 fold 한 뒤 add(union) 로 저장 → 그 사이 지운 후원이 되살아나
   *  금액이 어긋난다. apply/state-patch 경로와 동일한 관리. */
  const requestedState = body.state;
  return runExclusivePerUser(userId, async () => {
    const mode: DonorsPersistMode = body.mode === "add" ? "add" : "replace";
    const returnState = body.returnState !== false;
    let incomingState = requestedState;
    const server = await loadAppStateForUserId(userId);
    if (server) {
      /** 후원 편집/삭제/나누기 팝업(donors, pongdang 등)의 stale 스냅샷이 시그대전·식사대전·타이머·전광판·난사데이 설정을 덮어쓰며 초기화하는 것을 방지 */
      incomingState = {
        ...incomingState,
        ...(server.sigMatchSettings ? { sigMatchSettings: server.sigMatchSettings } : {}),
        ...(server.sigMatch ? { sigMatch: server.sigMatch } : {}),
        ...(server.mealMatchSettings ? { mealMatchSettings: server.mealMatchSettings } : {}),
        ...(server.mealMatch ? { mealMatch: server.mealMatch } : {}),
        ...(server.mealBattle ? { mealBattle: server.mealBattle } : {}),
        ...(server.matchTimer ? { matchTimer: server.matchTimer } : {}),
        ...(server.generalTimer ? { generalTimer: server.generalTimer } : {}),
        ...(server.tickerSettings ? { tickerSettings: server.tickerSettings } : {}),
        ...(server.nansaDay ? { nansaDay: server.nansaDay } : {}),
      };
    }
    if (body.allowSettlementRestore !== true) {
      const guarded = dropRebumpedPreResetDonors(incomingState, server);
      if (guarded.dropped > 0) {
        logger.warn("dropped rebumped pre-reset donors from browser persist", {
          userId,
          mode,
          dropped: guarded.dropped,
          settlementResetAt: server?.settlementResetAt,
        });
        incomingState = guarded.state;
      }

      /** [부활 방지] 서버 기준 단일 진실원:
       *  클라이언트 요청 state 에 포함된 donor 중 서버에 이미 없는(다른 PC 에서 삭제된) 후원을
       *  강제 제거. replace 모드에 한정해 신규 추가 후원( add 모드 )은 보호. */
      if (mode === "replace" && server) {
        const serverDonors = normalizeDonorsArray(server.donors);
        const serverDonorIds = new Set(
          serverDonors.map((d) => String(d.id || "")).filter(Boolean),
        );
        const serverSplitSourceBaseIds = new Set(
          serverDonors
            .map((d) => normalizeDonationEventId(String(d.id || "").trim()))
            .filter(Boolean),
        );
        const serverSplitPartBaseIds = new Set(
          serverDonors
            .map((d) => String(d.id || "").trim())
            .filter((id) => id.includes(":split:"))
            .map((id) => id.slice(0, id.indexOf(":split:")))
            .filter(Boolean),
        );
        const incomingDonors = normalizeDonorsArray(incomingState.donors);
        const keptDonors = incomingDonors.filter((d) => {
          const id = String(d.id || "").trim();
          if (!id) return false;
          if (serverDonorIds.has(id)) return true;
          /** 나누기(splitExistingDonorInAppState)로 새로 생성된 `:split:` 행은 원본 후원이 서버에 있고
           *  아직 서버에 분할 행이 없던 상태라면 부활 방지 필터에서 지우면 안 된다. */
          const splitIdx = id.indexOf(":split:");
          if (splitIdx > 0 && (d.groupSplit || id.includes(":split:"))) {
            const baseId = id.slice(0, splitIdx);
            if (serverSplitSourceBaseIds.has(baseId) && !serverSplitPartBaseIds.has(baseId)) {
              return true;
            }
          }
          return false;
        });
        if (keptDonors.length !== incomingDonors.length) {
          incomingState = {
            ...incomingState,
            donors: keptDonors,
            updatedAt: Date.now(),
          };
          logger.warn(
            "dropped donors absent from server state (deleted on other PC) from browser persist",
            {
              userId,
              dropped: incomingDonors.length - keptDonors.length,
              kept: keptDonors.length,
            },
          );
        }
      }
    }
    const removedDonorIds =
      mode === "replace" ? sanitizeRemovedDonorIds(body.removedDonorIds) : undefined;
    const persisted = await persistDonationStateToServer(userId, incomingState, {
      mode,
      ...(body.memberFieldsAuthoritative === true ? { preferIncomingMemberFields: true } : {}),
      ...(removedDonorIds ? { removedDonorIds } : {}),
    });
    if (!persisted.ok) {
      return new Response(JSON.stringify({ error: "persist_failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (Array.isArray(incomingState.zubzubWaitingItems)) {
      for (const item of incomingState.zubzubWaitingItems) {
        if (item.claimedByMemberId) {
          void updateZubzubQueueClaimedMember(userId, item.id, item.claimedByMemberId);
        }
      }
    }
    if (Array.isArray(incomingState.contributionLogs)) {
      for (const log of incomingState.contributionLogs) {
        if (log.isZubzubBonus && log.zubzubQueueId && log.memberId) {
          void updateZubzubQueueClaimedMember(userId, log.zubzubQueueId, log.memberId);
        }
      }
    }
    if (Array.isArray(incomingState.donors)) {
      for (const d of incomingState.donors) {
        if (d.claimedZubzubQueueId && d.memberId) {
          void updateZubzubQueueClaimedMember(userId, d.claimedZubzubQueueId, d.memberId);
        }
      }
    }

    /** TR-7.1: 4단계 pipeline 경유 재링크 (실패시 fallback으로 legacy 호출 회귀0 방지 */
    const assembleRes = await assembleStateAfterDonationEvent(persisted.state!, "persist", {
      kind: "persist",
      previousState: incomingState,
      mode,
    });
    let repaired = isOk(assembleRes)
      ? assembleRes.value
      : syncAndRepairMemberTotals(persisted.state!, incomingState);
    if (mode === "replace") {
      const nansaReconciled = reconcileNansaDayFromDonorEdits(repaired, server);
      if (nansaReconciled.changed) {
        repaired = nansaReconciled.state;
        const savedNansa = await saveAppStateForRoulette(userId, repaired, { donorsMode: "add" });
        if (savedNansa.ok) {
          repaired = savedNansa.state;
        }
        const nansa = normalizeNansaDayState(repaired.nansaDay);
        await publishSseEvent({
          type: "nansa_day_updated",
          userId,
          nansaDay: {
            ...nansa,
            logs: nansa.logs.map(({ shooterMemberId: _drop, ...rest }) => rest),
          },
        });
      }
    }
    const donorsEmpty =
      normalizeDonorsArray(repaired.donors).length === 0 && totalCombined(repaired) <= 0;
    if (mode === "replace" && donorsEmpty) {
      /** 일일 로그·백업 자동 heal 이 의도적 삭제를 되돌리지 않게 */
      repaired = markIntentionalDonationEmptySession(repaired);
      /** 마지막 후원 삭제 후 구 백업이 GET에서 되살리지 않게 */
      void clearDonationRosterBackup(userId, repaired.settlementResetAt);
    } else if (buildDonationRosterBackupPayload(repaired)) {
      void saveDonationRosterBackup(userId, repaired);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        updatedAt: repaired.updatedAt,
        donorRankingsUpdatedAt: repaired.donorRankingsUpdatedAt,
        donorsCount: normalizeDonorsArray(repaired.donors).length,
        ...(returnState ? { state: repaired } : {}),
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  });
}
