import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import type {
  AppState,
  Member,
  NansaDayBulletGrantLog,
  NansaDayMemberLedger,
  NansaDayOverlayTheme,
  NansaDayRoundLog,
  NansaDaySettings,
  NansaDayShotEvent,
  NansaDayState,
} from "@/types";

export const NANSA_OVERLAY_THEMES: Array<{
  id: NansaDayOverlayTheme;
  label: string;
  desc: string;
}> = [
  { id: "broadcast", label: "방송 속보", desc: "크림슨 좌측 바 · 뉴스 속보형" },
  { id: "studio", label: "다크 미니멀", desc: "리니어 차콜 · 군더더기 없는 깔끔형" },
  { id: "gold", label: "골드 VIP", desc: "옵시디언 + 메탈릭 골드" },
  { id: "violet", label: "바이올렛", desc: "엑셀 바이올렛 상황표 연동" },
  { id: "neon", label: "네온 사이버", desc: "딥 네이비 + 시안·마젠타 네온 글로우" },
  { id: "military", label: "전술 작전", desc: "밀리터리 올리브 + 앰버 스코프" },
  { id: "arcade", label: "레트로 아케이드", desc: "하이퍼 블루 + 네온 핑크·옐로우" },
  { id: "sakura", label: "벚꽃 핑크", desc: "다크 로즈 + 소프트 핑크" },
];

export function normalizeNansaDayOverlayTheme(raw?: unknown): NansaDayOverlayTheme {
  const v = String(raw || "").trim().toLowerCase();
  if (
    v === "studio" ||
    v === "gold" ||
    v === "violet" ||
    v === "broadcast" ||
    v === "neon" ||
    v === "military" ||
    v === "arcade" ||
    v === "sakura"
  ) {
    return v;
  }
  return "broadcast";
}

export const DEFAULT_NANSA_DAY_SETTINGS: NansaDaySettings = {
  enabled: false,
  accumulateUnitWon: 300_000,
  prizePerBulletWon: 20_000,
  penaltyPerBulletWon: 20_000,
  memberInputEnabled: true,
  instantRewardOnFire: false,
  autoPlayOnFire: false,
  ttsEnabled: true,
  overlayPaused: false,
  ttsVoiceId: "",
  ttsVoiceName: "",
  ttsVolume: 80,
  memberTtsEnabled: {},
  memberTtsVoices: {},
  overlayShowMessage: true,
  overlayTheme: "broadcast",
  sfxEnabled: true,
  sfxUrl: "",
  sfxName: "",
  sfxVolume: 80,
};

export const EMPTY_NANSA_LEDGER: NansaDayMemberLedger = {
  bullets: 0,
  accumulatedCarryWon: 0,
  totalEarnedBullets: 0,
  rouletteBullets: 0,
  manualBullets: 0,
  firedBullets: 0,
  hitBullets: 0,
  prizeWon: 0,
  penaltyWon: 0,
  roundFiredCount: 0,
};

const MAX_SHOT_LOGS = 200;
const MAX_GRANT_LOGS = 200;
const MAX_ROUND_LOGS = 50;
const MAX_PROCESSED_IDS = 600;

export function normalizeNansaDaySettings(raw?: Partial<NansaDaySettings> | null): NansaDaySettings {
  const s = raw || {};
  const unit = Number(s.accumulateUnitWon);
  const prize = Number(s.prizePerBulletWon);
  const penalty = Number(s.penaltyPerBulletWon);
  const memberTts: Record<string, boolean> = {};
  if (s.memberTtsEnabled && typeof s.memberTtsEnabled === "object") {
    for (const [k, v] of Object.entries(s.memberTtsEnabled)) {
      if (k && typeof v === "boolean") memberTts[k] = v;
    }
  }
  const memberVoices: Record<string, string> = {};
  if (s.memberTtsVoices && typeof s.memberTtsVoices === "object") {
    for (const [k, v] of Object.entries(s.memberTtsVoices)) {
      if (k && typeof v === "string" && v.trim()) memberVoices[k] = v.trim();
    }
  }
  const vol = Number(s.ttsVolume);
  return {
    enabled: Boolean(s.enabled),
    accumulateUnitWon: Number.isFinite(unit) && unit >= 1000 ? Math.floor(unit) : 300_000,
    prizePerBulletWon: Number.isFinite(prize) && prize >= 0 ? Math.floor(prize) : 20_000,
    penaltyPerBulletWon: Number.isFinite(penalty) && penalty >= 0 ? Math.floor(penalty) : 20_000,
    memberInputEnabled: s.memberInputEnabled !== false,
    instantRewardOnFire: Boolean(s.instantRewardOnFire),
    autoPlayOnFire: Boolean(s.autoPlayOnFire),
    ttsEnabled: s.ttsEnabled !== false,
    overlayPaused: Boolean(s.overlayPaused),
    ttsVoiceId: typeof s.ttsVoiceId === "string" ? s.ttsVoiceId.trim() : "",
    ttsVoiceName: typeof s.ttsVoiceName === "string" ? s.ttsVoiceName.trim() : "",
    ttsVolume: Number.isFinite(vol) ? Math.max(0, Math.min(200, Math.round(vol))) : 80,
    memberTtsEnabled: memberTts,
    memberTtsVoices: memberVoices,
    overlayShowMessage: s.overlayShowMessage !== false,
    overlayTheme: normalizeNansaDayOverlayTheme(s.overlayTheme),
    sfxEnabled: s.sfxEnabled !== false,
    sfxUrl: typeof s.sfxUrl === "string" ? s.sfxUrl.trim() : "",
    sfxName: typeof s.sfxName === "string" ? s.sfxName.trim() : "",
    sfxVolume: Number.isFinite(Number(s.sfxVolume))
      ? Math.max(0, Math.min(200, Math.round(Number(s.sfxVolume))))
      : 80,
    ...(typeof s.enabledAt === "number" && Number.isFinite(s.enabledAt) ? { enabledAt: s.enabledAt } : {}),
    ...(typeof s.resetAt === "number" && Number.isFinite(s.resetAt) ? { resetAt: s.resetAt } : {}),
  };
}

