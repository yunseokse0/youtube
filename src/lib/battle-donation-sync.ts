import type {
  AppState,
  ContributionFormula,
  ContributionLog,
  MealBattleParticipant,
  MealBattleState,
  SigMatchSettings,
} from "@/types";
import { dedupeDonorRows, isDonorExcludedFromDonationTotals } from "@/lib/donation/apply-donation-state";
import {
  applyMealBattleDonationToParticipants,
  mealBattleDonationScoreDelta,
  mealBattleUsesRawDonationScore,
} from "@/lib/meal-battle-donation";
import {
  collectBattleContributionLogExtrasByMember,
  resolveBattleDonationValue,
  type BattleGaugeScoreOptions,
} from "@/lib/battle-gauge-scoring";

function donorAtMs(donor: { at?: number | string }): number {
  const raw = donor.at;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const parsed = Date.parse(String(raw || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 식사 대전 게이지만 0으로 돌린다.
 * 연동 중인 참가자는 이 시각 이후 후원만 다시 집계한다. 후원 목록·멤버 정산은 건드리지 않는다.
 */
export function resetMealBattleDonationUi(
  mealBattle: MealBattleState | undefined,
  resetAt = Date.now()
): MealBattleState {
  const at = Math.max(0, Math.floor(Number(resetAt) || Date.now()));
  const base = (mealBattle || {}) as MealBattleState;
  return {
    ...base,
    participants: (base.participants || []).map((p) => ({
      ...p,
      score: 0,
      ...(p.donationLinkActive ? { donationLinkStartedAt: at } : {}),
    })),
  };
}

export type MealBattleScoreContext = {
  contributionLogs?: ContributionLog[];
  zubzubContributionLogs?: ContributionLog[];
  contributionFormula?: ContributionFormula;
};

export function resolveMealBattleScoreOptions(
  mealBattle: MealBattleState | undefined,
  contributionFormula?: ContributionFormula
): BattleGaugeScoreOptions {
  return {
    metric: mealBattle?.scoreMetric === "contribution" ? "contribution" : "amount",
    includeZubzub: Boolean(mealBattle?.includeZubzub),
    includeDay777: Boolean(mealBattle?.includeDay777),
    contributionFormula,
  };
}

/** 식사 대전 — 참가자별 donors 기준 점수 재계산(연동 켤 때·대전 시작 시) */
export function recalculateMealParticipantScoresFromDonors(
  mealBattle: MealBattleState | undefined,
  donors: AppState["donors"],
  context?: MealBattleScoreContext
): MealBattleParticipant[] {
  const participants = mealBattle?.participants || [];
  const raw = mealBattleUsesRawDonationScore(mealBattle);
  const rows = dedupeDonorRows(donors || []);
  const scoreOpts = resolveMealBattleScoreOptions(mealBattle, context?.contributionFormula);
  const participantMap = new Map(participants.map((p) => [p.memberId, p]));
  const logs = context?.contributionLogs || context?.zubzubContributionLogs || [];
  const { amountByMember } = collectBattleContributionLogExtrasByMember(rows, logs, {
    ...scoreOpts,
    isActiveMember: (mid) => Boolean(participantMap.get(mid)?.donationLinkActive),
    getSinceForMember: (mid) => participantMap.get(mid)?.donationLinkStartedAt ?? 0,
  });

  return participants.map((p) => {
    if (!p.donationLinkActive) return p;
    const since = p.donationLinkStartedAt ?? 0;
    let score = 0;
    for (const d of rows) {
      if (isDonorExcludedFromDonationTotals(d) && !(scoreOpts.includeZubzub && d.isZubzubBonus)) {
        continue;
      }
      if (String(d.memberId || "") !== p.memberId) continue;
      const at = donorAtMs(d);
      if (since > 0 && (at <= 0 || at < since)) continue;
      const value = resolveBattleDonationValue(d, scoreOpts);
      if (value === 0) continue;
      const absVal = Math.abs(value);
      const sign = value < 0 ? -1 : 1;
      score += sign * (raw ? absVal : mealBattleDonationScoreDelta(absVal));
    }
    const extra = amountByMember.get(p.memberId) || 0;
    if (extra !== 0) {
      const absExtra = Math.abs(extra);
      const sign = extra < 0 ? -1 : 1;
      score += sign * (raw ? absExtra : mealBattleDonationScoreDelta(absExtra));
    }
    return { ...p, score: Math.max(0, score) };
  });
}

/** 참가자 후원 연동 ON + (선택) donors에서 점수 재계산 */
export function enableMealBattleDonationSync(
  state: AppState,
  opts?: { recalculateFromDonors?: boolean; startedAt?: number }
): AppState {
  const startedAt = opts?.startedAt ?? Date.now();
  const linked = (state.mealBattle?.participants || []).map((p) => ({
    ...p,
    donationLinkActive: true,
    /** 이미 연동 시작 시각이 있으면 유지 — 재활성화 시 점수 구간이 리셋되지 않게 */
    donationLinkStartedAt: p.donationLinkStartedAt ?? startedAt,
  }));
  let mealBattle: MealBattleState = {
    ...state.mealBattle,
    participants: linked,
  };
  if (opts?.recalculateFromDonors !== false) {
    mealBattle = {
      ...mealBattle,
      participants: recalculateMealParticipantScoresFromDonors(mealBattle, state.donors, state),
    };
  }
  return {
    ...state,
    donationSyncMode: "mealBattle",
    mealBattle,
    updatedAt: Date.now(),
  };
}

export function activateSigMatchDonationSync(state: AppState): AppState {
  return {
    ...state,
    donationSyncMode: "sigMatch",
    sigMatchSettings: {
      ...state.sigMatchSettings,
      isActive: true,
    },
    updatedAt: Date.now(),
  };
}

/**
 * 시그 대전 집계 시작 시각을 참가자 전원에게 맞춘다(연동 ON).
 * 후원 목록·정산·수기 보정은 건드리지 않는다.
 */
export function setSigMatchDonationCountFrom(
  settings: SigMatchSettings,
  targetMemberIds: string[],
  fromAt: number
): SigMatchSettings {
  const at = Math.max(0, Math.floor(Number(fromAt) || 0));
  const donationLinks: Record<string, { active: boolean; startedAt?: number }> = {
    ...(settings.donationLinks || {}),
  };
  for (const id of targetMemberIds) {
    const key = String(id || "").trim();
    if (key) donationLinks[key] = { active: true, startedAt: at };
  }
  return { ...settings, donationLinks, donationCountFromAt: at > 0 ? at : null };
}

/** 참가자들의 집계 시작 시각 — 모두 같으면 그 값, 다르면 null */
export function commonSigMatchDonationStartAt(
  settings: Pick<SigMatchSettings, "donationLinks"> | null | undefined,
  targetMemberIds: string[]
): number | null {
  let common: number | null = null;
  for (const id of targetMemberIds) {
    const link = settings?.donationLinks?.[id];
    const at = link?.active ? Math.max(0, Math.floor(Number(link.startedAt) || 0)) : -1;
    if (at <= 0) return null;
    if (common === null) common = at;
    else if (common !== at) return null;
  }
  return common;
}

export function mealBattleDonationApplyOpts(mealBattle: MealBattleState | undefined) {
  return { useRawAmount: mealBattleUsesRawDonationScore(mealBattle) };
}

/** datetime-local 입력(로컬 시각) → epoch ms */
export function parseMealBattleFromAtInput(raw: string, fallback = Date.now()): number {
  const t = Date.parse(String(raw || "").trim());
  return Number.isFinite(t) && t > 0 ? t : fallback;
}

/** epoch ms → datetime-local 값 */
export function formatMealBattleFromAtInput(ms: number): string {
  const n = Math.max(0, Math.floor(Number(ms) || 0));
  const d = new Date(n > 0 ? n : Date.now());
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/**
 * 고른 멤버의 대전 UI에, 이 시각 이후 후원만 다시 넣는다.
 * 정산표 후원 목록은 건드리지 않는다. 연동이 꺼져 있던 멤버는 켠다.
 */
export function applyMealBattleDonationsFromTime(
  mealBattle: MealBattleState | undefined,
  donors: AppState["donors"],
  opts: { fromAt: number; memberIds?: string[] } & MealBattleScoreContext
): MealBattleState {
  const fromAt = Math.max(0, Math.floor(Number(opts.fromAt) || 0));
  const base = (mealBattle || {}) as MealBattleState;
  const rawIds =
    opts.memberIds && opts.memberIds.length > 0
      ? opts.memberIds
      : (base.participants || []).map((p) => p.memberId);
  const want = new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean));
  const participants = (base.participants || []).map((p) =>
    want.has(p.memberId)
      ? { ...p, donationLinkActive: true, donationLinkStartedAt: fromAt }
      : p
  );
  const next: MealBattleState = { ...base, participants };
  return {
    ...next,
    participants: recalculateMealParticipantScoresFromDonors(next, donors, opts),
  };
}
