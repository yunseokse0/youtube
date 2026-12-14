import { normalizeSigMatchPools } from "@/domain/state-monolith.all";
import type { SigMatchPool } from "@/types";

export const SIG_TEAM_A_POOL_ID = "pool_team_a";
export const SIG_TEAM_B_POOL_ID = "pool_team_b";
export const SIG_TEAM_C_POOL_ID = "pool_team_c";
export const SIG_TEAM_D_POOL_ID = "pool_team_d";

export type SigMatchTeam = "A" | "B" | "C" | "D" | "";

const EXPLICIT_TEAM_IDS = new Set([
  SIG_TEAM_A_POOL_ID,
  SIG_TEAM_B_POOL_ID,
  SIG_TEAM_C_POOL_ID,
  SIG_TEAM_D_POOL_ID,
]);

function resolveTeamPools(pools: SigMatchPool[] | null | undefined): {
  teamAPool?: SigMatchPool;
  teamBPool?: SigMatchPool;
  teamCPool?: SigMatchPool;
  teamDPool?: SigMatchPool;
  otherPools: SigMatchPool[];
} {
  const list = Array.isArray(pools) ? pools : [];
  const explicitA = list.find((p) => p.id === SIG_TEAM_A_POOL_ID);
  const explicitB = list.find((p) => p.id === SIG_TEAM_B_POOL_ID);
  const explicitC = list.find((p) => p.id === SIG_TEAM_C_POOL_ID);
  const explicitD = list.find((p) => p.id === SIG_TEAM_D_POOL_ID);
  const hasExplicit = Boolean(explicitA || explicitB || explicitC || explicitD);

  const teamAPool = hasExplicit
    ? explicitA
    : list[0] && !EXPLICIT_TEAM_IDS.has(list[0].id)
      ? list[0]
      : undefined;
  const teamBPool = hasExplicit
    ? explicitB
    : list.find((p) => p !== teamAPool && !EXPLICIT_TEAM_IDS.has(p.id));
  const teamCPool = explicitC;
  const teamDPool = explicitD;

  const otherPools = list.filter(
    (p) => p !== teamAPool && p !== teamBPool && p !== teamCPool && p !== teamDPool
  );
  return { teamAPool, teamBPool, teamCPool, teamDPool, otherPools };
}

/** Determine whether a member belongs to A팀..D팀 or unassigned (""). */
export function getSigMatchMemberTeam(
  pools: SigMatchPool[] | null | undefined,
  memberId: string
): SigMatchTeam {
  const mid = String(memberId || "").trim();
  if (!mid) return "";
  const { teamAPool, teamBPool, teamCPool, teamDPool } = resolveTeamPools(pools);
  if (teamAPool?.memberIds?.includes(mid)) return "A";
  if (teamBPool?.memberIds?.includes(mid)) return "B";
  if (teamCPool?.memberIds?.includes(mid)) return "C";
  if (teamDPool?.memberIds?.includes(mid)) return "D";
  return "";
}

/** Count members currently assigned to A팀 / B팀 / C팀 / D팀. */
export function getSigMatchTeamSummary(
  pools: SigMatchPool[] | null | undefined
): {
  teamACount: number;
  teamBCount: number;
  teamCCount: number;
  teamDCount: number;
  otherPoolCount: number;
} {
  const { teamAPool, teamBPool, teamCPool, teamDPool, otherPools } = resolveTeamPools(pools);
  return {
    teamACount: teamAPool?.memberIds?.length ?? 0,
    teamBCount: teamBPool?.memberIds?.length ?? 0,
    teamCCount: teamCPool?.memberIds?.length ?? 0,
    teamDCount: teamDPool?.memberIds?.length ?? 0,
    otherPoolCount: otherPools.length,
  };
}

/** Assign a member to A팀..D팀, or remove from all pools while preserving sticky team identity. */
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
  const { teamAPool, teamBPool, teamCPool, teamDPool, otherPools } = resolveTeamPools(pools);
  const stripMember = (ids?: string[]) => (ids || []).filter((id) => id !== mid);

  let nextA = stripMember(teamAPool?.memberIds);
  let nextB = stripMember(teamBPool?.memberIds);
  let nextC = stripMember(teamCPool?.memberIds);
  let nextD = stripMember(teamDPool?.memberIds);
  const nextOthers = otherPools.map((p) => ({
    ...p,
    memberIds: stripMember(p.memberIds),
  }));

  if (team === "A") {
    nextA = [...nextA, mid];
  } else if (team === "B") {
    nextB = [...nextB, mid];
  } else if (team === "C") {
    nextC = [...nextC, mid];
  } else if (team === "D") {
    nextD = [...nextD, mid];
  }

  const nextRaw: SigMatchPool[] = [];
  if (nextA.length > 0) {
    nextRaw.push({
      id: SIG_TEAM_A_POOL_ID,
      ...(teamAPool?.name ? { name: teamAPool.name } : {}),
      memberIds: nextA,
    });
  }
  if (nextB.length > 0) {
    nextRaw.push({
      id: SIG_TEAM_B_POOL_ID,
      ...(teamBPool?.name ? { name: teamBPool.name } : {}),
      memberIds: nextB,
    });
  }
  if (nextC.length > 0) {
    nextRaw.push({
      id: SIG_TEAM_C_POOL_ID,
      ...(teamCPool?.name ? { name: teamCPool.name } : {}),
      memberIds: nextC,
    });
  }
  if (nextD.length > 0) {
    nextRaw.push({
      id: SIG_TEAM_D_POOL_ID,
      ...(teamDPool?.name ? { name: teamDPool.name } : {}),
      memberIds: nextD,
    });
  }
  nextRaw.push(...nextOthers);
  return normalizeSigMatchPools(nextRaw, validMemberIds);
}

