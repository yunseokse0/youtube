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
  if (!raw || typeof raw !== "object") {
    return { policy: defaultPolicy, visible: defaultVisible, counts: {}, theme: "dark-glass", layout: "vertical" };
  }
  const obj = raw as {
    policy?: unknown;
    visible?: unknown;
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
        noSmoke: Math.max(0, Math.floor(Number(r.noSmoke) || 0)),
      };
    }
  }
  return {
    policy,
    visible,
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
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    theme: cur.theme,
    layout: cur.layout,
    style: cur.style,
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
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    theme: cur.theme,
    layout: cur.layout,
    style: cur.style,
    counts: {
      ...cur.counts,
      [pid]: {
        ...prevCounts,
        [key]: Math.max(0, prevCounts[key] - 1),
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
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    theme: cur.theme,
    layout: cur.layout,
    style: cur.style,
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

export function applyAdminStatusVisible(
  state: AppState,
  key: StatusKey,
  visible: boolean
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const baseVisible = cur.visible ? { ...cur.visible } : createDefaultInputPolicy();
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: {
      ...baseVisible,
      [key]: Boolean(visible),
    },
    theme: cur.theme,
    layout: cur.layout,
    style: cur.style,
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
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    theme: cur.theme,
    layout: cur.layout,
    style: cur.style,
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

export function applyAdminStatusTheme(
  state: AppState,
  theme: PlayerStatusOverlayTheme
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    counts: { ...cur.counts },
    theme: normalizePlayerStatusTheme(theme),
    layout: cur.layout,
    style: cur.style,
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

export function applyAdminStatusLayout(
  state: AppState,
  layout: PlayerStatusOverlayLayout
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    counts: { ...cur.counts },
    theme: cur.theme,
    layout: normalizePlayerStatusLayout(layout),
    style: cur.style,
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

export function applyAdminStatusStyle(
  state: AppState,
  stylePatch: PlayerStatusOverlayStyle
): { state: AppState; playerStatus: PlayerStatusState } {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const merged = normalizePlayerStatusStyle({
    ...(cur.style ?? DEFAULT_PLAYER_STATUS_STYLE),
    ...(stylePatch || {}),
  });
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    counts: { ...cur.counts },
    theme: cur.theme,
    layout: cur.layout,
    style: merged,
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

export function resetAllPlayerStatusCounts(state: AppState): {
  state: AppState;
  playerStatus: PlayerStatusState;
} {
  const cur = normalizePlayerStatusState(state.playerStatus);
  const nextPlayerStatus: PlayerStatusState = {
    policy: { ...cur.policy },
    visible: cur.visible ? { ...cur.visible } : createDefaultInputPolicy(),
    theme: cur.theme,
    layout: cur.layout,
    style: cur.style,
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
