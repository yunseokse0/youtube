import type { AppState, Donor, ContributionFormula, ContributionLog } from "@/types";
import { mergeDeletedContributionLogIds } from "@/lib/contribution-log-merge";
import { donationHubIdentity } from "@/domain/dedupe/donation-hub-identity";
import { applyMealBattleDonationToParticipants, mealBattleUsesRawDonationScore } from "@/lib/meal-battle-donation";
import { resolveBattleDonationValue } from "@/lib/battle-gauge-scoring";
import { resolveMealBattleScoreOptions } from "@/lib/battle-donation-sync";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import { buildRankLinkedMemberPositions } from "@/lib/utils";
import { normalizeAnonymousDonorDisplayName } from "@/lib/donation/anonymous-donor-name";
import { resolveEffectiveDonorTarget } from "@/lib/state";
import {
  isDonationAmountEligibleForHighSocietyTerritory,
  isDonorHsTerritoryIncluded,
  normalizeHighSocietySettings,
  resolveSystemMiddlePushDir,
} from "@/lib/high-society";
import { computeContributionPoints, normalizeContributionFormula } from "@/lib/contribution-formula";
import { mapToMember, extractSeparatedDonorAndMember } from "@/lib/donation/mapper";
import type { DonationEvent, DonorAlias } from "@/lib/donation/types";
import {
  extractDrawnSigNameFromRandomSig,
  isDay777ShotAmount,
  isRandomSigDonation,
  RANDOM_SIG_DISPLAY_NAME,
  resolveSigPriceFromInventory,
} from "@/lib/donation/random-sig";
import {
  resolveGroupSplitIntent,
} from "@/lib/donation/group-split-donation";
import {
  dedupeDonorRows,
  donationQueueIdsForDonor,
  isDuplicateDonationEvent,
  isDonorExcludedFromDonationTotals,
} from "@/domain/dedupe/donation-dedupe.pipeline";
import {
  aggregateContribLogsByMember,
  aggregateContributionByMember,
  mergeContributionFormulaIntoState,
  resolveApplyContributionContext,
  resolveMemberContributionTotal,
  syncMemberTotalsFromDonors,
} from "@/domain/sync/sync-repair-1pass";

export type ApplyDonationResult =
  | { ok: true; state: AppState; event: DonationEvent }
  | { ok: false; reason: "unmatched" | "duplicate" | "paused"; event: DonationEvent };

function toEpochMs(input: string): number {
  const ts = Date.parse(input);
  return Number.isFinite(ts) ? ts : Date.now();
}

function memberHasContributionSources(
  memberId: string,
  state: Pick<AppState, "donors" | "contributionLogs">,
  opts?: { dedupedDonors?: Donor[] }
): boolean {
  const id = String(memberId || "").trim();
  if (!id) return false;
  const deduped = opts?.dedupedDonors ?? dedupeDonorRows(state.donors || []);
  const hasDonor = deduped.some(
    (d) =>
      !isDonorExcludedFromDonationTotals(d) &&
      String(d.memberId || "").trim() === id
  );
  if (hasDonor) return true;
  return (state.contributionLogs || []).some(
    (log) => String(log.memberId || "").trim() === id
  );
}

export {
  mergeContributionFormulaIntoState,
  resolveApplyContributionContext,
  donationQueueIdsForDonor,
};

