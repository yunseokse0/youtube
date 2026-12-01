import { applyMealBattleDonationToParticipants, mealBattleUsesRawDonationScore } from "@/lib/meal-battle-donation";
import { resolveBattleDonationValue } from "@/lib/battle-gauge-scoring";
import { resolveMealBattleScoreOptions } from "@/lib/battle-donation-sync";
import { computeContributionPoints, normalizeContributionFormula } from "@/lib/contribution-formula";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import { buildMemberCreationOrderIndex, compareMembersByDonationTotal } from "@/lib/utils";
import type { AppState, ContributionFormula, Donor, GroupSplitDonationSettings, Member } from "@/types";
import { normalizeDonationEventId } from "@/domain/dedupe/donation-dedupe.rules";
import { syncMemberTotalsFromDonors } from "@/domain/sync/sync-repair-1pass";
import type { DonationEvent } from "./types";

export type GroupSplitPreview = {
  eligibleMembers: Member[];
  /** 1인 기본 몫(내림) */
  sharePerMember: number;
  /** 총액 보존 — 첫 분배 대상에 더하는 나머지(원) */
  remainderToFirst: number;
  totalAmount: number;
};

export function normalizeGroupSplitDonationSettings(input: unknown): GroupSplitDonationSettings {
  const v = input && typeof input === "object" ? (input as Partial<GroupSplitDonationSettings>) : {};
  const ids = Array.isArray(v.excludedMemberIds)
    ? v.excludedMemberIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];
  return {
    excludedMemberIds: Array.from(new Set(ids)),
    autoSplitOnKeyword: v.autoSplitOnKeyword !== false,
  };
}

/** 후원자명·메시지 자동 분배 키워드 — 「단체」는 단체짠 등도 포함 */
export const GROUP_SPLIT_STRONG_KEYWORDS = [
  "단체",
  "단짠",
  "n빵",
  "1/n",
  "엔빵",
] as const;

export const GROUP_SPLIT_SOFT_KEYWORDS = [
  "전원",
  "모두",
  "다같이",
  "나눔",
] as const;

export const GROUP_SPLIT_AUTO_KEYWORDS = [
  ...GROUP_SPLIT_STRONG_KEYWORDS,
  ...GROUP_SPLIT_SOFT_KEYWORDS,
] as const;

export const COMMON_POSITIONS = [
  "대표",
  "실장",
  "공주",
  "부장",
  "과장",
  "팀장",
  "매니저",
  "이사",
] as const;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 후원자명·메시지에 단체짠 키워드 포함 여부 (후원자 닉네임 오탐 방지) */
export function isGroupSplitDonationKeyword(
  event: Partial<Pick<DonationEvent, "donorName" | "message" | "playerName" | "recipientName">>
): boolean {
  const donorText = String(event.donorName || "").toLowerCase();
  const msgText = `${String(event.message || "")} ${String(event.playerName || "")} ${String(event.recipientName || "")}`.toLowerCase();
  const fullText = `${donorText} ${msgText}`;

  if (GROUP_SPLIT_STRONG_KEYWORDS.some((kw) => fullText.includes(kw.toLowerCase()))) {
    return true;
  }
  if (GROUP_SPLIT_SOFT_KEYWORDS.some((kw) => msgText.includes(kw.toLowerCase()))) {
    return true;
  }
  // 후원자 닉네임에 "모두", "전원", "나눔" 등이 부분 문자열("모두의마블", "나눔천사")로 들어간 경우는 제외하고 단독 토큰일 때만 허용
  return GROUP_SPLIT_SOFT_KEYWORDS.some((kw) => {
    const pattern = new RegExp(`(?:^|[\\s,._/+\\-~:;!?])${escapeRegex(kw)}(?=[\\s,._/+\\-~:;!?]|$)`, "i");
    return pattern.test(donorText);
  });
}

/**
 * 후원 텍스트(후원자명, 메시지, 플레이어명 등)에서 직급 타겟 목록을 모두 감지합니다.
 * 예: "실장 공주 n빵" -> ["실장", "공주"], "대표님" -> ["대표"]
 */
