import type { AppState, Member } from "@/types";
import { formatDonorsAmount, formatManThousand } from "@/lib/state";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import { resolveMemberDisplayColor } from "@/lib/member-display-color";
import { applyOverlayDonationDisplayTotals } from "@/lib/overlay-donation-aggregate";

export const PERSONAL_GOAL_BOARD_STATE_KEY = "personalGoalBoardV1";

export type PersonalGoalMetric = "total" | "account" | "toon" | "contribution";
export type PersonalGoalSortMode = "metric_desc" | "pct_desc" | "roster";
export type PersonalGoalAmountFormat = "full" | "short";
export type PersonalGoalTitlePosition = "bottom" | "top" | "hidden";
export type PersonalGoalTitleSize = "sm" | "md" | "lg" | "xl" | "2xl";
export const PERSONAL_GOAL_TITLE_SIZE_OPTIONS: ReadonlyArray<{
  value: PersonalGoalTitleSize;
  label: string;
}> = [
  { value: "sm", label: "기본 (작게)" },
  { value: "md", label: "보통 (18px)" },
  { value: "lg", label: "크게 (24px)" },
  { value: "xl", label: "매우 크게 (30px)" },
  { value: "2xl", label: "특대 (36px)" },
];
export type PersonalGoalThemeId =
  | "classic"
  | "darkSlate"
  | "neon"
  | "gold"
  | "violet"
  | "emerald";
export type PersonalGoalAnimationMode = "both" | "sweep" | "pulse" | "off";
export type PersonalGoalLayoutRows = 0 | 1 | 2 | 3;
export type PersonalGoalLayoutDirection = "horizontal" | "vertical";

export type PersonalGoalCustomEntry = {
  id: string;
  name: string;
  current: number;
  goal: number;
  color?: string;
  excluded?: boolean;
};

export const PERSONAL_GOAL_LAYOUT_DIRECTION_OPTIONS: ReadonlyArray<{
  value: PersonalGoalLayoutDirection;
  label: string;
}> = [
  { value: "horizontal", label: "↔ 가로형" },
  { value: "vertical", label: "↕ 세로형" },
];

export const PERSONAL_GOAL_LAYOUT_ROW_OPTIONS: ReadonlyArray<{
  value: PersonalGoalLayoutRows;
  label: string;
}> = [
  { value: 0, label: "칸 수 직접 지정" },
  { value: 1, label: "1줄" },
  { value: 2, label: "2줄" },
  { value: 3, label: "3줄" },
];

export const PERSONAL_GOAL_THEME_OPTIONS: ReadonlyArray<{
  id: PersonalGoalThemeId;
  label: string;
  swatch: string;
}> = [
  { id: "classic", label: "기본 (예시 스타일)", swatch: "#3b82f6" },
  { id: "darkSlate", label: "다크 글래스", swatch: "#475569" },
  { id: "neon", label: "다크 네온", swatch: "#22d3ee" },
  { id: "gold", label: "골드 럭셔리", swatch: "#f59e0b" },
  { id: "violet", label: "바이올렛", swatch: "#a855f7" },
  { id: "emerald", label: "에메랄드", swatch: "#10b981" },
];

export const PERSONAL_GOAL_ANIMATION_OPTIONS: ReadonlyArray<{
  id: PersonalGoalAnimationMode;
  label: string;
}> = [
  { id: "both", label: "모두 (스윕+펄스)" },
  { id: "sweep", label: "스윕" },
  { id: "pulse", label: "펄스" },
  { id: "off", label: "끄기" },
];