export function applyDonationToAppState(
  currentState: AppState,
  rawEvent: DonationEvent,
  aliases: DonorAlias[] = []
): ApplyDonationResult {
  if (isDuplicateDonationEvent(currentState, rawEvent)) {
    return { ok: false, reason: "duplicate", event: rawEvent };
  }

  const manualMemberId = String((rawEvent as { manualAssignMemberId?: string }).manualAssignMemberId || "").trim();
  let resolvedSingleMemberId = "";

  if (!manualMemberId) {
    // 자동 N등분은 하지 않는다(관리자 수동 '✂ 나누기' 전용) — 단독 직급 일치(singleMemberId)만 적용
    const splitIntent = resolveGroupSplitIntent(rawEvent, currentState);
    if (splitIntent.singleMemberId) {
      resolvedSingleMemberId = splitIntent.singleMemberId;
    }
  }

  const effectiveManualMemberId = manualMemberId || resolvedSingleMemberId;

  let processedEvent: DonationEvent;
  if (effectiveManualMemberId) {
    const exists = (currentState.members || []).some((m) => m.id === effectiveManualMemberId);
    if (!exists) {
      return {
        ok: false,
        reason: "unmatched",
        event: { ...rawEvent, status: "unmatched" },
      };
    }
    const separated = extractSeparatedDonorAndMember(rawEvent.donorName || "", currentState.members || [], aliases);
    const rawMsg = String(rawEvent.message || "").trim();
    const assignedMember = (currentState.members || []).find((m) => m.id === effectiveManualMemberId);
    processedEvent = {
      ...rawEvent,
      memberId: effectiveManualMemberId,
      status: "processed",
      ...(separated
        ? {
            donorName: separated.cleanDonorName,
            displayName: separated.cleanDonorName,
            ...(rawMsg ? {} : { message: assignedMember?.name || separated.member.name }),
          }
        : {}),
    };
  } else {
    const effectiveMemberPositions =
      currentState.memberPositionMode === "rankLinked"
        ? buildRankLinkedMemberPositions(
            currentState.members || [],
            currentState.memberPositions,
            currentState.rankPositionLabels,
            {
              rankingMetric: currentState.memberRankingMetric,
              fixedPositionMemberIds: currentState.fixedPositionMemberIds,
            }
          )
        : currentState.memberPositions;
    processedEvent = mapToMember(rawEvent, currentState.members || [], aliases, {
      autoAssignToonPlayer: true,
      memberPositions: effectiveMemberPositions,
      preferredAutoAssignMemberId: currentState.donationAutoAssignMemberId,
    });
  }
  if (!processedEvent.memberId) {
    return {
      ok: false,
      reason: "unmatched",
      event: { ...processedEvent, status: "unmatched" },
    };
  }

  const evAny = processedEvent as DonationEvent & {
    donorKey?: string | number;
    primaryKey?: string | number;
    displayName?: string;
    rawId?: string;
    rawHash?: string;
    provider?: string;
  };
  const rawMatchedSigName = String(processedEvent.matchedSigName || "").trim();
  const isRandom = isRandomSigDonation(processedEvent);
  const actualSigName = isRandom
    ? extractDrawnSigNameFromRandomSig({
        rawSigName: rawMatchedSigName,
        explicitDrawnName: (evAny as { actualSigName?: string }).actualSigName,
        message: processedEvent.message,
      })
    : String((evAny as { actualSigName?: string }).actualSigName || "").trim() || undefined;
  const matchedSigName = isRandom ? RANDOM_SIG_DISPLAY_NAME : rawMatchedSigName;
  const inventorySigPrice = actualSigName
    ? resolveSigPriceFromInventory(actualSigName, currentState.sigInventory)
    : 0;
  const explicitSigPrice = Math.max(0, Math.floor(Number(evAny.sigPrice) || 0));
  const hasExplicitZeroSigPrice = Boolean(
    (evAny as { hasExplicitZeroSigPrice?: boolean }).hasExplicitZeroSigPrice
  );
  const fallbackAmountSigPrice =
    hasExplicitZeroSigPrice ||
    !matchedSigName ||
    (isRandom && isDay777ShotAmount(processedEvent.amount))
      ? 0
      : Math.max(0, Math.floor(Number(processedEvent.amount) || 0));
  const sigPrice =
    explicitSigPrice > 0
      ? explicitSigPrice
      : inventorySigPrice > 0
        ? inventorySigPrice
        : fallbackAmountSigPrice;
  const newDonor: Donor = {
    id: processedEvent.id,
    name: normalizeAnonymousDonorDisplayName(
      evAny.displayName || processedEvent.donorName
    ),
    donorName: processedEvent.donorName,
    amount: Math.max(0, Math.round(Number(processedEvent.amount) || 0)),
    memberId: processedEvent.memberId,
    at: toEpochMs(String(processedEvent.at || "")),
    target: processedEvent.target || "toon",
    ...(String(processedEvent.message || "").trim()
      ? { message: String(processedEvent.message).trim() }
      : {}),
    ...(processedEvent.hsPushDir === "left" ||
    processedEvent.hsPushDir === "right" ||
    processedEvent.hsPushDir === "split"
      ? { hsPushDir: processedEvent.hsPushDir }
      : {}),
    /**
     * ✅ 2026-09-11 Hotfix P0 Bug #5: 계좌 다건이체 10건 90% 누락 원천 봉쇄 (핵심!)
     *  applyDonationToAppState 진입 단계부터 8가지 Strong 식별자/메타 필드를 절대 소실시키지 않고 원본 그대로 Donor 객체에 forward.
     *  이전엔 이 필드들이 전부 drop 되어 Fix #3 (normalizeDonorsArray 복사) / Fix #4 (hasTwinInMerged early exit) 이 아무 소용 없었음.
     *  donorKey / externalId / provider / primaryKey / displayName / rawId / rawHash / donorName 이 8가지를 끝까지 유지 →
     *    → pipeline dedupe → shrink guard → normalize → 저장 까지 Strong uniqueness 가 깨지지 않음
     */
    ...(String(evAny.externalId || "").trim()
      ? { externalId: String(evAny.externalId).trim() }
      : {}),
    ...(evAny.donorKey !== undefined && evAny.donorKey !== null && String(evAny.donorKey).trim() !== ""
      ? { donorKey: typeof evAny.donorKey === "number" ? evAny.donorKey : String(evAny.donorKey) }
      : {}),
    ...(evAny.primaryKey !== undefined && evAny.primaryKey !== null && String(evAny.primaryKey).trim() !== ""
      ? { primaryKey: typeof evAny.primaryKey === "number" ? evAny.primaryKey : String(evAny.primaryKey) }
      : {}),
    ...(String(evAny.provider || "").trim()
      ? { provider: String(evAny.provider).trim() }
      : {}),
    ...(String(evAny.displayName || "").trim()
      ? { displayName: String(evAny.displayName).trim() }
      : {}),
    ...(String(evAny.rawId || "").trim()
      ? { rawId: String(evAny.rawId).trim() }
      : {}),
    ...(String(evAny.rawHash || "").trim()
      ? { rawHash: String(evAny.rawHash).trim() }
      : {}),
    ...((evAny as { memberAutoAssigned?: boolean }).memberAutoAssigned
      ? { memberAutoAssigned: true as const }
      : {}),
    ...(sigPrice > 0 ? { sigPrice } : {}),
    ...(evAny.isSigCredit || sigPrice > 0 ? { isSigCredit: true as const } : {}),
    ...(matchedSigName ? { matchedSigName } : {}),
    ...(isRandom ? { isRandomSig: true as const } : {}),
    ...(actualSigName ? { actualSigName } : {}),
    ...(String(processedEvent.rouletteLabel || "").trim()
      ? { rouletteLabel: String(processedEvent.rouletteLabel).trim() }
      : {}),
    ...(String(processedEvent.rouletteTierName || "").trim()
      ? { rouletteTierName: String(processedEvent.rouletteTierName).trim() }
      : {}),
    ...(processedEvent.rouletteContributionMultiplier !== undefined &&
    Number.isFinite(Number(processedEvent.rouletteContributionMultiplier))
      ? { rouletteContributionMultiplier: Number(processedEvent.rouletteContributionMultiplier) }
      : {}),
  };
  const atMs = toEpochMs(String(processedEvent.at || ""));
  const formulaState = mergeContributionFormulaIntoState(currentState, processedEvent);
  const { formula, contributionPoints } = resolveApplyContributionContext(
    formulaState,
    processedEvent,
    newDonor.amount,
    newDonor.target as "account" | "toon"
  );

  const syncMode = currentState.donationSyncMode || "mealBattle";
  const mealRaw = mealBattleUsesRawDonationScore(currentState.mealBattle);
  const mealDonorValue = Math.max(
    0,
    resolveBattleDonationValue(
      { ...newDonor, at: atMs, contributionPoints },
      resolveMealBattleScoreOptions(currentState.mealBattle, formula)
    )
  );
  const mealParticipants =
    syncMode === "mealBattle"
      ? applyMealBattleDonationToParticipants(
          currentState.mealBattle?.participants || [],
          newDonor.memberId,
          mealDonorValue,
          1,
          atMs,
          mealRaw
        )
      : currentState.mealBattle?.participants || [];

  const now = Date.now();
  const existingDonors = currentState.donors || [];
  if (
    existingDonors.some(
      (d) => String(d.id || "").trim() === String(newDonor.id || "").trim()
    )
  ) {
    return { ok: false, reason: "duplicate", event: rawEvent };
  }
  const updatedState = syncMemberTotalsFromDonors({
    ...currentState,
    contributionFormula: formula,
    donors: dedupeDonorRows([
      ...existingDonors,
      {
        /**
         * ✅ 2026-09-11 Hotfix P0 Bug #5: 계좌 다건이체 10건 90% 누락 원천 봉쇄 (두번째 장소)
         *  newDonor 에 이미 복사해둔 8가지 Strong 필드(donorKey/externalId/provider/donorName/primaryKey/displayName/rawId/rawHash) 를
         *  전부 ...newDonor 로 spread 해서 donors 배열 적재 단계에서도 절대 소실되지 않도록 함.
         *  이전: 일부 필드(id/name/amount/memberId/at/target) 만 수동으로 나열해서 나머지 Strong 식별자 전부 drop → hasTwinInMerged 오판 유발
         */
        ...newDonor,
        at: atMs,
        contributionPoints,
      },
    ]),
    mealBattle: {
      ...currentState.mealBattle,
      participants: mealParticipants,
    },
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  });

  return {
    ok: true,
    state: updatedState,
    event: { ...processedEvent, memberId: processedEvent.memberId, status: "processed" },
  };
}