export function findTargetPositionsFromDonationText(
  rawText: string,
  memberPositions?: Record<string, string> | null,
  options?: {
    members?: Member[];
    hasExplicitMemberName?: boolean;
  }
): string[] {
  const text = String(rawText || "").trim();
  if (!text) return [];

  const positions = memberPositions || {};
  // memberPositions에 등록된 직급들 중 운영비/국고 제외
  const configured = Object.values(positions)
    .map((p) => String(p || "").trim())
    .filter((p) => p && !/운영비/i.test(p) && !/국고/i.test(p));

  const activeCandidates = Array.from(new Set([...configured, ...COMMON_POSITIONS]))
    .filter((pos) => {
      // 실제로 해당 직급을 가진 멤버가 1명 이상 있는지 확인
      return Object.values(positions).some((p) => String(p || "").trim() === pos);
    })
    .sort((a, b) => b.length - a.length);

  if (activeCandidates.length === 0) return [];

  const matched = new Set<string>();

  // 1단계: 명시적 복수/분배 표현 매칭 (예: "실장들", "실장 n빵", "공주 1/n", "대표님들")
  for (const pos of activeCandidates) {
    const esc = escapeRegex(pos);
    const explicitPattern = new RegExp(
      `${esc}(?:님들|들|즈|단|팀|라인|\\s*(?:n빵|1\\s*\\/\\s*n|n\\s*\\/\\s*1|엔빵|나눠|분배))`,
      "i"
    );
    if (explicitPattern.test(text)) {
      matched.add(pos);
    }
  }

  // 2단계: 괄호 표기 매칭 (예: "[실장]", "(공주)", "<대표>")
  for (const pos of activeCandidates) {
    const esc = escapeRegex(pos);
    const bracketPattern = new RegExp(`[\\(\\[\\{<]\\s*${esc}\\s*[\\)\\]\\}>]`, "i");
    if (bracketPattern.test(text)) {
      matched.add(pos);
    }
  }

  // 3단계: 특정 멤버명이 명시되지 않은 경우 직급 단독/호칭 매칭 (예: "실장 회식비", "실장 공주", "대표님 화이팅")
  if (!options?.hasExplicitMemberName) {
    for (const pos of activeCandidates) {
      const esc = escapeRegex(pos);
      const wordPattern = new RegExp(
        `(?:^|[\\s,._/+\\-~:;!?])${esc}(?:님)?(?:에게|한테|은|는|이|가|도|만|을|를|몫|조|과|와)?(?=[\\s,._/+\\-~:;!?]|$)`,
        "i"
      );
      if (wordPattern.test(text)) {
        matched.add(pos);
      }
    }
  }

  return Array.from(matched);
}

/**
 * 후원 텍스트에서 첫 번째 직급 타겟을 감지합니다.
 */
export function findTargetPositionFromDonationText(
  rawText: string,
  memberPositions?: Record<string, string> | null,
  options?: {
    members?: Member[];
    hasExplicitMemberName?: boolean;
  }
): string | null {
  const list = findTargetPositionsFromDonationText(rawText, memberPositions, options);
  return list[0] ?? null;
}

/** 자동 스플릿 실패 시 — 대표(지정) → 없으면 후원 순위 1위 */
export function resolveGroupSplitFallbackMemberId(state: AppState): string | null {
  const members = state.members || [];
  const positions = state.memberPositions || {};
  const representative = members.find(
    (m) => m?.id && String(positions[m.id] || "").trim() === "대표"
  );
  if (representative?.id) return representative.id;

  const orderIndex = buildMemberCreationOrderIndex(members);
  const rankable = members.filter((member) => {
    if (!member?.id) return false;
    return !isOperatingSettlementMember(
      { id: member.id, name: member.name, operating: member.operating, realName: member.realName },
      positions
    );
  });
  if (rankable.length === 0) return null;
  const sorted = [...rankable].sort((a, b) => compareMembersByDonationTotal(a, b, orderIndex));
  return sorted[0]?.id || null;
}

export type GroupSplitIntent = {
  shouldSplit: boolean;
  targetPosition?: string | string[] | null;
  singleMemberId?: string;
  eligibleMembers: Member[];
};