export type PersonalGoalBoardConfig = {
  /** 테마 ID (단일 오버레이 전체에 즉시 반영) */
  theme: PersonalGoalThemeId;
  /** 게이지 애니메이션 모드 */
  animationMode: PersonalGoalAnimationMode;
  /** 타이틀 배너 문구 (예: "1등 : 식사대전 순서결정 & 추가 기여도 +3000" 또는 "개인 목표") */
  titleText: string;
  /** 타이틀 배너 위치 (예시 스크린샷 기준 하단 기본) */
  titlePosition: PersonalGoalTitlePosition;
  /** 타이틀 배너 글자 크기 */
  titleSize: PersonalGoalTitleSize;
  /** 타이틀 옆 합계 현재/목표(퍼센트%) 표기 여부 */
  showTitleSummary: boolean;
  /** 멤버 개별 goal이 0일 때 적용할 기본 목표(원) */
  defaultGoalAmount: number;
  /** 그리드 열 수 (기본 6, 예시 6x2) */
  columns: number;
  /** 줄 수 우선 배치 (0: 칸 수 직접 지정, 1: 1줄/열, 2: 2줄/열, 3: 3줄/열) */
  layoutRows: PersonalGoalLayoutRows;
  /** 레이아웃 방향 (horizontal: 가로 배치, vertical: 세로 배치) */
  layoutDirection: PersonalGoalLayoutDirection;
  /** 현재 금액 기준 */
  metric: PersonalGoalMetric;
  /** 카드 정렬 기준 */
  sortMode: PersonalGoalSortMode;
  /** 금액 포맷 (전체 원 쉼표 | 만원 축약) */
  amountFormat: PersonalGoalAmountFormat;
  /** 운영비 멤버 제외 여부 */
  excludeOperating: boolean;
  /** 집계 시작 시각(epoch ms, 0이면 전체, -1이면 연동 OFF) */
  fromAt: number;
  /** 오버레이 기본 너비(px) */
  widthPx: number;
  /** 최대 표시 멤버 수 (0이면 전체) */
  limit: number;
  /** 개인 목표 전용 제외 멤버 ID 목록 */
  excludedMemberIds: string[];
  /** 멤버 목록 외 자유 추가/제외 커스텀 목표 항목 */
  customEntries: PersonalGoalCustomEntry[];
  /** 개인 목표 전용 멤버별 게이지 컬러(#RRGGBB) */
  memberColors: Record<string, string>;
  /** 오버레이 프리셋 제외 멤버 목록 연동 여부 */
  respectExcludedMembers: boolean;
};

export const DEFAULT_PERSONAL_GOAL_BOARD_CONFIG: PersonalGoalBoardConfig = {
  theme: "classic",
  animationMode: "both",
  titleText: "개인 목표",
  titlePosition: "bottom",
  titleSize: "sm",
  showTitleSummary: false,
  defaultGoalAmount: 1_000_000,
  columns: 6,
  layoutRows: 0,
  layoutDirection: "horizontal",
  metric: "total",
  sortMode: "metric_desc",
  amountFormat: "full",
  excludeOperating: true,
  fromAt: 0,
  widthPx: 1120,
  limit: 0,
  excludedMemberIds: [],
  customEntries: [],
  memberColors: {},
  respectExcludedMembers: false,
};

/** 예시 스크린샷 스타일에 맞춘 선명한 게이지 컬러 팔레트 */
export const PERSONAL_GOAL_GAUGE_PALETTE = [
  "#3b82f6", // 코발트 블루
  "#ef4444", // 레드
  "#16a34a", // 그린
  "#7c3aed", // 바이올렛
  "#d97706", // 앰버/골드
  "#2563eb", // 블루
  "#e11d48", // 로즈
  "#0d9488", // 틸
  "#9333ea", // 퍼플
  "#ea580c", // 오렌지
  "#0284c7", // 스카이블루
  "#65a30d", // 라임그린
] as const;

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeHexColor(raw: unknown): string | null {
  const s = String(raw || "").trim();
  const m = s.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!m) return null;
  if (m[1].length === 3) {
    return `#${m[1][0]}${m[1][0]}${m[1][1]}${m[1][1]}${m[1][2]}${m[1][2]}`.toLowerCase();
  }
  return `#${m[1].toLowerCase()}`;
}

