import type { Member } from "@/types";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import { buildMemberCreationOrderIndex, compareMembersByDonationTotal } from "@/lib/utils";
import { isAccountFormatToken } from "./toonation/parse-event";
import {
  findBestFuzzyNameMatch,
  MEMBER_NAME_FUZZY_AUTO_APPLY_THRESHOLD,
  MEMBER_NAME_FUZZY_THRESHOLD,
  nameSimilarityScore,
  nameSimilarityScoreStrictForSubstring,
  normalizeComparableName,
  stripHonorificSuffix,
} from "./name-similarity";
import type { DonationEvent, DonorAlias } from "./types";
import { findTargetPositionsFromDonationText } from "./group-split-donation";

/**
 * 소액 후원(1천원 이하) — 멤버 힌트 없이 자동 배치 시 운영비 우선.
 * (투네 최소 단위 등 999~1000원 팁)
 */
export const SMALL_DONATION_TO_OPERATING_MAX_AMOUNT = 1000;

export function isSmallDonationForOperating(amount: unknown): boolean {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return n > 0 && n <= SMALL_DONATION_TO_OPERATING_MAX_AMOUNT;
}

export function normalizeName(name: string): string {
  return normalizeComparableName(name);
}

/** 투네 후원 — 메시지에 플레이어 없을 때 대체 배치: 운영비 → 대표 → 국고
 * (후원 1위는 `pickTopRankedDonationMember`가 우선 — 플레이어 멤버가 있을 때) */
export type PickDefaultToonationMemberOptions = {
  memberPositions?: Record<string, string> | null;
};

/** 이름·실명·직급에 「국고」가 있으면 국고 멤버 */
export function isNationalTreasuryMember(
  m: Pick<Member, "id" | "name" | "realName">,
  memberPositions?: Record<string, string> | null
): boolean {
  const pos = String(memberPositions?.[m.id] || "").trim();
  return (
    /국고/i.test(String(m.name || "")) ||
    /국고/i.test(String(m.realName || "")) ||
    /국고/i.test(pos)
  );
}

export function pickOperatingMember(
  members: Member[],
  memberPositions?: Record<string, string> | null
): Member | undefined {
  if (!Array.isArray(members) || members.length === 0) return undefined;
  const positions = memberPositions || null;
  return members.find((m) =>
    isOperatingSettlementMember(
      { id: m.id, name: m.name, operating: m.operating, realName: m.realName },
      positions
    )
  );
}

export function pickDefaultToonationMember(
  members: Member[],
  opts?: PickDefaultToonationMemberOptions
): Member | undefined {
  if (!Array.isArray(members) || members.length === 0) return undefined;
  const positions = opts?.memberPositions || null;

  const operating = pickOperatingMember(members, positions);
  if (operating) return operating;

  const representative = members.find(
    (m) => m?.id && String(positions?.[m.id] || "").trim() === "대표"
  );
  if (representative) return representative;

  const treasury = members.find((m) => isNationalTreasuryMember(m, positions));
  if (treasury) return treasury;

  return undefined;
}

/**
 * 소액(≤1천원) 자동 배치: 운영비 → 없으면 후원 순위 1위.
 * (대표·국고 중간 대체는 쓰지 않음)
 */
export function pickSmallDonationAutoAssignMember(
  members: Member[],
  memberPositions?: Record<string, string> | null
): Member | undefined {
  return (
    pickOperatingMember(members, memberPositions) ||
    pickTopRankedDonationMember(members, memberPositions)
  );
}

function isRepresentativeMember(
  member: Pick<Member, "id">,
  memberPositions?: Record<string, string> | null
): boolean {
  return String(memberPositions?.[member.id] || "").trim() === "대표";
}

/**
 * 미매칭(멤버명 불일치) 후원 자동배치 대상 — 대표 → 운영비 → 국고.
 * 후원 순위 1위로의 임의 배치는 하지 않는다(사용자가 백오피스에서 수동 지정).
 */
export function pickUnmatchedAutoAssignMember(
  members: Member[],
  memberPositions?: Record<string, string> | null
): Member | undefined {
  if (!Array.isArray(members) || members.length === 0) return undefined;
  const positions = memberPositions || null;
  const representative = members.find((m) => m?.id && isRepresentativeMember(m, positions));
  if (representative) return representative;
  return pickDefaultToonationMember(members, { memberPositions: positions });
}