export function revertDonationFromAppState(
  currentState: AppState,
  donorId: string,
  opts?: { hardDeleteRow?: boolean }
): AppState | null {
  const donor = (currentState.donors || []).find((d) => d.id === donorId);
  if (!donor) return null;
  if (isDonorExcludedFromDonationTotals(donor) && !opts?.hardDeleteRow) return null;

  const field = resolveEffectiveDonorTarget(donor);
  const amount = Math.max(0, Math.round(Number(donor.amount) || 0));
  const atMs = Number.isFinite(Number(donor.at))
    ? Math.max(0, Math.floor(Number(donor.at)))
    : Date.now();
  const formula = normalizeContributionFormula(currentState.contributionFormula);
  const storedPoints = Number(donor.contributionPoints);
  const overridePoints =
    Number.isFinite(storedPoints) && storedPoints >= 0
      ? Math.round(storedPoints)
      : computeContributionPoints(amount, field as "account" | "toon", formula);

  const syncMode = currentState.donationSyncMode || "mealBattle";
  const mealRaw = mealBattleUsesRawDonationScore(currentState.mealBattle);
  const mealRevertValue = Math.max(
    0,
    resolveBattleDonationValue(
      donor,
      resolveMealBattleScoreOptions(currentState.mealBattle, formula)
    )
  );
  const mealParticipants =
    syncMode === "mealBattle" && !isDonorExcludedFromDonationTotals(donor)
      ? applyMealBattleDonationToParticipants(
          currentState.mealBattle?.participants || [],
          donor.memberId,
          mealRevertValue,
          -1,
          atMs,
          mealRaw
        )
      : currentState.mealBattle?.participants || [];

  const now = Date.now();
  const idStr = String(donorId);
  const nameStr = String(donor.name || donorId);
  const memberIdStr = String(donor.memberId || "").trim();

  /**
   * ✅ FIX: 삭제 후 hub polling / SSE sync로 donor가 다시 나타나는 버그.
   * 기존: filter(d.id !== donorId) → DB에서 다시 로드하면 복원.
   * 변경: donationExcluded=true 플래그 마킹 + 기여도에서 제외.
   *       dedupe pipeline에서 preferred.donationExcluded || fallback.donationExcluded로 merge 유지되므로
   *       허브 sync·Redis 폴링·daily log restore 어디서 와도 영구적으로 집계 제외됨.
   * opts.hardDeleteRow=true 인 경우만 과거 호환성 위해 filter 삭제 유지.
   */
  const nextDonors: Donor[] = opts?.hardDeleteRow
    ? (currentState.donors || []).filter((d) => d.id !== donorId)
    : (currentState.donors || []).map((d): Donor => {
        if (d.id !== donorId) return d;
        return { ...(d as Donor), donationExcluded: true };
      });

  /** ✅ FIX: contributionLogs cleanup · 삭제 donor와 관련된 +delta 추가 로그를 함께 제거 (로그 오염 방지)
   * 1. donorId를 직접 참조하는 로그 (apply:{donorId} / revert:{donorId} / reassign:*:{donorId}:*)
   * 2. 동일 memberId + 동일 overridePoints amount + delta+1 인 추가 로그에서 1개 제거 (best-effort 페어 매칭)
   */
  let nextContributionLogs = [...(currentState.contributionLogs || [])];
  const removedLogIds: string[] = [];
  const directMatchRegex = new RegExp(`:(?:apply|revert|reassign)(?::[^:]*)*:${idStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?::|$)`);
  nextContributionLogs = nextContributionLogs.filter((log) => {
    const matchDirect =
      directMatchRegex.test(log.id) ||
      Boolean(log.note && (log.note.includes(`donor ${nameStr}`) || log.note.includes(`donor ${idStr}`)));
    if (matchDirect) {
      if (log.id) removedLogIds.push(String(log.id));
      return false;
    }
    return true;
  });
  if (overridePoints > 0 && memberIdStr && !isDonorExcludedFromDonationTotals(donor)) {
    let consumed = false;
    nextContributionLogs = nextContributionLogs.filter((log) => {
      if (consumed) return true;
      if (
        !log.isZubzubBonus &&
        log.memberId === memberIdStr &&
        log.delta === (1 as const) &&
        Math.abs(Number(log.amount) - overridePoints) < 0.5
      ) {
        consumed = true;
        if (log.id) removedLogIds.push(String(log.id));
        return false;
      }
      return true;
    });
    /** delta:-1 revert push는 이제 불필요 (donationExcluded로 집계에서 이미 제외 & 멤버 합계 차감 직접 적용) */
  }

  const positions = currentState.memberPositions || null;
  const isOperating = (mid: string) =>
    isOperatingSettlementMember(
      (currentState.members || []).find((m) => m.id === mid) || {
        id: mid,
        name: "",
        operating: false,
      },
      positions
    );

  const members = (currentState.members || []).map((member) => {
    if (String(member.id) !== memberIdStr) return member;
    if (isOperating(member.id) || isDonorExcludedFromDonationTotals(donor)) return member;
    const fallbackContrib = Math.max(0, Number(member.contribution) || 0);
    const contribution = Math.max(0, fallbackContrib - overridePoints);
    const targetField = field === "toon" ? "toon" : "account";
    const oldTarget = Math.max(0, Number(member[targetField] as number | undefined) || 0);
    const target = Math.max(0, oldTarget - amount);
    return { ...member, contribution, [targetField]: target };
  });

  return {
    ...currentState,
    donors: nextDonors,
    contributionLogs: nextContributionLogs,
    ...(removedLogIds.length > 0
      ? {
          deletedContributionLogIds: mergeDeletedContributionLogIds(
            currentState.deletedContributionLogIds,
            removedLogIds
          ),
        }
      : {}),
    members,
    mealBattle: {
      ...currentState.mealBattle,
      participants: mealParticipants,
    },
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  };
}