export function resolvePersonalGoalColumnCount(
  memberCount: number,
  config: Pick<PersonalGoalBoardConfig, "columns" | "layoutRows"> & {
    layoutDirection?: PersonalGoalLayoutDirection;
  }
): number {
  const count = Math.max(0, Math.floor(Number(memberCount) || 0));
  if (count <= 0) return 1;
  if (config.layoutDirection === "vertical") {
    if (config.layoutRows === 1 || config.layoutRows === 2 || config.layoutRows === 3) {
      return Math.max(1, Math.min(config.layoutRows, count));
    }
    return Math.max(1, Math.min(12, Math.min(Math.max(1, config.columns || 1), count)));
  }
  if (config.layoutRows === 1 || config.layoutRows === 2 || config.layoutRows === 3) {
    return Math.max(1, Math.min(16, Math.ceil(count / config.layoutRows)));
  }
  return Math.max(1, Math.min(12, Math.min(Math.max(1, config.columns || 1), count)));
}

export function normalizePersonalGoalBoardConfig(
  raw: Partial<PersonalGoalBoardConfig> | Record<string, unknown> | null | undefined
): PersonalGoalBoardConfig {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const themeRaw = String(src.theme || "").trim();
  const theme: PersonalGoalThemeId =
    themeRaw === "darkSlate" ||
    themeRaw === "neon" ||
    themeRaw === "gold" ||
    themeRaw === "violet" ||
    themeRaw === "emerald"
      ? themeRaw
      : "classic";
  const animRaw = String(src.animationMode || "").trim();
  const animationMode: PersonalGoalAnimationMode =
    animRaw === "sweep" || animRaw === "pulse" || animRaw === "off"
      ? animRaw
      : "both";
  const metricRaw = String(src.metric || "").trim();
  const metric: PersonalGoalMetric =
    metricRaw === "account" || metricRaw === "toon" || metricRaw === "contribution"
      ? metricRaw
      : "total";
  const sortRaw = String(src.sortMode || "").trim();
  const sortMode: PersonalGoalSortMode =
    sortRaw === "pct_desc" || sortRaw === "roster" ? sortRaw : "metric_desc";
  const amountFormat: PersonalGoalAmountFormat =
    String(src.amountFormat || "").trim() === "short" ? "short" : "full";
  const titlePosRaw = String(src.titlePosition || "").trim();
  const titlePosition: PersonalGoalTitlePosition =
    titlePosRaw === "top" || titlePosRaw === "hidden" ? titlePosRaw : "bottom";
  const titleSizeRaw = String(src.titleSize || "").trim();
  const titleSize: PersonalGoalTitleSize =
    titleSizeRaw === "md" || titleSizeRaw === "lg" || titleSizeRaw === "xl" || titleSizeRaw === "2xl"
      ? titleSizeRaw
      : "sm";

  const titleText =
    typeof src.titleText === "string"
      ? src.titleText.trim()
      : DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.titleText;

  const defaultGoalRaw = Number(src.defaultGoalAmount);
  const defaultGoalAmount = Number.isFinite(defaultGoalRaw) && defaultGoalRaw >= 0
    ? Math.floor(defaultGoalRaw)
    : DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.defaultGoalAmount;

  const fromAtRaw = Number(src.fromAt);
  const fromAt =
    fromAtRaw === -1
      ? -1
      : Number.isFinite(fromAtRaw) && fromAtRaw > 0
        ? Math.floor(fromAtRaw)
        : 0;

  const excludedMemberIds = Array.isArray(src.excludedMemberIds)
    ? Array.from(
        new Set(
          src.excludedMemberIds.map((id) => String(id || "").trim()).filter(Boolean)
        )
      )
    : [];

  const memberColors: Record<string, string> = {};
  if (src.memberColors && typeof src.memberColors === "object" && !Array.isArray(src.memberColors)) {
    for (const [rawId, rawHex] of Object.entries(src.memberColors as Record<string, unknown>)) {
      const id = String(rawId || "").trim();
      const hex = normalizeHexColor(rawHex);
      if (id && hex) {
        memberColors[id] = hex;
      }
    }
  }

  const layoutRowsRaw = Math.floor(Number(src.layoutRows));
  const layoutRows: PersonalGoalLayoutRows =
    layoutRowsRaw === 1 || layoutRowsRaw === 2 || layoutRowsRaw === 3 ? layoutRowsRaw : 0;

  const dirRaw = String(src.layoutDirection || "").trim();
  const layoutDirection: PersonalGoalLayoutDirection =
    dirRaw === "vertical" ? "vertical" : "horizontal";

  const customEntries: PersonalGoalCustomEntry[] = [];
  if (Array.isArray(src.customEntries)) {
    const seenIds = new Set<string>();
    for (const rawEntry of src.customEntries) {
      if (!rawEntry || typeof rawEntry !== "object") continue;
      const e = rawEntry as Record<string, unknown>;
      const id = String(e.id || "").trim();
      const name = String(e.name || "").trim();
      if (!id || !name || seenIds.has(id)) continue;
      seenIds.add(id);
      const curRaw = Number(e.current);
      const goalRaw = Number(e.goal);
      const hex = normalizeHexColor(e.color);
      customEntries.push({
        id,
        name,
        current: Number.isFinite(curRaw) && curRaw >= 0 ? Math.floor(curRaw) : 0,
        goal: Number.isFinite(goalRaw) && goalRaw >= 0 ? Math.floor(goalRaw) : 0,
        ...(hex ? { color: hex } : {}),
        ...(e.excluded === true ? { excluded: true } : {}),
      });
    }
  }

  return {
    theme,
    animationMode,
    titleText,
    titlePosition,
    titleSize,
    showTitleSummary:
      typeof src.showTitleSummary === "boolean"
        ? src.showTitleSummary
        : DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.showTitleSummary,
    defaultGoalAmount,
    columns: clampInt(src.columns, DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.columns, 1, 12),
    layoutRows,
    layoutDirection,
    metric,
    sortMode,
    amountFormat,
    excludeOperating:
      typeof src.excludeOperating === "boolean"
        ? src.excludeOperating
        : DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.excludeOperating,
    fromAt,
    widthPx: clampInt(src.widthPx, DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.widthPx, 320, 1920),
    limit: clampInt(src.limit, DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.limit, 0, 60),
    excludedMemberIds,
    customEntries,
    memberColors,
    respectExcludedMembers:
      typeof src.respectExcludedMembers === "boolean"
        ? src.respectExcludedMembers
        : DEFAULT_PERSONAL_GOAL_BOARD_CONFIG.respectExcludedMembers,
  };
}