export function resolveGroupSplitIntent(
  event: Partial<Pick<DonationEvent, "donorName" | "message" | "playerName" | "recipientName">>,
  state: AppState
): GroupSplitIntent {
  const settings = normalizeGroupSplitDonationSettings(state.groupSplitDonationSettings);
  if (!settings.autoSplitOnKeyword) {
    return { shouldSplit: false, eligibleMembers: [] };
  }

  const text = `${String(event.donorName || "")} ${String(event.message || "")} ${String(event.playerName || "")} ${String(event.recipientName || "")}`.trim();
  if (!text) {
    return { shouldSplit: false, eligibleMembers: [] };
  }

  // Check if any specific member name is mentioned in text
  const memberNames = (state.members || [])
    .map((m) => String(m.name || "").trim())
    .filter((n) => n.length >= 2);
  const hasExplicitMemberName = memberNames.some((name) => text.includes(name));

  const targetPositions = findTargetPositionsFromDonationText(text, state.memberPositions, {
    members: state.members,
    hasExplicitMemberName,
  });

  if (targetPositions.length > 0) {
    const eligible = resolveGroupSplitEligibleMembers(state, settings, targetPositions);
    if (eligible.length >= 2) {
      return {
        shouldSplit: true,
        targetPosition: targetPositions.length === 1 ? targetPositions[0] : targetPositions,
        eligibleMembers: eligible,
      };
    }
    if (eligible.length === 1) {
      return {
        shouldSplit: false,
        targetPosition: targetPositions.length === 1 ? targetPositions[0] : targetPositions,
        singleMemberId: eligible[0].id,
        eligibleMembers: eligible,
      };
    }
    return { shouldSplit: false, eligibleMembers: [] };
  }

  // 전체 멤버 나누기("단체", "모두", "전원" 등)는 수동('✂ 나누기')으로만 진행 — 자동 분배하지 않음
  return { shouldSplit: false, eligibleMembers: [] };
}

export function shouldAutoGroupSplitDonation(
  event: Partial<Pick<DonationEvent, "donorName" | "message" | "playerName" | "recipientName">>,
  stateOrSettings?: AppState | GroupSplitDonationSettings | null
): boolean {
  if (!stateOrSettings) {
    return isGroupSplitDonationKeyword(event);
  }
  if ("members" in stateOrSettings) {
    const intent = resolveGroupSplitIntent(event, stateOrSettings as AppState);
    return intent.shouldSplit;
  }
  const cfg = normalizeGroupSplitDonationSettings(stateOrSettings);
  if (!cfg.autoSplitOnKeyword) return false;
  return isGroupSplitDonationKeyword(event);
}

export function resolveGroupSplitEligibleMembers(
  state: AppState,
  settings?: GroupSplitDonationSettings | null,
  targetPosition?: string | string[] | null
): Member[] {
  const normalized = normalizeGroupSplitDonationSettings(settings);
  const excluded = new Set(normalized.excludedMemberIds);
  const posList = Array.isArray(targetPosition)
    ? targetPosition.map((p) => String(p || "").trim()).filter(Boolean)
    : targetPosition
      ? [String(targetPosition).trim()].filter(Boolean)
      : [];
  const posSet = posList.length > 0 ? new Set(posList) : null;
  const positions = state.memberPositions || {};

  return (state.members || []).filter((member) => {
    if (!member?.id) return false;
    if (excluded.has(member.id)) return false;
    if (
      isOperatingSettlementMember(
        { id: member.id, name: member.name, operating: member.operating, realName: member.realName },
        positions
      )
    ) {
      return false;
    }
    if (posSet) {
      const memberPos = String(positions[member.id] || "").trim();
      return posSet.has(memberPos);
    }
    return true;
  });
}

/** 총액 합이 정확히 total과 같도록 n등분 (나머지 원은 첫 멤버에 가산) */
export function computeGroupSplitAmounts(totalAmount: number, memberCount: number): number[] {
  const total = Math.max(0, Math.round(Number(totalAmount) || 0));
  if (memberCount <= 0) return [];
  const base = Math.floor(total / memberCount);
  if (base <= 0) return [];
  const remainder = total - base * memberCount;
  return Array.from({ length: memberCount }, (_, i) => base + (i === 0 ? remainder : 0));
}