export function normalizeNansaDayLedger(raw?: Partial<NansaDayMemberLedger> | null): NansaDayMemberLedger {
  const l = raw || {};
  const nn = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  };
  const sn = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  };
  return {
    bullets: nn(l.bullets),
    accumulatedCarryWon: nn(l.accumulatedCarryWon),
    totalEarnedBullets: nn(l.totalEarnedBullets),
    rouletteBullets: nn(l.rouletteBullets),
    manualBullets: sn(l.manualBullets),
    firedBullets: nn(l.firedBullets),
    hitBullets: nn(l.hitBullets),
    prizeWon: nn(l.prizeWon),
    penaltyWon: nn(l.penaltyWon),
    roundFiredCount: nn(l.roundFiredCount),
    ...(typeof l.lastFiredAt === "number" && Number.isFinite(l.lastFiredAt)
      ? { lastFiredAt: l.lastFiredAt }
      : {}),
  };
}

export function normalizeNansaDayState(raw?: Partial<NansaDayState> | null): NansaDayState {
  const src = raw || {};
  const memberStats: Record<string, NansaDayMemberLedger> = {};
  if (src.memberStats && typeof src.memberStats === "object") {
    for (const [k, v] of Object.entries(src.memberStats)) {
      if (k && v && typeof v === "object") {
        memberStats[k] = normalizeNansaDayLedger(v);
      }
    }
  }
  return {
    settings: normalizeNansaDaySettings(src.settings),
    memberStats,
    logs: Array.isArray(src.logs) ? src.logs.slice(0, MAX_SHOT_LOGS) : [],
    bulletGrants: Array.isArray(src.bulletGrants) ? src.bulletGrants.slice(0, MAX_GRANT_LOGS) : [],
    processedDonationIds: Array.isArray(src.processedDonationIds)
      ? src.processedDonationIds.slice(-MAX_PROCESSED_IDS)
      : [],
    processedRouletteIds: Array.isArray(src.processedRouletteIds)
      ? src.processedRouletteIds.slice(-MAX_PROCESSED_IDS)
      : [],
    currentRound:
      typeof src.currentRound === "number" && Number.isFinite(src.currentRound) && src.currentRound >= 1
        ? Math.floor(src.currentRound)
        : 1,
    roundLogs: Array.isArray(src.roundLogs) ? src.roundLogs.slice(0, MAX_ROUND_LOGS) : [],
    updatedAt: typeof src.updatedAt === "number" ? src.updatedAt : Date.now(),
  };
}

/** 대표 또는 운영비/국고 멤버는 난사데이 총알 및 피격 대상에서 제외 */
export function isNansaDayExcludedMember(
  state: Pick<AppState, "memberPositions" | "zubzubSettings">,
  member: Pick<Member, "id" | "name" | "operating" | "realName">
): boolean {
  if (!member?.id) return true;
  if (isOperatingSettlementMember(member, state.memberPositions)) return true;
  if (state.zubzubSettings?.representativeMemberId && state.zubzubSettings.representativeMemberId === member.id) {
    return true;
  }
  const pos = String(
    state.memberPositions?.[member.id] ||
      (member.name ? state.memberPositions?.[member.name] : "") ||
      ""
  ).trim();
  if (pos === "대표") return true;
  if (pos.includes("대표") && !pos.includes("부대표")) return true;
  return false;
}