export function readPersonalGoalBoardConfigFromState(
  state: AppState | null | undefined
): PersonalGoalBoardConfig {
  const os = state?.overlaySettings;
  if (!os || typeof os !== "object") {
    return { ...DEFAULT_PERSONAL_GOAL_BOARD_CONFIG };
  }
  const raw = (os as Record<string, unknown>)[PERSONAL_GOAL_BOARD_STATE_KEY];
  return normalizePersonalGoalBoardConfig(raw as Record<string, unknown> | undefined);
}

export function buildPersonalGoalBoardPatch(
  state: AppState,
  patch: Partial<PersonalGoalBoardConfig>
): AppState {
  const current = readPersonalGoalBoardConfigFromState(state);
  const nextConfig = normalizePersonalGoalBoardConfig({ ...current, ...patch });
  const prevOs =
    state.overlaySettings && typeof state.overlaySettings === "object"
      ? (state.overlaySettings as Record<string, unknown>)
      : {};
  return {
    ...state,
    overlaySettings: {
      ...prevOs,
      [PERSONAL_GOAL_BOARD_STATE_KEY]: nextConfig,
    } as AppState["overlaySettings"],
    updatedAt: Date.now(),
  };
}

export function formatPersonalGoalAmount(
  amount: number,
  format: PersonalGoalAmountFormat = "full",
  locale = "ko-KR"
): string {
  const safe = Math.floor(Number(amount) || 0);
  if (format === "short") {
    return `${formatManThousand(safe)}만`;
  }
  return formatDonorsAmount(safe, "full", locale);
}

