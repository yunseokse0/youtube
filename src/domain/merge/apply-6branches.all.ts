import {
  DEFAULT_DONOR_RANKINGS_FULL_THEME,
  filterDonorsAfterSettlementReset,
  hasMeaningfulMemberRoster,
  isDefaultLikeDonorRankingsTheme,
  isIntentionalDonorListShrink,
  mergeMemberPositions,
  normalizeDonorsArray,
  pickOverlayPresetsPreferCustom,
  shouldBlockAccidentalEmptyOverwrite,
} from "@/lib/state";
import type { AppState, Donor, Member } from "@/types";
import {
  mergeDonorRowFields,
  dedupeDonorRows,
  repairMemberTotalsForDonorRoster,
  rosterDonorMatchScore,
  syncMemberTotalsFromDonors,
  syncAndRepairMemberTotals,
} from "@/lib/donation/apply-donation-state";
import { donorRowDedupeKey } from "@/domain/dedupe/donation-dedupe.pipeline";
import { isGroupSplitPartDonor } from "@/lib/donation/group-split-donation";
import { recalculateMealParticipantScoresFromDonors } from "@/lib/battle-donation-sync";
import {
  mergeContributionLogsUnion,
  mergeDeletedContributionLogIds,
} from "@/lib/contribution-log-merge";

export { rosterDonorMatchScore } from "@/lib/donation/apply-donation-state";

/** 후원 persist 는 상류사회 영토를 쓰지 않는다. 서버에 있는 영토·기록부를 그대로 둔다. */
export function preserveExistingHighSocietyTerritory(
  next: AppState,
  existing: AppState | null | undefined
): AppState {
  if (!existing) return next;
  return {
    ...next,
    highSocietySettings: existing.highSocietySettings,
    territoryLogs: existing.territoryLogs,
    deletedTerritoryLogIds: existing.deletedTerritoryLogIds,
  };
}

/**
 * ✅ 2026-09-08 hotfix-6-10-9 Fix F: donorMap stable map-key 생성
 *  [버그 원인] mergeDonationApplyBase L72 `donorMap.set(d.id, d)` 에서
 *            DIN 허브 id undefined 후원이 3건 이상 들어오면 d.id = undefined 3건 전부가 동일 키 "undefined" 로 덮어써짐
 *            → freshDonors 3건 + hintDonors 1건 입력시 최종 1건만 남고 나머지 3건 소실
 *            → 이후 dedupe Shrink Guard false-positive append 로 "새 후원 1건 추가시 기존 후원 1건이 복제되어 총 2건 추가" 증상 발현
 *  [해결] donorMap key 선정 우선순위:
 *    1. donorRowDedupeKey(d) — 6-6 ID ONLY bucket key 강한 ID 우선 사용
 *    2. 만약 key 가 여전히 공백("") 이면: `fixf-${listIdx}-${rowIdx}-${rnd4hex}` 개별 고유 키 강제 부여
 *    => 어떤 경우에도 서로 다른 donor row가 동일 key로 덮어써지지 않음 보장!
 */
function _fixfRnd4hex(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const b = new Uint8Array(2);
      crypto.getRandomValues(b);
      return (((b[0] << 8) | b[1]) >>> 0).toString(16).padStart(4, "0");
    }
  } catch (_) { /* empty */ }
  return Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0");
}
function donorStableMapKey(d: Donor | undefined | null, listIdx: number, rowIdx: number): string {
  if (!d) return `fixf-null-${listIdx}-${rowIdx}-${_fixfRnd4hex()}`;
  try {
    if (typeof donorRowDedupeKey === "function") {
      const k = String(donorRowDedupeKey(d as any) || "").trim();
      if (k) return k;
    }
  } catch (_) { /* ignore */ }
  const rawId = String((d as any).id || "").trim();
  if (rawId) return rawId;
  return `fixf-empty-${listIdx}-${rowIdx}-${_fixfRnd4hex()}`;
}
function donorAtEpochMs_mini(d: any): number {
  if (!d || d.at === undefined || d.at === null || d.at === "") return 0;
  if (typeof d.at === "number") { const r = Math.round(d.at); return Number.isFinite(r) ? r : 0; }
  if (typeof d.at === "string") {
    let p = Date.parse(d.at);
    if (!Number.isFinite(p) || p === 0) { if (/^\d+$/.test(d.at) || /^\d+\.\d+$/.test(d.at)) p = Math.round(Number(d.at)); }
    return Number.isFinite(p) ? p : 0;
  }
  return 0;
}