/** 후원자명만 있을 때 — 엑셀표 1등(대표·운영비 제외, 후원 총액 1위) */
export function pickTopRankedDonationMember(
  members: Member[],
  memberPositions?: Record<string, string> | null
): Member | undefined {
  if (!Array.isArray(members) || members.length === 0) return undefined;
  const positions = memberPositions || null;
  const orderIndex = buildMemberCreationOrderIndex(members);

  const isOperating = (m: Member) =>
    isOperatingSettlementMember(
      { id: m.id, name: m.name, operating: m.operating, realName: m.realName },
      positions
    );

  const rankable = members.filter(
    (m) => m?.id && !isRepresentativeMember(m, positions) && !isOperating(m)
  );
  if (rankable.length > 0) {
    return [...rankable].sort((a, b) => compareMembersByDonationTotal(a, b, orderIndex))[0];
  }

  const nonOperating = members.filter((m) => m?.id && !isOperating(m));
  if (nonOperating.length > 0) return nonOperating[0];

  return members.find((m) => m?.id);
}

export function resolveMemberLookupName(event: DonationEvent): string {
  const player = String(event.playerName || event.recipientName || "").trim();
  if (player) return player;
  return "";
}

const GENERIC_DONOR_LOOKUP_NAMES = new Set([
  normalizeComparableName("익명"),
  normalizeComparableName("anonymous"),
  normalizeComparableName("후원자"),
  normalizeComparableName("시청자"),
  normalizeComparableName("unknown"),
]);

function isUsefulDonorLookupName(name: string): boolean {
  const stripped = stripHonorificSuffix(name);
  return stripped.length >= 2 && !GENERIC_DONOR_LOOKUP_NAMES.has(stripped);
}

function memberFuzzyCandidates(members: Member[]): { label: string; value: Member }[] {
  return members.flatMap((m) => memberNameCandidates(m).map((label) => ({ label, value: m })));
}

function matchMemberByAliasFuzzy(
  lookupName: string,
  members: Member[],
  aliases: DonorAlias[],
  threshold?: number,
  scorer: (a: string, b: string) => number = nameSimilarityScore
): Member | undefined {
  if (!lookupName || aliases.length === 0) return undefined;
  const aliasFuzzy = findBestFuzzyNameMatch(
    lookupName,
    aliases.map((a) => ({ label: a.alias, value: a })),
    threshold,
    scorer
  );
  if (!aliasFuzzy) return undefined;
  return members.find((m) => m.id === aliasFuzzy.item.value.memberId);
}

/** 메시지·플레이어 필드에서 멤버 매칭 후보(앞쪽 우선) — `익명` 등 일반 토큰 제외 */
export function resolveMemberLookupCandidates(event: DonationEvent): string[] {
  const out: string[] = [];
  const push = (raw?: string) => {
    const t = String(raw || "")
      .trim()
      .replace(/[,.:;!?~]+$/g, "")
      .trim();
    if (!t || out.includes(t)) return;
    if (!isUsefulDonorLookupName(t)) return;
    out.push(t);
  };
  push(event.playerName);
  push(event.recipientName);
  const msg = String(event.message || "").trim();
  if (msg) {
    for (const tok of msg.split(/\s+/).filter(Boolean)) {
      if (isAccountFormatToken(tok)) continue;
      push(tok);
    }
  }
  return out;
}

/** 후원자명 — 플레이어·메시지 매칭 실패 시 유사 일치 후보 */
export function resolveDonorLookupCandidate(event: DonationEvent): string | undefined {
  const donor = String(event.donorName || "").trim();
  return isUsefulDonorLookupName(donor) ? donor : undefined;
}

function isValidSplitDonorPrefix(prefix: string): boolean {
  const p = prefix.trim();
  if (p.length < 1) return false;
  const norm = normalizeComparableName(p);
  if (norm === "계좌" || norm === "계좌후원") return false;
  return true;
}

export type SeparatedDonorMemberResult = {
  cleanDonorName: string;
  member: Member;
  memberToken: string;
};

/**
 * 후원자 닉네임에 멤버명이 함께 들어온 경우 자동 분리
 * 예: "댕기 수린" → donor: "댕기", member: "수린"
 *     "댕기_수린", "댕기/수린", "댕기-수린", "댕기(수린)", "[수린] 댕기", "댕기->수린", "댕기@수린"
 */
