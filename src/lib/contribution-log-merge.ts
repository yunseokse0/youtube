import type { ContributionLog } from "@/types";

type ContributionLogLike = ContributionLog & {
  isPongdang?: boolean;
  pongdangBatchId?: string;
  sigName?: string;
  reason?: string;
  doubleContribution?: boolean;
};

/** Whether a contribution log represents a Zubzub bonus entry (by flag or canonical ID prefix). */
export function isZubzubBonusContributionLog(log: ContributionLog | null | undefined): boolean {
  if (!log) return false;
  return Boolean(log.isZubzubBonus) || String(log.id || "").startsWith("zubzub_bonus_");
}

/** Merge Zubzub/Pongdang metadata from a fallback log onto preferred without clobbering scalar fields. */
export function mergeContributionLogMetadata<T extends ContributionLog>(
  preferred: T,
  fallback?: ContributionLog | null
): T {
  const pref = preferred as ContributionLogLike;
  const fb = fallback as ContributionLogLike | null | undefined;
  const isZubzub = isZubzubBonusContributionLog(pref) || isZubzubBonusContributionLog(fb);
  if (!fb) {
    return isZubzub && !pref.isZubzubBonus ? ({ ...pref, isZubzubBonus: true } as T) : preferred;
  }

  const next: ContributionLogLike = { ...pref };
  if (isZubzub) next.isZubzubBonus = true;
  if (!next.zubzubQueueId && fb.zubzubQueueId) next.zubzubQueueId = fb.zubzubQueueId;
  if (!next.claimedDonationId && fb.claimedDonationId) next.claimedDonationId = fb.claimedDonationId;
  if (next.baseSigPrice === undefined && fb.baseSigPrice !== undefined) {
    next.baseSigPrice = fb.baseSigPrice;
  }
  if (next.multiplier === undefined && fb.multiplier !== undefined) {
    next.multiplier = fb.multiplier;
  }
  if (next.isManualClaim === undefined && fb.isManualClaim !== undefined) {
    next.isManualClaim = fb.isManualClaim;
  }
  if (next.pongdangMinus === undefined && fb.pongdangMinus !== undefined) {
    next.pongdangMinus = fb.pongdangMinus;
  }
  if (next.isPongdang === undefined && fb.isPongdang !== undefined) {
    next.isPongdang = fb.isPongdang;
  }
  if (!next.pongdangBatchId && fb.pongdangBatchId) next.pongdangBatchId = fb.pongdangBatchId;
  if (!next.sigName && fb.sigName) next.sigName = fb.sigName;
  if (!next.reason && fb.reason) next.reason = fb.reason;
  if (next.doubleContribution === undefined && fb.doubleContribution !== undefined) {
    next.doubleContribution = fb.doubleContribution;
  }
  if (!next.donorName && fb.donorName) next.donorName = fb.donorName;
  return next as T;
}

/** Collect normalized union of deleted contribution log IDs. */
export function mergeDeletedContributionLogIds(
  ...lists: Array<readonly unknown[] | null | undefined>
): string[] {
  const out = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const id = String(raw || "").trim();
      if (id) out.add(id);
    }
  }
  return Array.from(out);
}