export function normalizeDonationId(raw?: string): string {
  let id = String(raw || "").trim();
  if (!id) return "";
  let prev = "";
  while (prev !== id) {
    prev = id;
    id = donationHubIdentity(id);
    id = id
      .replace(/^(ingest|toona|account|din|hub|poll|dinpush|push|din_ingest|din_hub):/i, "")
      .replace(/^(toonation|bank|other|toon|투네):/i, "")
      .replace(/^(din|hub|self|sms|ws|test|fp):/i, "")
      .replace(/::[a-z0-9_-]+$/i, "");
  }
  return id;
}

export function isSameDonationId(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const strA = String(a).trim();
  const strB = String(b).trim();
  if (!strA || !strB) return false;
  if (strA === strB) return true;
  if (strA.toLowerCase() === strB.toLowerCase()) return true;
  const normA = normalizeDonationId(strA).toLowerCase();
  const normB = normalizeDonationId(strB).toLowerCase();
  return Boolean(normA && normB && normA === normB);
}

export function isDonorMatchingId(
  donor: { id: string; externalId?: string },
  targetId: string
): boolean {
  if (!donor || !targetId) return false;
  const tid = String(targetId).trim();
  if (!tid) return false;
  if (donor.id === tid || (donor.externalId && donor.externalId === tid)) return true;
  if (isSameDonationId(donor.id, tid)) return true;
  if (donor.externalId && isSameDonationId(donor.externalId, tid)) return true;
  return false;
}