export function previewGroupSplitDonation(
  state: AppState,
  amount: number,
  settings?: GroupSplitDonationSettings | null,
  targetPosition?: string | string[] | null
): GroupSplitPreview {
  const eligibleMembers = resolveGroupSplitEligibleMembers(state, settings, targetPosition);
  const totalAmount = Math.max(0, Math.round(Number(amount) || 0));
  const count = eligibleMembers.length;
  const sharePerMember = count > 0 ? Math.floor(totalAmount / count) : 0;
  const remainderToFirst = totalAmount - sharePerMember * count;
  return { eligibleMembers, sharePerMember, remainderToFirst, totalAmount };
}

export function groupSplitDonorId(sourceEventId: string, memberId: string): string {
  const baseId = normalizeDonationEventId(String(sourceEventId || "").trim());
  return `${baseId}:split:${memberId}`;
}

export function isGroupSplitDonationApplied(state: AppState, rawEventId: string): boolean {
  const baseId = normalizeDonationEventId(String(rawEventId || "").trim());
  if (!baseId) return false;
  return countGroupSplitParts(state, rawEventId) > 0;
}

export function countGroupSplitParts(state: AppState, rawEventId: string): number {
  const baseId = normalizeDonationEventId(String(rawEventId || "").trim());
  if (!baseId) return 0;
  const prefix = `${baseId}:split:`;
  return (state.donors || []).filter((donor) => {
    const donorId = normalizeDonationEventId(String(donor.id || "").trim());
    return donorId.startsWith(prefix);
  }).length;
}

export function isGroupSplitPartDonor(donor: Donor): boolean {
  return Boolean(donor.groupSplit) || String(donor.id || "").includes(":split:");
}

/** donorsReplace 가 필요한 단체짠 나누기(분배 행·원본 제외 플래그) */
export function isGroupSplitDonorListMutation(donors: Donor[] | undefined): boolean {
  const rows = donors || [];
  if (rows.some((d) => isGroupSplitPartDonor(d))) return true;
  return rows.some((d) => d.groupSplitSource === true);
}

