import type { AppState, InputPolicy, PlayerStatusState, StatusKey } from "@/types";

export const STATUS_KEYS: readonly StatusKey[] = ["restroom", "eat", "noEat", "smoke"] as const;

export const STATUS_META: Record<
  StatusKey,
  { key: StatusKey; label: string; emoji: string; accent: string }
> = {
  restroom: { key: "restroom", label: "화장실", emoji: "🚽", accent: "#38bdf8" },
  eat: { key: "eat", label: "먹어", emoji: "🍚", accent: "#4ade80" },
  noEat: { key: "noEat", label: "먹지마", emoji: "🚫", accent: "#fb7185" },
  smoke: { key: "smoke", label: "흡연", emoji: "🚬", accent: "#fbbf24" },
};

export function createDefaultInputPolicy(): InputPolicy {
  return {
    restroom: true,
    eat: true,
    noEat: true,
    smoke: true,
  };
}

export function createEmptyStatusCounts(): Record<StatusKey, number> {
  return {
    restroom: 0,
    eat: 0,
    noEat: 0,
    smoke: 0,
  };
}

export function isValidStatusKey(raw: unknown): raw is StatusKey {
  return raw === "restroom" || raw === "eat" || raw === "noEat" || raw === "smoke";
}

export function normalizePlayerStatusState(raw: unknown): PlayerStatusState {
  const defaultPolicy = createDefaultInputPolicy();
  if (!raw || typeof raw !== "object") {
    return { policy: defaultPolicy, counts: {} };
  }
  const obj = raw as { policy?: unknown; counts?: unknown };
  const rawPolicy = obj.policy && typeof obj.policy === "object" ? (obj.policy as Record<string, unknown>) : {};
  const policy: InputPolicy = {
    restroom: rawPolicy.restroom !== false,
    eat: rawPolicy.eat !== false,
    noEat: rawPolicy.noEat !== false,
    smoke: rawPolicy.smoke !== false,
  };

  const counts: Record<string, Record<StatusKey, number>> = {};
  if (obj.counts && typeof obj.counts === "object") {
    for (const [playerId, row] of Object.entries(obj.counts as Record<string, unknown>)) {
      const pid = String(playerId || "").trim();
      if (!pid || !row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      counts[pid] = {
        restroom: Math.max(0, Math.floor(Number(r.restroom) || 0)),
        eat: Math.max(0, Math.floor(Number(r.eat) || 0)),
        noEat: Math.max(0, Math.floor(Number(r.noEat) || 0)),
        smoke: Math.max(0, Math.floor(Number(r.smoke) || 0)),
      };
    }
  }
  return { policy, counts };
}

export function getPlayerStatusCounts(
  ps: PlayerStatusState | null | undefined,
  playerId: string
): Record<StatusKey, number> {
  const norm = normalizePlayerStatusState(ps);
  return norm.counts[playerId] ?? createEmptyStatusCounts();
}

export function applyPlayerStatusAdd(
  state: AppState,
  playerId: string,
  key: StatusKey
): { ok: true; state: AppState; playerStatus: PlayerStatusState } | { ok: false; error: string } {
  const pid = String(playerId || "").trim();
  if (!pid) return { ok: false, error: "플레이어를 선택해 주세요." };
  const hasMember = (state.members || []).some((m) => m.id === pid);
  if (!hasMember) return { ok: false, error: "존재하지 않는 플레이어입니다." };

  const cur = normalizePlayerStatusState(state.playerStatus);
  if (!cur.policy[key]) {
    return { ok: false, error: "현재 입력이 제한된 항목입니다." };
  }

  const prevCounts = cur.counts[pid] ?? createEmptyStatusCounts();
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    counts: {
      ...cur.counts,
      [pid]: {
        ...prevCounts,
        [key]: prevCounts[key] + 1,
      },
    },
  };
  return {
    ok: true,
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function applyAdminStatusPolicy(
  state: AppState,
  key: StatusKey,
  enabled: boolean
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus: PlayerStatusState = {
    policy: {
      ...cur.policy,
      [key]: Boolean(enabled),
    },
    counts: { ...cur.counts },
  };
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function applyAdminAdjustCount(
  state: AppState,
  playerId: string,
  key: StatusKey,
  opts: { delta?: number; value?: number }
): { ok: true; state: AppState; playerStatus: PlayerStatusState } | { ok: false; error: string } {
  const pid = String(playerId || "").trim();
  if (!pid) return { ok: false, error: "missing_player_id" };
  const cur = normalizePlayerStatusState(state.playerStatus);
  const prevCounts = cur.counts[pid] ?? createEmptyStatusCounts();

  let nextVal = prevCounts[key];
  if (typeof opts.value === "number" && Number.isFinite(opts.value)) {
    nextVal = Math.max(0, Math.floor(opts.value));
  } else if (typeof opts.delta === "number" && Number.isFinite(opts.delta)) {
    nextVal = Math.max(0, Math.floor(prevCounts[key] + opts.delta));
  }

  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    counts: {
      ...cur.counts,
      [pid]: {
        ...prevCounts,
        [key]: nextVal,
      },
    },
  };
  return {
    ok: true,
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function resetAllPlayerStatusCounts(state: AppState): {
  state: AppState;
  playerStatus: PlayerStatusState;
} {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    counts: {},
  };
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}
