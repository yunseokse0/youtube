import type {
  AppState,
  InputPolicy,
  PlayerStatusOverlayLayout,
  PlayerStatusOverlayStyle,
  PlayerStatusOverlayTheme,
  PlayerStatusState,
  StatusKey,
} from "@/types";

export const DEFAULT_PLAYER_STATUS_STYLE: Required<PlayerStatusOverlayStyle> = {
  fontSize: 18,
  textColor: "",
  outlineWidth: 2,
  outlineColor: "#000000",
  borderWidth: 2,
  borderColor: "",
};

function sanitizeHexColor(raw: unknown, fallback: string): string {
  const s = String(raw || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{3}$/.test(s)) return s;
  return fallback;
}

export function normalizePlayerStatusStyle(
  raw: unknown
): Required<PlayerStatusOverlayStyle> {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_PLAYER_STATUS_STYLE };
  }
  const obj = raw as Record<string, unknown>;
  const fontSizeNum = Number(obj.fontSize);
  const fontSize = Number.isFinite(fontSizeNum)
    ? Math.max(12, Math.min(48, Math.round(fontSizeNum)))
    : DEFAULT_PLAYER_STATUS_STYLE.fontSize;

  const outlineNum = Number(obj.outlineWidth);
  const outlineWidth = Number.isFinite(outlineNum)
    ? Math.max(0, Math.min(6, Math.round(outlineNum * 2) / 2))
    : DEFAULT_PLAYER_STATUS_STYLE.outlineWidth;

  const borderNum = Number(obj.borderWidth);
  const borderWidth = Number.isFinite(borderNum)
    ? Math.max(0, Math.min(6, Math.round(borderNum)))
    : DEFAULT_PLAYER_STATUS_STYLE.borderWidth;

  return {
    fontSize,
    textColor: sanitizeHexColor(obj.textColor, ""),
    outlineWidth,
    outlineColor: sanitizeHexColor(obj.outlineColor, DEFAULT_PLAYER_STATUS_STYLE.outlineColor),
    borderWidth,
    borderColor: sanitizeHexColor(obj.borderColor, ""),
  };
}

export const PLAYER_STATUS_LAYOUTS: readonly {
  id: PlayerStatusOverlayLayout;
  label: string;
  desc: string;
}[] = [
  { id: "vertical", label: "세로 일렬", desc: "한 줄씩 세로 정렬 · 좌/우 사이드 배치 추천" },
  { id: "horizontal", label: "가로 나열", desc: "상/하단 가로 줄바꿈 배치" },
  { id: "grid", label: "격자 카드", desc: "2~3열 카드형 배치" },
] as const;

export function isValidPlayerStatusLayout(raw: unknown): raw is PlayerStatusOverlayLayout {
  return raw === "vertical" || raw === "horizontal" || raw === "grid";
}

export function normalizePlayerStatusLayout(raw: unknown): PlayerStatusOverlayLayout {
  return isValidPlayerStatusLayout(raw) ? raw : "vertical";
}

export const PLAYER_STATUS_THEMES: readonly {
  id: PlayerStatusOverlayTheme;
  label: string;
  desc: string;
}[] = [
  { id: "dark-glass", label: "다크 글래스", desc: "차콜 반투명 카드 + 컬러 배지" },
  { id: "neon-arcade", label: "네온 아케이드", desc: "사이버 글로우 보더 + 고대비" },
  { id: "minimal-pill", label: "미니멀 필", desc: "얇은 캡슐형 · 화면 가림 최소" },
  { id: "broadcast-board", label: "방송 전광판", desc: "그리드 카드 · 항목명+횟수 강조" },
  { id: "light-clean", label: "라이트 클린", desc: "화이트/크림 카드 · 밝은 시인성" },
] as const;