export function reassignDonorMemberInAppState(
  currentState: AppState,
  donorId: string,
  nextMemberId: string
): AppState | null {
  const targetMemberId = String(nextMemberId || "").trim();
  if (!targetMemberId) return null;
  if (!(currentState.members || []).some((m) => m.id === targetMemberId)) return null;

  const idStr = String(donorId || "").trim();
  if (!idStr) return null;

  const donor = (currentState.donors || []).find((d) => isDonorMatchingId(d, idStr));
  const zubzubLog = !donor
    ? (currentState.contributionLogs || []).find(
        (l) =>
          l.isZubzubBonus &&
          (l.id === idStr ||
            l.zubzubQueueId === idStr ||
            (l.zubzubQueueId && idStr.endsWith(l.zubzubQueueId)) ||
            l.id === "zubzub_bonus_" + idStr ||
            (idStr.startsWith("zubzub_bonus_") && l.zubzubQueueId === idStr.replace(/^zubzub_bonus_/, "")))
      )
    : null;

  if (!donor && !zubzubLog) return null;

  const prevMemberId = String(donor ? donor.memberId : zubzubLog?.memberId || "").trim();
  const isConfirmingAutoAssigned = Boolean(donor?.memberAutoAssigned);
  if (prevMemberId === targetMemberId && !isConfirmingAutoAssigned) return null;

  const amount = donor ? Math.max(0, Math.round(Number(donor.amount) || 0)) : 0;
  const donorSigPrice = donor
    ? Math.max(0, Math.round(Number(donor.sigPrice || donor.contributionPoints) || 0))
    : 0;
  const atMs = donor && Number.isFinite(Number(donor.at))
    ? Math.max(0, Math.floor(Number(donor.at)))
    : Date.now();
  const syncMode = currentState.donationSyncMode || "mealBattle";
  const mealRaw = mealBattleUsesRawDonationScore(currentState.mealBattle);
  let mealParticipants = currentState.mealBattle?.participants || [];

  const mealReassignValue = donor
    ? Math.max(
        0,
        resolveBattleDonationValue(
          donor,
          resolveMealBattleScoreOptions(currentState.mealBattle, currentState.contributionFormula)
        )
      )
    : 0;
  if (donor && syncMode === "mealBattle" && mealReassignValue > 0 && !isDonorExcludedFromDonationTotals(donor) && prevMemberId !== targetMemberId) {
    if (prevMemberId) {
      mealParticipants = applyMealBattleDonationToParticipants(
        mealParticipants,
        prevMemberId,
        mealReassignValue,
        -1,
        atMs,
        mealRaw
      );
    }
    mealParticipants = applyMealBattleDonationToParticipants(
      mealParticipants,
      targetMemberId,
      mealReassignValue,
      1,
      atMs,
      mealRaw
    );
  }

  const linkedQueueIds = new Set<string>();
  const linkedLogIds = new Set<string>();

  if (donor) {
    if (donor.claimedZubzubQueueId) linkedQueueIds.add(donor.claimedZubzubQueueId);
    if (donor.zubzubQueueId) linkedQueueIds.add(donor.zubzubQueueId);
    if (donor.id.startsWith("zubzub_bonus_")) {
      const qId = donor.id.replace(/^zubzub_bonus_/, "").trim();
      if (qId) linkedQueueIds.add(qId);
    }
    for (const item of currentState.zubzubWaitingItems || []) {
      if (
        isDonorMatchingId(donor, String(item.claimedDonationId || "")) ||
        isDonorMatchingId(donor, String(item.triggerDonationId || ""))
      ) {
        linkedQueueIds.add(item.id);
      }
    }
    for (const log of currentState.contributionLogs || []) {
      if (!log.isZubzubBonus) continue;
      const matchesExplicit =
        (log.claimedDonationId && isDonorMatchingId(donor, log.claimedDonationId)) ||
        (donor.claimedZubzubQueueId && log.zubzubQueueId === donor.claimedZubzubQueueId) ||
        (donor.zubzubQueueId && log.zubzubQueueId === donor.zubzubQueueId) ||
        (log.zubzubQueueId && linkedQueueIds.has(log.zubzubQueueId)) ||
        log.id === "zubzub_bonus_" + donor.id ||
        (donor.externalId && log.id === "zubzub_bonus_" + donor.externalId);

      if (matchesExplicit) {
        linkedLogIds.add(log.id);
        if (log.zubzubQueueId) linkedQueueIds.add(log.zubzubQueueId);
      }
    }
    // Heuristic link for historical data without explicit claimedDonationId
    if (linkedLogIds.size === 0 && (amount > 0 || donorSigPrice > 0)) {
      const donorAt = Number(donor.at) || 0;
      let bestCandidate: ContributionLog | null = null;
      let minDiff = Infinity;
      for (const log of currentState.contributionLogs || []) {
        if (!log.isZubzubBonus) continue;
        if (log.memberId !== prevMemberId) continue;
        const matchesPrice =
          (donorSigPrice > 0 && (
            log.baseSigPrice === donorSigPrice ||
            log.amount === donorSigPrice ||
            (log.multiplier && log.amount === donorSigPrice * (log.multiplier - 1))
          )) ||
          log.baseSigPrice === amount ||
          log.amount === amount ||
          (log.multiplier && log.amount === amount * (log.multiplier - 1)) ||
          (log.baseSigPrice && amount > 0 && amount % log.baseSigPrice === 0);

        const logAt = Number(log.at) || 0;
        const diff = donorAt > 0 && logAt > 0 ? Math.abs(logAt - donorAt) : 0;
        const matchesTime = donorAt === 0 || logAt === 0 || diff < 600000;
        if (matchesPrice && matchesTime) {
          if (diff < minDiff) {
            minDiff = diff;
            bestCandidate = log;
          }
        }
      }
      if (bestCandidate) {
        linkedLogIds.add(bestCandidate.id);
        if (bestCandidate.zubzubQueueId) linkedQueueIds.add(bestCandidate.zubzubQueueId);
      }
    }
  } else if (zubzubLog) {
    linkedLogIds.add(zubzubLog.id);
    if (zubzubLog.zubzubQueueId) linkedQueueIds.add(zubzubLog.zubzubQueueId);
  }

  const now = Date.now();
  const directMatchRegex = donor
    ? new RegExp(
        ":(?:apply|revert|reassign)(?::[^:]*)*:" + idStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?::|$)"
      )
    : null;

  const nextContributionLogs = (currentState.contributionLogs || [])
    .filter((log) => !directMatchRegex || !directMatchRegex.test(log.id))
    .map((log) => {
      if (
        log.isZubzubBonus &&
        (linkedLogIds.has(log.id) ||
          (log.zubzubQueueId && linkedQueueIds.has(log.zubzubQueueId)) ||
          (donor && (
            (log.claimedDonationId && isDonorMatchingId(donor, log.claimedDonationId)) ||
            (donor.claimedZubzubQueueId && log.zubzubQueueId === donor.claimedZubzubQueueId)
          )))
      ) {
        return {
          ...log,
          memberId: targetMemberId,
          ...(donor ? { claimedDonationId: donor.id } : {}),
        };
      }
      return log;
    });

  const nextDonors = (currentState.donors || []).map((d) => {
    if (donor && (d.id === donor.id || isDonorMatchingId(d, donor.id))) {
      return {
        ...d,
        memberId: targetMemberId,
        memberAutoAssigned: false,
        memberIdEditAt: now,
        ...(linkedQueueIds.size > 0 && !d.claimedZubzubQueueId
          ? { claimedZubzubQueueId: [...linkedQueueIds][0] }
          : {}),
      };
    }
    if (
      d.isZubzubBonus &&
      (linkedLogIds.has(d.id) ||
        (d.zubzubQueueId && linkedQueueIds.has(d.zubzubQueueId)) ||
        (donor && (
          (d.claimedDonationId && isDonorMatchingId(donor, d.claimedDonationId)) ||
          (donor.claimedZubzubQueueId && d.zubzubQueueId === donor.claimedZubzubQueueId)
        )))
    ) {
      return { ...d, memberId: targetMemberId, memberIdEditAt: now };
    }
    return d;
  });

  const nextWaitingItems = (currentState.zubzubWaitingItems || []).map((item) => {
    if (
      linkedQueueIds.has(item.id) ||
      (donor && (
        isDonorMatchingId(donor, String(item.claimedDonationId || "")) ||
        isDonorMatchingId(donor, String(item.triggerDonationId || ""))
      ))
    ) {
      return { ...item, claimedByMemberId: targetMemberId };
    }
    return item;
  });

  return syncMemberTotalsFromDonors({
    ...currentState,
    contributionLogs: nextContributionLogs,
    donors: nextDonors,
    zubzubWaitingItems: nextWaitingItems,
    mealBattle: {
      ...currentState.mealBattle,
      participants: mealParticipants,
    },
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  });
}