export function extractSeparatedDonorAndMember(
  rawDonorName: string,
  members: Member[],
  aliases: DonorAlias[] = []
): SeparatedDonorMemberResult | null {
  const raw = String(rawDonorName || "").trim();
  if (!raw || !Array.isArray(members) || members.length === 0) return null;

  // 1. Bracket suffix: "댕기(수린)", "댕기 [수린]", "댕기<수린>"
  const bracketSuffixMatch = raw.match(/^(.*?)\s*[\(\[\{<]\s*([^\)\]\}>]+)\s*[\)\]\}>]\s*$/);
  if (bracketSuffixMatch) {
    const prefix = bracketSuffixMatch[1]!.trim();
    const candidate = bracketSuffixMatch[2]!.trim();
    if (isValidSplitDonorPrefix(prefix) && candidate) {
      const matched =
        matchMemberByName(candidate, members, aliases) ||
        matchMemberByRelaxedFuzzy(candidate, members, aliases);
      if (matched) {
        return {
          cleanDonorName: prefix,
          member: matched,
          memberToken: candidate,
        };
      }
    }
  }

  // Bracket prefix: "[수린] 댕기", "(수린) 댕기"
  const bracketPrefixMatch = raw.match(/^\s*[\(\[\{<]\s*([^\)\]\}>]+)\s*[\)\]\}>]\s*(.+)$/);
  if (bracketPrefixMatch) {
    const candidate = bracketPrefixMatch[1]!.trim();
    const suffix = bracketPrefixMatch[2]!.trim();
    if (isValidSplitDonorPrefix(suffix) && candidate) {
      const matched =
        matchMemberByName(candidate, members, aliases) ||
        matchMemberByRelaxedFuzzy(candidate, members, aliases);
      if (matched) {
        return {
          cleanDonorName: suffix,
          member: matched,
          memberToken: candidate,
        };
      }
    }
  }

  // 2. Explicit arrow / at: "댕기->수린", "댕기>수린", "댕기@수린"
  const arrowMatch = raw.match(/^(.*?)\s*(?:->|>|@)\s*(.+)$/);
  if (arrowMatch) {
    const prefix = arrowMatch[1]!.trim();
    const suffix = arrowMatch[2]!.trim();
    if (isValidSplitDonorPrefix(prefix) && suffix) {
      const matched =
        matchMemberByName(suffix, members, aliases) ||
        matchMemberByRelaxedFuzzy(suffix, members, aliases);
      if (matched) {
        return {
          cleanDonorName: prefix,
          member: matched,
          memberToken: suffix,
        };
      }
    }
  }

  // 3. Separator symbols and whitespace: "댕기 수린", "대구 댕기 수린", "댕기_수린", "댕기-수린", "댕기/수린"
  const lastSepMatch = raw.match(/^(.*?)([\s_/\\,\-:~|]+)([^ \s_/\\,\-:~|]+)$/);
  if (lastSepMatch) {
    const prefix = lastSepMatch[1]!.trim().replace(/[\s_/\\,\-:~|]+$/, "").trim();
    const suffix = lastSepMatch[3]!.trim();
    if (isValidSplitDonorPrefix(prefix) && suffix) {
      const matched =
        matchMemberByName(suffix, members, aliases) ||
        matchMemberByRelaxedFuzzy(suffix, members, aliases);
      if (matched) {
        return {
          cleanDonorName: prefix,
          member: matched,
          memberToken: suffix,
        };
      }
    }
  }

  return null;
}