export function isValidPlayerStatusTheme(raw: unknown): raw is PlayerStatusOverlayTheme {
  return (
    raw === "dark-glass" ||
    raw === "neon-arcade" ||
    raw === "minimal-pill" ||
    raw === "broadcast-board" ||
    raw === "light-clean"
  );
}

export function normalizePlayerStatusTheme(raw: unknown): PlayerStatusOverlayTheme {
  return isValidPlayerStatusTheme(raw) ? raw : "dark-glass";
}

export const STATUS_KEYS: readonly StatusKey[] = [
  "restroom",
  "eat",
  "noEat",
  "smoke",
  "noSmoke",
] as const;

export const STATUS_META: Record<
  StatusKey,
  { key: StatusKey; label: string; emoji: string; accent: string }
> = {
  restroom: { key: "restroom", label: "화장실", emoji: "🚽", accent: "#38bdf8" },
  eat: { key: "eat", label: "먹어", emoji: "🍚", accent: "#4ade80" },
  noEat: { key: "noEat", label: "먹지마", emoji: "🚫", accent: "#fb7185" },
  smoke: { key: "smoke", label: "흡연", emoji: "🚬", accent: "#fbbf24" },
  noSmoke: { key: "noSmoke", label: "금연", emoji: "🚭", accent: "#a78bfa" },
};

export const MAX_PLAYER_STATUS_COUNT = 999;

export function createDefaultMaxCounts(): Partial<Record<StatusKey, number | null>> {
  return {};
}

export function getPlayerStatusMaxCount(
  ps: PlayerStatusState | null | undefined,
  key: StatusKey
): number | null {
  const raw = ps?.maxCounts?.[key];
  if (raw === undefined || raw === null) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(MAX_PLAYER_STATUS_COUNT, Math.floor(num));
}

export function getEffectivePlayerStatusLimit(
  ps: PlayerStatusState | null | undefined,
  key: StatusKey
): number {
  const max = getPlayerStatusMaxCount(ps, key);
  return max === null ? MAX_PLAYER_STATUS_COUNT : max;
}

function clampCount(val: number, limit: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(limit, Math.floor(val)));
}

function buildNextPlayerStatusState(
  cur: PlayerStatusState,
  patch: Partial<PlayerStatusState>
): PlayerStatusState {
  return {
    policy: patch.policy ?? { ...cur.policy },
    visible: patch.visible ?? (cur.visible ? { ...cur.visible } : createDefaultInputPolicy()),
    maxCounts: patch.maxCounts ?? (cur.maxCounts ? { ...cur.maxCounts } : createDefaultMaxCounts()),
    counts: patch.counts ?? { ...cur.counts },
    theme: patch.theme ?? cur.theme,
    layout: patch.layout ?? cur.layout,
    style: patch.style ?? cur.style,
  };
}

export function createDefaultInputPolicy(): InputPolicy {
  return {
    restroom: true,
    eat: true,
    noEat: true,
    smoke: true,
    noSmoke: true,
  };
}

export function createEmptyStatusCounts(): Record<StatusKey, number> {
  return {
    restroom: 0,
    eat: 0,
    noEat: 0,
    smoke: 0,
    noSmoke: 0,
  };
}

export function isValidStatusKey(raw: unknown): raw is StatusKey {
  return (
    raw === "restroom" ||
    raw === "eat" ||
    raw === "noEat" ||
    raw === "smoke" ||
    raw === "noSmoke"
  );
}