export function getNansaDayEligibleMembers(state: AppState): Member[] {
  return (state.members || []).filter((m) => !isNansaDayExcludedMember(state, m));
}

export function isMemberNansaTtsEnabled(settings: NansaDaySettings, memberId: string): boolean {
  if (!settings.ttsEnabled) return false;
  const perMember = settings.memberTtsEnabled?.[memberId];
  return perMember !== false;
}

/** 보유 총알이 5발 이상일 때 5의 배수 연발 발사 가능 */
export function canFireNansaBurst(bullets: number): boolean {
  const b = Math.floor(Number(bullets) || 0);
  return b >= 5;
}

export function validateNansaFireCount(
  bullets: number,
  requestedCount: number
): { ok: true; count: number } | { ok: false; error: string } {
  const b = Math.floor(Number(bullets) || 0);
  const c = Math.floor(Number(requestedCount) || 0);
  if (b <= 0) return { ok: false, error: "보유 중인 총알이 없습니다." };
  if (c < 1) return { ok: false, error: "발사할 총알은 1발 이상이어야 합니다." };
  if (c > b) return { ok: false, error: `보유 총알(${b}발)보다 많이 쏠 수 없습니다.` };
  if (c > 1 && !canFireNansaBurst(b)) {
    return { ok: false, error: "연발 발사는 보유 총알이 5발 이상일 때 가능합니다." };
  }
  if (c > 1 && c % 5 !== 0) {
    return { ok: false, error: "발사 개수는 1발 또는 5의 배수(5, 10, 15...)만 가능합니다." };
  }
  return { ok: true, count: c };
}

export function formatManLabel(won: number): string {
  const n = Math.max(0, Math.round(Number(won) || 0));
  if (n >= 10_000 && n % 10_000 === 0) {
    return `${(n / 10_000).toLocaleString("ko-KR")}만원`;
  }
  return `${n.toLocaleString("ko-KR")}원`;
}

export function buildNansaShotTtsText(
  targetMemberName: string,
  bulletCount: number,
  penaltyWon: number,
  message: string
): string {
  const penaltyText = formatManLabel(penaltyWon);
  const hitPhrase = `익명 총알 ${bulletCount}개 발사 완료! ${targetMemberName} 벌금 ${penaltyText}!`;
  const msg = String(message || "").trim();
  return msg ? `${hitPhrase} ${msg}` : hitPhrase;
}