/** 단체짠 split·원본 행이 incoming 쪽에서 빠져도 union 에 남게 보강 */
function unionGroupSplitDonorsIntoMap(
  donorMap: Map<string, Donor>,
  ...lists: Donor[][]
): void {
  for (let li = 0; li < lists.length; li++) {
    const list = lists[li];
    for (let ri = 0; ri < list.length; ri++) {
      const d = list[ri];
      if (!isGroupSplitPartDonor(d) && !d.groupSplitSource) continue;
      const k = donorStableMapKey(d, 100 + li, ri);
      const prev = donorMap.get(k);
      donorMap.set(k, prev ? mergeDonorRowFields(d, prev) : d);
    }
  }
}

/** split 행 memberId 가 로스터에 얼마나 매칭되는지 — 동점 로스터 선택용 */
function groupSplitRosterMatchScore(
  members: Member[] | null | undefined,
  donors: Donor[] | null | undefined
): number {
  const ids = new Set((members || []).map((m) => String(m.id || "").trim()).filter(Boolean));
  if (ids.size === 0) return 0;
  let score = 0;
  for (const d of donors || []) {
    if (!isGroupSplitPartDonor(d)) continue;
    const mid = String(d.memberId || "").trim();
    if (!mid || !ids.has(mid)) continue;
    score += Math.max(0, Math.round(Number(d.amount) || 0));
  }
  return score;
}

/**
 * 후원 반영 — 서버 GET(빈 donors·placeholder)이 관리자 화면 stateRef 를 덮지 않게 병합.
 * id 기준 union, 동일 id는 hint(화면) 우선.
 * 멤버 금액은 병합된 donors 기준으로 재계산(힌트 멤버가 최신 후원을 덮어쓰지 않게).
 * 로스터는 donors.memberId 매칭 점수가 높은 쪽을 씀(서버·화면 id 불일치 시 엑셀 0 방지).
 */