export function updateDonorMessageInAppState(
  currentState: AppState,
  donorId: string,
  message: string
): AppState | null {
  const id = String(donorId || "").trim();
  if (!id) return null;
  const donor = (currentState.donors || []).find((d) => d.id === id);
  if (!donor) return null;
  const trimmed = String(message || "").trim();
  const prev = String(donor.message || "").trim();
  if (trimmed === prev) return null;
  const now = Date.now();
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (d.id !== id) return d;
    if (!trimmed) {
      const { message: _drop, ...rest } = d;
      return { ...rest, donorMessageEditAt: now } as Donor;
    }
    return { ...d, message: trimmed, donorMessageEditAt: now };
  });
  return {
    ...currentState,
    donors: nextDonors,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  };
}

export function updateDonorNameInAppState(
  currentState: AppState,
  donorId: string,
  name: string
): AppState | null {
  const id = String(donorId || "").trim();
  if (!id) return null;
  const donor = (currentState.donors || []).find((d) => d.id === id);
  if (!donor) return null;
  const raw = String(name || "").trim();
  const nextName = raw || "무명";
  const prev = String(donor.name || "").trim() || "무명";
  if (nextName === prev) return null;
  const now = Date.now();
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (d.id !== id) return d;
    return {
      ...d,
      name: nextName,
      donorNameEditAt: now,
      donorNameLastEditedBy: "user",
    };
  });
  return {
    ...currentState,
    donors: nextDonors,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  };
}