/** 후원 금액 30만원 누적 시 1발 자동 장전 (대표·운영비 제외) */
export function applyNansaDayDonationAccumulation(
  state: AppState,
  donations: Array<{ id: string; memberId?: string; amount: number }>
): { state: AppState; grantedCount: number } {
  const nansa = normalizeNansaDayState(state.nansaDay);
  if (!nansa.settings.enabled || donations.length === 0) {
    return { state, grantedCount: 0 };
  }

  const unit = Math.max(1000, nansa.settings.accumulateUnitWon);
  const processedSet = new Set(nansa.processedDonationIds || []);
  const nextStats: Record<string, NansaDayMemberLedger> = { ...nansa.memberStats };
  const newGrants: NansaDayBulletGrantLog[] = [];
  let totalGranted = 0;

  for (const don of donations) {
    const donId = String(don.id || "").trim();
    const memberId = String(don.memberId || "").trim();
    const amount = Math.max(0, Math.round(Number(don.amount) || 0));
    if (!donId || !memberId || amount <= 0) continue;
    if (processedSet.has(donId)) continue;

    const member = (state.members || []).find((m) => m.id === memberId);
    if (!member || isNansaDayExcludedMember(state, member)) continue;

    processedSet.add(donId);
    const prev = normalizeNansaDayLedger(nextStats[memberId]);
    const combined = prev.accumulatedCarryWon + amount;
    const earned = Math.floor(combined / unit);
    const carry = combined % unit;

    nextStats[memberId] = {
      ...prev,
      bullets: prev.bullets + earned,
      accumulatedCarryWon: carry,
      totalEarnedBullets: prev.totalEarnedBullets + earned,
    };

    if (earned > 0) {
      totalGranted += earned;
      newGrants.push({
        id: `nd_acc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        at: Date.now(),
        memberId,
        memberName: member.name,
        count: earned,
        source: "accumulate",
        note: `${formatManLabel(unit)} 누적 장전`,
      });
    }
  }

  if (newGrants.length === 0 && processedSet.size === (nansa.processedDonationIds || []).length) {
    return { state, grantedCount: 0 };
  }

  const nextNansa: NansaDayState = {
    ...nansa,
    memberStats: nextStats,
    bulletGrants: [...newGrants, ...(nansa.bulletGrants || [])].slice(0, MAX_GRANT_LOGS),
    processedDonationIds: Array.from(processedSet).slice(-MAX_PROCESSED_IDS),
    updatedAt: Date.now(),
  };

  return {
    state: {
      ...state,
      nansaDay: nextNansa,
      updatedAt: Date.now(),
    },
    grantedCount: totalGranted,
  };
}

function sumNansaEligibleDonationsByMember(
  state: AppState,
  countFromAt: number,
  processedSet: Set<string>
): { sums: Map<string, number>; eligibleIds: string[] } {
  const sums = new Map<string, number>();
  const eligibleIds: string[] = [];
  const memberMap = new Map((state.members || []).map((m) => [m.id, m]));

  for (const don of state.donors || []) {
    if (!don || don.donationExcluded) continue;
    const amount = Math.round(Number(don.amount) || 0);
    const memberId = String(don.memberId || "").trim();
    if (!memberId || amount <= 0) continue;

    const member = memberMap.get(memberId);
    if (!member || isNansaDayExcludedMember(state, member)) continue;

    const id = String(don.id || "").trim();
    const splitIdx = id.indexOf(":split:");
    const baseId = splitIdx > 0 ? id.slice(0, splitIdx) : id;
    const inProcessed = Boolean((id && processedSet.has(id)) || (baseId && processedSet.has(baseId)));
    const afterStart = countFromAt > 0 && Number(don.createdAt || 0) >= countFromAt;
    if (!inProcessed && !afterStart) continue;

    sums.set(memberId, (sums.get(memberId) || 0) + amount);
    if (id) eligibleIds.push(id);
  }

  return { sums, eligibleIds };
}

/** 후원자 리스트 변경(멤버 재배치·나누기·삭제·수동추가) 시 난사데이 누적 금액·총알 재반영 */
export function reconcileNansaDayFromDonorEdits(
  nextState: AppState,
  prevState: AppState | null | undefined
): { state: AppState; changed: boolean } {
  const nansa = normalizeNansaDayState(nextState.nansaDay);
  if (!nansa.settings.enabled || !prevState) {
    return { state: nextState, changed: false };
  }

  const unit = Math.max(1000, nansa.settings.accumulateUnitWon);
  const countFromAt = Math.max(
    Number(nansa.settings.resetAt || 0),
    Number(nansa.settings.enabledAt || 0)
  );
  const processedSet = new Set(nansa.processedDonationIds || []);
  const prevRes = sumNansaEligibleDonationsByMember(prevState, countFromAt, processedSet);
  const nextRes = sumNansaEligibleDonationsByMember(nextState, countFromAt, processedSet);

  const memberIds = new Set<string>([
    ...Array.from(prevRes.sums.keys()),
    ...Array.from(nextRes.sums.keys()),
  ]);
  const memberMap = new Map((nextState.members || []).map((m) => [m.id, m]));
  const nextStats: Record<string, NansaDayMemberLedger> = { ...nansa.memberStats };
  const newGrants: NansaDayBulletGrantLog[] = [];
  const now = Date.now();
  let changed = false;

  for (const memberId of memberIds) {
    const prevSum = prevRes.sums.get(memberId) || 0;
    const nextSum = nextRes.sums.get(memberId) || 0;
    if (prevSum === nextSum) continue;

    changed = true;
    const prevEarned = Math.floor(prevSum / unit);
    const nextEarned = Math.floor(nextSum / unit);
    const deltaBullets = nextEarned - prevEarned;
    const nextCarry = nextSum % unit;
    const prevLedger = normalizeNansaDayLedger(nextStats[memberId]);

    nextStats[memberId] = {
      ...prevLedger,
      bullets: Math.max(0, prevLedger.bullets + deltaBullets),
      accumulatedCarryWon: nextCarry,
      totalEarnedBullets: Math.max(0, prevLedger.totalEarnedBullets + deltaBullets),
    };

    if (deltaBullets !== 0) {
      newGrants.push({
        id: `nd_sync_${now}_${Math.random().toString(36).slice(2, 7)}`,
        at: now,
        memberId,
        memberName: memberMap.get(memberId)?.name || memberId,
        count: deltaBullets,
        source: "accumulate",
        note: "후원자 리스트 변경 반영",
      });
    }
  }

  for (const id of nextRes.eligibleIds) {
    if (!processedSet.has(id)) {
      processedSet.add(id);
    }
  }

  if (!changed) {
    return { state: nextState, changed: false };
  }

  return {
    state: {
      ...nextState,
      nansaDay: {
        ...nansa,
        memberStats: nextStats,
        bulletGrants: [...newGrants, ...(nansa.bulletGrants || [])].slice(0, MAX_GRANT_LOGS),
        processedDonationIds: Array.from(processedSet).slice(-MAX_PROCESSED_IDS),
        updatedAt: now,
      },
      updatedAt: now,
    },
    changed: true,
  };
}

/** 수동 총알 추가/차감 또는 toona 룰렛 당첨 총알 지급 */
export function grantNansaDayBullets(
  state: AppState,
  input: {
    memberId: string;
    count: number;
    source: "roulette" | "manual";
    note?: string;
    externalId?: string;
  }
): { ok: true; state: AppState; granted: number } | { ok: false; error: string } {
  const nansa = normalizeNansaDayState(state.nansaDay);
  const memberId = String(input.memberId || "").trim();
  const member = (state.members || []).find((m) => m.id === memberId);
  if (!member) return { ok: false, error: "대상 멤버를 찾을 수 없습니다." };
  if (isNansaDayExcludedMember(state, member)) {
    return { ok: false, error: "대표/운영비 멤버는 총알을 보유할 수 없습니다." };
  }

  const delta = Math.trunc(Number(input.count) || 0);
  if (delta === 0) return { ok: false, error: "총알 수량이 0입니다." };
  if (input.source === "roulette" && delta < 0) {
    return { ok: false, error: "룰렛 지급 수량은 1 이상이어야 합니다." };
  }

  const extId = String(input.externalId || "").trim();
  const processedRoulette = new Set(nansa.processedRouletteIds || []);
  if (extId && input.source === "roulette" && processedRoulette.has(extId)) {
    return { ok: true, state, granted: 0 };
  }
  if (extId && input.source === "roulette") {
    processedRoulette.add(extId);
  }

  const prev = normalizeNansaDayLedger(nansa.memberStats[memberId]);
  const nextBullets = Math.max(0, prev.bullets + delta);
  const actualDelta = nextBullets - prev.bullets;

  const nextStats: Record<string, NansaDayMemberLedger> = {
    ...nansa.memberStats,
    [memberId]: {
      ...prev,
      bullets: nextBullets,
      totalEarnedBullets:
        actualDelta > 0 ? prev.totalEarnedBullets + actualDelta : prev.totalEarnedBullets,
      rouletteBullets:
        input.source === "roulette" && actualDelta > 0
          ? prev.rouletteBullets + actualDelta
          : prev.rouletteBullets,
      manualBullets:
        input.source === "manual" ? prev.manualBullets + actualDelta : prev.manualBullets,
    },
  };

  const grantLog: NansaDayBulletGrantLog = {
    id: `nd_${input.source}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    at: Date.now(),
    memberId,
    memberName: member.name,
    count: actualDelta,
    source: input.source,
    ...(input.note ? { note: String(input.note).slice(0, 120) } : {}),
  };

  return {
    ok: true,
    granted: actualDelta,
    state: {
      ...state,
      nansaDay: {
        ...nansa,
        memberStats: nextStats,
        bulletGrants: [grantLog, ...(nansa.bulletGrants || [])].slice(0, MAX_GRANT_LOGS),
        processedRouletteIds: Array.from(processedRoulette).slice(-MAX_PROCESSED_IDS),
        updatedAt: Date.now(),
      },
      updatedAt: Date.now(),
    },
  };
}

export const NANSA_RANDOM_TTS_VOICE_ID = "random";
export const NANSA_MESSAGE_MAX_LENGTH = 120;

export function resolveRandomNansaTtsVoiceId(
  requestedVoiceId: string,
  candidateVoiceIds: string[],
  randomFn: () => number = Math.random
): string {
  const req = String(requestedVoiceId || "").trim();
  if (req !== NANSA_RANDOM_TTS_VOICE_ID) return req;
  const pool = candidateVoiceIds.map((id) => String(id || "").trim()).filter(Boolean);
  if (pool.length === 0) return NANSA_RANDOM_TTS_VOICE_ID;
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
  return pool[idx]!;
}

/** 익명 총알 발사 (쏜 사람 상금 +2만/발, 맞은 사람 벌금 -2만/발) */
export function fireNansaDayBullets(
  state: AppState,
  input: {
    shooterMemberId: string;
    targetMemberId: string;
    count: number;
    message?: string;
    ttsVoiceId?: string;
    availableTtsVoiceIds?: string[];
  }
): { ok: true; state: AppState; shot: NansaDayShotEvent } | { ok: false; error: string } {
  const nansa = normalizeNansaDayState(state.nansaDay);
  if (!nansa.settings.enabled) {
    return { ok: false, error: "난사데이가 현재 비활성화 상태입니다." };
  }
  if (nansa.settings.memberInputEnabled === false) {
    return { ok: false, error: "어드민에서 멤버 입력이 잠금 상태입니다." };
  }

  const shooterId = String(input.shooterMemberId || "").trim();
  const targetId = String(input.targetMemberId || "").trim();
  if (!shooterId || !targetId) {
    return { ok: false, error: "발사자와 대상 멤버를 확인해 주세요." };
  }
  if (shooterId === targetId) {
    return { ok: false, error: "자기 자신에게는 총알을 쏠 수 없습니다." };
  }

  const shooter = (state.members || []).find((m) => m.id === shooterId);
  const target = (state.members || []).find((m) => m.id === targetId);
  if (!shooter || !target) {
    return { ok: false, error: "멤버 정보를 찾을 수 없습니다." };
  }
  if (isNansaDayExcludedMember(state, shooter)) {
    return { ok: false, error: "대표/운영비 멤버는 총알을 쏠 수 없습니다." };
  }
  if (isNansaDayExcludedMember(state, target)) {
    return { ok: false, error: "대표/운영비 멤버에게는 총알을 쏠 수 없습니다." };
  }

  const shooterLedger = normalizeNansaDayLedger(nansa.memberStats[shooterId]);
  const check = validateNansaFireCount(shooterLedger.bullets, input.count);
  if (!check.ok) return check;

  const count = check.count;
  const prizeWon = count * nansa.settings.prizePerBulletWon;
  const penaltyWon = count * nansa.settings.penaltyPerBulletWon;
  const targetLedger = normalizeNansaDayLedger(nansa.memberStats[targetId]);
  const message = String(input.message || "").trim().slice(0, NANSA_MESSAGE_MAX_LENGTH);
  const ttsText = buildNansaShotTtsText(target.name, count, penaltyWon, message);
  const ttsEnabledForTarget = isMemberNansaTtsEnabled(nansa.settings, targetId);
  const rawRequestedVoiceId =
    String(input.ttsVoiceId || "").trim() ||
    String(nansa.settings.memberTtsVoices?.[targetId] || "").trim() ||
    String(nansa.settings.ttsVoiceId || "").trim();
  const resolvedVoiceId = resolveRandomNansaTtsVoiceId(
    rawRequestedVoiceId,
    input.availableTtsVoiceIds || []
  );

  const now = Date.now();
  const currentRound = Math.max(1, Number(nansa.currentRound) || 1);
  const applyNow = Boolean(nansa.settings.instantRewardOnFire);
  const shot: NansaDayShotEvent = {
    id: `nd_shot_${now}_${Math.random().toString(36).slice(2, 7)}`,
    at: now,
    shooterMemberId: shooterId,
    targetMemberId: targetId,
    targetMemberName: target.name,
    bulletCount: count,
    prizeWon,
    penaltyWon,
    message,
    ttsText,
    ttsEnabledForTarget,
    effectPlayed: false,
    rewardApplied: applyNow,
    roundNumber: currentRound,
    ...(resolvedVoiceId ? { ttsVoiceId: resolvedVoiceId } : {}),
  };

  /** 기본은 발사 시 총알만 차감하고 ack_play에서 상벌금 가산, instantRewardOnFire=true면 발사 즉시 상벌금 반영 */
  const nextStats: Record<string, NansaDayMemberLedger> = {
    ...nansa.memberStats,
    [shooterId]: {
      ...shooterLedger,
      bullets: shooterLedger.bullets - count,
      firedBullets: shooterLedger.firedBullets + count,
      roundFiredCount: (shooterLedger.roundFiredCount || 0) + 1,
      lastFiredAt: now,
      ...(applyNow ? { prizeWon: shooterLedger.prizeWon + prizeWon } : {}),
    },
    ...(applyNow
      ? {
          [targetId]: {
            ...targetLedger,
            hitBullets: targetLedger.hitBullets + count,
            penaltyWon: targetLedger.penaltyWon + penaltyWon,
          },
        }
      : {}),
  };

  const nextLogs = [shot, ...(nansa.logs || [])].slice(0, MAX_SHOT_LOGS);
  const existingRoundLogs = nansa.roundLogs || [];
  const eligible = getNansaDayEligibleMembers(state);
  const allPlayedThisRound =
    eligible.length > 0 &&
    eligible.every((m) => (nextStats[m.id]?.roundFiredCount ?? 0) >= 1);
  const alreadyRecordedRound = existingRoundLogs.some((r) => r.roundNumber === currentRound);

  let nextRoundLogs = existingRoundLogs;
  if (allPlayedThisRound && !alreadyRecordedRound) {
    const roundShots = nextLogs.filter((l) => (l.roundNumber || 1) === currentRound);
    const roundLog: NansaDayRoundLog = {
      id: `nd_round_${currentRound}_${now}`,
      roundNumber: currentRound,
      completedAt: now,
      memberIds: eligible.map((m) => m.id),
      memberNames: eligible.map((m) => m.name),
      totalShots: roundShots.length,
      totalBullets: roundShots.reduce((acc, s) => acc + Math.max(0, Number(s.bulletCount) || 0), 0),
      shotIds: roundShots.map((s) => s.id),
    };
    nextRoundLogs = [roundLog, ...existingRoundLogs].slice(0, MAX_ROUND_LOGS);
  }

  return {
    ok: true,
    shot,
    state: {
      ...state,
      nansaDay: {
        ...nansa,
        memberStats: nextStats,
        logs: nextLogs,
        currentRound,
        roundLogs: nextRoundLogs,
        updatedAt: now,
      },
      updatedAt: now,
    },
  };
}

/** 오버레이 연출 플레이 시 상금(+2만/발)과 벌금(-2만/발)을 1회만 반영 (idempotent) */
export function ackNansaDayShotPlayed(
  state: AppState,
  shotId: string
): { ok: true; state: AppState; applied: boolean } {
  const id = String(shotId || "").trim();
  if (!id) return { ok: true, state, applied: false };
  const nansa = normalizeNansaDayState(state.nansaDay);
  const idx = nansa.logs.findIndex((l) => l.id === id);
  if (idx < 0) return { ok: true, state, applied: false };
  const shot = nansa.logs[idx]!;
  if (shot.effectPlayed) return { ok: true, state, applied: false };

  const now = Date.now();
  const alreadyRewarded = Boolean(shot.rewardApplied);
  const nextLogs = nansa.logs.map((l, i) =>
    i === idx ? { ...l, effectPlayed: true, effectPlayedAt: now, rewardApplied: true } : l
  );

  const shooterLedger = normalizeNansaDayLedger(nansa.memberStats[shot.shooterMemberId]);
  const targetLedger = normalizeNansaDayLedger(nansa.memberStats[shot.targetMemberId]);

  const nextStats: Record<string, NansaDayMemberLedger> = alreadyRewarded
    ? { ...nansa.memberStats }
    : {
        ...nansa.memberStats,
        [shot.shooterMemberId]: {
          ...shooterLedger,
          prizeWon: shooterLedger.prizeWon + Math.max(0, Number(shot.prizeWon) || 0),
        },
        [shot.targetMemberId]: {
          ...targetLedger,
          hitBullets: targetLedger.hitBullets + Math.max(0, Number(shot.bulletCount) || 0),
          penaltyWon: targetLedger.penaltyWon + Math.max(0, Number(shot.penaltyWon) || 0),
        },
      };

  return {
    ok: true,
    applied: true,
    state: {
      ...state,
      nansaDay: {
        ...nansa,
        memberStats: nextStats,
        logs: nextLogs,
        updatedAt: now,
      },
      updatedAt: now,
    },
  };
}

export function ackAllPendingNansaDayShots(
  state: AppState
): { ok: true; state: AppState; appliedCount: number } {
  const nansa = normalizeNansaDayState(state.nansaDay);
  const pendingIds = nansa.logs.filter((l) => !l.effectPlayed).map((l) => l.id);
  if (pendingIds.length === 0) {
    return { ok: true, state, appliedCount: 0 };
  }
  let nextState = state;
  let appliedCount = 0;
  for (const id of pendingIds) {
    const res = ackNansaDayShotPlayed(nextState, id);
    if (res.applied) {
      nextState = res.state;
      appliedCount += 1;
    }
  }
  return { ok: true, state: nextState, appliedCount };
}

export function updateNansaDayShotTts(
  state: AppState,
  input: {
    shotId: string;
    ttsVoiceId: string;
    availableTtsVoiceIds?: string[];
  }
): { ok: true; state: AppState; shot: NansaDayShotEvent } | { ok: false; error: string } {
  const shotId = String(input.shotId || "").trim();
  if (!shotId) return { ok: false, error: "대상 발사 내역을 찾을 수 없습니다." };
  const nansa = normalizeNansaDayState(state.nansaDay);
  const idx = nansa.logs.findIndex((l) => l.id === shotId);
  if (idx < 0) return { ok: false, error: "대상 발사 내역을 찾을 수 없습니다." };

  const targetShot = nansa.logs[idx]!;
  const resolved = resolveRandomNansaTtsVoiceId(
    input.ttsVoiceId,
    input.availableTtsVoiceIds || []
  );

  const updatedShot: NansaDayShotEvent = {
    ...targetShot,
  };
  if (resolved) {
    updatedShot.ttsVoiceId = resolved;
  } else {
    delete updatedShot.ttsVoiceId;
  }

  const now = Date.now();
  const nextLogs = nansa.logs.map((l, i) => (i === idx ? updatedShot : l));
  return {
    ok: true,
    shot: updatedShot,
    state: {
      ...state,
      nansaDay: {
        ...nansa,
        logs: nextLogs,
        updatedAt: now,
      },
      updatedAt: now,
    },
  };
}

export function advanceNansaDayRound(state: AppState): AppState {
  const prev = normalizeNansaDayState(state.nansaDay);
  const now = Date.now();
  const currentRound = Math.max(1, Number(prev.currentRound) || 1);
  const existingRoundLogs = prev.roundLogs || [];
  const alreadyRecorded = existingRoundLogs.some((r) => r.roundNumber === currentRound);
  const roundShots = (prev.logs || []).filter((l) => (l.roundNumber || 1) === currentRound);
  const playedIds = Array.from(
    new Set(
      Object.entries(prev.memberStats)
        .filter(([, l]) => (l?.roundFiredCount ?? 0) >= 1)
        .map(([id]) => id)
        .concat(roundShots.map((s) => s.shooterMemberId).filter(Boolean))
    )
  );
  const memberNameMap = new Map((state.members || []).map((m) => [m.id, m.name]));
  const nextRoundLogs =
    !alreadyRecorded && (roundShots.length > 0 || playedIds.length > 0)
      ? [
          {
            id: `nd_round_${currentRound}_${now}`,
            roundNumber: currentRound,
            completedAt: now,
            memberIds: playedIds,
            memberNames: playedIds.map((id) => memberNameMap.get(id) || id),
            totalShots: roundShots.length,
            totalBullets: roundShots.reduce(
              (acc, s) => acc + Math.max(0, Number(s.bulletCount) || 0),
              0
            ),
            shotIds: roundShots.map((s) => s.id),
          },
          ...existingRoundLogs,
        ].slice(0, MAX_ROUND_LOGS)
      : existingRoundLogs;

  const nextStats: Record<string, NansaDayMemberLedger> = {};
  for (const [memberId, ledger] of Object.entries(prev.memberStats)) {
    nextStats[memberId] = {
      ...normalizeNansaDayLedger(ledger),
      roundFiredCount: 0,
    };
  }
  return {
    ...state,
    nansaDay: {
      ...prev,
      memberStats: nextStats,
      currentRound: currentRound + 1,
      roundLogs: nextRoundLogs,
      updatedAt: now,
    },
    updatedAt: now,
  };
}

export function adjustNansaDayReward(
  state: AppState,
  input: { memberId: string; prizeDeltaWon?: number; penaltyDeltaWon?: number }
): { ok: true; state: AppState } | { ok: false; error: string } {
  const member = (state.members || []).find((m) => m.id === input.memberId);
  if (!member) return { ok: false, error: "멤버를 찾을 수 없습니다." };
  if (isNansaDayExcludedMember(state, member)) {
    return { ok: false, error: "대표/운영비 멤버는 난사데이 대상이 아닙니다." };
  }
  const prizeDelta = Math.trunc(Number(input.prizeDeltaWon) || 0);
  const penaltyDelta = Math.trunc(Number(input.penaltyDeltaWon) || 0);
  if (prizeDelta === 0 && penaltyDelta === 0) {
    return { ok: false, error: "조정할 금액이 0원입니다." };
  }
  const nansa = normalizeNansaDayState(state.nansaDay);
  const prev = normalizeNansaDayLedger(nansa.memberStats[member.id]);
  const nextPrize = Math.max(0, prev.prizeWon + prizeDelta);
  const nextPenalty = Math.max(0, prev.penaltyWon + penaltyDelta);
  const now = Date.now();
  return {
    ok: true,
    state: {
      ...state,
      nansaDay: {
        ...nansa,
        memberStats: {
          ...nansa.memberStats,
          [member.id]: {
            ...prev,
            prizeWon: nextPrize,
            penaltyWon: nextPenalty,
          },
        },
        updatedAt: now,
      },
      updatedAt: now,
    },
  };
}

export function resetNansaDayState(state: AppState): AppState {
  const prev = normalizeNansaDayState(state.nansaDay);
  const now = Date.now();
  return {
    ...state,
    nansaDay: {
      settings: {
        ...prev.settings,
        resetAt: now,
      },
      memberStats: {},
      logs: [],
      bulletGrants: [],
      processedDonationIds: [],
      processedRouletteIds: [],
      currentRound: 1,
      roundLogs: [],
      updatedAt: now,
    },
    updatedAt: now,
  };
}