export function mergeDonationApplyBase(
  fresh: AppState | null | undefined,
  hint: AppState | null | undefined
): AppState | null {
  if (!hint && !fresh) return null;
  if (!fresh) return hint ?? null;
  if (!hint) return fresh;

  const freshDonors = normalizeDonorsArray(fresh.donors);
  const hintDonors = normalizeDonorsArray(hint.donors);
  const donorMap = new Map<string, (typeof freshDonors)[number]>();
  // ✅ Fix 6-10-9 Fix F: donorMap key = donorStableMapKey (donorRowDedupeKey 우선 → empty시 개별 고유키 부여)
  //    → 이전: d.id 직접 → id undefined donor 3건이 전부 key=undefined 로 덮어써져 1개만 남던 Bug 해소
  for (let ri = 0; ri < freshDonors.length; ri++) donorMap.set(donorStableMapKey(freshDonors[ri], 0, ri), freshDonors[ri]);
  for (let ri = 0; ri < hintDonors.length; ri++) {
    const d = hintDonors[ri];
    const k = donorStableMapKey(d, 1, ri);
    const prev = donorMap.get(k);
    donorMap.set(k, prev ? mergeDonorRowFields(prev, d) : d);
  }
  unionGroupSplitDonorsIntoMap(donorMap, freshDonors, hintDonors);
  const mergedDonors = dedupeDonorRows(Array.from(donorMap.values())).sort((a, b) => donorAtEpochMs_mini(b) - donorAtEpochMs_mini(a));

  const hintStrong = hasMeaningfulMemberRoster(hint);
  const freshStrong = hasMeaningfulMemberRoster(fresh);
  const hintScore = rosterDonorMatchScore(hint.members, mergedDonors);
  const freshScore = rosterDonorMatchScore(fresh.members, mergedDonors);
  let useHintRoster = false;
  if (hintStrong && !freshStrong) useHintRoster = true;
  else if (!hintStrong && freshStrong) useHintRoster = false;
  else if (hintStrong && freshStrong) {
    if (hintScore > freshScore) useHintRoster = true;
    else if (freshScore > hintScore) useHintRoster = false;
    else {
      const hintSplitScore = groupSplitRosterMatchScore(hint.members, mergedDonors);
      const freshSplitScore = groupSplitRosterMatchScore(fresh.members, mergedDonors);
      if (hintSplitScore > freshSplitScore) useHintRoster = true;
      else if (freshSplitScore > hintSplitScore) useHintRoster = false;
      else {
        const hintHasSplits = hintDonors.some(
          (d) => isGroupSplitPartDonor(d) || d.groupSplitSource
        );
        const freshHasSplits = freshDonors.some(
          (d) => isGroupSplitPartDonor(d) || d.groupSplitSource
        );
        if (hintHasSplits && !freshHasSplits) useHintRoster = true;
        else if (freshHasSplits && !hintHasSplits) useHintRoster = false;
        else useHintRoster = hintScore >= freshScore;
      }
    }
  }
  const rosterBase = useHintRoster ? hint : fresh;

  const donorRankingsTheme =
    !isDefaultLikeDonorRankingsTheme(hint.donorRankingsTheme) &&
    isDefaultLikeDonorRankingsTheme(fresh.donorRankingsTheme)
      ? hint.donorRankingsTheme
      : (hint.donorRankingsTheme ?? fresh.donorRankingsTheme);
  const donorRankingsFullTheme =
    !isDefaultLikeDonorRankingsTheme(hint.donorRankingsFullTheme, DEFAULT_DONOR_RANKINGS_FULL_THEME) &&
    isDefaultLikeDonorRankingsTheme(fresh.donorRankingsFullTheme, DEFAULT_DONOR_RANKINGS_FULL_THEME)
      ? hint.donorRankingsFullTheme
      : (hint.donorRankingsFullTheme ?? fresh.donorRankingsFullTheme);

  const effectiveResetAt = Math.max(
    Number(fresh.settlementResetAt || 0),
    Number(hint?.settlementResetAt || 0),
    Number(fresh.intentionalDonationClearAt || 0),
    Number(hint?.intentionalDonationClearAt || 0)
  );
  const { contributionLogs: mergedContributionLogs, deletedContributionLogIds: deletedLogIdsList } =
    mergeContributionLogsUnion({
      primaryLogs: Array.isArray(fresh.contributionLogs) ? fresh.contributionLogs : [],
      secondaryLogs: Array.isArray(hint?.contributionLogs) ? hint!.contributionLogs : [],
      deletedIds: mergeDeletedContributionLogIds(
        fresh.deletedContributionLogIds,
        hint?.deletedContributionLogIds
      ),
      resetAtMs: effectiveResetAt,
    });

  const merged: AppState = {
    ...hint,
    ...fresh,
    contributionLogs: mergedContributionLogs,
    deletedContributionLogIds: deletedLogIdsList,
    members: rosterBase.members,
    memberPositions: mergeMemberPositions(fresh.memberPositions, hint.memberPositions, {
      primaryUpdatedAt: fresh.memberPositionsUpdatedAt,
      fallbackUpdatedAt: hint.memberPositionsUpdatedAt,
    }),
    memberPositionsUpdatedAt:
      Math.max(
        Number(fresh.memberPositionsUpdatedAt || 0),
        Number(hint.memberPositionsUpdatedAt || 0)
      ) || undefined,
    memberPositionMode: fresh.memberPositionMode ?? hint.memberPositionMode,
    rankPositionLabels: fresh.rankPositionLabels !== undefined ? fresh.rankPositionLabels : hint.rankPositionLabels,
    memberCustomCells: fresh.memberCustomCells !== undefined ? fresh.memberCustomCells : hint.memberCustomCells,
    memberCustomHeaderLabel: fresh.memberCustomHeaderLabel !== undefined ? fresh.memberCustomHeaderLabel : hint.memberCustomHeaderLabel,
    rankCustomCells: fresh.rankCustomCells !== undefined ? fresh.rankCustomCells : hint.rankCustomCells,
    customCellMode: fresh.customCellMode !== undefined ? fresh.customCellMode : hint.customCellMode,
    memberRankingMetric: fresh.memberRankingMetric ?? hint.memberRankingMetric,
    showRankColumn: fresh.showRankColumn !== undefined ? fresh.showRankColumn : hint.showRankColumn,
    showRoleColumn: fresh.showRoleColumn !== undefined ? fresh.showRoleColumn : hint.showRoleColumn,
    donationTableOptions:
      fresh.donationTableOptions || hint.donationTableOptions
        ? {
            ...(hint.donationTableOptions || {}),
            ...(fresh.donationTableOptions || {}),
          }
        : undefined,
    donors: mergedDonors,
    mealBattle: fresh.mealBattle ?? hint.mealBattle,
    donationSyncMode: fresh.donationSyncMode ?? hint.donationSyncMode,
    overlayPresets: pickOverlayPresetsPreferCustom(fresh.overlayPresets, hint.overlayPresets),
    donorRankingsTheme,
    donorRankingsFullTheme,
    donorRankingsPresets: hint.donorRankingsPresets?.length
      ? hint.donorRankingsPresets
      : fresh.donorRankingsPresets,
    donorRankingsPresetId: hint.donorRankingsPresetId ?? fresh.donorRankingsPresetId,
    /** hint 가 구 리셋 스탬프면 서버 최신 리셋을 덮어 분배 at 가 필터에 걸림 → max 유지 */
    settlementResetAt:
      Math.max(
        Number(fresh.settlementResetAt || 0),
        Number(hint.settlementResetAt || 0)
      ) || fresh.settlementResetAt || hint.settlementResetAt,
    overlaySettings: {
      ...((fresh.overlaySettings && typeof fresh.overlaySettings === "object"
        ? fresh.overlaySettings
        : {}) as Record<string, unknown>),
      ...((hint.overlaySettings && typeof hint.overlaySettings === "object"
        ? hint.overlaySettings
        : {}) as Record<string, unknown>),
    } as AppState["overlaySettings"],
    updatedAt: Math.max(Number(hint.updatedAt || 0), Number(fresh.updatedAt || 0)) || Date.now(),
    rosterVersion: Math.max(Number(fresh.rosterVersion || 0), Number(hint.rosterVersion || 0)) || undefined,
    donorListVersion: Math.max(Number(fresh.donorListVersion || 0), Number(hint.donorListVersion || 0)) || undefined,
  };
  if (
    (merged.donationSyncMode || "mealBattle") === "mealBattle" &&
    merged.mealBattle?.participants?.some((p) => p.donationLinkActive)
  ) {
    merged.mealBattle = {
      ...merged.mealBattle,
      participants: recalculateMealParticipantScoresFromDonors(
        merged.mealBattle,
        mergedDonors,
        merged
      ),
    };
  }
  return syncAndRepairMemberTotals(merged, fresh, hint);
}

