export const runtime = "nodejs";
export const revalidate = 0;

import { resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import { readDonationAliases } from "@/app/api/donations/_shared/alias-store";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import {
  applyDonationToAppState,
  isDuplicateDonationEvent,
  syncAndRepairMemberTotals,
} from "@/lib/donation/apply-donation-state";
import { assembleStateAfterDonationEvent } from "@/shell/state-assembler";
import { isOk } from "@/domain/types/result";
import { persistDonationApplyLikeToonation } from "@/lib/donation/persist-donation-like-toon";
import type { DonationEvent } from "@/lib/donation/types";
import { applyNansaDayDonationAccumulation } from "@/lib/nansa-day";
import { normalizeDonorsArray } from "@/lib/state";
import { runExclusivePerUser } from "@/lib/per-user-mutex";

type ApplyBody = {
  donorName?: string;
  amount?: number;
  memberId?: string;
  target?: "account" | "toon";
  message?: string;
  id?: string;
  at?: string | number;
  hsPushDir?: "left" | "right" | "split";
  externalId?: string;
  provider?: string;
  donorKey?: string | number;
  primaryKey?: string | number;
  displayName?: string;
  rawId?: string;
  rawHash?: string;
  /** 여러 건 일괄 (붙여넣기) */
  items?: Array<{
    donorName?: string;
    amount?: number;
    memberId?: string;
    target?: "account" | "toon";
    message?: string;
    id?: string;
    at?: string | number;
    hsPushDir?: "left" | "right" | "split";
    externalId?: string;
    provider?: string;
    donorKey?: string | number;
    primaryKey?: string | number;
    displayName?: string;
    rawId?: string;
    rawHash?: string;
  }>;
};

function buildBankEvent(
  row: NonNullable<ApplyBody["items"]>[number] | ApplyBody,
  fallbackTarget: "account" | "toon"
): DonationEvent | null {
  const memberId = String(row.memberId || "").trim();
  const donorName = String(row.donorName || "무명").replace(/\s+/g, "") || "무명";
  const amount = Math.max(0, Math.round(Number(row.amount) || 0));
  if (!memberId || amount <= 0) return null;
  const target = row.target === "toon" ? "toon" : fallbackTarget;
  const id =
    String(row.id || "").trim() ||
    `bank:${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${amount}`;
  const hsPushDir =
    row.hsPushDir === "left" || row.hsPushDir === "right" || row.hsPushDir === "split"
      ? row.hsPushDir
      : undefined;
  const atRaw = row.at;
  const at =
    typeof atRaw === "number" && Number.isFinite(atRaw)
      ? new Date(atRaw).toISOString()
      : typeof atRaw === "string" && atRaw.trim()
        ? new Date(atRaw).toISOString()
        : new Date().toISOString();
  const donorKeyRaw = (row as { donorKey?: string|number }).donorKey;
  const primaryKeyRaw = (row as { primaryKey?: string|number }).primaryKey;
  const providerRaw = String((row as { provider?: string }).provider || "").trim();
  const externalIdRaw = String((row as { externalId?: string }).externalId || "").trim();
  const displayNameRaw = String((row as { displayName?: string }).displayName || "").trim();
  const rawIdRaw = String((row as { rawId?: string }).rawId || "").trim();
  const rawHashRaw = String((row as { rawHash?: string }).rawHash || "").trim();
  const _dk = donorKeyRaw !== undefined && donorKeyRaw !== null && String(donorKeyRaw).trim() !== "";
  const _pk = primaryKeyRaw !== undefined && primaryKeyRaw !== null && String(primaryKeyRaw).trim() !== "";
  return {
    id,
    /** ✅ 2026-09-13 빌드 타입 Fix: DonationProvider = "toonation" | "bank" 타입만 허용하므로
     *  providerRaw 가 명시적으로 "toonation" 일때만 그대로 쓰고, 그 외 모든 문자열/빈 값은 "bank" fallback */
    provider: providerRaw === "toonation" ? "toonation" : "bank",
    externalId: externalIdRaw || id,
    donorName,
    amount,
    at,
    target,
    status: "queued",
    memberId,
    manualAssignMemberId: memberId,
    ...(String(row.message || "").trim() ? { message: String(row.message).trim() } : {}),
    ...(hsPushDir ? { hsPushDir } : {}),
    ...(_dk ? { donorKey: donorKeyRaw } : {}),
    ...(_pk ? { primaryKey: primaryKeyRaw } : {}),
    ...(displayNameRaw ? { displayName: displayNameRaw } : {}),
    ...(rawIdRaw ? { rawId: rawIdRaw } : {}),
    ...(rawHashRaw ? { rawHash: rawHashRaw } : {}),
  };
}

/**
 * 수동 계좌·합산 후원 — 투네 서버 반영과 동일 파이프라인으로 Redis 저장.
 * (applyDonationToAppState → union → saveAppStateForRoulette → SSE)
 */
export async function POST(req: Request) {
  /** 🔥 P0-1 timeout 레이어 재정렬: L1 apply POST = 25s (L4=10s → L3=14s → L2=16s → L1=25s 가장 바깥 가장 김)
   *  기존 30s → 5s 단축
   */
  const HANDLER_TIMEOUT_MS = 25_000;
  let applyTimer: ReturnType<typeof setTimeout> | null = null;
  const timeoutResponse = new Promise<Response>((resolve) => {
    applyTimer = setTimeout(() => {
      console.error(`[donations/apply] POST total timeout after ${HANDLER_TIMEOUT_MS}ms — fail-fast 503 (zero-event-block guarantee)`);
      resolve(new Response(JSON.stringify({ error: "apply_timeout", applied: 0, retry: true }), { status: 503, headers: { "Content-Type": "application/json" } }));
    }, HANDLER_TIMEOUT_MS);
  });
  const workP = (async () => {
    try { return await handleApplyPostInner(req); }
    finally { if (applyTimer) { clearTimeout(applyTimer); applyTimer = null; } }
  })();
  return Promise.race([workP, timeoutResponse]);
}

async function handleApplyPostInner(req: Request): Promise<Response> {
  const writeUid = resolveWriteUserId(req, { allowAnonymousUrlUser: true });
  if (!writeUid.ok) return writeUserIdErrorResponse(writeUid);
  const userId = writeUid.userId;

  /** Fix ⑱-Apply: PerUser Mutex 직렬화 (同 user 50건 Burst → Lost Update 防)
   *  HANDLER_TIMEOUT_MS=25000 보다 짧은 22000ms 內 반드시 종료 (else MutexTimeout reject)
   */
  return runExclusivePerUser(
    userId,
    async () => {
      const body = (await req.json().catch(() => null)) as ApplyBody | null;
      if (!body || typeof body !== "object") {
        return new Response(JSON.stringify({ error: "invalid_body" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const defaultTarget = body.target === "toon" ? "toon" : "account";
      const rows =
        Array.isArray(body.items) && body.items.length > 0
          ? body.items
          : [body];

      const aliases = await readDonationAliases(userId);
      let state = await loadAppStateForUserId(userId);
      if (!state) {
        return new Response(
          JSON.stringify({ error: "state_unavailable", reason: "kv_down", retry: true }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        );
      }
      const appliedEvents: DonationEvent[] = [];
      let lastEvent: DonationEvent | null = null;

      for (const row of rows) {
        const event = buildBankEvent(row, defaultTarget);
        if (!event) continue;
        if (isDuplicateDonationEvent(state, event)) {
          appliedEvents.push({ ...event, status: "processed" });
          lastEvent = event;
          continue;
        }
        const result = applyDonationToAppState(state, event, aliases);
        if (!result.ok) {
          if (result.reason === "paused") {
            return new Response(
              JSON.stringify({
                error: "high_society_paused",
                applied: appliedEvents.length,
              }),
              { status: 423, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(
            JSON.stringify({
              error: result.reason || "apply_failed",
              applied: appliedEvents.length,
            }),
            { status: 422, headers: { "Content-Type": "application/json" } }
          );
        }
        state = result.state;
        lastEvent = result.event;
        appliedEvents.push({ ...result.event, status: "processed" });
      }

      if (appliedEvents.length === 0 || !lastEvent) {
        return new Response(JSON.stringify({ error: "no_valid_items" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      /** 투네와 동일: apply 후 Redis·SSE 한 번에 (일괄은 메모리 합산 후 1회 저장) */
      const nansaApplied = applyNansaDayDonationAccumulation(state, appliedEvents);
      const persisted = await persistDonationApplyLikeToonation(userId, nansaApplied.state, lastEvent);
      if (!persisted.ok) {
        return new Response(JSON.stringify({ error: "persist_failed", applied: 0 }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      }

      // 🎁 줍줍(Zubzub) 판정 훅 실행
      let currentState = persisted.state!;
      for (const evt of appliedEvents) {
        try {
          const { maybeProcessZubzubDonation } = await import("@/lib/zubzub/zubzub-engine");
          const zubRes = await maybeProcessZubzubDonation(userId, evt);
          if (zubRes?.action === "claimed" || zubRes?.action === "enqueued_waiting") {
            const fresh = await loadAppStateForUserId(userId);
            if (fresh) {
              currentState = fresh;
            }
          }
        } catch (zubErr) {
          console.error("[donations/apply] zubzub hook failed:", zubErr);
        }
      }

      /** TR-7.1: 4단계 pipeline 경유 재링크 (실패시 fallback으로 legacy 호출 회귀0 방지 */
      const assembleRes = await assembleStateAfterDonationEvent(currentState, "apply", {
        kind: "apply",
        previousState: state,
      });
      const repaired = isOk(assembleRes)
        ? assembleRes.value
        : syncAndRepairMemberTotals(currentState, state);

      if (currentState !== persisted.state) {
        const { saveAppStateForRoulette } = await import("@/app/api/roulette/edge-state-store");
        await saveAppStateForRoulette(userId, repaired);
      }

      return new Response(
        JSON.stringify({
          ok: true,
          updatedAt: repaired.updatedAt,
          donorRankingsUpdatedAt: repaired.donorRankingsUpdatedAt,
          donorsCount: normalizeDonorsArray(repaired.donors).length,
          applied: appliedEvents,
          state: repaired,
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    },
    { timeoutMs: 22_000 }
  );
}
