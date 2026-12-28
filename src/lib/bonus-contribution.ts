import "server-only";

import { isValidUserId } from "@/app/api/_shared/user-id";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { syncMemberTotalsFromDonors } from "@/domain/sync/sync-repair-1pass";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { recalculateMealParticipantScoresFromDonors } from "@/lib/battle-donation-sync";
import { publishSseEvent } from "@/lib/sse-clients-hub";
import type { AppState, ContributionLog } from "@/types";

export function computeMultiplierBonusAmount(
  baseSigPrice: number,
  multiplier: number
): number {
  const price = Math.max(0, Math.round(Number(baseSigPrice) || 0));
  const mult = Math.max(1, Math.round(Number(multiplier) || 1));
  if (price <= 0 || mult <= 1) return 0;
  return price * (mult - 1);
}

export function appendBonusContributionToState(
  state: AppState,
  params: {
    logId: string;
    memberId: string;
    baseSigPrice: number;
    multiplier: number;
    sigName: string;
    sourceLabel: string;
    donorName?: string;
    at?: number;
  }
): { nextState: AppState; bonusAmount: number } {
  const bonusAmount = computeMultiplierBonusAmount(params.baseSigPrice, params.multiplier);
  if (bonusAmount <= 0) {
    return { nextState: state, bonusAmount: 0 };
  }

  const now = params.at ?? Date.now();
  const extraMult = Math.max(1, Math.round(params.multiplier) - 1);
  const log: ContributionLog = {
    id: params.logId,
    memberId: params.memberId,
    amount: bonusAmount,
    delta: 1,
    note: `[${params.sourceLabel} ${params.multiplier}배 보너스] ${params.sigName} (${params.baseSigPrice.toLocaleString()} × +${extraMult}배)`,
    ...(params.donorName?.trim() ? { donorName: params.donorName.trim() } : {}),
    at: now,
  };

  const withLog: AppState = {
    ...state,
    contributionLogs: [
      ...(state.contributionLogs || []).filter((l) => l.id !== log.id),
      log,
    ],
    updatedAt: now,
  };

  const baseSynced = syncMemberTotalsFromDonors(withLog);
  const syncedState: AppState =
    (baseSynced.donationSyncMode || "mealBattle") === "mealBattle" &&
    baseSynced.mealBattle?.includeZubzub
      ? {
          ...baseSynced,
          mealBattle: {
            ...baseSynced.mealBattle,
            participants: recalculateMealParticipantScoresFromDonors(
              baseSynced.mealBattle,
              baseSynced.donors,
              baseSynced
            ),
          },
        }
      : baseSynced;

  return { nextState: syncedState, bonusAmount };
}

export async function applyMultiplierBonusContribution(params: {
  userId: string;
  memberId?: string;
  memberName?: string;
  baseSigPrice: number;
  multiplier: number;
  sigName: string;
  sourceLabel: string;
  donorName?: string;
  logId: string;
  at?: number;
}): Promise<{
  applied: boolean;
  reason?: string;
  bonusAmount: number;
  memberId?: string;
  memberName?: string;
}> {
  const userId = String(params.userId || "").trim();
  const bonusAmount = computeMultiplierBonusAmount(params.baseSigPrice, params.multiplier);
  if (bonusAmount <= 0) {
    return { applied: false, reason: "multiplier_1x_no_bonus", bonusAmount: 0 };
  }
  if (!userId || !isValidUserId(userId)) {
    return { applied: false, reason: "invalid_user_id", bonusAmount: 0 };
  }

  const state = await loadAppStateForUserId(userId);
  if (!state) {
    return { applied: false, reason: "state_not_found", bonusAmount: 0 };
  }

  const members = Array.isArray(state.members) ? state.members : [];
  const target =
    (params.memberId ? members.find((m) => m.id === params.memberId) : undefined) ??
    (params.memberName
      ? members.find((m) => String(m.name || "").trim() === String(params.memberName).trim())
      : undefined);

  if (!target) {
    return { applied: false, reason: "member_not_found", bonusAmount: 0 };
  }

  const { nextState } = appendBonusContributionToState(state, {
    logId: params.logId,
    memberId: target.id,
    baseSigPrice: params.baseSigPrice,
    multiplier: params.multiplier,
    sigName: params.sigName,
    sourceLabel: params.sourceLabel,
    donorName: params.donorName,
    at: params.at,
  });

  const saved = await saveAppStateForRoulette(userId, nextState);
  await publishSseEvent({
    type: "state_updated",
    userId,
    updatedAt: saved.state.updatedAt,
  }).catch(() => {});

  return {
    applied: true,
    bonusAmount,
    memberId: target.id,
    memberName: target.name,
  };
}