/**
 * donorsAuthoritative 저장 직전 — 빈 GET·지연 스냅샷만으로 엑셀표가 초기화되지 않게
 * 화면 hint·LS·서버 스냅샷 donors 를 union 한다.
 *
 * 중요: `applied`(방금 반영한 상태)를 hint 로 유지하고 sources 는 fresh 로만 쓴다.
 * 예전처럼 merge(applied, emptyApi) 하면 서버 로스터가 hint 가 되어
 * memberId 불일치 시 엑셀 금액이 전부 0 이 된다.
 */
export function enrichStateBeforeAuthoritativeDonationSave(
  applied: AppState,
  sources: Array<AppState | null | undefined>
): AppState {
  let next = applied;
  for (const src of sources) {
    if (!src) continue;
    next = mergeDonationApplyBase(src, next) ?? next;
  }
  return next;
}

/**
 * 정산 리셋(settlementResetAt 상승) 전에는 기존 donors 를 버리지 않고 incoming 과 union.
 * 투네 자동 반영이 수동 계좌 붙여넣기를 덮어쓰는 lost-update 방지.
 * 🔥 2026-09-21 Fix: opts.allowEmptyRosterWipe=true (정산 리셋·수동 초기화) 이면
 *    어떤 경우에도 incoming.donors 를 절대 union 하지 않고 그대로 존중 → donors revive 원봉쇄.
 */