export function formatPersonalGoalProgressLabel(
  current: number,
  goal: number,
  format: PersonalGoalAmountFormat = "full",
  locale = "ko-KR"
): string {
  const safeCurrent = Math.max(0, Math.floor(Number(current) || 0));
  const safeGoal = Math.max(0, Math.floor(Number(goal) || 0));
  const pct = safeGoal > 0 ? Math.round((safeCurrent / safeGoal) * 100) : 0;
  return `${formatPersonalGoalAmount(safeCurrent, format, locale)}/${formatPersonalGoalAmount(safeGoal, format, locale)}(${pct}%)`;
}

export type PersonalGoalRow = {
  id: string;
  name: string;
  current: number;
  goal: number;
  /** 실제 달성 퍼센트 (초과 달성 시 100 이상 가능) */
  rawPct: number;
  /** 게이지 바 채움 퍼센트 (0~100) */
  fillPct: number;
  achieved: boolean;
  color: string;
};

export type PersonalGoalBoardModel = {
  config: PersonalGoalBoardConfig;
  rows: PersonalGoalRow[];
  totalCurrent: number;
  totalGoal: number;
  totalPct: number;
};

function resolveMemberCurrentByMetric(m: Member, metric: PersonalGoalMetric): number {
  const account = Math.max(0, Math.floor(Number(m.account) || 0));
  const toon = Math.max(0, Math.floor(Number(m.toon) || 0));
  const contribution = Math.floor(Number(m.contribution) || 0);
  if (metric === "account") return account;
  if (metric === "toon") return toon;
  if (metric === "contribution") return Math.max(0, contribution);
  return account + toon;
}

