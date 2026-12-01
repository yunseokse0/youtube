import type { ContributionFormula, ContributionLog, Donor } from "@/types";
import { computeContributionPoints } from "@/lib/contribution-formula";
import { resolveEffectiveDonorTarget } from "@/lib/state";
import {
  isDonorExcludedFromDonationTotals,
  isPongdangContributionLog,
} from "@/lib/donation/apply-donation-state";
import { isDay777ShotAmount } from "@/lib/donation/random-sig";
import { isRestoredContributionLog, parseOverlayContributionNumber } from "@/lib/overlay-donation-aggregate";

export type BattleGaugeMetric = "amount" | "contribution";

export type BattleGaugeScoreOptions = {
  metric?: BattleGaugeMetric;
  includeZubzub?: boolean;
  includeDay777?: boolean;
  contributionFormula?: ContributionFormula;
};

/**
 * 대전 게이지(식사 대전 · 시그 대전)용 단일 후원 건 점수 계산:
 * - includeDay777=true면 랜덤시그/777시그 크레딧은 당첨 시그 단가(sigPrice)로 환산 (미추첨 대기중이면 0)
 * - metric="contribution"이면 후원 기여도(contributionPoints 또는 공식 환산) 사용
 * - metric="amount"(기본)이면 후원 원금(amount) 사용
 */
export function resolveBattleDonationValue(
  donor: Donor,
  opts: BattleGaugeScoreOptions = {}
): number {
  const includeZubzub = Boolean(opts.includeZubzub);
  const includeDay777 = Boolean(opts.includeDay777);
  const metric: BattleGaugeMetric = opts.metric === "contribution" ? "contribution" : "amount";

  if (isDonorExcludedFromDonationTotals(donor) && !(includeZubzub && donor.isZubzubBonus)) {
    return 0;
  }
  if (donor.isZubzubBonus && !includeZubzub) {
    return 0;
  }

  const amt = Math.max(0, Math.round(Number(donor.amount) || 0));

  if (donor.isZubzubBonus) {
    return Math.max(0, Math.round(Number(donor.contributionPoints ?? amt) || 0));
  }

  const sigPrice = Math.max(0, Math.round(Number((donor as { sigPrice?: number }).sigPrice) || 0));
  const isRandomOr777 = Boolean(
    (donor as { isRandomSig?: boolean }).isRandomSig ||
      isDay777ShotAmount(amt) ||
      (donor.isSigCredit && sigPrice > 0)
  );

  if (includeDay777 && isRandomOr777) {
    if (donor.pongdangMinus) {
      return -(sigPrice > 0 ? sigPrice : amt);
    }
    if (sigPrice > 0) return sigPrice;
    const cp = Number(donor.contributionPoints);
    if (donor.isSigCredit && Number.isFinite(cp) && cp > 0 && cp !== amt) {
      return Math.round(cp);
    }
    // 777 랜덤시그인데 아직 당첨 단가(sigPrice)가 확정되기 전이면 임시로 원금을 넣지 않음
    return 0;
  }

  if (metric === "contribution") {
    const storedCp = Number(donor.contributionPoints);
    if (Number.isFinite(storedCp) && storedCp >= 0) {
      return Math.round(storedCp);
    }
    return computeContributionPoints(amt, resolveEffectiveDonorTarget(donor), opts.contributionFormula);
  }

  return amt;
}

export function collectBattleContributionLogExtrasByMember(
  donors: Donor[] | null | undefined,
  contributionLogs: ContributionLog[] | null | undefined,
  opts: BattleGaugeScoreOptions & {
    isActiveMember?: (memberId: string) => boolean;
    getSinceForMember?: (memberId: string) => number;
  } = {}
): {
  amountByMember: Map<string, number>;
  zubzubCountByMember: Map<string, number>;
} {
  const amountByMember = new Map<string, number>();
  const zubzubCountByMember = new Map<string, number>();
  const logs = Array.isArray(contributionLogs) ? contributionLogs : [];
  if (logs.length === 0) {
    return { amountByMember, zubzubCountByMember };
  }

  const metric: BattleGaugeMetric = opts.metric === "contribution" ? "contribution" : "amount";
  const includeZubzub = Boolean(opts.includeZubzub);
  const includeDay777 = Boolean(opts.includeDay777);

  // donors 원장에 레거시 bonusDonor가 이미 반영된 경우 중복 합산 차단
  const donorBonusKeys = new Set<string>();
  if (includeZubzub) {
    for (const d of donors || []) {
      if (d.isZubzubBonus) {
        if (d.zubzubQueueId) donorBonusKeys.add(d.zubzubQueueId);
        if (d.id) donorBonusKeys.add(d.id);
      }
    }
  }

  for (const log of logs) {
    const mid = String(log.memberId || "").trim();
    if (!mid) continue;
    if (opts.isActiveMember && !opts.isActiveMember(mid)) continue;

    const since = opts.getSinceForMember ? opts.getSinceForMember(mid) : 0;
    const at = Number(log.at || 0);
    if (since > 0 && (!Number.isFinite(at) || at <= 0 || at < since)) continue;

    if (log.isZubzubBonus) {
      if (!includeZubzub) continue;
      if (donorBonusKeys.has(log.zubzubQueueId || log.id) || donorBonusKeys.has(log.id)) continue;
      const raw = parseOverlayContributionNumber(log.amount);
      const amt = Math.floor(Math.abs(raw));
      if (amt <= 0) continue;
      const sign = log.pongdangMinus || log.delta === -1 || raw < 0 ? -1 : 1;
      amountByMember.set(mid, (amountByMember.get(mid) || 0) + sign * amt);
      zubzubCountByMember.set(mid, Math.max(0, (zubzubCountByMember.get(mid) || 0) + sign));
      continue;
    }

    if (isPongdangContributionLog(log)) {
      if (!includeDay777) continue;
      const raw = parseOverlayContributionNumber(log.amount);
      const amt = Math.floor(Math.abs(raw));
      if (amt === 0) continue;
      const sign = log.delta === -1 || raw < 0 ? -1 : 1;
      amountByMember.set(mid, (amountByMember.get(mid) || 0) + sign * amt);
      continue;
    }

    if (metric === "contribution") {
      if (since <= 0 && isRestoredContributionLog(log)) continue;
      const raw = parseOverlayContributionNumber(log.amount);
      const amt = Math.floor(Math.abs(raw));
      if (amt === 0) continue;
      const sign = log.delta === -1 || raw < 0 ? -1 : 1;
      amountByMember.set(mid, (amountByMember.get(mid) || 0) + sign * amt);
    }
  }

  return { amountByMember, zubzubCountByMember };
}