export function normalizePlayerStatusState(raw: unknown): PlayerStatusState {
  const defaultPolicy = createDefaultInputPolicy();
  const defaultVisible = createDefaultInputPolicy();
  const defaultMaxCounts = createDefaultMaxCounts();
  if (!raw || typeof raw !== "object") {
    return {
      policy: defaultPolicy,
      visible: defaultVisible,
      maxCounts: defaultMaxCounts,
      counts: {},
      theme: "dark-glass",
      layout: "vertical",
    };
  }
  const obj = raw as {
    policy?: unknown;
    visible?: unknown;
    maxCounts?: unknown;
    counts?: unknown;
    theme?: unknown;
    layout?: unknown;
    style?: unknown;
  };
  const rawPolicy = obj.policy && typeof obj.policy === "object" ? (obj.policy as Record<string, unknown>) : {};
  const policy: InputPolicy = {
    restroom: rawPolicy.restroom !== false,
    eat: rawPolicy.eat !== false,
    noEat: rawPolicy.noEat !== false,
    smoke: rawPolicy.smoke !== false,
    noSmoke: rawPolicy.noSmoke !== false,
  };
  const rawVisible = obj.visible && typeof obj.visible === "object" ? (obj.visible as Record<string, unknown>) : {};
  const visible: InputPolicy = {
    restroom: rawVisible.restroom !== false,
    eat: rawVisible.eat !== false,
    noEat: rawVisible.noEat !== false,
    smoke: rawVisible.smoke !== false,
    noSmoke: rawVisible.noSmoke !== false,
  };
  const rawMax = obj.maxCounts && typeof obj.maxCounts === "object" ? (obj.maxCounts as Record<string, unknown>) : {};
  const maxCounts: Partial<Record<StatusKey, number | null>> = {};
  for (const k of STATUS_KEYS) {
    const v = rawMax[k];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) {
      maxCounts[k] = clampCount(n, MAX_PLAYER_STATUS_COUNT);
    }
  }

  const counts: Record<string, Record<StatusKey, number>> = {};
  if (obj.counts && typeof obj.counts === "object") {
    for (const [playerId, row] of Object.entries(obj.counts as Record<string, unknown>)) {
      const pid = String(playerId || "").trim();
      if (!pid || !row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      counts[pid] = {
        restroom: clampCount(Number(r.restroom) || 0, maxCounts.restroom ?? MAX_PLAYER_STATUS_COUNT),
        eat: clampCount(Number(r.eat) || 0, maxCounts.eat ?? MAX_PLAYER_STATUS_COUNT),
        noEat: clampCount(Number(r.noEat) || 0, maxCounts.noEat ?? MAX_PLAYER_STATUS_COUNT),
        smoke: clampCount(Number(r.smoke) || 0, maxCounts.smoke ?? MAX_PLAYER_STATUS_COUNT),
        noSmoke: clampCount(Number(r.noSmoke) || 0, maxCounts.noSmoke ?? MAX_PLAYER_STATUS_COUNT),
      };
    }
  }
  return {
    policy,
    visible,
    maxCounts,
    counts,
    theme: normalizePlayerStatusTheme(obj.theme),
    layout: normalizePlayerStatusLayout(obj.layout),
    style: normalizePlayerStatusStyle(obj.style),
  };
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
  if (cur.visible?.[key] === false) {
    return { ok: false, error: "현재 사용하지 않는 항목입니다." };
  }
  if (!cur.policy[key]) {
    return { ok: false, error: "현재 입력이 제한된 항목입니다." };
  }

  const prevCounts = cur.counts[pid] ?? createEmptyStatusCounts();
  const customMax = getPlayerStatusMaxCount(cur, key);
  const effectiveLimit = customMax === null ? MAX_PLAYER_STATUS_COUNT : customMax;
  if (prevCounts[key] >= effectiveLimit) {
    return {
      ok: false,
      error:
        customMax !== null
          ? `최대 ${customMax}회까지만 입력할 수 있습니다.`
          : `최대 ${MAX_PLAYER_STATUS_COUNT}회까지만 입력할 수 있습니다.`,
    };
  }

  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    counts: {
      ...cur.counts,
      [pid]: {
        ...prevCounts,
        [key]: prevCounts[key] + 1,
      },
    },
  });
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