export function mergeStatePreservingDonorsUntilSettlementReset(
  incoming: AppState,
  existing: AppState | null | undefined,
  opts?: { allowEmptyRosterWipe?: boolean }
): AppState {
  if (!existing) return incoming;
  const incomingReset = Number(incoming.settlementResetAt || 0);
  const existingReset = Number(existing.settlementResetAt || 0);
  if (opts?.allowEmptyRosterWipe) {
    const effReset = Math.max(incomingReset, existingReset) || incomingReset || 0;
    const baseDonors = normalizeDonorsArray(incoming.donors);
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(baseDonors, effReset)
      : baseDonors;
    return syncAndRepairMemberTotals({
      ...incoming,
      settlementResetAt: incomingReset > existingReset ? incomingReset : incoming.settlementResetAt,
      donors: filteredDonors,
    });
  }
  if (incomingReset > existingReset) {
    /** stamp만 앞서고 멤버1·2…/빈 후원이면 강제 리셋으로 취급하지 않음 */
    if (shouldBlockAccidentalEmptyOverwrite(existing, incoming)) {
      const effReset = Number(existing.settlementResetAt || 0);
      const baseDonors = normalizeDonorsArray(existing.donors);
      const filteredDonors = effReset > 0
        ? filterDonorsAfterSettlementReset(baseDonors, effReset)
        : baseDonors;
      const { contributionLogs: preservedLogs, deletedContributionLogIds: preservedDeletedIds } =
        mergeContributionLogsUnion({
          primaryLogs: incoming.contributionLogs,
          secondaryLogs: existing.contributionLogs,
          deletedIds: mergeDeletedContributionLogIds(
            incoming.deletedContributionLogIds,
            existing.deletedContributionLogIds
          ),
          resetAtMs: effReset,
        });
      return {
        ...incoming,
        members: existing.members,
        memberPositions: mergeMemberPositions(existing.memberPositions, incoming.memberPositions, {
          primaryUpdatedAt: existing.memberPositionsUpdatedAt,
          fallbackUpdatedAt: incoming.memberPositionsUpdatedAt,
        }),
        memberPositionsUpdatedAt:
          Math.max(
            Number(existing.memberPositionsUpdatedAt || 0),
            Number(incoming.memberPositionsUpdatedAt || 0)
          ) || undefined,
        donors: filteredDonors,
        contributionLogs: preservedLogs,
        ...(preservedDeletedIds.length > 0 ? { deletedContributionLogIds: preservedDeletedIds } : {}),
        settlementResetAt: existing.settlementResetAt,
        updatedAt: Math.max(Number(incoming.updatedAt || 0), Number(existing.updatedAt || 0)) || Date.now(),
      };
    }
    const effReset = incomingReset;
    const baseDonors = normalizeDonorsArray(incoming.donors);
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(baseDonors, effReset)
      : baseDonors;
    return syncAndRepairMemberTotals({
      ...incoming,
      settlementResetAt: effReset,
      donors: filteredDonors,
    });
  }
  const incomingDonors = normalizeDonorsArray(incoming.donors);
  const existingDonors = normalizeDonorsArray(existing.donors);
  /** 수동 삭제 — union 하면 지운 행이 Redis·메모리에서 되살아 엑셀표가 꼬임 */
  if (
    incomingDonors.length > 0 &&
    existingDonors.length > incomingDonors.length &&
    isIntentionalDonorListShrink(
      incomingDonors,
      existingDonors,
      Number(incoming.updatedAt || 0),
      Number(existing.updatedAt || 0),
      incoming.donorListVersion,
      existing.donorListVersion
    )
  ) {
    const effReset = Math.max(incomingReset, existingReset) || 0;
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(incomingDonors, effReset)
      : incomingDonors;
    const { contributionLogs: mergedLogs, deletedContributionLogIds: mergedDeletedLogIds } =
      mergeContributionLogsUnion({
        primaryLogs: incoming.contributionLogs,
        secondaryLogs: existing.contributionLogs,
        deletedIds: mergeDeletedContributionLogIds(
          incoming.deletedContributionLogIds,
          existing.deletedContributionLogIds
        ),
        resetAtMs: effReset,
      });
    const shrunk = {
      ...incoming,
      donors: filteredDonors,
      contributionLogs: mergedLogs,
      ...(mergedDeletedLogIds.length > 0 ? { deletedContributionLogIds: mergedDeletedLogIds } : {}),
      settlementResetAt: effReset || (incoming.settlementResetAt ?? existing.settlementResetAt),
      updatedAt: Math.max(Number(incoming.updatedAt || 0), Number(existing.updatedAt || 0)) || Date.now(),
    };
    return syncAndRepairMemberTotals(shrunk, existing, incoming);
  }
  return mergeDonationApplyBase(incoming, existing) ?? incoming;
}