/** 입금자명 `후원자_멤버` `후원자-멤버` `후원자/멤버` — 허브가 나누지 못하고 넘긴 멤버 부분 (`->` 제외) */
function resolveDonorSeparatorCandidates(event: DonationEvent): string[] {
  const donor = String(event.donorName || "").trim();
  return donor
    .split(/\s*(?:->|>|@|_+|\/|(?<!-)-(?!>)|~|\||:)\s*|\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(1);
}

function resolveAllMemberLookupCandidates(event: DonationEvent): string[] {
  const out = resolveMemberLookupCandidates(event);
  for (const part of resolveDonorSeparatorCandidates(event)) {
    if (isUsefulDonorLookupName(part) && !out.includes(part)) out.push(part);
  }
  const donor = resolveDonorLookupCandidate(event);
  if (donor && !out.includes(donor)) out.push(donor);
  return out;
}

function memberNameCandidates(member: Member): string[] {
  const out = new Set<string>();
  const push = (v?: string) => {
    const s = String(v || "").trim();
    if (s) out.add(s);
  };
  push(member.name);
  push(member.realName);
  return Array.from(out);
}

/** 3글자 한글 이름(예: "서유하")의 성을 뺀 뒤 2글자("유하")가 로스터에서 유일할 때만 반환 */
function collectUniqueHangulGivenName2(members: Member[]): Array<{ member: Member; given2: string }> {
  const buckets = new Map<string, Set<string>>();
  const memberById = new Map<string, Member>();
  const allShortNames = new Set<string>();

  for (const member of members) {
    if (!member?.id) continue;
    memberById.set(member.id, member);
    for (const label of memberNameCandidates(member)) {
      const norm = normalizeName(label);
      if (/^[가-힣]{2}$/.test(norm)) {
        allShortNames.add(norm);
      }
      if (/^[가-힣]{3}$/.test(norm)) {
        const given2 = norm.slice(-2);
        let set = buckets.get(given2);
        if (!set) {
          set = new Set<string>();
          buckets.set(given2, set);
        }
        set.add(member.id);
      }
    }
  }

  const out: Array<{ member: Member; given2: string }> = [];
  for (const [given2, ids] of buckets.entries()) {
    if (ids.size !== 1 || allShortNames.has(given2)) continue;
    const [onlyId] = Array.from(ids);
    const member = onlyId ? memberById.get(onlyId) : undefined;
    if (member) out.push({ member, given2 });
  }
  return out;
}

function matchMemberByMessageContains(message: string, members: Member[]): Member | undefined {
  const raw = String(message || "").trim();
  if (!raw) return undefined;
  const normalizedMessage = normalizeName(raw);
  let best: { member: Member; score: number } | null = null;
  for (const member of members) {
    for (const label of memberNameCandidates(member)) {
      const trimmed = String(label || "").trim();
      if (trimmed.length < 2) continue;
      const normalizedLabel = normalizeName(trimmed);
      if (!normalizedLabel) continue;
      const matched =
        raw.includes(trimmed) ||
        normalizedMessage.includes(normalizedLabel) ||
        raw.includes(stripHonorificSuffix(trimmed));
      if (!matched) continue;
      const score = normalizedLabel.length;
      if (!best || score > best.score) {
        best = { member, score };
      }
    }
  }
  if (best) return best.member;

  if (normalizedMessage.length >= 2) {
    for (const { member, given2 } of collectUniqueHangulGivenName2(members)) {
      if (raw.includes(given2) || normalizedMessage.includes(given2)) {
        return member;
      }
    }
  }
  return undefined;
}

/** 공백 없는 메시지·부분 문자열까지 후보 토큰 추출 */
function extractMessageLookupTokens(message: string): {
  wordTokens: string[];
  compactSlices: string[];
} {
  const wordTokens: string[] = [];
  const compactSlices: string[] = [];
  const seen = new Set<string>();
  const push = (target: string[], rawValue: string) => {
    const t = String(rawValue || "")
      .trim()
      .replace(/[,.:;!?~]+$/g, "")
      .trim();
    if (!t || !isUsefulDonorLookupName(t)) return;
    const key = normalizeName(t);
    if (!key || seen.has(key)) return;
    seen.add(key);
    target.push(t);
  };
  const raw = String(message || "").trim();
  if (!raw) return { wordTokens, compactSlices };
  for (const tok of raw.split(/\s+/).filter(Boolean)) {
    if (isAccountFormatToken(tok)) continue;
    push(wordTokens, tok);
  }
  const compact = normalizeName(raw);
  if (compact.length >= 2) {
    const maxLen = Math.min(8, compact.length);
    for (let len = 2; len <= maxLen; len += 1) {
      for (let i = 0; i <= compact.length - len; i += 1) {
        if (wordTokens.length + compactSlices.length >= 48) break;
        push(compactSlices, compact.slice(i, i + len));
      }
      if (wordTokens.length + compactSlices.length >= 48) break;
    }
  }
  return { wordTokens, compactSlices };
}

/** 메시지 토큰·부분 문자열 유사 일치 — `홍스`↔`홍쓰`, 공백 없는 닉 포함 */
function matchMemberByMessageFuzzy(
  message: string,
  members: Member[],
  aliases: DonorAlias[],
  threshold = MEMBER_NAME_FUZZY_AUTO_APPLY_THRESHOLD
): Member | undefined {
  const { wordTokens, compactSlices } = extractMessageLookupTokens(message);
  if (wordTokens.length === 0 && compactSlices.length === 0) return undefined;
  const fuzzyCandidates = memberFuzzyCandidates(members);
  let best: { member: Member; score: number } | null = null;

  for (const token of wordTokens) {
    const aliasMatch = matchMemberByAliasFuzzy(token, members, aliases, threshold);
    if (aliasMatch) {
      const score = 1;
      if (!best || score > best.score) best = { member: aliasMatch, score };
      continue;
    }
    const fuzzy = findBestFuzzyNameMatch(token, fuzzyCandidates, threshold);
    if (!fuzzy) continue;
    if (!best || fuzzy.score > best.score) {
      best = { member: fuzzy.item.value, score: fuzzy.score };
    }
  }

  // 공백 없는 연속 슬라이스(2글자 등)는 엄격 발음/편집 유사도로만 매칭해 일반 응원 문구 오탐 차단
  const compactThreshold = Math.max(threshold, MEMBER_NAME_FUZZY_THRESHOLD);
  for (const slice of compactSlices) {
    const aliasMatch = matchMemberByAliasFuzzy(
      slice,
      members,
      aliases,
      compactThreshold,
      nameSimilarityScoreStrictForSubstring
    );
    if (aliasMatch) {
      const score = 0.99;
      if (!best || score > best.score) best = { member: aliasMatch, score };
      continue;
    }
    const fuzzy = findBestFuzzyNameMatch(
      slice,
      fuzzyCandidates,
      compactThreshold,
      nameSimilarityScoreStrictForSubstring
    );
    if (!fuzzy) continue;
    if (!best || fuzzy.score > best.score) {
      best = { member: fuzzy.item.value, score: fuzzy.score };
    }
  }

  return best?.member;
}

function matchMemberByName(
  lookupName: string,
  members: Member[],
  aliases: DonorAlias[]
): Member | undefined {
  if (!lookupName) return undefined;
  const normalized = normalizeName(lookupName);
  const stripped = stripHonorificSuffix(lookupName);

  const aliasMatch = aliases.find(
    (a) =>
      normalizeName(a.alias) === normalized ||
      stripHonorificSuffix(a.alias) === stripped
  );
  if (aliasMatch) {
    return members.find((m) => m.id === aliasMatch.memberId);
  }

  const aliasFuzzy = matchMemberByAliasFuzzy(lookupName, members, aliases, undefined);
  if (aliasFuzzy) return aliasFuzzy;

  const exact = members.find((m) => m.name === lookupName || m.realName === lookupName);
  if (exact) return exact;

  const normalizedMatch = members.find((m) =>
    memberNameCandidates(m).some(
      (label) => normalizeName(label) === normalized || stripHonorificSuffix(label) === stripped
    )
  );
  if (normalizedMatch) return normalizedMatch;

  /** `태호` → `BT태호`, `BT태호` ⊃ `태호` — 접두·접미·포함 유사 일치 */
  if (normalized.length >= 2) {
    let partialBest: { member: Member; score: number } | null = null;
    for (const member of members) {
      for (const label of memberNameCandidates(member)) {
        const memberNorm = normalizeName(label);
        if (!memberNorm) continue;
        const memberCore = memberNorm.replace(/^bt(?=[가-힣])/, "") || memberNorm;
        const lookupCore = normalized.replace(/^bt(?=[가-힣])/, "") || normalized;

        let score = 0;
        if (memberNorm.endsWith(normalized) || memberNorm.endsWith(lookupCore)) {
          score = Math.max(normalized.length, lookupCore.length) / memberNorm.length;
        } else if (normalized.endsWith(memberNorm) || lookupCore.endsWith(memberCore)) {
          score = memberNorm.length / Math.max(normalized.length, lookupCore.length);
        } else if (
          memberNorm.includes(normalized) ||
          normalized.includes(memberNorm) ||
          memberCore.includes(lookupCore) ||
          lookupCore.includes(memberCore)
        ) {
          score =
            (Math.min(normalized.length, memberNorm.length) / Math.max(normalized.length, memberNorm.length)) *
            0.92;
        }
        if (score >= 0.35 && (!partialBest || score > partialBest.score)) {
          partialBest = { member, score };
        }
      }
    }
    if (partialBest) return partialBest.member;

    let givenBest: { member: Member; score: number } | null = null;
    for (const { member, given2 } of collectUniqueHangulGivenName2(members)) {
      let score = 0;
      if (normalized.endsWith(given2)) score = 0.85;
      else if (normalized.includes(given2)) score = 0.7;
      if (score > 0 && (!givenBest || score > givenBest.score)) {
        givenBest = { member, score };
      }
    }
    if (givenBest) return givenBest.member;
  }

  const fuzzyCandidates = members.flatMap((m) =>
    memberNameCandidates(m).map((label) => ({ label, value: m }))
  );
  const fuzzy = findBestFuzzyNameMatch(lookupName, fuzzyCandidates);
  return fuzzy?.item.value;
}

/** 완화 fuzzy·별칭 유사 일치 — 자동 반영·미매칭 제안 공통 */
function matchMemberByRelaxedFuzzy(
  lookupName: string,
  members: Member[],
  aliases: DonorAlias[],
  threshold = MEMBER_NAME_FUZZY_AUTO_APPLY_THRESHOLD
): Member | undefined {
  if (!lookupName) return undefined;

  const aliasMatch = matchMemberByAliasFuzzy(lookupName, members, aliases, threshold);
  if (aliasMatch) return aliasMatch;

  const fuzzy = findBestFuzzyNameMatch(lookupName, memberFuzzyCandidates(members), threshold);
  return fuzzy?.item.value;
}

export type MapToMemberOptions = {
  /** 유사 일치 실패 시 운영비→대표→국고 자동 배치 */
  autoAssignToonPlayer?: boolean;
  memberPositions?: Record<string, string> | null;
  /** 메시지 매칭 실패 시 이 멤버로 넣는다. 없으면 기존 자동 배치. */
  preferredAutoAssignMemberId?: string | null;
};

export function matchMemberByNameStrict(
  lookupName: string,
  members: Member[],
  aliases: DonorAlias[] = []
): Member | undefined {
  if (!lookupName) return undefined;
  const normalized = normalizeName(lookupName);
  const stripped = stripHonorificSuffix(lookupName);

  const aliasMatch = aliases.find(
    (a) =>
      normalizeName(a.alias) === normalized ||
      stripHonorificSuffix(a.alias) === stripped
  );
  if (aliasMatch) {
    return members.find((m) => m.id === aliasMatch.memberId);
  }

  const exact = members.find((m) => m.name === lookupName || m.realName === lookupName);
  if (exact) return exact;

  const normalizedMatch = members.find((m) =>
    memberNameCandidates(m).some(
      (label) => normalizeName(label) === normalized || stripHonorificSuffix(label) === stripped
    )
  );
  if (normalizedMatch) return normalizedMatch;

  return undefined;
}

export function mapToMember(
  event: DonationEvent,
  members: Member[],
  aliases: DonorAlias[] = [],
  opts?: MapToMemberOptions
): DonationEvent {
  const separated = extractSeparatedDonorAndMember(event.donorName || "", members, aliases);
  const rawMsg = String(event.message || "").trim();

  // 1. 후원 대상자(playerName/recipientName)에 명시된 멤버명/별칭의 정확 일치 최우선 평가
  const explicitPlayer = String(event.playerName || event.recipientName || "").trim();
  if (explicitPlayer) {
    const strictPlayerMatch = matchMemberByNameStrict(explicitPlayer, members, aliases);
    if (strictPlayerMatch) {
      return {
        ...event,
        memberId: strictPlayerMatch.id,
        playerName: explicitPlayer,
        ...(separated
          ? {
              donorName: separated.cleanDonorName,
              displayName: separated.cleanDonorName,
            }
          : {}),
        status: "processed",
      };
    }
  }

  // 2. 메시지 본문에 멤버명이 정확히 포함된 경우 평가
  const messageMatched = matchMemberByMessageContains(rawMsg, members);
  if (messageMatched) {
    return {
      ...event,
      memberId: messageMatched.id,
      ...(separated
        ? {
            donorName: separated.cleanDonorName,
            displayName: separated.cleanDonorName,
          }
        : {}),
      status: "processed",
    };
  }

  // 3. 메시지 본문 토큰 퍼지 매칭
  const messageFuzzyMatched = matchMemberByMessageFuzzy(rawMsg, members, aliases);
  if (messageFuzzyMatched) {
    return {
      ...event,
      memberId: messageFuzzyMatched.id,
      memberFuzzyMatched: true,
      ...(separated
        ? {
            donorName: separated.cleanDonorName,
            displayName: separated.cleanDonorName,
          }
        : {}),
      status: "processed",
    };
  }

  if (separated) {
    return {
      ...event,
      memberId: separated.member.id,
      donorName: separated.cleanDonorName,
      displayName: separated.cleanDonorName,
      playerName: event.playerName || separated.member.name,
      recipientName: event.recipientName || separated.member.name,
      message: rawMsg || separated.member.name,
      status: "processed",
    };
  }

  // 4. 기타 후보군(입금자명 분리자 등) 매칭
  const candidates = resolveAllMemberLookupCandidates(event);
  for (const lookupName of candidates) {
    const matched = matchMemberByName(lookupName, members, aliases);
    if (matched) {
      return {
        ...event,
        memberId: matched.id,
        playerName: event.playerName || lookupName,
        status: "processed",
      };
    }
  }

  /** 엄격 매칭 실패 시 — 완화 유사 일치로 자동 반영 */
  for (const lookupName of candidates) {
    const relaxed = matchMemberByRelaxedFuzzy(lookupName, members, aliases);
    if (relaxed) {
      return {
        ...event,
        memberId: relaxed.id,
        playerName: event.playerName || lookupName,
        memberFuzzyMatched: true,
        status: "processed",
      };
    }
  }

  // 5. 직급 단독 매칭 (예: "실장", "공주", "대표" 등 직급이 겹치지 않는 경우 해당 직급 멤버로 매칭)
  if (opts?.memberPositions) {
    const posText = `${String(event.donorName || "")} ${String(event.message || "")} ${String(event.playerName || "")} ${String(event.recipientName || "")}`.trim();
    const matchedPositions = findTargetPositionsFromDonationText(posText, opts.memberPositions, {
      members,
    });
    if (matchedPositions.length === 1) {
      const targetPos = matchedPositions[0]!;
      const posMembers = members.filter(
        (m) => m?.id && String(opts.memberPositions?.[m.id] || "").trim() === targetPos
      );
      if (posMembers.length === 1) {
        return {
          ...event,
          memberId: posMembers[0]!.id,
          status: "processed",
        };
      }
    }
  }

  /**
   * 유사 일치로도 못 찾으면(멤버명 불일치) 자동 배치:
   * - 지정 인원(자동부여 멤버) → 대표 → 운영비 → 국고
   * 후원 순위 1위로의 임의 배치는 하지 않는다(사용자가 백오피스에서 수동 지정).
   */
  if (opts?.autoAssignToonPlayer) {
    const preferredId = String(opts.preferredAutoAssignMemberId || "").trim();
    const preferred = preferredId ? members.find((m) => m.id === preferredId) : undefined;
    if (preferred) {
      return {
        ...event,
        memberId: preferred.id,
        memberAutoAssigned: true,
        status: "processed",
      };
    }
    const fallback = pickUnmatchedAutoAssignMember(members, opts.memberPositions);
    if (fallback) {
      return {
        ...event,
        memberId: fallback.id,
        memberAutoAssigned: true,
        status: "processed",
      };
    }
  }

  return { ...event, status: "unmatched" };
}

/** 미매칭 UI — 멤버 드롭다운 기본값 제안(자동 반영 아님) */
export function suggestMemberForDonationEvent(
  event: DonationEvent,
  members: Member[],
  aliases: DonorAlias[] = [],
  memberPositions?: Record<string, string> | null
): Member | undefined {
  if (!Array.isArray(members) || members.length === 0) return undefined;
  const msgMatch = matchMemberByMessageContains(event.message || "", members);
  if (msgMatch) return msgMatch;
  const separated = extractSeparatedDonorAndMember(event.donorName || "", members, aliases);
  if (separated) return separated.member;
  for (const lookupName of resolveAllMemberLookupCandidates(event)) {
    const exact = matchMemberByName(lookupName, members, aliases);
    if (exact) return exact;
  }
  const msgFuzzy = matchMemberByMessageFuzzy(event.message || "", members, aliases);
  if (msgFuzzy) return msgFuzzy;
  for (const lookupName of resolveAllMemberLookupCandidates(event)) {
    const relaxed = matchMemberByRelaxedFuzzy(lookupName, members, aliases);
    if (relaxed) return relaxed;
  }
  // 자동배치와 동일 규칙: 후원 순위 1위로는 제안하지 않는다(대표 → 운영비 → 국고).
  return pickUnmatchedAutoAssignMember(members, memberPositions);
}