export function buildPersonalGoalBoardModel(
  state: AppState | null | undefined,
  opts?: {
    configOverride?: Partial<PersonalGoalBoardConfig>;
    excludedMemberIds?: string[];
  }
): PersonalGoalBoardModel {
  const stored = readPersonalGoalBoardConfigFromState(state);
  const config = normalizePersonalGoalBoardConfig({
    ...stored,
    ...(opts?.configOverride || {}),
  });

  const activeCustomEntries = config.customEntries.filter((e) => !e.excluded);

  if (!state || (!Array.isArray(state.members) && activeCustomEntries.length === 0)) {
    return {
      config,
      rows: [],
      totalCurrent: 0,
      totalGoal: 0,
      totalPct: 0,
    };
  }

  const hasMembers = Array.isArray(state.members) && state.members.length > 0;
  if (!hasMembers && activeCustomEntries.length === 0) {
    return {
      config,
      rows: [],
      totalCurrent: 0,
      totalGoal: 0,
      totalPct: 0,
    };
  }

  const effectiveState =
    config.fromAt === -1 || config.fromAt > 0
      ? applyOverlayDonationDisplayTotals(state, {
          fromAt: config.fromAt,
        })
      : state;

  const excludedSet = new Set<string>([
    ...config.excludedMemberIds,
    ...(opts?.excludedMemberIds || []).map((id) => String(id || "").trim()).filter(Boolean),
  ]);
  if (config.respectExcludedMembers && Array.isArray(effectiveState.overlayPresets)) {
    for (const preset of effectiveState.overlayPresets) {
      const list = Array.isArray((preset as { excludedMemberIds?: unknown })?.excludedMemberIds)
        ? ((preset as { excludedMemberIds?: string[] }).excludedMemberIds || [])
        : [];
      for (const id of list) {
        const s = String(id || "").trim();
        if (s) excludedSet.add(s);
      }
    }
  }

  const positions = effectiveState.memberPositions;
  const membersList = Array.isArray(effectiveState.members) ? effectiveState.members : [];
  const memberIds = membersList.map((m) => m.id);
  const customColors = effectiveState.mealBattle?.memberGaugeColors;

  const eligible = membersList.filter((m) => {
    const id = String(m?.id || "").trim();
    if (!id) return false;
    if (excludedSet.has(id)) return false;
    if (config.excludeOperating && isOperatingSettlementMember(m, positions)) return false;
    return true;
  });

  const mapped: Array<PersonalGoalRow & { rosterIndex: number }> = eligible.map((m, idx) => {
    const memberGoal = Math.max(0, Math.floor(Number(m.goal) || 0));
    const goal = memberGoal > 0 ? memberGoal : config.defaultGoalAmount;
    const current = resolveMemberCurrentByMetric(m, config.metric);
    const rawPct = goal > 0 ? (current / goal) * 100 : 0;
    const fillPct = goal > 0 ? Math.max(0, Math.min(100, rawPct)) : 0;
    const personalColor = config.memberColors[m.id];
    const mealBattleColor =
      customColors && typeof customColors[m.id] === "string"
        ? normalizeHexColor(customColors[m.id])
        : null;
    const color = personalColor
      ? personalColor
      : mealBattleColor
        ? resolveMemberDisplayColor(m.id, { colorByMemberId: customColors, memberIds })
        : PERSONAL_GOAL_GAUGE_PALETTE[idx % PERSONAL_GOAL_GAUGE_PALETTE.length];
    return {
      id: m.id,
      name: m.name,
      current,
      goal,
      rawPct,
      fillPct,
      achieved: goal > 0 && current >= goal,
      color,
      rosterIndex: idx,
    };
  });

  activeCustomEntries.forEach((entry, cIdx) => {
    if (excludedSet.has(entry.id)) return;
    const goal = entry.goal > 0 ? entry.goal : config.defaultGoalAmount;
    const current = Math.max(0, Math.floor(Number(entry.current) || 0));
    const rawPct = goal > 0 ? (current / goal) * 100 : 0;
    const fillPct = goal > 0 ? Math.max(0, Math.min(100, rawPct)) : 0;
    const color =
      config.memberColors[entry.id] ||
      entry.color ||
      PERSONAL_GOAL_GAUGE_PALETTE[(eligible.length + cIdx) % PERSONAL_GOAL_GAUGE_PALETTE.length];
    mapped.push({
      id: entry.id,
      name: entry.name,
      current,
      goal,
      rawPct,
      fillPct,
      achieved: goal > 0 && current >= goal,
      color,
      rosterIndex: eligible.length + cIdx,
    });
  });

  mapped.sort((a, b) => {
    if (config.sortMode === "roster") return a.rosterIndex - b.rosterIndex;
    if (config.sortMode === "pct_desc") {
      if (b.rawPct !== a.rawPct) return b.rawPct - a.rawPct;
      if (b.current !== a.current) return b.current - a.current;
      return a.rosterIndex - b.rosterIndex;
    }
    if (b.current !== a.current) return b.current - a.current;
    if (b.rawPct !== a.rawPct) return b.rawPct - a.rawPct;
    return a.rosterIndex - b.rosterIndex;
  });

  const rows: PersonalGoalRow[] = (
    config.limit > 0 ? mapped.slice(0, config.limit) : mapped
  ).map(({ rosterIndex: _r, ...row }) => row);

  const totalCurrent = rows.reduce((sum, r) => sum + r.current, 0);
  const totalGoal = rows.reduce((sum, r) => sum + r.goal, 0);
  const totalPct = totalGoal > 0 ? Math.round((totalCurrent / totalGoal) * 100) : 0;

  return {
    config,
    rows,
    totalCurrent,
    totalGoal,
    totalPct,
  };
}