/**
 * donorsReplace·삭제·단체짠 — incoming donors 를 그대로 쓰고 shell(로스터·테마·타이머)만 병합.
 * union 경로와 달리 삭제·split 행이 Redis·메모리에서 되살아나지 않게 한다.
 */
export function mergeDonationReplaceForPersist(
  incoming: AppState,
  existing: AppState | null | undefined,
  opts?: { allowEmptyRosterWipe?: boolean }
): AppState {
  const incomingDonors = normalizeDonorsArray(incoming.donors);
  const incomingReset = Number(incoming.settlementResetAt || 0);
  const existingReset = Number(existing?.settlementResetAt || 0);

  if (opts?.allowEmptyRosterWipe) {
    const effReset = Math.max(incomingReset, existingReset) || incomingReset || 0;
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(incomingDonors, effReset)
      : incomingDonors;
    const wiped = syncAndRepairMemberTotals(
      {
        ...incoming,
        settlementResetAt:
          incomingReset > existingReset ? incomingReset : incoming.settlementResetAt,
        donors: filteredDonors,
      },
      incoming
    );
    if (!existing) return wiped;
    const shell = mergeDonationApplyBase(incoming, existing) ?? incoming;
    return preserveExistingHighSocietyTerritory(
      syncAndRepairMemberTotals(
        {
          ...shell,
          donors: wiped.donors,
          settlementResetAt: wiped.settlementResetAt ?? shell.settlementResetAt,
          members: hasMeaningfulMemberRoster(incoming) ? incoming.members : shell.members,
          memberPositions: hasMeaningfulMemberRoster(incoming)
            ? mergeMemberPositions(incoming.memberPositions, shell.memberPositions, {
                primaryUpdatedAt: incoming.memberPositionsUpdatedAt,
                fallbackUpdatedAt: shell.memberPositionsUpdatedAt,
                primaryAuthoritative: Boolean(
                  (incoming as { memberPositionsAuthoritative?: boolean }).memberPositionsAuthoritative
                ),
              })
            : shell.memberPositions,
          memberPositionsUpdatedAt:
            Math.max(
              Number(incoming.memberPositionsUpdatedAt || 0),
              Number(shell.memberPositionsUpdatedAt || 0)
            ) || undefined,
        },
        existing,
        incoming
      ),
      existing
    );
  }

  if (!existing) {
    const effReset = Number(incoming.settlementResetAt || 0);
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(incomingDonors, effReset)
      : incomingDonors;
    return syncAndRepairMemberTotals({ ...incoming, donors: filteredDonors }, incoming);
  }
  if (!opts?.allowEmptyRosterWipe && shouldBlockAccidentalEmptyOverwrite(existing, incoming)) {
    const effReset = existingReset;
    const baseDonors = normalizeDonorsArray(existing.donors);
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(baseDonors, effReset)
      : baseDonors;
    const { contributionLogs: preservedLogs, deletedContributionLogIds: preservedDeletedIds } =
      mergeContributionLogsUnion({
        primaryLogs: incoming.contributionLogs,
        secondaryLogs: existing.contributionLogs,
        deletedIds: mergeDeletedContributionLogIds(
          incoming.deletedContributionLogIds,
          existing.deletedContributionLogIds
        ),
        resetAtMs: effReset,
      });
    return preserveExistingHighSocietyTerritory(
      syncAndRepairMemberTotals(
        {
          ...incoming,
          members: hasMeaningfulMemberRoster(existing) ? existing.members : incoming.members,
          memberPositions: mergeMemberPositions(existing.memberPositions, incoming.memberPositions, {
            primaryUpdatedAt: existing.memberPositionsUpdatedAt,
            fallbackUpdatedAt: incoming.memberPositionsUpdatedAt,
          }),
          memberPositionsUpdatedAt:
            Math.max(
              Number(existing.memberPositionsUpdatedAt || 0),
              Number(incoming.memberPositionsUpdatedAt || 0)
            ) || undefined,
          donors: filteredDonors,
          contributionLogs: preservedLogs,
          ...(preservedDeletedIds.length > 0 ? { deletedContributionLogIds: preservedDeletedIds } : {}),
          settlementResetAt: existing.settlementResetAt,
        },
        existing,
        incoming
      ),
      existing
    );
  }
  if (incomingReset > existingReset) {
    const effReset = incomingReset;
    const filteredDonors = effReset > 0
      ? filterDonorsAfterSettlementReset(incomingDonors, effReset)
      : incomingDonors;
    return preserveExistingHighSocietyTerritory(
      syncAndRepairMemberTotals(
        {
          ...incoming,
          settlementResetAt: effReset,
          donors: filteredDonors,
        },
        existing,
        incoming
      ),
      existing
    );
  }
  const shell = mergeDonationApplyBase(incoming, existing) ?? incoming;
  const useIncomingRoster = hasMeaningfulMemberRoster(incoming);
  const effReset = Math.max(incomingReset, existingReset) || Number(shell.settlementResetAt || 0);
  const filteredDonors = effReset > 0
    ? filterDonorsAfterSettlementReset(incomingDonors, effReset)
    : incomingDonors;
  const replaced = {
    ...shell,
    donors: filteredDonors,
    members: useIncomingRoster ? incoming.members : shell.members,
    memberPositions: useIncomingRoster
      ? mergeMemberPositions(incoming.memberPositions, shell.memberPositions, {
          primaryUpdatedAt: incoming.memberPositionsUpdatedAt,
          fallbackUpdatedAt: shell.memberPositionsUpdatedAt,
          primaryAuthoritative: Boolean(
            (incoming as { memberPositionsAuthoritative?: boolean }).memberPositionsAuthoritative
          ),
        })
      : shell.memberPositions,
    memberPositionsUpdatedAt:
      Math.max(
        Number(incoming.memberPositionsUpdatedAt || 0),
        Number(shell.memberPositionsUpdatedAt || 0)
      ) || undefined,
    settlementResetAt: effReset || shell.settlementResetAt,
    updatedAt:
      Math.max(Number(incoming.updatedAt || 0), Number(existing.updatedAt || 0)) ||
      Date.now(),
    donorRankingsUpdatedAt:
      Math.max(
        Number(incoming.donorRankingsUpdatedAt || 0),
        Number(existing.donorRankingsUpdatedAt || 0)
      ) || incoming.donorRankingsUpdatedAt,
  };
  return preserveExistingHighSocietyTerritory(
    syncAndRepairMemberTotals(replaced, existing, incoming),
    existing
  );
}
