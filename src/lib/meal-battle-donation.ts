import type { MealBattleParticipant, MealBattleState, Member } from "@/types";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";

export type MealBattleTeam = "" | "A" | "B";

/** 멤버 ID의 현재 팀(A / B / 미배정) 조회 */
export function getMealBattleMemberTeam(
  mealBattle: Pick<MealBattleState, "teamAMemberIds" | "teamBMemberIds"> | undefined,
  memberId: string
): MealBattleTeam {
  if ((mealBattle?.teamAMemberIds || []).includes(memberId)) return "A";
  if ((mealBattle?.teamBMemberIds || []).includes(memberId)) return "B";
  return "";
}

/** 식대전 팀 배정 상태 계산 (A/B 지정 시 팀대전 자동 활성화, 미배정 시 양쪽 목록에서 제거) */
export function assignMealBattleMemberTeamState(
  mealBattle: MealBattleState | undefined,
  memberId: string,
  team: MealBattleTeam,
  opts?: { autoEnableTeamBattle?: boolean }
): MealBattleState {
  const base = (mealBattle || {}) as MealBattleState;
  const a = (base.teamAMemberIds || []).filter((id) => id !== memberId);
  const b = (base.teamBMemberIds || []).filter((id) => id !== memberId);
  const nextA = team === "A" ? [...a, memberId] : a;
  const nextB = team === "B" ? [...b, memberId] : b;
  const shouldEnable = opts?.autoEnableTeamBattle !== false && (team === "A" || team === "B");
  return {
    ...base,
    ...(shouldEnable ? { teamBattleEnabled: true } : {}),
    teamAMemberIds: nextA,
    teamBMemberIds: nextB,
  };
}

/** 참가 ON 멤버 기준 A팀 / B팀 / 미배정 요약 집계 */
export function getMealBattleTeamRosterSummary(mealBattle: MealBattleState | undefined) {
  const participants = mealBattle?.participants || [];
  const participantIds = new Set(participants.map((p) => p.memberId));
  const rawA = new Set((mealBattle?.teamAMemberIds || []).filter((id) => participantIds.has(id)));
  const rawB = new Set(
    (mealBattle?.teamBMemberIds || []).filter((id) => participantIds.has(id) && !rawA.has(id))
  );
  let unassignedCount = 0;
  for (const p of participants) {
    if (!rawA.has(p.memberId) && !rawB.has(p.memberId)) {
      unassignedCount += 1;
    }
  }
  return {
    teamAIds: rawA,
    teamBIds: rawB,
    teamACount: rawA.size,
    teamBCount: rawB.size,
    unassignedCount,
  };
}

/** 후원 금액(원)을 식대전 점수 증분으로 환산: 만 원 단위 올림, 최소 1 */
export function mealBattleDonationScoreDelta(amount: number, useRawAmount = false): number {
  if (amount <= 0) return 0;
  if (useRawAmount) return Math.max(0, Math.round(amount));
  return Math.max(1, Math.round(amount / 10_000));
}

export function mealBattleUsesRawDonationScore(mealBattle: MealBattleState | undefined): boolean {
  if (!mealBattle) return false;
  if (typeof mealBattle.scoreUsesRawDonationAmount === "boolean") {
    return mealBattle.scoreUsesRawDonationAmount;
  }
  return Boolean(mealBattle.teamBattleEnabled);
}

/** 후원 연동 ON 시 참가자 행이 없으면 추가(게이지·점수 반영 대상). 운영비는 추가하지 않음 */
export function ensureMealBattleParticipantRow(
  mealBattle: MealBattleState | undefined,
  member: Pick<Member, "id" | "name" | "operating" | "realName">,
  colorPalette: string[],
  memberPositions?: Record<string, string> | null
): MealBattleParticipant[] {
  const existing = mealBattle?.participants || [];
  if (isOperatingSettlementMember(member, memberPositions)) return existing;
  if (existing.some((p) => p.memberId === member.id)) return existing;
  const totalGoal = Math.max(1, Math.floor(mealBattle?.totalGoal || 100));
  const color =
    mealBattle?.memberGaugeColors?.[member.id] ||
    colorPalette[existing.length % Math.max(1, colorPalette.length)] ||
    "#60a5fa";
  return [
    ...existing,
    {
      memberId: member.id,
      name: member.name,
      score: 0,
      goal: totalGoal,
      color,
      donationLinkActive: false,
      donationLinkStartedAt: undefined,
    },
  ];
}

export function applyMealBattleDonationToParticipants(
  participants: MealBattleParticipant[],
  memberId: string,
  amount: number,
  direction: 1 | -1,
  donorAt?: number,
  useRawAmount = false
): MealBattleParticipant[] {
  const delta = mealBattleDonationScoreDelta(amount, useRawAmount) * direction;
  if (delta === 0) return participants;
  const eventAt = Number.isFinite(Number(donorAt)) ? Math.max(0, Math.floor(Number(donorAt))) : Date.now();
  return participants.map((p) =>
    p.memberId === memberId &&
    p.donationLinkActive &&
    /** startedAt 없으면 연동 ON만으로 반영(레거시·초기 참가자) */
    (!p.donationLinkStartedAt || eventAt >= p.donationLinkStartedAt)
      ? { ...p, score: Math.max(0, (Number(p.score) || 0) + delta) }
      : p
  );
}