export function updateDonorTargetInAppState(
  currentState: AppState,
  donorId: string,
  nextTarget: "toon" | "account"
): AppState | null {
  const id = String(donorId || "").trim();
  if (!id) return null;
  const donor = (currentState.donors || []).find((d) => d.id === id);
  if (!donor) return null;
  const prevTarget = resolveEffectiveDonorTarget(donor);
  if (prevTarget === nextTarget) return null;
  const now = Date.now();
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (d.id !== id) return d;
    const dAny = d as Donor & { isSigCredit?: boolean; sigPrice?: number; rouletteContributionMultiplier?: number };
    const shouldRecomputeContrib =
      !dAny.isSigCredit &&
      dAny.sigPrice === undefined &&
      typeof d.contributionPoints === "number";
    const multRaw = Number(dAny.rouletteContributionMultiplier);
    const mult =
      dAny.rouletteContributionMultiplier !== undefined && Number.isFinite(multRaw) && multRaw >= 0
        ? multRaw
        : 1;
    return {
      ...d,
      target: nextTarget,
      ...(shouldRecomputeContrib
        ? {
            contributionPoints: Math.max(
              0,
              Math.round(
                computeContributionPoints(
                  d.amount,
                  nextTarget,
                  currentState.contributionFormula
                ) * mult
              )
            ),
          }
        : {}),
    };
  });
  return syncMemberTotalsFromDonors({
    ...currentState,
    donors: nextDonors,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  });
}