function donorAtMs(donor: { at?: number | string }): number {
  const raw = donor.at;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const parsed = Date.parse(String(raw || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function eventAtMs(event: Pick<DonationEvent, "at">): number {
  const parsed = Date.parse(String(event.at || ""));
  return Number.isFinite(parsed) ? parsed : Date.now();
}

/** 동일 후원(다른 id)이 이미 단체짠 됐는지 — 큐 자동반영 + 미매칭 수동 중복 방지 */
export function hasGroupSplitSignatureForDonation(
  state: AppState,
  event: Pick<DonationEvent, "id" | "donorName" | "amount" | "at">
): boolean {
  if (isGroupSplitDonationApplied(state, event.id)) return true;
  const name = String(event.donorName || "").trim();
  const amount = Math.max(0, Math.round(Number(event.amount) || 0));
  if (!name || amount <= 0) return false;
  const atMs = eventAtMs(event);
  for (const d of state.donors || []) {
    if (!isGroupSplitSourceDonor(state, d)) continue;
    if (String(d.name || "").trim() !== name) continue;
    if (Math.round(Number(d.amount) || 0) !== amount) continue;
    if (Math.abs(donorAtMs(d) - atMs) <= 120_000) return true;
  }
  const splitParts = (state.donors || []).filter(
    (d) => isGroupSplitPartDonor(d) && String(d.name || "").trim() === name
  );
  if (splitParts.length >= 2) {
    const sum = splitParts.reduce((s, d) => s + Math.round(Number(d.amount) || 0), 0);
    if (sum === amount && splitParts.some((d) => Math.abs(donorAtMs(d) - atMs) <= 120_000)) {
      return true;
    }
  }
  return false;
}

/** 미매칭 단체짠 — 다른 id로 이미 1행 반영된 후원 찾기 */
export function findDonorRowForGroupSplitEvent(
  state: AppState,
  event: Pick<DonationEvent, "id" | "donorName" | "amount" | "at">
): Donor | null {
  const eventId = normalizeDonationEventId(String(event.id || "").trim());
  if (eventId) {
    const direct = (state.donors || []).find(
      (d) => normalizeDonationEventId(String(d.id || "")) === eventId
    );
    if (direct && !isGroupSplitPartDonor(direct)) return direct;
  }
  const name = String(event.donorName || "").trim();
  const amount = Math.max(0, Math.round(Number(event.amount) || 0));
  if (!name || amount <= 0) return null;
  const atMs = eventAtMs(event);
  for (const d of state.donors || []) {
    if (isGroupSplitPartDonor(d)) continue;
    if (isGroupSplitSourceDonor(state, d)) continue;
    if (Math.round(Number(d.amount) || 0) !== amount) continue;
    if (String(d.name || "").trim() !== name) continue;
    if (Math.abs(donorAtMs(d) - atMs) <= 120_000) return d;
  }
  return null;
}

/** 단체짠/직급분배 — 신규 행 추가 vs 기존 1행 나누기 자동 선택 */
export function applyGroupSplitFromEventOnState(
  state: AppState,
  event: DonationEvent,
  settings?: GroupSplitDonationSettings | null,
  targetPosition?: string | string[] | null
): ApplyGroupSplitDonationResult {
  if (hasGroupSplitSignatureForDonation(state, event)) {
    return { ok: false, reason: "duplicate", event };
  }
  const existing = findDonorRowForGroupSplitEvent(state, event);
  if (existing) {
    if (isGroupSplitDonationApplied(state, existing.id)) {
      return { ok: false, reason: "duplicate", event };
    }
    return splitExistingDonorInAppState(state, existing.id, settings, targetPosition);
  }
  return applyGroupSplitDonationToAppState(state, event, settings, targetPosition);
}

export function isGroupSplitSourceDonor(state: AppState, donor: Donor): boolean {
  if (isGroupSplitPartDonor(donor)) return false;
  if (donor.groupSplitSource === true || donor.donationExcluded === true) return true;
  return isGroupSplitDonationApplied(state, donor.id);
}

export type ApplyGroupSplitDonationResult =
  | {
      ok: true;
      state: AppState;
      event: DonationEvent;
      donors: Donor[];
      preview: GroupSplitPreview;
    }
  | {
      ok: false;
      reason: "duplicate" | "no_eligible" | "amount_too_small" | "not_found" | "already_split_part";
      event?: DonationEvent;
      preview?: GroupSplitPreview;
    };

function donationEventFromDonor(donor: Donor): DonationEvent {
  const atMs = Number(donor.at);
  return {
    id: donor.id,
    provider: /^toonation:/i.test(String(donor.id || "")) ? "toonation" : "bank",
    externalId: String(donor.id || "").replace(/^toonation:/i, ""),
    donorName: donor.name,
    amount: donor.amount,
    at: new Date(Number.isFinite(atMs) ? atMs : Date.now()).toISOString(),
    target: donor.target || "toon",
    ...(donor.message ? { message: donor.message } : {}),
    status: "processed",
  };
}

function buildGroupSplitDonorRows(
  sourceId: string,
  donorName: string,
  eligibleMembers: Member[],
  amounts: number[],
  atMs: number,
  target: Donor["target"],
  message?: string,
  formula?: ContributionFormula | null
): Donor[] {
  const f = normalizeContributionFormula(formula);
  const resolvedTarget = target || "toon";
  return eligibleMembers.map((member, idx) => {
    const amount = amounts[idx]!;
    return {
      id: groupSplitDonorId(sourceId, member.id),
      name: donorName,
      amount,
      memberId: member.id,
      at: atMs,
      target: resolvedTarget,
      groupSplit: true,
      contributionPoints: computeContributionPoints(amount, resolvedTarget, f),
      ...(message ? { message } : {}),
    };
  });
}

function applyMemberContributionDeltas(
  members: Member[],
  deltas: Array<{ memberId: string; points: number }>,
  positions: AppState["memberPositions"] | null | undefined
): Member[] {
  if (deltas.length === 0) return members;
  const byId = new Map<string, number>();
  for (const d of deltas) {
    const id = String(d.memberId || "").trim();
    if (!id || !d.points) continue;
    byId.set(id, (byId.get(id) || 0) + d.points);
  }
  if (byId.size === 0) return members;
  return members.map((member) => {
    const delta = byId.get(member.id) || 0;
    if (!delta) return member;
    if (
      isOperatingSettlementMember(
        { id: member.id, name: member.name, operating: member.operating, realName: member.realName },
        positions || null
      )
    ) {
      return member;
    }
    return {
      ...member,
      contribution: Math.max(0, Math.max(0, Number(member.contribution) || 0) + delta),
    };
  });
}

function applyMealBattleForGroupSplit(
  state: AppState,
  removed: { memberId: string; amount: number; atMs: number } | null,
  added: Array<{ memberId: string; amount: number; atMs: number }>
): AppState["mealBattle"] {
  const syncMode = state.donationSyncMode || "mealBattle";
  if (syncMode !== "mealBattle") return state.mealBattle;
  const mealRaw = mealBattleUsesRawDonationScore(state.mealBattle);
  let participants = state.mealBattle?.participants || [];
  if (removed?.memberId && removed.amount > 0) {
    participants = applyMealBattleDonationToParticipants(
      participants,
      removed.memberId,
      removed.amount,
      -1,
      removed.atMs,
      mealRaw
    );
  }
  for (const row of added) {
    participants = applyMealBattleDonationToParticipants(
      participants,
      row.memberId,
      row.amount,
      1,
      row.atMs,
      mealRaw
    );
  }
  return { ...state.mealBattle, participants };
}

/** 후원자 리스트 1행 → 원본은 후원 제외 유지 + 멤버 수만큼 `:split:` 행 추가 (원자적) */
export function splitExistingDonorInAppState(
  currentState: AppState,
  donorId: string,
  settings?: GroupSplitDonationSettings | null,
  targetPosition?: string | string[] | null
): ApplyGroupSplitDonationResult {
  const rawId = String(donorId || "").trim();
  if (!rawId || rawId.includes(":split:")) {
    return { ok: false, reason: "already_split_part" };
  }

  const donor = (currentState.donors || []).find((d) => d.id === rawId);
  if (!donor) {
    return { ok: false, reason: "not_found" };
  }

  if (isGroupSplitDonationApplied(currentState, rawId)) {
    return { ok: false, reason: "duplicate", event: donationEventFromDonor(donor) };
  }

  const resolvedPosition =
    targetPosition !== undefined
      ? targetPosition
      : findTargetPositionsFromDonationText(
          `${donor.name || ""} ${donor.message || ""}`,
          currentState.memberPositions
        );

  const preview = previewGroupSplitDonation(currentState, donor.amount, settings, resolvedPosition);
  if (preview.eligibleMembers.length === 0) {
    return { ok: false, reason: "no_eligible", event: donationEventFromDonor(donor), preview };
  }

  const amounts = computeGroupSplitAmounts(donor.amount, preview.eligibleMembers.length);
  if (amounts.length === 0) {
    return { ok: false, reason: "amount_too_small", event: donationEventFromDonor(donor), preview };
  }

  /**
   * 분배 실행 시각을 씀 — 원본 at(리셋 이전)를 물리면 서버 filter 에 걸려
   * 나누기 직후 후원·엑셀이 전부 비는 것처럼 초기화된다.
   */
  const atMs = Date.now();
  const splitDonors = buildGroupSplitDonorRows(
    rawId,
    donor.name,
    preview.eligibleMembers,
    amounts,
    atMs,
    donor.target,
    donor.message,
    currentState.contributionFormula
  );

  const mealOpts = resolveMealBattleScoreOptions(currentState.mealBattle, currentState.contributionFormula);
  const mealBattle = applyMealBattleForGroupSplit(
    currentState,
    { memberId: donor.memberId, amount: Math.max(0, resolveBattleDonationValue(donor, mealOpts)), atMs },
    splitDonors.map((d) => ({ memberId: d.memberId, amount: Math.max(0, resolveBattleDonationValue(d, mealOpts)), atMs }))
  );

  const formula = normalizeContributionFormula(currentState.contributionFormula);
  const storedSourcePoints = Number(donor.contributionPoints);
  const sourcePoints =
    Number.isFinite(storedSourcePoints) && storedSourcePoints >= 0
      ? Math.round(storedSourcePoints)
      : computeContributionPoints(donor.amount, donor.target || "account", formula);
  const contributionDeltas: Array<{ memberId: string; points: number }> = [
    ...(sourcePoints > 0 && donor.memberId
      ? [{ memberId: donor.memberId, points: -sourcePoints }]
      : []),
    ...splitDonors.map((d) => ({
      memberId: d.memberId,
      points: Math.max(0, Number(d.contributionPoints) || 0),
    })),
  ];
  const members = applyMemberContributionDeltas(
    currentState.members || [],
    contributionDeltas,
    currentState.memberPositions
  );

  const now = Date.now();
  const updatedState = syncMemberTotalsFromDonors({
    ...currentState,
    members,
    donors: [
      ...(currentState.donors || []).map((d) =>
        d.id === rawId
          ? { ...d, donationExcluded: true, groupSplitSource: true, at: atMs }
          : d
      ),
      ...splitDonors,
    ],
    mealBattle,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  });

  return {
    ok: true,
    state: updatedState,
    event: donationEventFromDonor(donor),
    donors: splitDonors,
    preview,
  };
}

/** 단체짠/직급분배 — 후원 총액 유지, 멤버 배분만 변경(운영비·제외 멤버 제외) */
export function applyGroupSplitDonationToAppState(
  currentState: AppState,
  rawEvent: DonationEvent,
  settings?: GroupSplitDonationSettings | null,
  targetPosition?: string | string[] | null
): ApplyGroupSplitDonationResult {
  if (isGroupSplitDonationApplied(currentState, rawEvent.id)) {
    return { ok: false, reason: "duplicate", event: rawEvent };
  }

  const resolvedPosition =
    targetPosition !== undefined
      ? targetPosition
      : findTargetPositionsFromDonationText(
          `${rawEvent.donorName || ""} ${rawEvent.message || ""} ${rawEvent.playerName || ""} ${rawEvent.recipientName || ""}`,
          currentState.memberPositions
        );

  const preview = previewGroupSplitDonation(currentState, rawEvent.amount, settings, resolvedPosition);
  if (preview.eligibleMembers.length === 0) {
    return { ok: false, reason: "no_eligible", event: rawEvent, preview };
  }

  const amounts = computeGroupSplitAmounts(rawEvent.amount, preview.eligibleMembers.length);
  if (amounts.length === 0) {
    return { ok: false, reason: "amount_too_small", event: rawEvent, preview };
  }

  const atMs = (() => {
    const parsed = Date.parse(String(rawEvent.at || ""));
    return Number.isFinite(parsed) ? parsed : Date.now();
  })();
  const message = String(rawEvent.message || "").trim();
  const donorName = String(rawEvent.donorName || "").trim() || "후원";
  const totalAmount = Math.max(0, Math.round(Number(rawEvent.amount) || 0));

  const sourceDonor: Donor = {
    id: rawEvent.id,
    name: donorName,
    amount: totalAmount,
    memberId: preview.eligibleMembers[0]!.id,
    at: atMs,
    target: rawEvent.target || "toon",
    donationExcluded: true,
    groupSplitSource: true,
    ...(message ? { message } : {}),
  };

  const splitDonors = buildGroupSplitDonorRows(
    rawEvent.id,
    donorName,
    preview.eligibleMembers,
    amounts,
    atMs,
    rawEvent.target,
    message || undefined,
    currentState.contributionFormula
  );

  let mealBattle = currentState.mealBattle;
  if ((currentState.donationSyncMode || "mealBattle") === "mealBattle") {
    const mealRaw = mealBattleUsesRawDonationScore(currentState.mealBattle);
    const mealOpts = resolveMealBattleScoreOptions(currentState.mealBattle, currentState.contributionFormula);
    let participants = currentState.mealBattle?.participants || [];
    for (const donor of splitDonors) {
      participants = applyMealBattleDonationToParticipants(
        participants,
        donor.memberId,
        Math.max(0, resolveBattleDonationValue(donor, mealOpts)),
        1,
        atMs,
        mealRaw
      );
    }
    mealBattle = { ...currentState.mealBattle, participants };
  }

  const members = applyMemberContributionDeltas(
    currentState.members || [],
    splitDonors.map((d) => ({
      memberId: d.memberId,
      points: Math.max(0, Number(d.contributionPoints) || 0),
    })),
    currentState.memberPositions
  );

  const now = Date.now();
  const updatedState = syncMemberTotalsFromDonors({
    ...currentState,
    members,
    donors: [...(currentState.donors || []), sourceDonor, ...splitDonors],
    mealBattle,
    donorRankingsUpdatedAt: now,
    updatedAt: now,
  });

  return {
    ok: true,
    state: updatedState,
    event: { ...rawEvent, status: "processed" },
    donors: splitDonors,
    preview,
  };
}