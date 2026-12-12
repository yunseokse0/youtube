import { isPersistentKvConfigured, isMysqlOnlyPersistentKvConfigured } from "@/app/api/_shared/upstash";
import { getPersistentKvLastError } from "@/app/api/_shared/upstash";
import { upstashGetAppStateJson } from "@/app/api/_shared/upstash-app-state";
import { pickFresherAppState } from "@/lib/app-state-freshness";
import { mergeStatePreservingDonorsUntilSettlementReset } from "@/lib/donation/merge-donation-apply-base";
import {
  applySettlementResetDonorPipeline,
  defaultState,
  hasMeaningfulMemberRoster,
  normalizeDonorsArray,
  totalCombined,
  type AppState,
} from "@/lib/state";
import { syncMemberTotalsFromDonors } from "@/lib/donation/apply-donation-state";
import { getServerMemoryAppState, setServerMemoryAppState } from "@/lib/server-memory-app-state";
import {
  donorShardCoalesceOnSave,
  type AppStateLikeDonors,
} from "@/lib/donor-store-shard";

const STORAGE_KEY_BASE = "excel-broadcast-state-v1";

export function appStateStorageKey(userId: string): string {
  return `${STORAGE_KEY_BASE}:${userId}`;
}

/**
 * Redis·메모리 donors 를 리셋 가드 하에 union.
 * 🔥 단순화 (P0): mergePreserving 2회 → 1회로 통합 (멱등성 성립 · sync×2~3회 × dedupe×2회 중복 제거)
 *  · picked = fresher one (mem or redis)
 *  · other = 반대쪽 (fresher 하지 않은 쪽)
 *  · merge(picked, other) 1회만으로도 양쪽 donors 유실 없이 정확히 union 완료
 */
export function coalesceAppStateRedisAndMemory(
  redis: AppState | null | undefined,
  mem: AppState | null | undefined
): AppState | null {
  if (!redis && !mem) return null;
  if (!redis) return mem ?? null;
  if (!mem) return redis;
  if (!Array.isArray(redis.members) || !Array.isArray(mem.members)) {
    return pickFresherAppState(redis, mem);
  }
  const picked = pickFresherAppState(redis, mem) || redis;
  const pickedReset = Number(picked.settlementResetAt || 0);
  const other = picked === redis ? mem : redis;
  const otherReset = Number(other?.settlementResetAt || 0);
  /**
   * 정산 리셋(더 높은 settlementResetAt + 빈 후원)이 이긴 경우
   * 구 스냅샷 donors 를 union 하면 리셋이 즉시 되살아남.
   */
  if (
    pickedReset > otherReset &&
    normalizeDonorsArray(picked.donors).length === 0 &&
    totalCombined(picked) === 0
  ) {
    return picked;
  }
  // 🔥 단순화: 2회 중첩 mergePreserving → picked + other 1회만 실행 (멱등성 보장)
  const merged = mergeStatePreservingDonorsUntilSettlementReset(picked, other) ?? picked;
  return merged;
}

/**
 * Redis와 인메모리 중 더 신선한 상태를 반환.
 * 투네 후원 직후 메모리는 갱신됐는데 Redis GET이 지연되면 첫 후원이 엑셀에 안 보이는 문제를 막는다.
 * 같은 리셋 구간에서는 Redis·메모리 donors 를 union 해 수동 계좌·단체짠 유실을 막는다.
 *
 * KV 장애로 본문을 못 읽었을 때 빈 defaultState 를 반환하지 않는다 —
 * 호출측이 null 을 받으면 저장·반영을 건너뛴다 (엑셀/후원 자동 초기화 방지).
 */
/** 멀티탭·멀티PC 동시 GET — userId 당 1회 KV 읽기 */
const loadInflight = new Map<string, Promise<AppState | null>>();
const kvReadCache = new Map<string, { state: AppState; loadedAt: number }>();
const KV_READ_CACHE_TTL_MS = Number(process.env.KV_READ_CACHE_TTL_MS || 30_000);
/** 🔥 P0-1 timeout 레이어 재정렬: L3 loadAppState = 14s (L4=10s → L3=14s → L2=16s → L1=25s 안밖 정렬)
 *  기존 20s (L2 18s 보다 큼 → 역전 현상으로 부모 timeout 먼저 터지는 좀비 Promise 유발)
 */
const LOAD_APP_STATE_TOTAL_TIMEOUT_MS = 14_000;

export function invalidateAppStateKvCache(userId?: string): void {
  if (userId) kvReadCache.delete(userId);
  else kvReadCache.clear();
}

/** admin fast hydrate — 20s KV read cache hit (MySQL LONGTEXT read 생략) */
export function peekAppStateKvCache(userId: string): AppState | null {
  const hit = kvReadCache.get(userId);
  if (hit && Date.now() - hit.loadedAt < KV_READ_CACHE_TTL_MS) return hit.state;
  return null;
}