/** Union primary and secondary contribution logs while respecting deletions, settlement reset, and Zubzub metadata. */
export function mergeContributionLogsUnion(params: {
  primaryLogs?: ContributionLog[] | null;
  secondaryLogs?: ContributionLog[] | null;
  deletedIds?: Iterable<string>;
  resetAtMs?: number;
}): { contributionLogs: ContributionLog[]; deletedContributionLogIds: string[] } {
  const deletedSet = new Set<string>();
  if (params.deletedIds) {
    for (const id of params.deletedIds) {
      const s = String(id || "").trim();
      if (s) deletedSet.add(s);
    }
  }
  const resetAtMs = Number(params.resetAtMs || 0);
  const isBeforeReset = (l: ContributionLog | null | undefined) => {
    if (resetAtMs <= 0) return false;
    const at = Number(l?.at || 0);
    return Number.isFinite(at) && at > 0 && at < resetAtMs;
  };

  const mapById = new Map<string, ContributionLog>();
  const secondary = Array.isArray(params.secondaryLogs) ? params.secondaryLogs : [];
  const primary = Array.isArray(params.primaryLogs) ? params.primaryLogs : [];

  for (const log of secondary) {
    if (!log || !log.id) continue;
    const id = String(log.id);
    if (deletedSet.has(id) || isBeforeReset(log)) continue;
    mapById.set(id, mergeContributionLogMetadata(log));
  }
  for (const log of primary) {
    if (!log || !log.id) continue;
    const id = String(log.id);
    if (deletedSet.has(id) || isBeforeReset(log)) continue;
    mapById.set(id, mergeContributionLogMetadata(log, mapById.get(id)));
  }

  return {
    contributionLogs: Array.from(mapById.values()),
    deletedContributionLogIds: Array.from(deletedSet),
  };
}

/** Merge partial state patch contribution logs onto base without allowing accidental drops or metadata stripping. */
export function mergeContributionLogsForPatch(params: {
  baseLogs?: ContributionLog[] | null;
  patchLogs?: ContributionLog[] | null;
  hasPatchField: boolean;
  baseDeletedIds?: readonly unknown[] | null;
  patchDeletedIds?: readonly unknown[] | null;
  isReset: boolean;
}): { contributionLogs: ContributionLog[]; deletedContributionLogIds: string[] } {
  const deletedList = mergeDeletedContributionLogIds(params.baseDeletedIds, params.patchDeletedIds);
  const deletedSet = new Set(deletedList);
  const baseLogs = Array.isArray(params.baseLogs) ? params.baseLogs : [];

  if (params.isReset) {
    const resetLogs = Array.isArray(params.patchLogs)
      ? params.patchLogs.filter((l): l is ContributionLog => Boolean(l && l.id))
      : [];
    return {
      contributionLogs: resetLogs,
      deletedContributionLogIds: deletedList,
    };
  }

  if (!params.hasPatchField || !Array.isArray(params.patchLogs)) {
    return {
      contributionLogs: baseLogs.filter(
        (l): l is ContributionLog => Boolean(l && l.id && !deletedSet.has(String(l.id)))
      ),
      deletedContributionLogIds: deletedList,
    };
  }

  const baseById = new Map<string, ContributionLog>();
  const baseByQueueId = new Map<string, ContributionLog>();
  for (const bl of baseLogs) {
    if (!bl || !bl.id) continue;
    baseById.set(String(bl.id), bl);
    if (bl.zubzubQueueId) baseByQueueId.set(String(bl.zubzubQueueId), bl);
  }

  const patchLogs = params.patchLogs
    .filter((l): l is ContributionLog => Boolean(l && l.id && !deletedSet.has(String(l.id))))
    .map((l) => {
      const fb =
        baseById.get(String(l.id)) ??
        (l.zubzubQueueId ? baseByQueueId.get(String(l.zubzubQueueId)) : undefined);
      return mergeContributionLogMetadata(l, fb);
    });

  const patchLogIds = new Set(patchLogs.map((l) => String(l.id)));
  const patchQueueIds = new Set(patchLogs.map((l) => String(l.zubzubQueueId || "")).filter(Boolean));

  const baseLogsToPreserve = baseLogs
    .filter((l): l is ContributionLog => {
      if (!l || !l.id) return false;
      const id = String(l.id);
      if (deletedSet.has(id)) return false;
      if (patchLogIds.has(id)) return false;
      if (l.zubzubQueueId && patchQueueIds.has(String(l.zubzubQueueId))) return false;
      return true;
    })
    .map((l) => mergeContributionLogMetadata(l));

  return {
    contributionLogs: [...patchLogs, ...baseLogsToPreserve],
    deletedContributionLogIds: deletedList,
  };
}