/** Resolve overlay sides when pools exist (supports dual, triple, and 4+ multi-pool layouts). */
export function resolveSigMatchOverlayTeamPools(pools: SigMatchPool[] | null | undefined): {
  mode: "multi" | "triple" | "dual" | "none";
  teamAMemberIds: string[];
  teamBMemberIds: string[];
  teamCMemberIds: string[];
  teamPools: Array<{ label: string; memberIds: string[] }>;
} {
  const list = (Array.isArray(pools) ? pools : []).filter(
    (p) => Array.isArray(p.memberIds) && p.memberIds.length >= 1
  );
  const hasExplicit = list.some((p) => EXPLICIT_TEAM_IDS.has(p.id));
  if (hasExplicit) {
    const teamA = list.find((p) => p.id === SIG_TEAM_A_POOL_ID);
    const teamB = list.find((p) => p.id === SIG_TEAM_B_POOL_ID);
    const teamC = list.find((p) => p.id === SIG_TEAM_C_POOL_ID);
    const teamD = list.find((p) => p.id === SIG_TEAM_D_POOL_ID);
    const others = list.filter((p) => !EXPLICIT_TEAM_IDS.has(p.id));
    const ordered: Array<{ label: string; memberIds: string[] }> = [];
    if (teamA) ordered.push({ label: teamA.name?.trim() || "A팀", memberIds: teamA.memberIds });
    if (teamB) ordered.push({ label: teamB.name?.trim() || "B팀", memberIds: teamB.memberIds });
    if (teamC) ordered.push({ label: teamC.name?.trim() || "C팀", memberIds: teamC.memberIds });
    if (teamD) ordered.push({ label: teamD.name?.trim() || "D팀", memberIds: teamD.memberIds });
    others.forEach((p) => {
      ordered.push({ label: p.name?.trim() || `풀 ${ordered.length + 1}`, memberIds: p.memberIds });
    });

    if (ordered.length >= 4 || Boolean(teamD)) {
      return {
        mode: "multi",
        teamAMemberIds: teamA?.memberIds || [],
        teamBMemberIds: teamB?.memberIds || [],
        teamCMemberIds: teamC?.memberIds || [],
        teamPools: ordered,
      };
    }
    if (Boolean(teamC) || ordered.length === 3) {
      const triplePools =
        ordered.length === 3
          ? ordered
          : [
              { label: teamA?.name?.trim() || "A팀", memberIds: teamA?.memberIds || [] },
              { label: teamB?.name?.trim() || "B팀", memberIds: teamB?.memberIds || [] },
              { label: teamC?.name?.trim() || "C팀", memberIds: teamC?.memberIds || [] },
            ];
      return {
        mode: "triple",
        teamAMemberIds: triplePools[0]?.memberIds || [],
        teamBMemberIds: triplePools[1]?.memberIds || [],
        teamCMemberIds: triplePools[2]?.memberIds || [],
        teamPools: triplePools,
      };
    }
    return {
      mode: "dual",
      teamAMemberIds: teamA?.memberIds || [],
      teamBMemberIds: teamB?.memberIds || [],
      teamCMemberIds: [],
      teamPools: [
        { label: teamA?.name?.trim() || "A팀", memberIds: teamA?.memberIds || [] },
        { label: teamB?.name?.trim() || "B팀", memberIds: teamB?.memberIds || [] },
      ],
    };
  }
  if (list.length >= 4) {
    const teamLabels = ["A팀", "B팀", "C팀", "D팀"];
    return {
      mode: "multi",
      teamAMemberIds: list[0]!.memberIds,
      teamBMemberIds: list[1]!.memberIds,
      teamCMemberIds: list[2]!.memberIds,
      teamPools: list.map((p, idx) => ({
        label: p.name?.trim() || teamLabels[idx] || `풀 ${idx + 1}`,
        memberIds: p.memberIds,
      })),
    };
  }
  if (list.length === 3) {
    return {
      mode: "triple",
      teamAMemberIds: list[0]!.memberIds,
      teamBMemberIds: list[1]!.memberIds,
      teamCMemberIds: list[2]!.memberIds,
      teamPools: [
        { label: list[0]!.name?.trim() || "A팀", memberIds: list[0]!.memberIds },
        { label: list[1]!.name?.trim() || "B팀", memberIds: list[1]!.memberIds },
        { label: list[2]!.name?.trim() || "C팀", memberIds: list[2]!.memberIds },
      ],
    };
  }
  if (list.length >= 2) {
    return {
      mode: "dual",
      teamAMemberIds: list[0]!.memberIds,
      teamBMemberIds: list[1]!.memberIds,
      teamCMemberIds: [],
      teamPools: [
        { label: list[0]!.name?.trim() || "A팀", memberIds: list[0]!.memberIds },
        { label: list[1]!.name?.trim() || "B팀", memberIds: list[1]!.memberIds },
      ],
    };
  }
  return {
    mode: "none",
    teamAMemberIds: [],
    teamBMemberIds: [],
    teamCMemberIds: [],
    teamPools: [],
  };
}