export function applyPlayerStatusSub(
  state: AppState,
  playerId: string,
  key: StatusKey
): { ok: true; state: AppState; playerStatus: PlayerStatusState } | { ok: false; error: string } {
  const pid = String(playerId || "").trim();
  if (!pid) return { ok: false, error: "플레이어를 선택해 주세요." };
  const hasMember = (state.members || []).some((m) => m.id === pid);
  if (!hasMember) return { ok: false, error: "존재하지 않는 플레이어입니다." };

  const cur = normalizePlayerStatusState(state.playerStatus);
  if (cur.visible?.[key] === false) {
    return { ok: false, error: "현재 사용하지 않는 항목입니다." };
  }
  if (!cur.policy[key]) {
    return { ok: false, error: "현재 입력이 제한된 항목입니다." };
  }

  const prevCounts = cur.counts[pid] ?? createEmptyStatusCounts();
  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    counts: {
      ...cur.counts,
      [pid]: {
        ...prevCounts,
        [key]: Math.max(0, prevCounts[key] - 1),
      },
    },
  });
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
  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    policy: {
      ...cur.policy,
      [key]: Boolean(enabled),
    },
  });
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function applyAdminStatusVisible(
  state: AppState,
  key: StatusKey,
  visible: boolean
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const baseVisible = cur.visible ? { ...cur.visible } : createDefaultInputPolicy();
  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    visible: {
      ...baseVisible,
      [key]: Boolean(visible),
    },
  });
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

  const limit = getEffectivePlayerStatusLimit(cur, key);
  let nextVal = prevCounts[key];
  if (typeof opts.value === "number" && Number.isFinite(opts.value)) {
    nextVal = clampCount(opts.value, limit);
  } else if (typeof opts.delta === "number" && Number.isFinite(opts.delta)) {
    nextVal = clampCount(prevCounts[key] + opts.delta, limit);
  }

  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    counts: {
      ...cur.counts,
      [pid]: {
        ...prevCounts,
        [key]: nextVal,
      },
    },
  });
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

export function applyAdminStatusTheme(
  state: AppState,
  theme: PlayerStatusOverlayTheme
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    theme: normalizePlayerStatusTheme(theme),
  });
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function applyAdminStatusLayout(
  state: AppState,
  layout: PlayerStatusOverlayLayout
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    layout: normalizePlayerStatusLayout(layout),
  });
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function applyAdminStatusStyle(
  state: AppState,
  stylePatch: PlayerStatusOverlayStyle
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const merged = normalizePlayerStatusStyle({
    ...(cur.style ?? DEFAULT_PLAYER_STATUS_STYLE),
    ...(stylePatch || {}),
  });
  const nextPlayerStatus = buildNextPlayerStatusState(cur, { style: merged });
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}

export function applyAdminStatusMaxCount(
  state: AppState,
  key: StatusKey,
  maxCount: number | null | undefined
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextMaxCounts: Partial<Record<StatusKey, number | null>> = {
    ...(cur.maxCounts ?? {}),
  };
  const nextCounts: Record<string, Record<StatusKey, number>> = { ...cur.counts };

  if (maxCount === null || maxCount === undefined || !Number.isFinite(Number(maxCount))) {
    delete nextMaxCounts[key];
  } else {
    const normalizedMax = clampCount(Number(maxCount), MAX_PLAYER_STATUS_COUNT);
    nextMaxCounts[key] = normalizedMax;
    for (const [pid, row] of Object.entries(nextCounts)) {
      if (row && row[key] > normalizedMax) {
        nextCounts[pid] = { ...row, [key]: normalizedMax };
      }
    }
  }

  const nextPlayerStatus = buildNextPlayerStatusState(cur, {
    maxCounts: nextMaxCounts,
    counts: nextCounts,
  });
  return {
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
  const nextPlayerStatus = buildNextPlayerStatusState(cur, { counts: {} });
  return {
    playerStatus: nextPlayerStatus,
    state: {
      ...state,
      playerStatus: nextPlayerStatus,
      updatedAt: Date.now(),
    },
  };
}
