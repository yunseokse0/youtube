import "server-only";
import type { PoolConnection } from "mysql2/promise";
import {
  isMysqlKvConfigured,
  withMysqlBulkConn,
} from "@/app/api/_shared/mysql-kv";
import {
  ensureMysqlKvBackend,
  isPersistentKvConfigured,
  upstashGetJson,
  upstashSetJsonWithSetPath,
} from "@/app/api/_shared/upstash";
import type { ZubZubQueueItem } from "@/types";

const DDL = `
CREATE TABLE IF NOT EXISTS zubzub_queue (
  id VARCHAR(64) NOT NULL,
  user_id VARCHAR(64) NOT NULL,
  trigger_donation_id VARCHAR(128) NOT NULL,
  sig_name VARCHAR(128) NOT NULL,
  sig_image_url VARCHAR(512) NULL,
  bonus_amount INT NOT NULL,
  multiplier TINYINT NULL,
  status ENUM('WAITING', 'CLAIMED', 'CANCELED') NOT NULL DEFAULT 'WAITING',
  claimed_by_member_id VARCHAR(128) NULL,
  claimed_donation_id VARCHAR(128) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_at TIMESTAMP NULL,
  PRIMARY KEY (id),
  KEY idx_user_status_created (user_id, status, created_at),
  KEY idx_trigger_donation (trigger_donation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

let tableEnsured = false;

export async function ensureZubzubQueueTable(c: PoolConnection): Promise<void> {
  if (tableEnsured) return;
  await c.execute(DDL);
  try {
    await c.execute(`ALTER TABLE zubzub_queue ADD COLUMN multiplier TINYINT NULL AFTER bonus_amount`);
  } catch (err: unknown) {
    const code = (err as { code?: string; errno?: number })?.code;
    const errno = (err as { errno?: number })?.errno;
    if (code !== "ER_DUP_FIELDNAME" && errno !== 1060) {
      throw err;
    }
  }
  tableEnsured = true;
}

// In-memory fallback for local dev or tests when MySQL is not configured
const globalForZubzub = globalThis as unknown as {
  __zubzubQueueMap?: Map<string, ZubZubQueueItem[]>;
};
const inMemoryZubZubQueue: Map<string, ZubZubQueueItem[]> =
  globalForZubzub.__zubzubQueueMap ?? (globalForZubzub.__zubzubQueueMap = new Map());

export function getInMemoryZubZubQueueForTests(userId: string): ZubZubQueueItem[] {
  return inMemoryZubZubQueue.get(userId) || [];
}

export function resetInMemoryZubZubQueueForTests(userId?: string): void {
  if (userId) {
    inMemoryZubZubQueue.delete(userId);
  } else {
    inMemoryZubZubQueue.clear();
  }
}

function normalizeQueueMultiplier(val: unknown): number | undefined {
  if (val == null || val === "") return undefined;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return undefined;
  return Math.max(1, Math.min(10, Math.round(n)));
}

/** 줍줍 대기열 등록 (WAITING) */
export async function insertZubzubQueueItem(
  userId: string,
  item: {
    id: string;
    triggerDonationId: string;
    sigName: string;
    sigImageUrl?: string;
    bonusAmount: number;
    multiplier?: number;
  }
): Promise<ZubZubQueueItem> {
  const normalizedMultiplier = normalizeQueueMultiplier(item.multiplier);
  const queueItem: ZubZubQueueItem = {
    id: item.id,
    userId,
    triggerDonationId: item.triggerDonationId,
    sigName: item.sigName,
    sigImageUrl: item.sigImageUrl,
    bonusAmount: item.bonusAmount,
    ...(normalizedMultiplier !== undefined ? { multiplier: normalizedMultiplier } : {}),
    status: "WAITING",
    createdAt: Date.now(),
  };

  if (!isMysqlKvConfigured()) {
    const list = inMemoryZubZubQueue.get(userId) || [];
    list.push(queueItem);
    inMemoryZubZubQueue.set(userId, list);
    return queueItem;
  }

  await withMysqlBulkConn(async (c) => {
    await ensureZubzubQueueTable(c);
    await c.execute(
      `INSERT INTO zubzub_queue 
       (id, user_id, trigger_donation_id, sig_name, sig_image_url, bonus_amount, multiplier, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'WAITING', NOW())`,
      [
        queueItem.id,
        userId,
        queueItem.triggerDonationId,
        queueItem.sigName,
        queueItem.sigImageUrl || null,
        queueItem.bonusAmount,
        normalizedMultiplier ?? null,
      ]
    );
  });

  return queueItem;
}

/**
 * 대기 중인 가장 오래된 줍줍 1건 선착순 획득 (SELECT ... FOR UPDATE).
 * matchAmount 지정 시 대기 건의 bonusAmount(=대표 시그 단가)와 후원금액이 같은 건만 획득 대상 —
 * "동일한 시그 = 동일한 후원금액" 규칙. 미지정 시 금액 무관 선착순.
 */
export async function claimEarliestWaitingZubzub(
  userId: string,
  claimingMemberId: string,
  claimingDonationId: string,
  matchAmount?: number,
  sigFilter?: { onlySigName?: string; excludeSigName?: string }
): Promise<ZubZubQueueItem | null> {
  const amountFilter = Number.isFinite(matchAmount as number)
    ? Math.max(0, Math.round(matchAmount as number))
    : null;
  const onlySigName = String(sigFilter?.onlySigName || "").trim();
  const excludeSigName = String(sigFilter?.excludeSigName || "").trim();
  if (!isMysqlKvConfigured()) {
    let list = inMemoryZubZubQueue.get(userId);
    if (!list || list.length === 0 || !list.some((x) => x.status === "WAITING")) {
      try {
        const { loadAppStateForUserId } = await import("@/lib/app-state-server-load");
        const s = await loadAppStateForUserId(userId);
        if (s?.zubzubWaitingItems && s.zubzubWaitingItems.length > 0) {
          list = [...s.zubzubWaitingItems];
          inMemoryZubZubQueue.set(userId, list);
        }
      } catch {}
    }
    const target = (list || [])
      .filter(
        (x) =>
          x.status === "WAITING" &&
          (amountFilter === null || Math.round(Number(x.bonusAmount) || 0) === amountFilter) &&
          (!onlySigName || x.sigName === onlySigName) &&
          (!excludeSigName || x.sigName !== excludeSigName)
      )
      .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))[0];
    if (!target) return null;
    target.status = "CLAIMED";
    target.claimedByMemberId = claimingMemberId;
    target.claimedDonationId = claimingDonationId;
    target.claimedAt = Date.now();
    return target;
  }

  return withMysqlBulkConn(async (c) => {
    await ensureZubzubQueueTable(c);
    await c.beginTransaction();
    try {
      const whereAmount = amountFilter === null ? "" : " AND bonus_amount = ?";
      const whereSig = onlySigName
        ? " AND sig_name = ?"
        : excludeSigName
          ? " AND sig_name <> ?"
          : "";
      const params: Array<string | number> = [userId];
      if (amountFilter !== null) params.push(amountFilter);
      if (onlySigName) params.push(onlySigName);
      else if (excludeSigName) params.push(excludeSigName);
      const [rows] = await c.query<any[]>(
        `SELECT id, user_id, trigger_donation_id, sig_name, sig_image_url, bonus_amount, multiplier, status, UNIX_TIMESTAMP(created_at) * 1000 AS created_at
         FROM zubzub_queue 
         WHERE user_id = ? AND status = 'WAITING'${whereAmount}${whereSig} 
         ORDER BY created_at ASC 
         LIMIT 1 
         FOR UPDATE`,
        params
      );

      if (!rows || rows.length === 0) {
        await c.rollback();
        return null;
      }

      const target = rows[0];
      const now = Date.now();

      await c.execute(
        `UPDATE zubzub_queue 
         SET status = 'CLAIMED', 
             claimed_by_member_id = ?, 
             claimed_donation_id = ?, 
             claimed_at = NOW() 
         WHERE id = ?`,
        [claimingMemberId, claimingDonationId, target.id]
      );

      await c.commit();

      const rowMultiplier = normalizeQueueMultiplier(target.multiplier);
      return {
        id: target.id,
        userId: target.user_id,
        triggerDonationId: target.trigger_donation_id,
        sigName: target.sig_name,
        sigImageUrl: target.sig_image_url || undefined,
        bonusAmount: Number(target.bonus_amount) || 0,
        ...(rowMultiplier !== undefined ? { multiplier: rowMultiplier } : {}),
        status: "CLAIMED",
        claimedByMemberId: claimingMemberId,
        claimedDonationId: claimingDonationId,
        createdAt: Number(target.created_at) || now,
        claimedAt: now,
      } as ZubZubQueueItem;
    } catch (err) {
      await c.rollback();
      throw err;
    }
  });
}

/** 대기 중(WAITING)인 줍줍 목록 조회 */
export async function listWaitingZubzubQueues(userId: string): Promise<ZubZubQueueItem[]> {
  if (!isMysqlKvConfigured()) {
    let list = inMemoryZubZubQueue.get(userId);
    if (!list || list.length === 0 || !list.some((x) => x.status === "WAITING")) {
      try {
        const { loadAppStateForUserId } = await import("@/lib/app-state-server-load");
        const s = await loadAppStateForUserId(userId);
        if (s?.zubzubWaitingItems && s.zubzubWaitingItems.length > 0) {
          list = [...s.zubzubWaitingItems];
          inMemoryZubZubQueue.set(userId, list);
        }
      } catch {}
    }
    return (list || [])
      .filter((x) => x.status === "WAITING")
      .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
  }

  return withMysqlBulkConn(async (c) => {
    await ensureZubzubQueueTable(c);
    const [rows] = await c.query<any[]>(
      `SELECT id, user_id, trigger_donation_id, sig_name, sig_image_url, bonus_amount, multiplier, status, UNIX_TIMESTAMP(created_at) * 1000 AS created_at
       FROM zubzub_queue 
       WHERE user_id = ? AND status = 'WAITING' 
       ORDER BY created_at ASC`,
      [userId]
    );

    return (rows || []).map((r) => {
      const rowMultiplier = normalizeQueueMultiplier(r.multiplier);
      return {
        id: r.id,
        userId: r.user_id,
        triggerDonationId: r.trigger_donation_id,
        sigName: r.sig_name,
        sigImageUrl: r.sig_image_url || undefined,
        bonusAmount: Number(r.bonus_amount) || 0,
        ...(rowMultiplier !== undefined ? { multiplier: rowMultiplier } : {}),
        status: r.status,
        createdAt: Number(r.created_at) || Date.now(),
      };
    });
  });
}

/** 특정 줍줍 건 취소 (CANCELED) */
export async function cancelZubzubQueueItem(
  userId: string,
  queueId: string
): Promise<boolean> {
  if (!isMysqlKvConfigured()) {
    const list = inMemoryZubZubQueue.get(userId) || [];
    const item = list.find((x) => x.id === queueId);
    if (!item) return false;
    item.status = "CANCELED";
    return true;
  }

  return withMysqlBulkConn(async (c) => {
    await ensureZubzubQueueTable(c);
    const [result] = await c.execute<any>(
      `UPDATE zubzub_queue SET status = 'CANCELED' WHERE user_id = ? AND id = ?`,
      [userId, queueId]
    );
    return Boolean(result && result.affectedRows > 0);
  });
}

/** 정산 리셋 시 대기 중인 모든 줍줍 건 취소 (CANCELED) */
export async function cancelAllWaitingZubzub(userId: string): Promise<number> {
  if (!isMysqlKvConfigured()) {
    const list = inMemoryZubZubQueue.get(userId) || [];
    let count = 0;
    for (const item of list) {
      if (item.status === "WAITING") {
        item.status = "CANCELED";
        count++;
      }
    }
    return count;
  }

  return withMysqlBulkConn(async (c) => {
    await ensureZubzubQueueTable(c);
    const [result] = await c.execute<any>(
      `UPDATE zubzub_queue SET status = 'CANCELED' WHERE user_id = ? AND status = 'WAITING'`,
      [userId]
    );
    return Number(result?.affectedRows || 0);
  });
}

/** 배수 변경 시 대기 중(WAITING)인 전체 줍줍 리스트의 배수를 일괄 변경 */
export async function updateWaitingZubzubMultiplier(
  userId: string,
  multiplier: number
): Promise<void> {
  const normalized = normalizeQueueMultiplier(multiplier) ?? 1;
  if (!isMysqlKvConfigured()) {
    const list = inMemoryZubZubQueue.get(userId) || [];
    for (const item of list) {
      if (item.status === "WAITING") {
        item.multiplier = normalized;
      }
    }
    return;
  }

  await withMysqlBulkConn(async (c) => {
    await ensureZubzubQueueTable(c);
    await c.execute(
      `UPDATE zubzub_queue SET multiplier = ? WHERE user_id = ? AND status = 'WAITING'`,
      [normalized, userId]
    );
  });
}

/** 줍줍 획득 멤버 변경 (후원 멤버 재배치 시) */
export async function updateZubzubQueueClaimedMember(
  userId: string,
  queueIdOrDonationId: string,
  newMemberId: string
): Promise<boolean> {
  const targetId = String(queueIdOrDonationId || "").trim();
  const nextMid = String(newMemberId || "").trim();
  if (!targetId || !nextMid) return false;

  let list = inMemoryZubZubQueue.get(userId);
  if (list) {
    for (const item of list) {
      if (item.id === targetId || item.claimedDonationId === targetId || item.triggerDonationId === targetId) {
        item.claimedByMemberId = nextMid;
      }
    }
  }

  if (!isMysqlKvConfigured()) return true;

  try {
    return await withMysqlBulkConn(async (c) => {
      await ensureZubzubQueueTable(c);
      await c.execute(
        `UPDATE zubzub_queue 
         SET claimed_by_member_id = ? 
         WHERE user_id = ? AND (id = ? OR claimed_donation_id = ? OR trigger_donation_id = ?)`,
        [nextMid, userId, targetId, targetId, targetId]
      );
      return true;
    });
  } catch (err) {
    console.error("[zubzub] update claimed member error:", err);
    return false;
  }
}

export type RecentZubzubClaimEvent = {
  type: "zubzub_claimed";
  userId: string;
  queueItem: ZubZubQueueItem;
  memberId: string;
  memberName: string;
  bonusAmount: number;
  timestamp: number;
};

const globalForZubzubClaim = globalThis as unknown as {
  __zubzubLastClaimMap?: Map<string, RecentZubzubClaimEvent>;
};
const inMemoryLastClaimMap: Map<string, RecentZubzubClaimEvent> =
  globalForZubzubClaim.__zubzubLastClaimMap ??
  (globalForZubzubClaim.__zubzubLastClaimMap = new Map());

function zubzubLastClaimKvKey(userId: string): string {
  return `zubzub:last-claim:${userId}`;
}

export function resetInMemoryZubzubLastClaimForTests(userId?: string): void {
  if (userId) {
    inMemoryLastClaimMap.delete(userId);
  } else {
    inMemoryLastClaimMap.clear();
  }
}

/**
 * 줍줍 성공 연출 이벤트(실제/수동/테스트)를 메모리 + 영속 KV에 기록하여
 * SSE 유실·재연결 시에도 /api/zubzub 폴링으로 15초 내 오버레이에 도달하게 보장한다.
 */
export async function recordRecentZubzubClaimEvent(
  userId: string,
  event: Omit<RecentZubzubClaimEvent, "type" | "userId"> & { type?: "zubzub_claimed"; userId?: string }
): Promise<RecentZubzubClaimEvent | null> {
  const uid = String(userId || "").trim();
  if (!uid || !event?.queueItem) return null;
  const normalized: RecentZubzubClaimEvent = {
    type: "zubzub_claimed",
    userId: uid,
    queueItem: event.queueItem,
    memberId: String(event.memberId || ""),
    memberName: String(event.memberName || ""),
    bonusAmount: Math.max(0, Math.round(Number(event.bonusAmount) || 0)),
    timestamp: Number(event.timestamp) > 0 ? Number(event.timestamp) : Date.now(),
  };
  inMemoryLastClaimMap.set(uid, normalized);
  if (isPersistentKvConfigured()) {
    try {
      await ensureMysqlKvBackend();
      await upstashSetJsonWithSetPath(zubzubLastClaimKvKey(uid), normalized);
    } catch {
      /* ignore KV failure — memory fallback still works in single-process */
    }
  }
  return normalized;
}

export async function getRecentZubzubClaimEvent(
  userId: string,
  maxAgeMs = 15_000
): Promise<RecentZubzubClaimEvent | null> {
  const uid = String(userId || "").trim();
  if (!uid) return null;
  const mem = inMemoryLastClaimMap.get(uid) || null;
  let best = mem;
  if (isPersistentKvConfigured()) {
    try {
      await ensureMysqlKvBackend();
      const kv = await upstashGetJson<RecentZubzubClaimEvent>(zubzubLastClaimKvKey(uid));
      if (kv && typeof kv === "object" && kv.type === "zubzub_claimed") {
        if (!best || Number(kv.timestamp || 0) >= Number(best.timestamp || 0)) {
          best = kv;
          inMemoryLastClaimMap.set(uid, kv);
        }
      }
    } catch {
      /* ignore */
    }
  }
  if (!best) return null;
  const age = Date.now() - Number(best.timestamp || 0);
  if (age > maxAgeMs) return null;
  return best;
}