/** GET 응답·저장 직후 워밍 — 다음 fast=1 이 MySQL 을 건너뛰게 함 */
export function seedAppStateKvCache(userId: string, state: AppState | null | undefined): void {
  if (!userId || !state || !Array.isArray(state.members)) return;
  kvReadCache.set(userId, { state, loadedAt: Date.now() });
}

async function loadAppStateForUserIdOnce(
  userId: string,
  opts?: { bypassCache?: boolean }
): Promise<AppState | null> {
  /** 🔥 CRITICAL: 총 실행시간 20초 제한. MySQL pool deadlock / 무한 재귀 등으로 Promise 영구 미해결 → 0바이트 Hang 방지 */
  let timerRef: ReturnType<typeof setTimeout> | null = null;
  const timeoutP = new Promise<never>((_, reject) => {
    timerRef = setTimeout(() => {
      reject(new Error(`loadAppStateForUserIdOnce timeout userId=${userId} after ${LOAD_APP_STATE_TOTAL_TIMEOUT_MS}ms — forcing fail (zero-event-block guarantee)`));
    }, LOAD_APP_STATE_TOTAL_TIMEOUT_MS);
  });
  const workP = (async () => {
    try {
      const mem = getServerMemoryAppState(userId);
      /**
       * MySQL 전용(단일 프로세스)에서는 모든 저장이 메모리를 먼저 갱신하므로 메모리가 정본이다.
       * 저장 중인 MySQL 을 다시 읽으면 바쁠 때 14초 제한에 걸려 후원 반영이 멈춘다 — 콜드 스타트에만 읽는다.
       */
      if (
        !opts?.bypassCache &&
        isMysqlOnlyPersistentKvConfigured() &&
        mem &&
        hasMeaningfulMemberRoster(mem)
      ) {
        return mem;
      }
      if (isPersistentKvConfigured()) {
        if (!opts?.bypassCache) {
          const hit = kvReadCache.get(userId);
          if (hit && Date.now() - hit.loadedAt < KV_READ_CACHE_TTL_MS) {
            const picked = coalesceAppStateRedisAndMemory(hit.state, mem);
            if (picked) {
              const coalesced = (await donorShardCoalesceOnSave<AppState & AppStateLikeDonors>(
                userId,
                picked as AppState & AppStateLikeDonors,
                { callerMode: 'load', effectiveSettlementResetAt: Number(picked.settlementResetAt || 0) }
              )).final as AppState;
              if (mem !== coalesced) setServerMemoryAppState(userId, coalesced);
              return coalesced;
            }
          }
        }
        const saved = await upstashGetAppStateJson<AppState>(appStateStorageKey(userId));
        if (saved) {
          kvReadCache.set(userId, { state: saved, loadedAt: Date.now() });
        }
        const picked = coalesceAppStateRedisAndMemory(saved, mem);
        if (picked) {
          let coalesced = (await donorShardCoalesceOnSave<AppState & AppStateLikeDonors>(
            userId,
            picked as AppState & AppStateLikeDonors,
            { callerMode: 'load', effectiveSettlementResetAt: Number(picked.settlementResetAt || 0) }
          )).final as AppState;
          const resetAt = Number(coalesced.settlementResetAt || 0);
          if (resetAt > 0) {
            const before = normalizeDonorsArray(coalesced.donors);
            const after = applySettlementResetDonorPipeline(before, resetAt, {
              allowFullWipe: false,
              intentionalClearAt: Number(coalesced.intentionalDonationClearAt || 0),
            });
            if (after.length !== before.length) {
              coalesced = syncMemberTotalsFromDonors({ ...coalesced, donors: after });
            }
          }
          if (mem !== coalesced) setServerMemoryAppState(userId, coalesced);
          return coalesced;
        }
        const kvErr = await getPersistentKvLastError();
        if (kvErr) {
          if (
            mem &&
            (normalizeDonorsArray(mem.donors).length > 0 ||
              totalCombined(mem) > 0 ||
              hasMeaningfulMemberRoster(mem))
          ) {
            return mem;
          }
          return null;
        }
      }
      return mem || defaultState();
    } finally {
      if (timerRef) { clearTimeout(timerRef); timerRef = null; }
    }
  })();
  return Promise.race([workP, timeoutP]);
}

export async function loadAppStateForUserId(
  userId: string,
  opts?: { bypassCache?: boolean }
): Promise<AppState | null> {
  const existing = loadInflight.get(userId);
  if (existing) return existing;
  const p = loadAppStateForUserIdOnce(userId, opts).finally(() => {
    if (loadInflight.get(userId) === p) loadInflight.delete(userId);
  });
  loadInflight.set(userId, p);
  return p;
}