export function updateDonorHsPushDirInAppState(
  currentState: AppState,
  donorId: string,
  hsPushDir: "left" | "right" | "split" | null
): AppState | null {
  const id = String(donorId || "").trim();
  if (!id) return null;
  const donor = (currentState.donors || []).find((d) => d.id === id);
  if (!donor) return null;
  const prev = donor.hsPushDir || null;
  const nextDir =
    hsPushDir === "left" || hsPushDir === "right" || hsPushDir === "split"
      ? hsPushDir
      : null;
  if (prev === nextDir) return null;
  const now = Date.now();
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (d.id !== id) return d;
    if (!nextDir) {
      const { hsPushDir: _drop, ...rest } = d;
      return rest as Donor;
    }
    return { ...d, hsPushDir: nextDir };
  });
  return {
    ...currentState,
    donors: nextDonors,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  };
}

export function applyManualHsPushDirChange(
  currentState: AppState,
  donorId: string,
  nextDir: "left" | "right" | "split" | "system"
): AppState | null {
  const settings = normalizeHighSocietySettings(currentState.highSocietySettings);
  if (!settings.enabled) return null;

  const id = String(donorId || "").trim();
  if (!id) return null;
  const donor = (currentState.donors || []).find((d) => d.id === id);
  if (!donor) return null;

  const systemDir = resolveSystemMiddlePushDir(settings);
  const wantOverride =
    nextDir !== "system" &&
    (nextDir === "left" || nextDir === "right" || nextDir === "split") &&
    nextDir !== systemDir
      ? nextDir
      : null;

  const prev = donor.hsPushDir || null;
  if (prev === wantOverride) return null;

  const now = Date.now();
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (d.id !== id) return d;
    const { hsPushDir: _drop, ...rest } = d;
    if (!wantOverride) return rest as Donor;
    return { ...rest, hsPushDir: wantOverride };
  });

  return {
    ...currentState,
    donors: nextDonors,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  };
}

export function applyManualHsTerritoryExcludedChange(
  currentState: AppState,
  donorId: string,
  excluded: boolean
): AppState | null {
  const settings = normalizeHighSocietySettings(currentState.highSocietySettings);
  if (!settings.enabled) return null;

  const id = String(donorId || "").trim();
  if (!id) return null;
  const donor = (currentState.donors || []).find((d) => d.id === id);
  if (!donor) return null;

  const wantExcluded = Boolean(excluded);
  if (
    !wantExcluded &&
    !isDonationAmountEligibleForHighSocietyTerritory(
      Math.max(0, Number(donor.amount) || 0)
    )
  ) {
    return null;
  }
  const prevExcluded = !isDonorHsTerritoryIncluded(donor);
  if (prevExcluded === wantExcluded) return null;

  const now = Date.now();
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (d.id !== id) return d;
    if (wantExcluded) return { ...d, hsTerritoryExcluded: true };
    return { ...d, hsTerritoryExcluded: false };
  });

  return {
    ...currentState,
    donors: nextDonors,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  };
}

export function clearAllDonorHsPushDirs(currentState: AppState): AppState {
  let changed = false;
  const nextDonors = (currentState.donors || []).map((d): Donor => {
    if (!d.hsPushDir) return d;
    changed = true;
    const { hsPushDir: _drop, ...rest } = d;
    return rest as Donor;
  });
  if (!changed) return currentState;
  return {
    ...currentState,
    donors: nextDonors,
    updatedAt: Date.now(),
  };
}
