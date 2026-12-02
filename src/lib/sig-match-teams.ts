import { normalizeSigMatchPools } from "@/domain/state-monolith.all";
import type { SigMatchPool } from "@/types";

export const SIG_TEAM_A_POOL_ID = "pool_team_a";
export const SIG_TEAM_B_POOL_ID = "pool_team_b";

export type SigMatchTeam = "A" | "B" | "";

function resolveTeamPools(pools: SigMatchPool[] | null | undefined): {
  teamAPool?: SigMatchPool;
  teamBPool?: SigMatchPool;
  otherPools: SigMatchPool[];
} {
  const list = Array.isArray(pools) ? pools : [];
  const explicitA = list.find((p) => p.id === SIG_TEAM_A_POOL_ID);
  const explicitB = list.find((p) => p.id === SIG_TEAM_B_POOL_ID);
  const hasExplicit = Boolean(explicitA || explicitB);

  const teamAPool = hasExplicit
    ? explicitA
    : list[0] && list[0].id !== SIG_TEAM_B_POOL_ID
      ? list[0]
      : undefined;
  const teamBPool = hasExplicit
    ? explicitB
    : list.find((p) => p !== teamAPool && p.id !== SIG_TEAM_A_POOL_ID);

  const otherPools = list.filter((p) => p !== teamAPool && p !== teamBPool);
  return { teamAPool, teamBPool, otherPools };
}

/** Determine whether a member belongs to A팀 ("A"), B팀 ("B"), or unassigned (""). */
export function getSigMatchMemberTeam(
  pools: SigMatchPool[] | null | undefined,
  memberId: string
): SigMatchTeam {
  const mid = String(memberId || "").trim();
  if (!mid) return "";
  const { teamAPool, teamBPool } = resolveTeamPools(pools);
  if (teamAPool?.memberIds?.includes(mid)) return "A";
  if (teamBPool?.memberIds?.includes(mid)) return "B";
  return "";
}

/** Count members currently assigned to A팀 / B팀. */
export function getSigMatchTeamSummary(
  pools: SigMatchPool[] | null | undefined
): { teamACount: number; teamBCount: number; otherPoolCount: number } {
  const { teamAPool, teamBPool, otherPools } = resolveTeamPools(pools);
  return {
    teamACount: teamAPool?.memberIds?.length ?? 0,
    teamBCount: teamBPool?.memberIds?.length ?? 0,
    otherPoolCount: otherPools.length,
  };
}

/** Assign a member to A팀, B팀, or remove from all pools while preserving sticky team identity. */
export function setSigMatchPoolMemberTeam(
  pools: SigMatchPool[] | null | undefined,
  validMemberIds: Set<string>,
  memberId: string,
  team: SigMatchTeam
): SigMatchPool[] {
  const mid = String(memberId || "").trim();
  if (!mid || !validMemberIds.has(mid)) {
    return normalizeSigMatchPools(pools || [], validMemberIds);
  }
  const { teamAPool, teamBPool, otherPools } = resolveTeamPools(pools);
  const stripMember = (ids?: string[]) => (ids || []).filter((id) => id !== mid);

  let nextA = stripMember(teamAPool?.memberIds);
  let nextB = stripMember(teamBPool?.memberIds);
  const nextOthers = otherPools.map((p) => ({
    ...p,
    memberIds: stripMember(p.memberIds),
  }));

  if (team === "A") {
    nextA = [...nextA, mid];
  } else if (team === "B") {
    nextB = [...nextB, mid];
  }

  const nextRaw: SigMatchPool[] = [];
  if (nextA.length > 0) nextRaw.push({ id: SIG_TEAM_A_POOL_ID, memberIds: nextA });
  if (nextB.length > 0) nextRaw.push({ id: SIG_TEAM_B_POOL_ID, memberIds: nextB });
  nextRaw.push(...nextOthers);
  return normalizeSigMatchPools(nextRaw, validMemberIds);
}

/** Resolve overlay sides when pools exist (supports sticky pool_team_a / pool_team_b even when one side is empty). */
export function resolveSigMatchOverlayTeamPools(pools: SigMatchPool[] | null | undefined): {
  mode: "triple" | "dual" | "none";
  teamAMemberIds: string[];
  teamBMemberIds: string[];
  teamCMemberIds: string[];
} {
  const list = (Array.isArray(pools) ? pools : []).filter(
    (p) => Array.isArray(p.memberIds) && p.memberIds.length >= 1
  );
  if (list.length >= 3) {
    return {
      mode: "triple",
      teamAMemberIds: list[0]!.memberIds,
      teamBMemberIds: list[1]!.memberIds,
      teamCMemberIds: list[2]!.memberIds,
    };
  }
  const hasExplicit = list.some(
    (p) => p.id === SIG_TEAM_A_POOL_ID || p.id === SIG_TEAM_B_POOL_ID
  );
  if (hasExplicit) {
    const teamA = list.find((p) => p.id === SIG_TEAM_A_POOL_ID);
    const teamB = list.find((p) => p.id === SIG_TEAM_B_POOL_ID);
    return {
      mode: "dual",
      teamAMemberIds: teamA?.memberIds || [],
      teamBMemberIds: teamB?.memberIds || [],
      teamCMemberIds: [],
    };
  }
  if (list.length >= 2) {
    return {
      mode: "dual",
      teamAMemberIds: list[0]!.memberIds,
      teamBMemberIds: list[1]!.memberIds,
      teamCMemberIds: [],
    };
  }
  return {
    mode: "none",
    teamAMemberIds: [],
    teamBMemberIds: [],
    teamCMemberIds: [],
  };
}
