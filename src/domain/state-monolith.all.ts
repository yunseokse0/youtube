import { DEFAULT_MEAL_GAUGE_EFFECTS, normalizeMealGaugeEffects } from "@/lib/meal-gauge-effects";
import { normalizeDonationTableColumnsOptions } from "@/lib/donation-table-options";
import {
  normalizeMemberCustomCells,
  normalizeMemberCustomHeaderLabel,
} from "@/lib/member-custom-cells";
import { notifyBroadcastStateLocalUpdated } from "@/lib/broadcast-state-local-sync";
import {
  clampBrowserPersistOptionsForServerAuthority,
  isServerAuthoritativeBroadcastState,
  readSessionBroadcastState,
  writeSessionBroadcastState,
} from "@/lib/server-authoritative-broadcast-state";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import {
  clampSigRollingCaptionNamePx,
  clampSigRollingCaptionPricePx,
} from "@/lib/sig-rolling-orientation";
import {
  isSettlementResetExplicitlyConfirmed,
  stripUnconfirmedSettlementResetFromApiPayload,
} from "@/lib/settlement-reset-confirm";
import { normalizeAnonymousDonorDisplayName } from "@/lib/donation/anonymous-donor-name";
import type {
  AppState,
  Donor,
  DonorTarget,
  ContributionLog,
  RestroomLog,
  MatchTimerEnabled,
  DonorRankingsTheme,
  DonorRankingsPreset,
  MealBattleState,
  MealMatchSettings,
  MealMatchState,
  Member,
  MissionItem,
  OverlayConfig,
  SigItem,
  SigMatchPool,
  SigMatchSettings,
  RouletteState,
  SigMatchState,
  TimerDisplayStyle,
  TimerState,
  SigRollingItem,
  SigRollingMetaEntry,
  SigRollingSettings,
  DonorsAmountFormat,
} from "@/types";
import {
  DEFAULT_CONTRIBUTION_FORMULA,
  normalizeContributionFormula,
} from "@/lib/contribution-formula";
import { isHiddenTimerDisplayStyle } from "@/lib/overlay-params";
import { isDefaultTimerDesign, normalizeTimerDesign } from "@/lib/timer-design";
import { normalizeVsDesign } from "@/lib/vs-design";
import {
  isDonationAmountEligibleForHighSocietyTerritory,
  normalizeHighSocietySettings,
  normalizeHighSocietyDonationLinks,
  resolveHighSocietySeatMembers,
  shouldBlockHighSocietyRegression,
} from "@/lib/high-society";
import { ONE_SHOT_SIG_ID, sigMatchesMemberFilter } from "@/lib/sig-roulette";
import { repairMojibakeSigName } from "@/lib/sig-name-repair";
import { isBundledSigPlaceholderItem } from "@/lib/sig-placeholder";
import { normalizeRestroomCount } from "@/lib/restroom-utils";
import { normalizeTerritoryLogs, mergeDeletedTerritoryLogIds, mergeTerritoryLogsFromPatch, mergeTerritoryLogsNeverShrink } from "@/lib/territory-utils";
import { mergeGeneralTimerPreferEffective, snapshotTimerForPersist } from "@/lib/timer-utils";
import { sanitizeOverlayEmbedMediaUrl } from "@/lib/gif-url";
import {
  BROADCAST_SIG_PRESET_NAMES,
  DEFAULT_SIG_INVENTORY,
  normalizeSigImageUrlStored,
  normalizeSigInventory,
} from "@/lib/constants";
import {
  mergeOverlayPresetsPreservingEscalatedGoals,
  normalizeOverlayPresetDonationGoals,
} from "@/lib/goal-preset-math";
import {
  isDonorRankingsPickPartial,
  isOverlayPickPartial,
  revisionForStatePick,
  STATE_PICK_OBS_TEXT,
  STATE_PICK_SIG_SALES,
  type StateApiPick,
} from "@/lib/state-api-pick";
import { MANUAL_SIG_BROADCAST_STATE_KEY } from "@/lib/manual-sig-broadcast-state";
import { donationHubIdentity } from "@/domain/dedupe/donation-hub-identity";
import { mergeDonorRowFields, syncMemberTotalsFromDonors, syncAndRepairMemberTotals } from "@/domain/apply-donation-state.all";
import { guardMemberTotalsAgainstAccidentalZeroWipe, wouldAccidentallyZeroRemainingMembers } from "@/domain/guards/zero-wipe-guard";
import { mergeMemberRosterPreservingAmounts } from "@/lib/member-roster-merge";
import { isGroupSplitDonorListMutation } from "@/lib/donation/group-split-donation";
import {
  MANUAL_SIG_DRAFT_STATE_KEY,
  MANUAL_SIG_GRID_COLS_KEY,
  MANUAL_SIG_GRID_ROWS_KEY,
  MANUAL_SIG_PANEL_ORIENTATION_KEY,
  MANUAL_SIG_PICK_COUNT_KEY,
  MANUAL_SIG_SLOT_PRICE_BANDS_KEY,
  MANUAL_SIG_WORKBENCH_KEY,
  TOONA_DEFAULT_ALERT_IMAGE_KEY,
} from "@/lib/manual-sig-workbench";
import {
  MANUAL_SIG_OVERLAY_THEME_KEY,
  MANUAL_SIG_THEME_PRESET_KEY,
} from "@/lib/sig-sales-overlay-urls";
import { OBS_TEXT_OVERLAY_STATE_KEY, normalizeObsTextRegistry, type ObsTextOverlayRegistry } from "@/lib/obs-text-overlay";
import { slimSigInventoryForWire } from "@/lib/state-wire-slim";
import { sanitizeAppStateWheelDemo } from "@/lib/sig-wheel-demo-pool";
import { normalizeTimerFontFamily } from "@/lib/timer-font-style";
export type {
  AppState,
  ContributionLog,
  RestroomLog,
  Donor,
  DonorTarget,
  LegacyOverlaySettings,
  MatchTimerEnabled,
  DonorRankingsTheme,
  DonorRankingsPreset,
  MealBattleState,
  MealMatchSettings,
  MealMatchState,
  Member,
  MissionItem,
  OverlayConfig,
  RouletteState,
  SigItem,
  SigMatchPool,
  SigMatchSettings,
  SigMatchState,
  TimerDisplayStyle,
  TimerState,
  SigRollingItem,
  SigRollingMetaEntry,
  SigRollingSettings,
} from "@/types";

/** 시그 롤링 오버레이 설정 정규화 */
export function normalizeSigRolling(input: unknown): SigRollingSettings {
  const decodeText = (raw: unknown): string => {
    let out = String(raw ?? "").trim();
    for (let i = 0; i < 4; i++) {
      if (!/%[0-9a-f]{2}/i.test(out)) break;
      try {
        const next = decodeURIComponent(out);
        if (next === out) break;
        out = next;
      } catch {
        break;
      }
    }
    return out;
  };
  const v = input && typeof input === "object" ? (input as Partial<SigRollingSettings>) : {};
  const rawItems: unknown[] = Array.isArray(v.items) ? (v.items as unknown[]) : [];
  const items = rawItems
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
    .map((x) => ({
      id: String(x.id || `sr_${Math.random().toString(36).slice(2, 10)}`),
      /** 레거시 `/images/sig/` 등 오타 보정 — 미리보기·OBS 동일 URL 사용 */
      url: normalizeSigImageUrlStored(x.url).trim(),
      label: decodeText(x.label),
    }))
    .filter((x) => x.url);
  const fadeMs = Number.isFinite(v.fadeMs) ? Math.max(180, Math.min(5000, Math.floor(Number(v.fadeMs)))) : 1000;
  const staticHoldMs = Number.isFinite(v.staticHoldMs)
    ? Math.max(1000, Math.min(120_000, Math.floor(Number(v.staticHoldMs))))
    : 5000;
  const captionNamePx = clampSigRollingCaptionNamePx(
    (v as { captionNamePx?: unknown }).captionNamePx
  );
  const captionPricePx = clampSigRollingCaptionPricePx(
    (v as { captionPricePx?: unknown }).captionPricePx
  );
  const theme = String((v as { theme?: unknown }).theme || "default").trim();
  return { items, fadeMs, staticHoldMs, captionNamePx, captionPricePx, theme };
}

function normalizeSigRollingMeta(input: unknown): Record<string, SigRollingMetaEntry> {
  const decodeText = (raw: unknown): string => {
    let out = String(raw ?? "").trim();
    for (let i = 0; i < 4; i++) {
      if (!/%[0-9a-f]{2}/i.test(out)) break;
      try {
        const next = decodeURIComponent(out);
        if (next === out) break;
        out = next;
      } catch {
        break;
      }
    }
    return out;
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, SigRollingMetaEntry> = {};
  for (const [rawId, rawEntry] of Object.entries(input as Record<string, unknown>)) {
    const id = String(rawId || "").trim();
    if (!id || !rawEntry || typeof rawEntry !== "object") continue;
    const e = rawEntry as Record<string, unknown>;
    const label = decodeText(e.label);
    const orderNum = Number(e.order);
    const order = Number.isFinite(orderNum) ? Math.max(0, Math.floor(orderNum)) : undefined;
    if (!label && order === undefined) continue;
    out[id] = {};
    if (label) out[id]!.label = label;
    if (order !== undefined) out[id]!.order = order;
  }
  return out;
}

/**
 * 시그 판매 관리(회전판 후보)와 동일: 판매 활성·판매 제외·멤버 필터.
 * `memberFilterId`가 비어 있으면 멤버 구분 없이 전체 활성 시그.
 * 멤버가 지정되면 해당 멤버 전용 + 공통(`memberId` 빈 값) 시그.
 */
export function filterSigInventoryForSalesDisplay(
  state: Pick<AppState, "sigInventory" | "sigSalesExcludedIds"> | null | undefined,
  memberFilterId?: string | null
): SigItem[] {
  if (!state) return [];
  const excluded = new Set((state.sigSalesExcludedIds || []).map((x) => String(x)));
  return (state.sigInventory || []).filter(
    (x) =>
      x.id !== ONE_SHOT_SIG_ID &&
      Boolean(x.isActive) &&
      !excluded.has(x.id) &&
      sigMatchesMemberFilter(x, memberFilterId)
  );
}

function normalizeSigMatchName(rawName?: string | null): string {
  if (!rawName) return "";
  const repaired = repairMojibakeSigName(String(rawName));
  return repaired.replace(/\s+/g, "").toLowerCase();
}

function isUploadOrCustomSigUrl(url?: string | null): boolean {
  if (!url) return false;
  const s = String(url).trim().toLowerCase();
  if (!s || s.includes("dummy-sig.svg") || s.includes("placeholder")) return false;
  if (s.startsWith("/uploads/sigs/") || s.startsWith("uploads/sigs/") || s.startsWith("/api/uploads-sigs/")) return true;
  if (s.startsWith("data:image/") || s.startsWith("blob:")) return true;
  if (s.startsWith("http://") || s.startsWith("https://")) {
    if (s.includes("raw.githubusercontent.com") && s.includes("/images/sigs/")) return false;
    return true;
  }
  if (s.startsWith("/") && !s.startsWith("/images/sigs/") && !s.startsWith("/sig-crop/")) return true;
  return false;
}

function extractUploadTimestamp(url?: string | null): number {
  if (!url) return 0;
  const match = String(url).match(/(?:[\/_?&=]|^)(\d{10,13})(?:[_\D]|$)/);
  if (match && match[1]) {
    const ts = parseInt(match[1], 10);
    return ts < 10000000000 ? ts * 1000 : ts;
  }
  return 0;
}

export function resolveFresherSigImageUrl(urlA?: string | null, urlB?: string | null): string {
  const cleanA = String(urlA || "").trim();
  const cleanB = String(urlB || "").trim();
  if (!cleanA && !cleanB) return "";
  if (!cleanA) return cleanB;
  if (!cleanB) return cleanA;
  if (cleanA === cleanB) return cleanA;

  const aIsCustom = isUploadOrCustomSigUrl(cleanA);
  const bIsCustom = isUploadOrCustomSigUrl(cleanB);

  if (aIsCustom && !bIsCustom) return cleanA;
  if (!aIsCustom && bIsCustom) return cleanB;

  if (aIsCustom && bIsCustom) {
    const tsA = extractUploadTimestamp(cleanA);
    const tsB = extractUploadTimestamp(cleanB);
    if (tsA > 0 && tsB > 0 && tsA !== tsB) {
      return tsA > tsB ? cleanA : cleanB;
    }
  }

  if (!cleanA.toLowerCase().includes("dummy-sig")) return cleanA;
  return cleanB;
}

/**
 * `/overlay/sig-rolling`·관리자 「시그 롤링」 목록.
 * 판매 활성(`isActive`)·판매 제외·멤버 필터에 더해 **`isRolling`이 켜진 시그만** 포함한다.
 * 인벤토리와 시그 롤링 아이템 간 양방향 최신 이미지 URL을 연동하여 갱신된 이미지를 항상 노출한다.
 */
export function getUnifiedSigRollingItems(
  state: Pick<AppState, "sigInventory" | "sigRolling" | "sigRollingMeta" | "sigSalesExcludedIds"> | null | undefined,
  memberFilterId?: string | null
): SigRollingItem[] {
  if (!state) return [];
  const meta = normalizeSigRollingMeta(state.sigRollingMeta);
  const invAll = state.sigInventory || [];
  const sr = normalizeSigRolling(state.sigRolling);
  const legacyItems = sr.items || [];

  const invById = new Map(invAll.map((x) => [x.id, x]));
  const invByName = new Map<string, (typeof invAll)[0]>();
  for (const x of invAll) {
    const key = normalizeSigMatchName(x.name);
    if (key && !invByName.has(key)) {
      invByName.set(key, x);
    }
  }

  const legacyById = new Map(legacyItems.map((x) => [x.id, x]));
  const legacyByName = new Map<string, (typeof legacyItems)[0]>();
  for (const x of legacyItems) {
    const key = normalizeSigMatchName(x.label);
    if (key && !legacyByName.has(key)) {
      legacyByName.set(key, x);
    }
  }

  const invRows = filterSigInventoryForSalesDisplay(state, memberFilterId)
    .filter((x) => Boolean(x.isRolling))
    /** 기본 더미(NO IMAGE) 시그는 롤링에 올리지 않음 — 세로 더미 카드 노출 방지 */
    .filter((x) => !isBundledSigPlaceholderItem(x))
    .map((x, idx) => {
      const m = meta[x.id] || {};
      const matchLegacy =
        legacyById.get(x.id) || (x.name ? legacyByName.get(normalizeSigMatchName(x.name)) : undefined);
      const rawInvUrl = normalizeSigImageUrlStored(x.imageUrl).trim();
      const finalUrl = resolveFresherSigImageUrl(rawInvUrl, matchLegacy?.url);
      return {
        id: x.id,
        url: finalUrl,
        label: (m.label && String(m.label).trim()) || String(x.name || "").trim() || (matchLegacy?.label || ""),
        order: m.order ?? idx,
        price: Math.max(0, Math.floor(Number(x.price) || 0)),
      };
    })
    .filter((x) => x.url && !String(x.url).toLowerCase().includes("dummy-sig.svg"));

  const legacy = legacyItems.filter((x) => {
    if (x.id === ONE_SHOT_SIG_ID) return false;
    if (String(x.url || "").toLowerCase().includes("dummy-sig.svg")) return false;
    if (isBundledSigPlaceholderItem({ id: x.id, imageUrl: x.url })) return false;
    const matchInv = invById.get(x.id) || (x.label ? invByName.get(normalizeSigMatchName(x.label)) : undefined);
    if (matchInv) {
      return Boolean(matchInv.isRolling) && !isBundledSigPlaceholderItem(matchInv);
    }
    return true;
  });

  if (invRows.length === 0) {
    return legacy.map((x) => {
      const matchInv = invById.get(x.id) || (x.label ? invByName.get(normalizeSigMatchName(x.label)) : undefined);
      const invUrl = matchInv ? normalizeSigImageUrlStored(matchInv.imageUrl).trim() : "";
      const finalUrl = resolveFresherSigImageUrl(invUrl, x.url);
      return {
        ...x,
        url: finalUrl,
        label: (x.label && String(x.label).trim()) || (matchInv?.name ? String(matchInv.name).trim() : ""),
        price: Math.max(0, Math.floor(Number(matchInv?.price ?? x.price) || 0)),
      };
    });
  }

  return invRows
    .sort((a, b) => a.order - b.order)
    .map(({ id, url, label, price }) => ({ id, url, label, price }));
}

/** 시그 풀: 멤버는 최대 한 풀에만, 풀은 1인 이상(1인 팀·1:2·삼자 구분용) */
export function normalizeSigMatchPools(raw: unknown, validMemberIds: Set<string>): SigMatchPool[] {
  if (!Array.isArray(raw)) return [];
  const assigned = new Set<string>();
  const out: SigMatchPool[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const idRaw = (item as Record<string, unknown>).id;
    const id =
      typeof idRaw === "string" && idRaw.trim()
        ? idRaw.trim()
        : `pool_${out.length}_${Math.random().toString(36).slice(2, 6)}`;
    const nameRaw = (item as Record<string, unknown>).name;
    const name = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 24) : "";
    const idsRaw = (item as Record<string, unknown>).memberIds;
    const ids = Array.isArray(idsRaw)
      ? idsRaw.map((x) => String(x)).filter((mid) => mid && validMemberIds.has(mid) && !assigned.has(mid))
      : [];
    /** "+ 풀 추가"로 방금 만든 빈 풀도 멤버 체크 전까지 유지 */
    for (const mid of ids) assigned.add(mid);
    out.push({ id, ...(name ? { name } : {}), memberIds: ids });
  }
  return out;
}

/** 시그 대전 랭킹 참가자 목록(유효 id만, 순서 유지) */
export function normalizeSigMatchParticipantIds(raw: unknown, validMemberIds: Set<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of raw) {
    const id = String(x);
    if (!id || !validMemberIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** 시그 멤버별 후원 연동 맵 정규화 */
export function normalizeSigMatchDonationLinks(
  raw: unknown,
  validMemberIds: Set<string>
): Record<string, { active: boolean; startedAt?: number }> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, { active: boolean; startedAt?: number }> = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!validMemberIds.has(id)) continue;
    if (!v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const active = Boolean(o.active);
    const startedRaw = Number(o.startedAt);
    const startedAt = Number.isFinite(startedRaw) ? Math.max(0, Math.floor(startedRaw)) : undefined;
    out[id] = active
      ? { active: true, ...(startedAt !== undefined ? { startedAt } : {}) }
      : { active: false, ...(startedAt !== undefined ? { startedAt } : {}) };
  }
  return out;
}

export function normalizeSigMatchDonationCountFromAt(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

export function normalizeRouletteState(raw: unknown): RouletteState {
  const def: RouletteState = {
    phase: "IDLE",
    isRolling: false,
    result: null,
    spinCount: 0,
    startedAt: 0,
    overlayOpacity: 0.85,
    menuCount: 10,
    sigResultScalePct: 78,
    menuFillFromAllActive: true,
    oneShotResult: null,
  };
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return def;
  const o = raw as Record<string, unknown>;
  let results: SigItem[] | undefined;
  if (Array.isArray(o.results)) {
    const norm = normalizeSigInventory(o.results.filter((x) => x && typeof x === "object") as unknown[]);
    results = norm.length > 0 ? norm : undefined;
  }
  let selectedSigs: SigItem[] | undefined;
  if (Array.isArray(o.selectedSigs)) {
    const norm = normalizeSigInventory(o.selectedSigs.filter((x) => x && typeof x === "object") as unknown[]);
    selectedSigs = norm.length > 0 ? norm : undefined;
  }
  let spinPriceFilters: (number | null)[] | undefined;
  if (Array.isArray(o.spinPriceFilters)) {
    spinPriceFilters = o.spinPriceFilters.map((x) => {
      if (x === null) return null;
      const n = Number(x);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    });
  }
  let spinPriceRanges: ({ min: number | null; max: number | null } | null)[] | undefined;
  if (Array.isArray((o as Record<string, unknown>).spinPriceRanges)) {
    const raw = (o as Record<string, unknown>).spinPriceRanges as unknown[];
    spinPriceRanges = raw.map((x) => {
      if (x == null || typeof x !== "object") return null;
      const minNum = Number((x as Record<string, unknown>).min);
      const maxNum = Number((x as Record<string, unknown>).max);
      const min = Number.isFinite(minNum) && minNum > 0 ? Math.floor(minNum) : null;
      const max = Number.isFinite(maxNum) && maxNum > 0 ? Math.floor(maxNum) : null;
      if (min == null && max == null) return null;
      if (min != null && max != null && min > max) return { min: max, max: min };
      return { min, max };
    });
  }
  let result: SigItem | null = null;
  if (o.result && typeof o.result === "object") {
    const arr = normalizeSigInventory([o.result]);
    result = arr[0] || null;
  } else if (results && results.length > 0) {
    result = results[results.length - 1] ?? null;
  }
  const rawPhase = String(o.phase || "").toUpperCase();
  const phase = rawPhase === "SPINNING" || rawPhase === "LANDED" || rawPhase === "CONFIRM_PENDING" || rawPhase === "CONFIRMED"
    ? (rawPhase as RouletteState["phase"])
    : "IDLE";
  const overlayOpacityRaw = Number(o.overlayOpacity);
  const overlayOpacity = Number.isFinite(overlayOpacityRaw) ? Math.max(0.4, Math.min(1, overlayOpacityRaw)) : 0.85;
  const menuCountRaw = Number(o.menuCount);
  const menuCount = Number.isFinite(menuCountRaw) ? Math.max(5, Math.min(20, Math.floor(menuCountRaw))) : 10;
  const sigResultScalePctRaw = Number(o.sigResultScalePct);
  const sigResultScalePct = Number.isFinite(sigResultScalePctRaw)
    ? Math.max(50, Math.min(100, Math.floor(sigResultScalePctRaw)))
    : 78;
  const menuFillFromAllActive = typeof o.menuFillFromAllActive === "boolean" ? o.menuFillFromAllActive : true;
  const overlayReloadNonce = Number.isFinite(Number(o.overlayReloadNonce))
    ? Math.max(0, Math.floor(Number(o.overlayReloadNonce)))
    : 0;
  const oneShotRaw = o.oneShotResult;
  const oneShotResult =
    oneShotRaw && typeof oneShotRaw === "object"
      ? {
          id: String((oneShotRaw as Record<string, unknown>).id || "sig_one_shot"),
          name: String((oneShotRaw as Record<string, unknown>).name || "한방 시그"),
          price: Math.max(0, Math.floor(Number((oneShotRaw as Record<string, unknown>).price || 0))),
        }
      : null;
  const historyLogs = Array.isArray(o.historyLogs)
    ? o.historyLogs
        .filter((x) => x && typeof x === "object")
        .slice(0, 50)
        .map((x) => {
          const r = x as Record<string, unknown>;
          const selectedSigs = Array.isArray(r.selectedSigs)
            ? normalizeSigInventory((r.selectedSigs as unknown[]).filter((s) => s && typeof s === "object"))
            : [];
          const pr = String(r.phase || "");
          const phase: "LANDED" | "CONFIRMED" | "CANCELLED" =
            pr === "CANCELLED" ? "CANCELLED" : pr === "LANDED" ? "LANDED" : "CONFIRMED";
          return {
            id: String(r.id || ""),
            sessionId: String(r.sessionId || ""),
            phase,
            selectedSigs,
            selectedSigIds: selectedSigs.map((s: any) => s.id),
            oneShotPrice: Math.max(0, Math.floor(Number(r.oneShotPrice || 0))),
            totalPrice: Math.max(0, Math.floor(Number(r.totalPrice || 0))),
            timestamp: Math.max(0, Math.floor(Number(r.timestamp || 0))),
            adminId: typeof r.adminId === "string" ? r.adminId : undefined,
            reason: typeof r.reason === "string" ? r.reason : undefined,
          };
        })
    : undefined;
  return {
    phase,
    isRolling: Boolean(o.isRolling),
    result,
    spinCount: Number.isFinite(o.spinCount) ? Math.max(0, Math.floor(Number(o.spinCount))) : 0,
    startedAt: Number.isFinite(o.startedAt) ? Math.max(0, Math.floor(Number(o.startedAt))) : 0,
    results,
    selectedSigs,
    oneShotResult,
    overlayOpacity,
    menuCount,
    sigResultScalePct,
    menuFillFromAllActive,
    overlayReloadNonce,
    sessionId: typeof o.sessionId === "string" ? o.sessionId : undefined,
    sessionExcludedSigIds: Array.isArray(o.sessionExcludedSigIds)
      ? o.sessionExcludedSigIds.map((x) => String(x).trim()).filter(Boolean)
      : undefined,
    lastFinishedAt: Number.isFinite(Number(o.lastFinishedAt)) ? Math.max(0, Math.floor(Number(o.lastFinishedAt))) : undefined,
    historyLogs,
    spinPriceFilters,
    spinPriceRanges,
  };
}

/** 회전판 초기화·IDLE 복귀 — 메뉴·히스토리 등 설정만 유지, 당첨·세션·연출 필드는 비움 */
export function buildRouletteIdlePreserveSettings(
  cur: RouletteState | undefined,
  opts?: { clearSessionExcluded?: boolean }
): RouletteState {
  const base = cur ?? normalizeRouletteState(null);
  const idle = normalizeRouletteState(null);
  return {
    ...idle,
    menuCount: base.menuCount ?? idle.menuCount,
    sigResultScalePct: base.sigResultScalePct ?? idle.sigResultScalePct,
    menuFillFromAllActive: base.menuFillFromAllActive ?? idle.menuFillFromAllActive,
    overlayOpacity: base.overlayOpacity ?? idle.overlayOpacity,
    overlayReloadNonce: base.overlayReloadNonce ?? 0,
    historyLogs: base.historyLogs,
    spinPriceFilters: base.spinPriceFilters,
    spinPriceRanges: base.spinPriceRanges,
    sessionExcludedSigIds: opts?.clearSessionExcluded ? [] : base.sessionExcludedSigIds,
  };
}

export function parseDonorRankingsHideAmountFlag(raw: unknown, fallback = false): boolean {
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "true" || s === "1" || s === "hide") return true;
  if (s === "false" || s === "0" || s === "show") return false;
  return fallback;
}

/** 기본 후원순위 오버레이 표시 상한 — 그 이상은 `/overlay/donor-rankings/full` */
export const DONOR_RANKINGS_COMPACT_TOP_MAX = 10;
/** 후원순위 글자 외곽선 두께 상한(px) — 참고샷의 두꺼운 검정 스트로크 */
export const DONOR_RANKINGS_OUTLINE_MAX_PX = 6;
/** 구버전 컴팩트 테마 기본 외곽선 — 새 기본값으로 승격 */
const DONOR_RANKINGS_LEGACY_OUTLINE_WIDTH = 2.25;

export const DEFAULT_DONOR_RANKINGS_THEME: DonorRankingsTheme = {
  top: DONOR_RANKINGS_COMPACT_TOP_MAX,
  titleText: "👑 웹후원 순위 👑",
  titleSize: 34,
  rowSize: 28,
  rankSize: 30,
  overlayOpacity: 88,
  bg: "transparent",
  /** 표·제목 뒤 패널 없음 — 방송 배경이 그대로 비침 */
  panelBg: "transparent",
  /** 패널 외곽 — 검정만 (골드 테두리 제외) */
  borderColor: "#000000",
  headerAccountBg: "transparent",
  headerToonBg: "transparent",
  rowEvenBg: "transparent",
  rowOddBg: "transparent",
  /** 4등 이후 순위 숫자: 흰색 / 제목·닉·금액: 골드 + 검정 외곽선 */
  rankColor: "#ffffff",
  nameColor: "#ffc107",
  amountColor: "#ffc107",
  amountUnitColor: "",
  hideAmount: false,
  titleColor: "#ffc107",
  outlineColor: "#000000",
  outlineWidth: 4,
  zoomPct: 100,
  rollingEnabled: false,
  rollingPaused: false,
  rollingIntervalSec: 4,
  rollingPageSize: 5,
};

/** 후원순위 기본 제공 테마 5종 (관리자 원클릭 적용) */
export const BUILT_IN_DONOR_RANKINGS_PRESETS: DonorRankingsPreset[] = [
  {
    id: "dr_builtin_web_gold",
    name: "웹후원 골드",
    theme: { ...DEFAULT_DONOR_RANKINGS_THEME },
  },
  {
    id: "dr_builtin_neon_cyber",
    name: "네온 사이버",
    theme: {
      top: DONOR_RANKINGS_COMPACT_TOP_MAX,
      titleText: "⚡ 웹후원 순위 ⚡",
      titleSize: 32,
      rowSize: 26,
      rankSize: 28,
      overlayOpacity: 90,
      bg: "transparent",
      panelBg: "rgba(8, 12, 28, 0.78)",
      borderColor: "rgba(34, 211, 238, 0.35)",
      headerAccountBg: "linear-gradient(135deg, rgba(15,23,42,0.95) 0%, rgba(30,58,138,0.9) 100%)",
      headerToonBg: "linear-gradient(135deg, rgba(15,23,42,0.95) 0%, rgba(88,28,135,0.85) 100%)",
      rowEvenBg: "rgba(255, 255, 255, 0.04)",
      rowOddBg: "rgba(34, 211, 238, 0.08)",
      rankColor: "#67e8f9",
      nameColor: "#e0f2fe",
      amountColor: "#f0abfc",
      amountUnitColor: "",
      hideAmount: false,
      titleColor: "#22d3ee",
      outlineColor: "rgba(2, 6, 23, 0.95)",
      outlineWidth: 1.75,
      zoomPct: 100,
    },
  },
  {
    id: "dr_builtin_classic_pink",
    name: "클래식 핑크",
    theme: {
      top: DONOR_RANKINGS_COMPACT_TOP_MAX,
      titleText: "💖 후원 순위 💖",
      titleSize: 30,
      rowSize: 22,
      rankSize: 24,
      overlayOpacity: 96,
      bg: "transparent",
      panelBg: "rgba(255, 248, 252, 0.96)",
      borderColor: "rgba(244, 114, 182, 0.4)",
      headerAccountBg: "linear-gradient(135deg, #fce7f3 0%, #fbcfe8 48%, #f9a8d4 100%)",
      headerToonBg: "linear-gradient(135deg, #fdf2f8 0%, #f9a8d4 100%)",
      rowEvenBg: "rgba(255, 228, 240, 0.35)",
      rowOddBg: "transparent",
      rankColor: "#be185d",
      nameColor: "#831843",
      amountColor: "#b45309",
      amountUnitColor: "",
      hideAmount: false,
      titleColor: "#9d174d",
      outlineColor: "rgba(255, 255, 255, 0.85)",
      outlineWidth: 1.25,
      zoomPct: 100,
    },
  },
  {
    id: "dr_builtin_midnight",
    name: "미드나잇",
    theme: {
      top: DONOR_RANKINGS_COMPACT_TOP_MAX,
      titleText: "🌙 웹후원 순위 🌙",
      titleSize: 32,
      rowSize: 26,
      rankSize: 28,
      overlayOpacity: 92,
      bg: "transparent",
      panelBg: "rgba(15, 17, 23, 0.82)",
      borderColor: "rgba(148, 163, 184, 0.25)",
      headerAccountBg: "rgba(30, 41, 59, 0.92)",
      headerToonBg: "rgba(30, 41, 59, 0.92)",
      rowEvenBg: "rgba(255, 255, 255, 0.03)",
      rowOddBg: "rgba(255, 255, 255, 0.07)",
      rankColor: "#f8fafc",
      nameColor: "#f1f5f9",
      amountColor: "#fde68a",
      amountUnitColor: "",
      hideAmount: false,
      titleColor: "#f8fafc",
      outlineColor: "rgba(0, 0, 0, 0.88)",
      outlineWidth: 1.5,
      zoomPct: 100,
    },
  },
  {
    id: "dr_builtin_emerald",
    name: "에메랄드",
    theme: {
      top: DONOR_RANKINGS_COMPACT_TOP_MAX,
      titleText: "✨ 웹후원 순위 ✨",
      titleSize: 32,
      rowSize: 26,
      rankSize: 28,
      overlayOpacity: 90,
      bg: "transparent",
      panelBg: "rgba(236, 253, 245, 0.78)",
      borderColor: "rgba(16, 185, 129, 0.35)",
      headerAccountBg: "linear-gradient(135deg, #d1fae5 0%, #a7f3d0 50%, #6ee7b7 100%)",
      headerToonBg: "linear-gradient(135deg, #ecfdf5 0%, #6ee7b7 100%)",
      rowEvenBg: "rgba(167, 243, 208, 0.28)",
      rowOddBg: "transparent",
      rankColor: "#064e3b",
      nameColor: "#065f46",
      amountColor: "#b45309",
      amountUnitColor: "",
      hideAmount: false,
      titleColor: "#064e3b",
      outlineColor: "rgba(255, 255, 255, 0.9)",
      outlineWidth: 1.35,
      zoomPct: 100,
    },
  },
];

const BUILT_IN_DONOR_RANKINGS_PRESET_IDS = new Set(
  BUILT_IN_DONOR_RANKINGS_PRESETS.map((p) => p.id)
);

export function isBuiltInDonorRankingsPresetId(id: string | null | undefined): boolean {
  return Boolean(id && BUILT_IN_DONOR_RANKINGS_PRESET_IDS.has(id));
}

/** 기본 5종을 앞에 두고, 사용자 커스텀 프리셋을 뒤에 유지 */
export function mergeBuiltInDonorRankingsPresets(
  existing: DonorRankingsPreset[] | null | undefined
): DonorRankingsPreset[] {
  const list = Array.isArray(existing) ? existing : [];
  const byId = new Map(list.map((p) => [p.id, p]));
  const merged: DonorRankingsPreset[] = BUILT_IN_DONOR_RANKINGS_PRESETS.map((builtIn) => {
    const prev = byId.get(builtIn.id);
    /** 빌트인 id는 카탈로그 테마를 정본으로 — 이름만 사용자가 바꿔 둔 경우 유지 */
    return {
      id: builtIn.id,
      name: prev?.name?.trim() ? prev.name : builtIn.name,
      theme: { ...builtIn.theme },
    };
  });
  for (const p of list) {
    if (!BUILT_IN_DONOR_RANKINGS_PRESET_IDS.has(p.id)) merged.push(p);
  }
  return merged;
}

/** @deprecated 후원순위 전체(분홍) UI·라우트 제거 — Redis 호환용 기본값만 유지 */
export const DEFAULT_DONOR_RANKINGS_FULL_THEME: DonorRankingsTheme = {
  top: 0,
  titleText: "👑 후원 순위 👑",
  titleSize: 26,
  rowSize: 17,
  rankSize: 19,
  overlayOpacity: 88,
  bg: "transparent",
  panelBg: "rgba(255, 236, 246, 0.96)",
  borderColor: "rgba(244, 114, 182, 0.5)",
  headerAccountBg: "linear-gradient(135deg, #fce7f3 0%, #fbcfe8 48%, #f9a8d4 100%)",
  headerToonBg: "linear-gradient(135deg, #fdf2f8 0%, #f9a8d4 100%)",
  rowEvenBg: "rgba(255, 228, 240, 0.35)",
  rowOddBg: "transparent",
  rankColor: "#be185d",
  nameColor: "#831843",
  amountColor: "#b45309",
  amountUnitColor: "",
  hideAmount: false,
  titleColor: "#9d174d",
  outlineColor: "rgba(255, 255, 255, 0.82)",
  outlineWidth: 1.25,
  zoomPct: 100,
  rollingEnabled: false,
  rollingPaused: false,
  rollingIntervalSec: 4,
  rollingPageSize: 5,
};

function normalizeDonorRankingsTheme(
  input: unknown,
  defaults: DonorRankingsTheme = DEFAULT_DONOR_RANKINGS_THEME
): DonorRankingsTheme {
  const v = input && typeof input === "object" ? (input as Partial<DonorRankingsTheme>) : {};
  const n = (x: unknown, min: number, max: number, fallback: number) => {
    const parsed = Number(x);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, Math.floor(parsed)));
  };
  const s = (x: unknown, fallback: string) => {
    const raw = String(x ?? "").trim();
    return raw || fallback;
  };
  const titleText = (() => {
    const raw = String(v.titleText ?? "").trim();
    if (!raw) return defaults.titleText;
    return raw.slice(0, 60);
  })();
  const compactTheme = defaults !== DEFAULT_DONOR_RANKINGS_FULL_THEME;
  const topMin = compactTheme ? 1 : 0;
  const topMax = compactTheme ? DONOR_RANKINGS_COMPACT_TOP_MAX : 50;
  const topParsed = n(v.top, topMin, topMax, defaults.top);
  /** 구버전 기본 7명 → 10명 */
  const top =
    compactTheme && topParsed === 7 ? defaults.top : topParsed;
  return {
    top,
    titleText,
    titleSize: n(v.titleSize, 14, 80, defaults.titleSize),
    rowSize: n(v.rowSize, 12, 64, defaults.rowSize),
    rankSize: n(v.rankSize, 12, 72, defaults.rankSize),
    overlayOpacity: n(v.overlayOpacity, 0, 100, defaults.overlayOpacity),
    bg: s(v.bg, defaults.bg),
    panelBg: (() => {
      const c = s(v.panelBg, defaults.panelBg);
      /** 구버전 밝은 회색 패널 → 투명(방송 배경 노출) */
      if (
        /^rgba\(\s*232\s*,\s*232\s*,\s*236\s*,\s*0\.7\s*\)$/i.test(c) ||
        /^rgba\(\s*232\s*,\s*232\s*,\s*236\s*,\s*0\.70\s*\)$/i.test(c)
      ) {
        return defaults.panelBg;
      }
      return c;
    })(),
    borderColor: (() => {
      const c = s(v.borderColor, defaults.borderColor);
      if (!compactTheme) return c;
      /** 구버전 transparent·골드 패널 테두리 → 검정 기본 */
      if (!c || c.toLowerCase() === "transparent" || /^#ffc107$/i.test(c)) {
        return defaults.borderColor;
      }
      return c;
    })(),
    headerAccountBg: (() => {
      const c = s(v.headerAccountBg, defaults.headerAccountBg);
      if (/^rgba\(\s*232\s*,\s*232\s*,\s*236\s*,\s*0\.55\s*\)$/i.test(c)) {
        return defaults.headerAccountBg;
      }
      return c;
    })(),
    headerToonBg: (() => {
      const c = s(v.headerToonBg, defaults.headerToonBg);
      if (/^rgba\(\s*232\s*,\s*232\s*,\s*236\s*,\s*0\.55\s*\)$/i.test(c)) {
        return defaults.headerToonBg;
      }
      return c;
    })(),
    rowEvenBg: s(v.rowEvenBg, defaults.rowEvenBg),
    rowOddBg: (() => {
      const c = s(v.rowOddBg, defaults.rowOddBg);
      /** 구버전 기본 줄무늬 → 투명 */
      if (/^rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0\.14\s*\)$/i.test(c)) {
        return defaults.rowOddBg;
      }
      return c;
    })(),
    rankColor: (() => {
      const c = s(v.rankColor, defaults.rankColor);
      /** 구버전 골드 순위 숫자 → 흰색 */
      if (compactTheme && /^#ffc107$/i.test(c)) return defaults.rankColor;
      return c;
    })(),
    nameColor: s(v.nameColor, defaults.nameColor),
    amountColor: s(v.amountColor, defaults.amountColor),
    amountUnitColor: (() => {
      /** 빈 문자열 = 금액 색 상속(레거시·미설정) */
      if (v.amountUnitColor === undefined || v.amountUnitColor === null) {
        return defaults.amountUnitColor;
      }
      return String(v.amountUnitColor).trim();
    })(),
    hideAmount: parseDonorRankingsHideAmountFlag(v.hideAmount, Boolean(defaults.hideAmount)),
    titleColor: (() => {
      const c = s(v.titleColor, defaults.titleColor);
      if (compactTheme && /^#fff(?:fff)?$/i.test(c)) return defaults.titleColor;
      return c;
    })(),
    outlineColor: (() => {
      const c = s(v.outlineColor, defaults.outlineColor);
      if (compactTheme && /^rgba\(\s*20\s*,\s*12\s*,\s*6\s*,\s*0\.96\s*\)$/i.test(c)) {
        return defaults.outlineColor;
      }
      return c;
    })(),
    outlineWidth: (() => {
      const raw = v.outlineWidth;
      if (raw === undefined || raw === null) return defaults.outlineWidth;
      const parsed = typeof raw === "number" ? raw : parseFloat(String(raw));
      if (!Number.isFinite(parsed)) return defaults.outlineWidth;
      if (
        compactTheme &&
        Math.abs(parsed - DONOR_RANKINGS_LEGACY_OUTLINE_WIDTH) < 0.01
      ) {
        return defaults.outlineWidth;
      }
      return Math.max(0, Math.min(DONOR_RANKINGS_OUTLINE_MAX_PX, Math.round(parsed * 100) / 100));
    })(),
    zoomPct: n(v.zoomPct, 30, 300, defaults.zoomPct ?? 100),
    rollingEnabled: parseDonorRankingsHideAmountFlag(v.rollingEnabled, Boolean(defaults.rollingEnabled)),
    rollingPaused: parseDonorRankingsHideAmountFlag(v.rollingPaused, Boolean(defaults.rollingPaused)),
    rollingIntervalSec: n(v.rollingIntervalSec, 1, 30, defaults.rollingIntervalSec ?? 4),
    rollingPageSize: n(v.rollingPageSize, 1, 10, defaults.rollingPageSize ?? 5),
  };
}

export function normalizeDonorRankingsFullTheme(input: unknown): DonorRankingsTheme {
  return normalizeDonorRankingsTheme(input, DEFAULT_DONOR_RANKINGS_FULL_THEME);
}

/** 후원순위 테마가 기본값과 동일한지(원격 기본값으로 로컬 커스텀을 덮지 않기 위함) */
/** 오버레이 프리셋이 기본(무설정 초기 상태)인지 — 커스텀 테마·열·옵션·색상 덮어쓰기 방지용 */
export function isDefaultLikeOverlayPresets(presets: unknown): boolean {
  if (!Array.isArray(presets) || presets.length === 0) return true;
  if (presets.length > 1) return false;
  const p = presets[0] as Record<string, unknown>;
  if (!p || typeof p !== "object") return true;
  if (String(p.theme || "default") !== "default") return false;
  if (String(p.membersTheme || "auto") !== "auto") return false;
  if (String(p.totalTheme || "auto") !== "auto") return false;
  if (String(p.goalTheme || "auto") !== "auto") return false;
  if (String(p.tickerBaseTheme || "auto") !== "auto") return false;
  if (String(p.timerTheme || "auto") !== "auto") return false;
  if (String(p.missionTheme || "auto") !== "auto") return false;

  const stringCustomKeys = [
    "tableBgColor",
    "tableHeaderBgColor",
    "tableHeaderTextColor",
    "tableLineColor",
    "tableTextColor",
    "totalTextColor",
    "tableTextOutlineColor",
    "tableHeaderTextOutlineColor",
    "tableBorderGlowColor",
    "accountColor",
    "toonColor",
    "combinedColor",
    "contributionColor",
    "restroomColor",
    "rankColor",
    "customColor",
    "roleColor",
    "nameColor",
    "rankBg",
    "customBg",
    "roleBg",
    "nameBg",
    "accountBg",
    "toonBg",
    "combinedBg",
    "contributionBg",
    "restroomBg",
    "tableRowEvenBg",
    "tableRowOddBg",
    "tablePanelBorderColor",
    "tableBgGifUrl",
    "tableFrameUrl",
    "tableBgOpacity",
    "tableFontFamily",
    "tableFontWeight",
    "accountHeaderLabel",
    "toonHeaderLabel",
    "contributionHeaderLabel",
    "restroomHeaderLabel",
    "customHeaderLabel",
    "goalTextColor",
    "goalBarBgColor",
    "goalBarFillColor",
    "rank1Bg",
    "rank2Bg",
    "rank3Bg",
    "rank1Mark",
    "rank2Mark",
    "rank3Mark",
    "confettiMilestone",
    "donationAggregateFromAt",
  ];
  if (stringCustomKeys.some((k) => typeof p[k] === "string" && String(p[k]).trim() !== "")) {
    return false;
  }

  // 표 열 ON/OFF 및 레이아웃 커스터마이징
  if (
    p.showAccountColumn === false ||
    p.showToonColumn === false ||
    p.showCombinedColumn === false ||
    p.showContributionColumn === false ||
    p.showCumulativeContributionColumn === true ||
    p.showRestroomColumn === false ||
    p.showRankColumn === false ||
    p.showRoleColumn === false ||
    p.rankNonRepFixedMembers === true ||
    p.showTableSumRow === false ||
    p.showContributionSum === false ||
    p.showCustomColumn === true ||
    p.showMembers === false ||
    p.showTotal === false ||
    p.tableSplit === false ||
    p.tablePill === true ||
    p.pillStyle === true ||
    p.tableOnly === true ||
    p.tableFree === true ||
    p.showGoal === true ||
    p.showPersonalGoal === true ||
    p.showTicker === true ||
    p.showTimer === true ||
    p.showMission === true ||
    p.showBottomDonors === true ||
    p.day777Calc === true ||
    p.pongdangManualMode === true ||
    p.pongdangIncludeZubzub === false ||
    p.pongdangShowContributionExcluded === true ||
    p.totalLineVisible === true ||
    p.tableGridLines === false ||
    p.tableVerticalLines === false ||
    p.autoFont === true ||
    p.compact === true ||
    p.tight === true ||
    p.lockWidth === true
  ) {
    return false;
  }

  if (String(p.rankTop3Mode || "off") !== "off") return false;
  if (String(p.rankTop3Effect || "none") !== "none") return false;
  if (String(p.tableBorderGlow || "none") !== "none") return false;
  if (p.anchor && String(p.anchor) !== "cc") return false;
  if (p.totalMode && String(p.totalMode) !== "total") return false;
  if (p.customCellMode && String(p.customCellMode) !== "rankLinked") return false;
  if (p.rankingMetric && String(p.rankingMetric) !== "contribution") return false;
  if (p.memberRankingMetric && String(p.memberRankingMetric) !== "contribution") return false;
  if (Number(p.goal || 0) > 0) return false;

  const memberSize = String(p.memberSize || "").trim();
  if (memberSize && memberSize !== "24" && memberSize !== "18") return false;
  const tableScale = String(p.tableScale || p.scale || "").trim();
  if (tableScale && tableScale !== "1.1" && tableScale !== "0.75") return false;

  const presetName = String(p.name || "").trim();
  if (presetName && presetName !== "기본" && presetName !== "전체 통합") return false;

  if (
    (Array.isArray(p.excludedMemberIds) && p.excludedMemberIds.length > 0) ||
    (Array.isArray(p.contributionExcludedMemberIds) && p.contributionExcludedMemberIds.length > 0) ||
    (Array.isArray(p.rankCustomCells) && p.rankCustomCells.some((x) => String(x || "").trim() !== "")) ||
    (p.memberCustomCells && typeof p.memberCustomCells === "object" && Object.keys(p.memberCustomCells as object).length > 0)
  ) {
    return false;
  }

  return true;
}

export function pickOverlayPresetsPreferCustom(
  fresh: AppState["overlayPresets"] | undefined,
  hint: AppState["overlayPresets"] | undefined
): AppState["overlayPresets"] {
  const freshDefault = isDefaultLikeOverlayPresets(fresh);
  const hintDefault = isDefaultLikeOverlayPresets(hint);
  if (!hintDefault && freshDefault) return hint ?? fresh ?? [];
  if (!freshDefault && hintDefault) return fresh ?? [];
  if ((hint?.length || 0) >= (fresh?.length || 0)) return hint ?? fresh ?? [];
  return fresh ?? hint ?? [];
}

export function isDefaultLikeDonorRankingsTheme(
  theme: DonorRankingsTheme | null | undefined,
  defaults: DonorRankingsTheme = DEFAULT_DONOR_RANKINGS_THEME
): boolean {
  if (!theme || typeof theme !== "object") return true;
  const n = normalizeDonorRankingsTheme(theme, defaults);
  const d = defaults;
  return (
    n.top === d.top &&
    n.titleText === d.titleText &&
    n.titleSize === d.titleSize &&
    n.rowSize === d.rowSize &&
    n.rankSize === d.rankSize &&
    n.overlayOpacity === d.overlayOpacity &&
    n.bg === d.bg &&
    n.panelBg === d.panelBg &&
    n.borderColor === d.borderColor &&
    n.headerAccountBg === d.headerAccountBg &&
    n.headerToonBg === d.headerToonBg &&
    n.rowEvenBg === d.rowEvenBg &&
    n.rowOddBg === d.rowOddBg &&
    n.rankColor === d.rankColor &&
    n.nameColor === d.nameColor &&
    n.amountColor === d.amountColor &&
    n.amountUnitColor === d.amountUnitColor &&
    Boolean(n.hideAmount) === Boolean(d.hideAmount) &&
    n.titleColor === d.titleColor &&
    n.outlineColor === d.outlineColor &&
    n.outlineWidth === d.outlineWidth &&
    n.zoomPct === d.zoomPct &&
    Boolean(n.rollingEnabled) === Boolean(d.rollingEnabled) &&
    Boolean(n.rollingPaused) === Boolean(d.rollingPaused) &&
    n.rollingIntervalSec === d.rollingIntervalSec &&
    n.rollingPageSize === d.rollingPageSize
  );
}

function normalizeDonorRankingsPresets(input: unknown): DonorRankingsPreset[] {
  if (!Array.isArray(input)) return mergeBuiltInDonorRankingsPresets([]);
  const normalized = input
    .filter((x) => x && typeof x === "object")
    .map((x, idx) => {
      const o = x as Record<string, unknown>;
      const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : `drp_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const name = typeof o.name === "string" && o.name.trim() ? o.name.trim() : `프리셋 ${idx + 1}`;
      return {
        id,
        name,
        theme: normalizeDonorRankingsTheme(o.theme),
      };
    });
  return mergeBuiltInDonorRankingsPresets(normalized);
}

/** 동기화 오류 시 members가 missions에 섞이는 것 방지. title/price가 있는 항목만 반환 */
export function ensureMissionItems(items: unknown[] | undefined | null): MissionItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter((x): x is MissionItem => {
    if (!x || typeof x !== "object") return false;
    const t = x as Record<string, unknown>;
    return typeof t.title === "string" && typeof t.price === "string";
  }).map((x) => ({
    id: String((x as MissionItem).id || ""),
    title: String((x as MissionItem).title || ""),
    price: String((x as MissionItem).price || ""),
    isHot: Boolean((x as MissionItem).isHot),
  }));
}

/** 동기화 오류 시 missions가 members에 섞이는 것 방지. name이 있고 title이 없는 항목만 반환 */
export function ensureMembers(items: unknown[] | undefined | null): Member[] {
  if (!Array.isArray(items)) return [];
  return items.filter((x): x is Member => {
    if (!x || typeof x !== "object") return false;
    const t = x as Record<string, unknown>;
    return typeof t.name === "string" && typeof t.title !== "string";
  }).map((m) => normalizeMember(m as Member));
}

export const STORAGE_KEY = "excel-broadcast-state-v1";
export const DAILY_LOG_KEY = "excel-broadcast-daily-log-v1";
export const FORBID_EVENTS_KEY = "excel-broadcast-forbid-events-v1";
export const MISSIONS_BACKUP_KEY = "excel-broadcast-missions-backup-v1";

export function storageKey(userId?: string | null): string {
  return userId ? `${STORAGE_KEY}:${userId}` : STORAGE_KEY;
}

/** 세션 캐시(+비권한 모드에서만 LS) — 서버 정본 모드에서는 LS 기록 금지 */
function writeBroadcastStateSnapshot(state: AppState, userId?: string | null): void {
  writeSessionBroadcastState(state, userId);
  if (!isServerAuthoritativeBroadcastState() && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(state));
    } catch {}
  }
}

/** admin·투네 등 즉시 iframe 반영 — LS 없이 세션 캐시 + 이벤트만 */
export function cacheBroadcastStateSnapshot(state: AppState, userId?: string | null): void {
  writeBroadcastStateSnapshot(state, userId);
  notifyBroadcastStateLocalUpdated(userId, state.updatedAt);
}
export function dailyLogStorageKey(userId?: string | null): string {
  return userId ? `${DAILY_LOG_KEY}:${userId}` : DAILY_LOG_KEY;
}
export function missionsBackupKey(userId?: string | null): string {
  return userId ? `${MISSIONS_BACKUP_KEY}:${userId}` : MISSIONS_BACKUP_KEY;
}

/** 계정별 오버레이 프리SET localStorage 캐시 키 (서버 AppState.overlayPresets 가 정본) */
export function overlayPresetsStorageKey(userId?: string | null): string {
  const uid = String(userId || "finalent").trim() || "finalent";
  return `excel-broadcast-overlay-presets:${uid}`;
}

/** @deprecated 구버전 localStorage 캐시 — settlementUiOptions(AppState)가 정본 */
export function settlementOptionsStorageKey(userId?: string | null): string {
  const uid = String(userId || "finalent").trim() || "finalent";
  return `excel-broadcast-settlement-options-v1:${uid}`;
}

/** 구버전(계정 미분리) 키 → 계정별 키로 1회 이전 */
export function migrateLegacyLocalStorageKey(
  legacyKey: string,
  scopedKey: string
): string | null {
  if (typeof window === "undefined") return null;
  if (isServerAuthoritativeBroadcastState()) return null;
  try {
    const scoped = window.localStorage.getItem(scopedKey);
    if (scoped) return scoped;
    const legacy = window.localStorage.getItem(legacyKey);
    if (legacy) {
      window.localStorage.setItem(scopedKey, legacy);
      return legacy;
    }
  } catch {}
  return null;
}

export function saveMissionsBackup(missions: MissionItem[], userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(missionsBackupKey(userId), JSON.stringify(missions));
  } catch {}
}

export function loadMissionsBackup(userId?: string | null): MissionItem[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(missionsBackupKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed as MissionItem[];
  } catch {
    return null;
  }
}

export function defaultMembers(): Member[] {
  return buildDefaultMembersCount(3);
}

/** 정산「멤버 초기화」 시 멤버 슬롯 수(1~30). id 는 m1… 순서 */
export function buildDefaultMembersCount(count: number): Member[] {
  const n = Math.max(1, Math.min(30, Math.floor(Number(count) || 0)));
  return Array.from({ length: n }, (_, i) => {
    const idx = i + 1;
    return {
      id: `m${idx}`,
      name: `멤버${idx}`,
      realName: "",
      account: 0,
      toon: 0,
      contribution: 0,
      restroom: 0,
      operating: false,
    };
  });
}

function parseOptionalMoney(input: unknown): number | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input === "number" && Number.isFinite(input)) return Math.floor(input);
  if (typeof input === "string") {
    const t = input.replace(/[,\s，]/g, "").replace(/[−–—]/g, "-").trim();
    if (t === "") return undefined;
    const n = Number(t);
    if (!Number.isFinite(n)) return undefined;
    return Math.floor(n);
  }
  return undefined;
}

/** Redis/API·엑셀 등에서 금액이 문자열·콤마 문자열로 올 때 복원 */
function parseOptionalNonNegativeMoney(input: unknown): number | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input === "number" && Number.isFinite(input)) return Math.max(0, Math.floor(input));
  if (typeof input === "string") {
    const t = input.replace(/,/g, "").trim();
    if (t === "") return undefined;
    const n = Number(t);
    if (!Number.isFinite(n)) return undefined;
    return Math.max(0, Math.floor(n));
  }
  return undefined;
}

function normalizeMember(m: Member): Member {
  const rec = m as Record<string, unknown>;
  const goalParsed = parseOptionalNonNegativeMoney(rec.goal);
  const goal = goalParsed !== undefined ? goalParsed : undefined;
  const contribution = parseOptionalMoney(rec.contribution) ?? 0;
  const restroom = normalizeRestroomCount(rec.restroom);
  const account = parseOptionalNonNegativeMoney(rec.account) ?? 0;
  const toon = parseOptionalNonNegativeMoney(rec.toon) ?? 0;
  return {
    ...m,
    realName: m.realName ?? "",
    account,
    toon,
    contribution,
    restroom,
    goal,
    operating:
      Boolean(m.operating) ||
      /운영비/i.test(String(m.name || "")) ||
      /운영비/i.test(String(m.realName || "")),
  };
}

/** memberPositions 병합: 빈 객체({})가 존재하는 직급 맵을 덮어써 날리는 현상 방지 */
export function mergeMemberPositions(
  primary?: Record<string, string> | null,
  fallback?: Record<string, string> | null,
  opts?: {
    primaryUpdatedAt?: number;
    fallbackUpdatedAt?: number;
    primaryAuthoritative?: boolean;
  }
): Record<string, string> {
  const p = primary && typeof primary === "object" && !Array.isArray(primary) ? primary : {};
  const f = fallback && typeof fallback === "object" && !Array.isArray(fallback) ? fallback : {};
  if (opts?.primaryAuthoritative) return { ...p };
  const pAt = Number(opts?.primaryUpdatedAt || 0);
  const fAt = Number(opts?.fallbackUpdatedAt || 0);
  if (pAt > 0 && pAt > fAt) return { ...p };
  if (fAt > 0 && fAt > pAt) return { ...f };
  const pKeys = Object.keys(p);
  const fKeys = Object.keys(f);
  if (pKeys.length === 0) return { ...f };
  if (fKeys.length === 0) return { ...p };
  return { ...f, ...p };
}

/** 직급은 멤버와 분리 저장: memberId/name -> 직급 */
export function normalizeMemberPositions(
  raw: unknown,
  members: Member[]
): Record<string, string> {
  const memberList = Array.isArray(members) ? members : [];
  const validIds = new Set(memberList.map((m) => m.id));
  const memberByName = new Map(memberList.map((m) => [m.name, m]));
  const memberById = new Map(memberList.map((m) => [m.id, m]));
  const out: Record<string, string> = {};

  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      const role = String(val ?? "").trim();
      if (!role) continue;
      if (validIds.has(key)) {
        out[key] = role;
        const m = memberById.get(key);
        if (m?.name) out[m.name] = role;
      } else if (memberByName.has(key)) {
        const m = memberByName.get(key)!;
        out[m.id] = role;
        out[key] = role;
      } else if (validIds.size === 0) {
        // members가 아직 로드되지 않았거나 부분 전달 시 직급 손실 방지
        out[key] = role;
      }
    }
  }
  // 하위호환: 기존 member.role 값이 있으면 초기 직급으로 채움
  for (const m of memberList) {
    if (out[m.id]) {
      if (m.name && !out[m.name]) out[m.name] = out[m.id];
      continue;
    }
    if (m.name && out[m.name]) {
      out[m.id] = out[m.name];
      continue;
    }
    const legacy = String((m as unknown as { role?: string }).role || "").trim();
    if (legacy) {
      out[m.id] = legacy;
      if (m.name) out[m.name] = legacy;
    }
  }
  return out;
}

export function normalizeFixedPositionMemberIds(
  raw: unknown,
  members: Member[]
): string[] {
  const memberList = Array.isArray(members) ? members : [];
  const validIds = new Set(memberList.map((m) => m.id));
  const memberByName = new Map(memberList.map((m) => [m.name, m]));
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const s = String(item || "").trim();
    if (!s) continue;
    if (validIds.has(s)) {
      out.add(s);
    } else if (memberByName.has(s)) {
      out.add(memberByName.get(s)!.id);
    } else if (validIds.size === 0) {
      out.add(s);
    }
  }
  return Array.from(out);
}

export function normalizeContributionExcludedMemberIds(
  raw: unknown,
  members: Member[]
): string[] {
  const memberList = Array.isArray(members) ? members : [];
  const validIds = new Set(memberList.map((m) => m.id));
  const memberByName = new Map(memberList.map((m) => [m.name, m]));
  const list: string[] = Array.isArray(raw)
    ? raw.map((x) => String(x || "").trim())
    : typeof raw === "string"
    ? raw.split(",").map((s) => s.trim())
    : [];
  const out = new Set<string>();
  for (const item of list) {
    const s = String(item || "").trim();
    if (!s) continue;
    if (validIds.has(s)) {
      out.add(s);
    } else if (memberByName.has(s)) {
      out.add(memberByName.get(s)!.id);
    } else if (validIds.size === 0) {
      out.add(s);
    }
  }
  return Array.from(out);
}

function normalizeMemberPositionMode(input: unknown): AppState["memberPositionMode"] {
  return input === "rankLinked" ? "rankLinked" : "fixed";
}

export function normalizeMemberRankingMetric(
  input: unknown
): NonNullable<AppState["memberRankingMetric"]> {
  if (input === "sessionContribution") return "sessionContribution";
  if (input === "donation") return "donation";
  if (input === "account") return "account";
  if (input === "toon") return "toon";
  return "contribution";
}

/** 순위 연동 직급 라벨 상한(멤버 수 연동, 비정상 배열 방지) */
export const MAX_RANK_POSITION_LABELS = 100;

/** 저장·로드용 — 길이 고정(12) 없이 입력 배열을 그대로 정규화 */
export function normalizeRankPositionLabels(input: unknown): string[] {
  if (!Array.isArray(input)) return ["대표"];
  const labels = input
    .map((x) => String(x ?? "").trim())
    .slice(0, MAX_RANK_POSITION_LABELS);
  return labels.length > 0 ? labels : ["대표"];
}

/** 멤버 수만큼 직급 라벨 슬롯을 맞춤(부족분은 빈 문자열, 초과분은 잘라냄) */
export function fitRankPositionLabelsToMemberCount(
  labels: string[] | null | undefined,
  memberCount: number
): string[] {
  const n = Math.max(
    1,
    Math.min(MAX_RANK_POSITION_LABELS, Math.floor(Number(memberCount) || 1))
  );
  const src = normalizeRankPositionLabels(labels);
  return Array.from({ length: n }, (_, i) => String(src[i] || "").trim());
}

function normalizeOverlayBodyImagePosition(input: unknown): OverlayConfig["bodyImagePosition"] {
  const raw = String(input || "").trim();
  if (raw === "abovePanel" || raw === "belowList") return raw;
  return "belowTitle";
}

export function normalizeDonationListsOverlayConfig(input: unknown): OverlayConfig {
  const v = input && typeof input === "object" ? (input as Partial<OverlayConfig>) : {};
  const urlRaw = typeof v.bgGifUrl === "string" ? v.bgGifUrl.trim() : "";
  let op = Number(v.bgOpacity);
  if (!Number.isFinite(op)) op = 40;
  op = Math.max(0, Math.min(100, Math.round(op)));
  const bgGifUrl = sanitizeOverlayEmbedMediaUrl(urlRaw);
  const bodyUrlRaw = typeof v.bodyImageUrl === "string" ? v.bodyImageUrl.trim() : "";
  const bodyImageUrl = sanitizeOverlayEmbedMediaUrl(bodyUrlRaw);
  let bodyOp = Number(v.bodyImageOpacity);
  if (!Number.isFinite(bodyOp)) bodyOp = 100;
  bodyOp = Math.max(0, Math.min(100, Math.round(bodyOp)));
  const frameUrlRaw = typeof v.frameUrl === "string" ? v.frameUrl.trim() : "";
  const frameUrl = sanitizeOverlayEmbedMediaUrl(frameUrlRaw);
  let frameOp = Number(v.frameOpacity);
  if (!Number.isFinite(frameOp)) frameOp = 100;
  frameOp = Math.max(0, Math.min(100, Math.round(frameOp)));
  let frameInset = Number(v.frameInset);
  if (!Number.isFinite(frameInset)) frameInset = 32;
  frameInset = Math.max(0, Math.min(120, Math.round(frameInset)));
  return {
    bgGifUrl,
    bgOpacity: op,
    isBgEnabled: bgGifUrl ? v.isBgEnabled !== false : false,
    bodyImageUrl,
    bodyImageOpacity: bodyOp,
    isBodyImageEnabled: Boolean(bodyImageUrl && v.isBodyImageEnabled),
    bodyImagePosition: normalizeOverlayBodyImagePosition(v.bodyImagePosition),
    frameUrl,
    frameOpacity: frameOp,
    frameInset,
    isFrameEnabled: Boolean(frameUrl && v.isFrameEnabled),
  };
}

export function normalizeDonorRankingsOverlayConfig(input: unknown): OverlayConfig {
  return normalizeDonationListsOverlayConfig(input);
}

/** 오버레이 프리셋에 남은 ImageKit 등 외부 GIF URL 제거(로드·저장 공통) */
function normalizeOverlayPresetsMedia(input: unknown): unknown[] {
  if (!Array.isArray(input)) return [];
  const withMedia = input.map((p) => {
    if (!p || typeof p !== "object") return p;
    const o = p as Record<string, unknown>;
    const next = { ...o };
    if (typeof o.tableBgGifUrl === "string") {
      next.tableBgGifUrl = sanitizeOverlayEmbedMediaUrl(o.tableBgGifUrl);
    }
    if (typeof o.tableFrameUrl === "string") {
      next.tableFrameUrl = sanitizeOverlayEmbedMediaUrl(o.tableFrameUrl);
    }
    if (typeof o.goalBarGifUrl === "string") {
      next.goalBarGifUrl = sanitizeOverlayEmbedMediaUrl(o.goalBarGifUrl);
    }
    return next;
  });
  return normalizeOverlayPresetDonationGoals(withMedia) as unknown[];
}

function normalizeSigSalesExcludedIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of input) {
    const id = String(x || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function defaultState(): AppState {
  const defaultTimer: TimerState = { remainingTime: 0, isActive: false, lastUpdated: 0 };
  const defaultMealBattle: MealBattleState = {
    participants: [],
    memberGaugeColors: {},
    overlayTitle: "식사 대전",
    currentMission: "",
    overlayRulesText: "",
    overlayRulesFontSize: 16,
    donationTableOptions: normalizeDonationTableColumnsOptions(null),
    totalGoal: 100,
    timerTheme: "default",
    timerSize: 36,
    missionBubbleBg: "#9333ea",
    missionBubbleTextColor: "#ffffff",
    gaugeTrackBg: "rgba(23,23,23,0.85)",
    gaugeTrackBorderColor: "rgba(255,255,255,0.2)",
    gaugeFillColor: "#22c55e",
    scoreTextColor: "#ffffff",
    nameTagBg: "#facc15",
    nameTagTextColor: "#000000",
    showPanelBorder: false,
    panelBorderColor: "rgba(255,255,255,0.25)",
    showGaugeTrackBorder: false,
    teamBattleEnabled: false,
    teamAName: "A팀",
    teamBName: "B팀",
    teamAGoal: 0,
    teamBGoal: 0,
    teamAMemberIds: [],
    teamBMemberIds: [],
    teamAColor: "#2563eb",
    teamBColor: "#dc2626",
    gaugeEffects: { ...DEFAULT_MEAL_GAUGE_EFFECTS },
  };
  const defaultMealSettings: MealMatchSettings = {
    isActive: false,
    title: "식사 대전",
    mode: "team",
    targetScore: 100,
    teamAName: "Team A",
    teamBName: "Team B",
    teamAMemberIds: ["m1"],
    teamBMemberIds: ["m2"],
  };
  return {
    members: defaultMembers(),
    memberPositions: {},
    memberPositionMode: "fixed",
    memberRankingMetric: "contribution",
    memberCustomCells: {},
    memberCustomHeaderLabel: "상벌금",
    rankCustomCells: [],
    rankPositionLabels: fitRankPositionLabelsToMemberCount(["대표"], defaultMembers().length),
    fixedPositionMemberIds: [],
    contributionExcludedMemberIds: [],
    donorRankingsTheme: { ...DEFAULT_DONOR_RANKINGS_THEME },
    donorRankingsFullTheme: { ...DEFAULT_DONOR_RANKINGS_FULL_THEME },
    donorRankingsPresets: mergeBuiltInDonorRankingsPresets([]),
    donorRankingsPresetId: "dr_builtin_web_gold",
    donors: [],
    donorsFormat: "full",
    contributionFormula: { ...DEFAULT_CONTRIBUTION_FORMULA },
    contributionLogs: [],
    restroomLogs: [],
    territoryLogs: [],
    forbiddenWords: ["금칙어", "욕설", "비속어"],
    sigInventory: DEFAULT_SIG_INVENTORY.map((x: any) => ({ ...x })),
    sigSoldOutStampUrl: "",
    sigSalesMemberPresets: {},
    sigSalesExcludedIds: [],
    rouletteState: normalizeRouletteState(null),
    overlayPresets: [],
    sigMatch: {},
    mealBattle: defaultMealBattle,
    mealMatch: {},
    sigMatchSettings: {
      isActive: false,
      targetCount: 100,
      title: "시그 대전",
      keyword: "시그",
      signatureAmounts: [77, 100, 333],
      scoringMode: "amount",
      countAllDonations: true,
      incentivePerPoint: 1000,
      manualAddStep: 10_000,
      manualDeductStep: 10_000,
      sigMatchPools: [],
      participantMemberIds: [],
      donationLinks: {},
      overlayTimerDurationSec: 180,
      overlayTimerEndAt: null,
      rulesText: "",
      rulesFontSize: 16,
      donationTableOptions: normalizeDonationTableColumnsOptions(null),
    },
    mealMatchSettings: defaultMealSettings,
    generalTimer: { ...defaultTimer },
    matchTimer: { ...defaultTimer },
    matchTimerEnabled: { general: true, match: true },
    timerDisplayStyles: {
      general: defaultTimerDisplayStyle(),
    },
    donorRankingsOverlayConfig: normalizeDonorRankingsOverlayConfig(null),
    donorRankingsFullOverlayConfig: normalizeDonorRankingsOverlayConfig(null),
    donationListsOverlayConfig: normalizeDonationListsOverlayConfig(null),
    donationSyncMode: "mealBattle",
    highSocietySettings: {
      enabled: false,
      seatMemberIds: [],
      defaultMiddlePush: "split",
      defaultBPush: "right",
      defaultCPush: "right",
      barStyle: "flat",
      round: 1,
      fieldCm: 1200,
      startCmPerMember: 300,
      fx: {
        frontier: false,
        growFlash: false,
        contestedEdge: false,
        arrowBlade: false,
        strongOutline: false,
      },
      matchMode: "individual",
      teams: [],
      memberTeamAssignments: {},
    },
    sigRolling: normalizeSigRolling(null),
    sigRollingMeta: {},
    updatedAt: Date.now(),
    donorRankingsUpdatedAt: Date.now(),
    rosterVersion: 0,
    donorListVersion: 0,
  };
}

function normalizeMealBattle(input: unknown): MealBattleState {
  const v = input && typeof input === "object" ? (input as Partial<MealBattleState>) : {};
  const rawGaugeColors = (v as Record<string, unknown>).memberGaugeColors;
  const memberGaugeColors =
    rawGaugeColors && typeof rawGaugeColors === "object" && !Array.isArray(rawGaugeColors)
      ? Object.fromEntries(
          Object.entries(rawGaugeColors as Record<string, unknown>)
            .filter(([key, val]) => typeof key === "string" && typeof val === "string" && String(val).trim())
            .map(([key, val]) => [key, String(val).trim()])
        )
      : {};
  const otRaw = typeof v.overlayTitle === "string" ? v.overlayTitle.trim() : "";
  const cmRaw = typeof v.currentMission === "string" ? v.currentMission.trim() : "";
  const orRaw =
    typeof (v as Record<string, unknown>).overlayRulesText === "string"
      ? String((v as Record<string, unknown>).overlayRulesText).trim()
      : "";
  const totalGoal = Number.isFinite(v.totalGoal) ? Math.max(1, Math.floor(v.totalGoal as number)) : 100;
  const participantsWithGoals = Array.isArray(v.participants)
    ? v.participants
        .filter((x) => Boolean(x && typeof x === "object"))
        .map((x) => {
          const goalRaw = (x as Record<string, unknown>).goal;
          const goalNum = Number(goalRaw);
          const goal =
            goalRaw !== undefined && goalRaw !== null && Number.isFinite(goalNum) ? Math.max(1, Math.floor(goalNum)) : totalGoal;
          return {
            memberId: String((x as Record<string, unknown>).memberId || ""),
            name: String((x as Record<string, unknown>).name || ""),
            score: Math.max(0, Math.floor(Number((x as Record<string, unknown>).score || 0) || 0)),
            goal,
            color: String((x as Record<string, unknown>).color || "#60a5fa"),
            donationLinkActive: Boolean((x as Record<string, unknown>).donationLinkActive),
            donationLinkStartedAt: Number.isFinite(Number((x as Record<string, unknown>).donationLinkStartedAt))
              ? Math.max(0, Math.floor(Number((x as Record<string, unknown>).donationLinkStartedAt)))
              : undefined,
          };
        })
        .filter((x) => Boolean(x.memberId))
    : [];
  return {
    participants: participantsWithGoals,
    memberGaugeColors,
    overlayTitle: otRaw || "식사 대전",
    currentMission: cmRaw,
    overlayRulesText: orRaw,
    overlayRulesFontSize: (() => {
      const n = Number((v as Record<string, unknown>).overlayRulesFontSize);
      if (!Number.isFinite(n)) return 16;
      return Math.max(10, Math.min(36, Math.round(n)));
    })(),
    totalGoal,
    timerTheme: v.timerTheme === "neon" || v.timerTheme === "minimal" || v.timerTheme === "danger" ? v.timerTheme : "default",
    timerSize: Number.isFinite(v.timerSize) ? Math.max(16, Math.min(120, Math.floor(v.timerSize as number))) : 36,
    missionBubbleBg: String((v as Record<string, unknown>).missionBubbleBg || "#9333ea"),
    missionBubbleTextColor: String((v as Record<string, unknown>).missionBubbleTextColor || "#ffffff"),
    gaugeTrackBg: String((v as Record<string, unknown>).gaugeTrackBg || "rgba(23,23,23,0.85)"),
    gaugeTrackBorderColor: String((v as Record<string, unknown>).gaugeTrackBorderColor || "rgba(255,255,255,0.2)"),
    gaugeFillColor: String((v as Record<string, unknown>).gaugeFillColor || "#22c55e"),
    scoreTextColor: String((v as Record<string, unknown>).scoreTextColor || "#ffffff"),
    nameTagBg: String((v as Record<string, unknown>).nameTagBg || "#facc15"),
    nameTagTextColor: String((v as Record<string, unknown>).nameTagTextColor || "#000000"),
    showPanelBorder: typeof (v as Record<string, unknown>).showPanelBorder === "boolean" ? Boolean((v as Record<string, unknown>).showPanelBorder) : false,
    panelBorderColor: String((v as Record<string, unknown>).panelBorderColor || "rgba(255,255,255,0.25)"),
    showGaugeTrackBorder: typeof (v as Record<string, unknown>).showGaugeTrackBorder === "boolean"
      ? Boolean((v as Record<string, unknown>).showGaugeTrackBorder)
      : false,
    teamBattleEnabled: Boolean((v as Record<string, unknown>).teamBattleEnabled),
    scoreUsesRawDonationAmount:
      typeof (v as Record<string, unknown>).scoreUsesRawDonationAmount === "boolean"
        ? Boolean((v as Record<string, unknown>).scoreUsesRawDonationAmount)
        : Boolean((v as Record<string, unknown>).teamBattleEnabled),
    scoreMetric:
      (v as Record<string, unknown>).scoreMetric === "contribution" ? "contribution" : "amount",
    includeZubzub: Boolean((v as Record<string, unknown>).includeZubzub),
    includeDay777: Boolean((v as Record<string, unknown>).includeDay777),
    teamAName: typeof (v as Record<string, unknown>).teamAName === "string" && String((v as Record<string, unknown>).teamAName).trim()
      ? String((v as Record<string, unknown>).teamAName).trim()
      : "A팀",
    teamBName: typeof (v as Record<string, unknown>).teamBName === "string" && String((v as Record<string, unknown>).teamBName).trim()
      ? String((v as Record<string, unknown>).teamBName).trim()
      : "B팀",
    teamAGoal: Number.isFinite(Number((v as Record<string, unknown>).teamAGoal))
      ? Math.max(0, Math.floor(Number((v as Record<string, unknown>).teamAGoal)))
      : 0,
    teamBGoal: Number.isFinite(Number((v as Record<string, unknown>).teamBGoal))
      ? Math.max(0, Math.floor(Number((v as Record<string, unknown>).teamBGoal)))
      : 0,
    teamAMemberIds: Array.isArray((v as Record<string, unknown>).teamAMemberIds)
      ? ((v as Record<string, unknown>).teamAMemberIds as unknown[]).map((x) => String(x)).filter(Boolean)
      : [],
    teamBMemberIds: Array.isArray((v as Record<string, unknown>).teamBMemberIds)
      ? ((v as Record<string, unknown>).teamBMemberIds as unknown[]).map((x) => String(x)).filter(Boolean)
      : [],
    teamAColor: String((v as Record<string, unknown>).teamAColor || "#2563eb"),
    teamBColor: String((v as Record<string, unknown>).teamBColor || "#dc2626"),
    gaugeEffects: normalizeMealGaugeEffects((v as Record<string, unknown>).gaugeEffects),
    donationTableOptions: normalizeDonationTableColumnsOptions(
      (v as Record<string, unknown>).donationTableOptions as Parameters<
        typeof normalizeDonationTableColumnsOptions
      >[0]
    ),
  };
}

function normalizeMealMatchSettings(input: unknown): MealMatchSettings {
  const s = input && typeof input === "object" ? (input as Partial<MealMatchSettings>) : {};
  return {
    isActive: Boolean(s.isActive),
    title: typeof s.title === "string" && s.title.trim() ? s.title : "식사 대전",
    mode: s.mode === "individual" ? "individual" : "team",
    targetScore: Number.isFinite(s.targetScore) ? Math.max(1, Math.floor(s.targetScore as number)) : 100,
    teamAName: typeof s.teamAName === "string" && s.teamAName.trim() ? s.teamAName : "Team A",
    teamBName: typeof s.teamBName === "string" && s.teamBName.trim() ? s.teamBName : "Team B",
    teamAMemberIds: Array.isArray(s.teamAMemberIds) ? s.teamAMemberIds.map((x) => String(x)).filter(Boolean) : [],
    teamBMemberIds: Array.isArray(s.teamBMemberIds) ? s.teamBMemberIds.map((x) => String(x)).filter(Boolean) : [],
  };
}

function syncBattleStateWithMembers(data: AppState): AppState {
  const validMemberIds = new Set((data.members || []).map((m) => m.id));
  const memberById = new Map((data.members || []).map((m) => [m.id, m]));
  const positions = data.memberPositions || {};
  const isBattlePlayableId = (memberId: string) => {
    if (!validMemberIds.has(memberId)) return false;
    const m = memberById.get(memberId);
    if (!m) return false;
    return !isOperatingSettlementMember(m, positions);
  };

  const syncedMealBattle: MealBattleState = {
    ...data.mealBattle,
    participants: (data.mealBattle?.participants || []).filter((p) => isBattlePlayableId(p.memberId)),
    memberGaugeColors: Object.fromEntries(
      Object.entries(data.mealBattle?.memberGaugeColors || {}).filter(([memberId]) =>
        isBattlePlayableId(memberId)
      )
    ),
    teamAMemberIds: (data.mealBattle?.teamAMemberIds || []).filter((memberId) =>
      isBattlePlayableId(memberId)
    ),
    teamBMemberIds: (data.mealBattle?.teamBMemberIds || []).filter((memberId) =>
      isBattlePlayableId(memberId)
    ),
  };

  const syncedMealMatch = Object.fromEntries(
    Object.entries(data.mealMatch || {}).filter(([memberId]) => isBattlePlayableId(memberId))
  ) as AppState["mealMatch"];

  const syncedSigMatch = Object.fromEntries(
    Object.entries(data.sigMatch || {}).filter(([memberId]) => isBattlePlayableId(memberId))
  ) as AppState["sigMatch"];

  const syncedMealMatchSettings: MealMatchSettings = {
    ...data.mealMatchSettings,
    teamAMemberIds: (data.mealMatchSettings?.teamAMemberIds || []).filter((memberId) =>
      isBattlePlayableId(memberId)
    ),
    teamBMemberIds: (data.mealMatchSettings?.teamBMemberIds || []).filter((memberId) =>
      isBattlePlayableId(memberId)
    ),
  };

  const isPlaceholderRoster = isDefaultPlaceholderMemberList(data.members);
  const syncedSigMatchSettings: SigMatchSettings = {
    ...data.sigMatchSettings,
    participantMemberIds: isPlaceholderRoster
      ? data.sigMatchSettings?.participantMemberIds || []
      : (data.sigMatchSettings?.participantMemberIds || []).filter((memberId) =>
          isBattlePlayableId(memberId)
        ),
    sigMatchPools: isPlaceholderRoster
      ? data.sigMatchSettings?.sigMatchPools || []
      : (data.sigMatchSettings?.sigMatchPools || []).map((pool) => ({
          ...pool,
          memberIds: (pool.memberIds || []).filter((memberId) => isBattlePlayableId(memberId)),
        })),
  };

  return {
    ...data,
    mealBattle: syncedMealBattle,
    mealMatch: syncedMealMatch,
    sigMatch: syncedSigMatch,
    mealMatchSettings: syncedMealMatchSettings,
    sigMatchSettings: syncedSigMatchSettings,
  };
}

function normalizeTimerState(input: unknown): TimerState {
  const t = input && typeof input === "object" ? (input as Partial<TimerState>) : {};
  return {
    remainingTime: Number.isFinite(t.remainingTime) ? Math.max(0, Math.floor(t.remainingTime as number)) : 0,
    isActive: Boolean(t.isActive),
    /** missing → 0 (Date.now()면 stale {0,false}가 '최신 정지'로 오인되어 진행 타이머를 덮음) */
    lastUpdated: Number.isFinite(t.lastUpdated) ? Math.max(0, Math.floor(t.lastUpdated as number)) : 0,
  };
}

function normalizeMatchTimerEnabled(input: unknown): MatchTimerEnabled {
  const v = input && typeof input === "object" ? (input as Partial<MatchTimerEnabled>) : {};
  const general = typeof v.general === "boolean" ? v.general : true;
  return {
    general,
    match: typeof v.match === "boolean" ? v.match : general,
  };
}

function defaultTimerDisplayStyle(): TimerDisplayStyle {
  return {
    showHours: false,
    design: "pill",
    fontFamily: "mono",
    fontColor: "",
    bgColor: "",
    borderColor: "",
    outlineColor: "",
    outlineWidth: 0.8,
    bgOpacity: 40,
    scalePercent: 100,
  };
}

/** 타이머 표시 색·글꼴·외곽선이 전부 비어 기본값인지 */
export function isDefaultLikeTimerDisplayStyle(
  style: TimerDisplayStyle | null | undefined
): boolean {
  if (!style) return true;
  if (isHiddenTimerDisplayStyle(style)) return false;
  const font = String(style.fontFamily || "")
    .trim()
    .toLowerCase();
  const fontIsDefault = !font || font === "mono" || font === "default" || font === "auto";
  const bgOpacity = Number(style.bgOpacity);
  const scalePercent = Number(style.scalePercent);
  const outlineWidth = Number(style.outlineWidth);
  const outlineWidthIsDefault =
    !Number.isFinite(outlineWidth) || Math.abs(outlineWidth - 0.8) < 0.05;
  return (
    fontIsDefault &&
    isDefaultTimerDesign(style.design) &&
    !String(style.fontColor || "").trim() &&
    !String(style.bgColor || "").trim() &&
    !String(style.borderColor || "").trim() &&
    !String(style.outlineColor || "").trim() &&
    outlineWidthIsDefault &&
    (!Number.isFinite(bgOpacity) || bgOpacity === 40) &&
    (!Number.isFinite(scalePercent) || scalePercent === 100)
  );
}

export function hasCustomTimerDisplayStyles(
  styles: AppState["timerDisplayStyles"] | null | undefined
): boolean {
  return !isDefaultLikeTimerDisplayStyle(styles?.general);
}

/**
 * 오버레이 last-good 과 서버 스냅샷 병합.
 * 색이 기본값으로 비어도 last-good 커스텀 색은 지키되, **디자인(led-matrix 등)은 서버를 따른다.**
 */
export function mergeRemoteTimerDisplayStyles(opts: {
  last?: AppState["timerDisplayStyles"] | null;
  incoming?: AppState["timerDisplayStyles"] | null;
  hasIncomingKey: boolean;
}): AppState["timerDisplayStyles"] | undefined {
  const last = opts.last ?? undefined;
  const incoming = opts.incoming ?? undefined;
  const incomingHidden = isHiddenTimerDisplayStyle(incoming?.general);
  if (incomingHidden && incoming) return incoming;
  const preferLastColors =
    hasCustomTimerDisplayStyles(last) &&
    !incomingHidden &&
    (!opts.hasIncomingKey || isDefaultLikeTimerDisplayStyle(incoming?.general));
  const withIncomingDesign = (
    base: NonNullable<AppState["timerDisplayStyles"]>
  ): AppState["timerDisplayStyles"] => {
    const incomingDesign = incoming?.general?.design;
    if (!incomingDesign) return base;
    const normIncoming = normalizeTimerDesign(incomingDesign);
    const isIncomingLed = normIncoming === "led-matrix";
    return {
      general: {
        ...base.general,
        design: normIncoming,
        fontFamily: incoming?.general?.fontFamily || base.general.fontFamily,
        showHours: incoming?.general?.showHours ?? base.general.showHours,
        scalePercent: incoming?.general?.scalePercent ?? base.general.scalePercent,
        bgOpacity:
          isIncomingLed && (base.general.bgOpacity === undefined || base.general.bgOpacity < 100)
            ? (incoming?.general?.bgOpacity ?? 100)
            : (base.general.bgOpacity ?? incoming?.general?.bgOpacity ?? 40),
        borderColor:
          isIncomingLed && (base.general.borderColor === "#ffffff" || base.general.borderColor === "#fff")
            ? (incoming?.general?.borderColor || "")
            : (base.general.borderColor || incoming?.general?.borderColor || ""),
      },
    };
  };
  if (preferLastColors && last) {
    return last;
  }
  if (!opts.hasIncomingKey && last && !isHiddenTimerDisplayStyle(last.general)) return last;
  if (incoming && last && hasCustomTimerDisplayStyles(last)) {
    const isIncomingLed = normalizeTimerDesign(incoming.general.design) === "led-matrix";
    const sanitizedBorder =
      isIncomingLed && (last.general.borderColor === "#ffffff" || last.general.borderColor === "#fff")
        ? incoming.general.borderColor
        : incoming.general.borderColor || last.general.borderColor;
    const sanitizedBgOpacity =
      isIncomingLed && (incoming.general.bgOpacity !== undefined || (last.general.bgOpacity ?? 0) < 100)
        ? (incoming.general.bgOpacity ?? 100)
        : incoming.general.bgOpacity ?? last.general.bgOpacity;

    return withIncomingDesign({
      general: {
        ...last.general,
        ...incoming.general,
        fontColor: incoming.general.fontColor || last.general.fontColor,
        bgColor: incoming.general.bgColor || last.general.bgColor,
        borderColor: sanitizedBorder,
        bgOpacity: sanitizedBgOpacity,
        outlineColor: incoming.general.outlineColor || last.general.outlineColor,
      },
    });
  }
  return incoming ?? last;
}

/** 테마·타이머 PATCH — foundation(방금 UI 반영) vs LS 중 최신 timerDisplayStyles 선택 */
export function resolveTimerDisplayStylesForVisualSave(
  foundation: AppState | null | undefined,
  local: AppState | null | undefined,
  base: AppState | null | undefined
): AppState["timerDisplayStyles"] {
  const foundationStyles = foundation?.timerDisplayStyles;
  const localStyles = local?.timerDisplayStyles;
  const baseStyles = base?.timerDisplayStyles ?? normalizeTimerDisplayStyles(undefined);
  const foundationAt = Number(foundation?.updatedAt || 0);
  const localAt = Number(local?.updatedAt || 0);
  const localCustom = hasCustomTimerDisplayStyles(localStyles);
  const foundationCustom = hasCustomTimerDisplayStyles(foundationStyles);

  if (foundationStyles && foundationAt >= localAt && foundationCustom) {
    return foundationStyles;
  }
  if (localCustom && localStyles) {
    return localStyles;
  }
  if (foundationCustom && foundationStyles) {
    return foundationStyles;
  }
  return baseStyles;
}

function normalizeTimerDisplayStyle(input: unknown): TimerDisplayStyle {
  const v = input && typeof input === "object" ? (input as Partial<TimerDisplayStyle>) : {};
  const op = Number(v.bgOpacity);
  const scale = Number(v.scalePercent);
  const outlineWidth = Number(v.outlineWidth);
  const fontFamilyRaw = typeof v.fontFamily === "string" ? v.fontFamily.trim() : "";
  return {
    showHours: typeof v.showHours === "boolean" ? v.showHours : false,
    design: normalizeTimerDesign(v.design),
    fontFamily: normalizeTimerFontFamily(fontFamilyRaw || "mono"),
    fontColor: typeof v.fontColor === "string" ? v.fontColor : "",
    bgColor: typeof v.bgColor === "string" ? v.bgColor : "",
    borderColor: typeof v.borderColor === "string" ? v.borderColor : "",
    outlineColor: typeof v.outlineColor === "string" ? v.outlineColor : "",
    outlineWidth: Number.isFinite(outlineWidth) ? Math.max(0, Math.min(3, Number(outlineWidth.toFixed(1)))) : 0.8,
    bgOpacity: Number.isFinite(op) ? Math.max(0, Math.min(100, Math.round(op))) : 40,
    scalePercent: Number.isFinite(scale) ? Math.max(50, Math.min(250, Math.round(scale))) : 100,
  };
}

function normalizeTimerDisplayStyles(input: unknown): AppState["timerDisplayStyles"] {
  const v = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return {
    general: normalizeTimerDisplayStyle(v.general),
  };
}

export function parseAmount(input: string | number): number {
  if (typeof input === "number") return Math.max(0, Math.floor(input));
  const extracted = (input || "")
    .replace(/[^\d]/g, "");
  const n = parseInt(extracted || "0", 10);
  return isNaN(n) ? 0 : n;
}

/** donor.id 접두사 (toonation:/bank:) 또는 target 필드 기반으로 최종 target 추론 — target 누락 시 투네가 계좌로 둔갑하는 버그 방지 */
export function resolveEffectiveDonorTarget(donor: Donor | Record<string, unknown> | null | undefined): "toon" | "account" {
  if (!donor) return "toon";
  const d = donor as Record<string, unknown>;
  const tRaw = String(d.target ?? "").trim().toLowerCase();
  /** 1순위: 명시적 raw target (유저가 직접 설정한 값 최우선) */
  if (["toon", "toonation", "tunat", "tuna", "투네", "튜나"].includes(tRaw)) return "toon";
  if (["account", "bank", "계좌", "은행"].includes(tRaw)) return "account";
  /** 2순위: 근본 뿌리 donorInferSourceKind 에게 전체 위임. provider=toonation / UUID externalId / bank:din: id 가리지 않고 정확히 판단 */
  const kind = donorInferSourceKindWrapper(d);
  if (kind === "toonation") return "toon";
  if (kind === "bank") return "account";
  /**
   * ✅ 2026-09-09 계좌 뻥튀기 Bug Fix: 그 외 모르는 값일때 fallback 을 'account' → 'toon' 으로 교체
   *  - 현 세대 후원은 99.9% 가 투네 후원이고, 계좌 수기 후원은 관리자가 명시 target=account를 넣거나
   *    id 에 bank:-prefix 를 명시하기 때문에 이 fallback 이 계좌 후원을 투네로 오판할 케이스는 없음
   *  - 반대로 기존 'account' fallback 은 모든 weak ID 후원이 계좌로 둔갑해 2배 폭발시키는 Bug 를 유발
   */
  return "toon";
}
/** state.ts 에서 import 없이 쓰기 위해 동일 함수 래핑 — donorInferSourceKind 선언과 같은 인수 구조 보장 */
function donorInferSourceKindWrapper(
  d: Record<string, unknown> | null | undefined
): "bank" | "toonation" | "other" {
  if (!d) return "other";
  const id = String(d.id ?? "").trim().toLowerCase();
  const target = String(d.target ?? "").trim().toLowerCase();
  const provider = String(d.provider ?? "").trim().toLowerCase();
  const ext = String(d.externalId ?? d.rawHash ?? "").trim();
  if (["toon", "toonation", "tunat", "tuna", "투네", "튜나"].includes(target)) return "toonation";
  if (["account", "bank", "계좌", "은행"].includes(target)) return "bank";
  if (["toonation", "toona", "tuna", "tunat"].includes(provider)) return "toonation";
  if (["account", "bank", "gyejwa", "계좌"].includes(provider)) return "bank";
  if (ext && /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(ext)) return "toonation";
  /**
   * ✅ 2026-09-09 계좌 뻥튀기 Bug Fix: 서버 WS ingest weak ID (toon-{13ms}-{seed}[...]) 와
   *  투네 계좌 prefix (toonation: / toona: / tuna: / bank: / account:) 전부를 정규식으로 100% 인식
   */
  if (/^(toonation|toona|tuna|tunat|toon)[-:]/.test(id)) return "toonation";
  if (/^(bank|account|gyejwa)[-:]/.test(id)) return "bank";
  return "other";
}

/** 서버/로컬 JSON 손상 시 `donors`가 객체·숫자 등으로 오면 관리자 표 렌더가 전부 중단됨 → 항상 배열로 복구 */
export function normalizeDonorsArray(input: unknown): Donor[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
    .map((x) => {
      const idRaw = String(x.id ?? "").trim();
      const targetRaw = String(x.target ?? "").trim().toLowerCase();
      let target: DonorTarget | undefined =
        targetRaw === "toon" ? "toon" : targetRaw === "account" ? "account" : undefined;
      if (!target) {
        /** 근본 뿌리 donorInferSourceKind 판단 결과에 target 위임: provider=toonation / UUID externalId 면 bank:din: id 라도 toon 반환 */
        const kind = donorInferSourceKindWrapper(x);
        if (kind === "toonation") target = "toon";
        else if (kind === "bank") target = "account";
      }
      const donorNameRaw =
        typeof x.donorName === "string" ? x.donorName.trim() :
        typeof x.name === "string" ? x.name.trim() :
        "";
      const displayNameRaw = typeof x.displayName === "string" ? x.displayName.trim() : "";
      const nameInputForNormalize = displayNameRaw || x.name || x.donorName || "";
      const atRaw = x.at;
      /** ✅ 2026-09-13 A-2 Fix: "settlement rebump offset 미상승 Bug"
       *  기존: `donorAtEpochMs(x) || Date.now()`
       *  Problem: donorAtEpochMs는 유효성 최소 threshold 1_000_000_000_000 (2001-09-09) 아래로 내려가면
       *           0을 반환 → TC·test용 작은 at 숫자 (1000 / 5000 / 12000 등) 은 전부 Date.now() 로 대체 →
       *           rebump 값도 Date.now() 기반으로 계산 → TC의 "at = 12000 유지" assert FAIL
       *  Fix: ① donorAtEpochMs 통과 시 그대로 반영
       *       ② 0일때 원본 at이 명시적으로 숫자/숫자문자열이고 Number.isFinite + 양수면
       *          그 at을 그대로 유지 (TC 단위테스트 · 엑셀 복구시 레거시 데이터 보존)
       *       ③ 그 외 비어있거나 invalid 할때만 Date.now() fallback
       */
      let atNormalized = donorAtEpochMs(x as Donor);
      if (!atNormalized) {
        const numericAt =
          typeof atRaw === "number" ? atRaw :
          (typeof atRaw === "string" && atRaw.trim()) ? Number(atRaw.trim()) : NaN;
        if (Number.isFinite(numericAt) && numericAt > 0) {
          atNormalized = Math.floor(numericAt);
        } else {
          atNormalized = Date.now();
        }
      }
      const row: Donor = {
        id: idRaw || `d_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: normalizeAnonymousDonorDisplayName(
          typeof nameInputForNormalize === "string" ? nameInputForNormalize : String(nameInputForNormalize ?? "")
        ),
        amount: Math.max(0, Math.floor(Number(x.amount) || 0)),
        memberId: String(x.memberId ?? ""),
        at: atNormalized,
      };
      /**
       * ✅ 2026-09-11 Hotfix P0: 계좌 다건이체 10건 90% 누락 Bug #3 봉쇄
       *  donorKey / externalId / provider / primaryKey / donorName / displayName / rawId / rawHash
       *  이 8가지 Strong 식별자 및 메타 필드를 normalize 과정에서 절대 DROP 하지 않고 원본 그대로 복사.
       *  이전엔 이 필드들이 전부 누락되어 hasTwinInMerged shrink guard 가 이름+금액+1시간 으로만 오판하는 원인이었음.
       */
      if (donorNameRaw) row.donorName = donorNameRaw;
      if (displayNameRaw) row.displayName = displayNameRaw;
      if (typeof x.externalId === "string" && x.externalId.trim()) {
        row.externalId = x.externalId.trim();
      }
      const dkRaw = x.donorKey;
      if (dkRaw !== undefined && dkRaw !== null && String(dkRaw).trim() !== "") {
        row.donorKey = typeof dkRaw === "number" ? dkRaw : String(dkRaw);
      }
      const pkRaw = x.primaryKey;
      if (pkRaw !== undefined && pkRaw !== null && String(pkRaw).trim() !== "") {
        row.primaryKey = typeof pkRaw === "number" ? pkRaw : String(pkRaw);
      }
      if (typeof x.provider === "string" && x.provider.trim()) {
        row.provider = x.provider.trim();
      }
      if (typeof x.rawId === "string" && x.rawId.trim()) {
        row.rawId = x.rawId.trim();
      }
      if (typeof x.rawHash === "string" && x.rawHash.trim()) {
        row.rawHash = x.rawHash.trim();
      }
      /**
       * ✅ 2026-09-09 Hotfix ㉑-2 계좌 뻥튀기: normalize 단계에서 target을 1번만 최종 확정.
       *  - 기존 3단 OR (targetRaw→infer→resolve) 중간에 weak id 'other' 오판이 account fallback 으로 새어나가던 허점 제거
       *  - resolveEffectiveDonorTarget 는 Hotfix ㉑로 fallback=toon 이 보장됨 → 무조건 toon|account 2가지중 하나 반환
       */
      const effectiveTarget = resolveEffectiveDonorTarget({
        ...x,
        ...row,
        target,
        id: row.id,
      } as Record<string, unknown>);
      const finalTarget: DonorTarget =
        (effectiveTarget === "account" || effectiveTarget === "toon") ? effectiveTarget : "toon";
      row.target = finalTarget;
      const message = typeof x.message === "string" ? x.message.trim() : "";
      if (message) row.message = message;
      if (x.memberAutoAssigned === true) row.memberAutoAssigned = true;
      if (x.groupSplit === true) row.groupSplit = true;
      if (x.groupSplitSource === true) row.groupSplitSource = true;
      if (x.donationExcluded === true) row.donationExcluded = true;
      if (
        x.hsTerritoryExcluded === true ||
        !isDonationAmountEligibleForHighSocietyTerritory(row.amount)
      ) {
        row.hsTerritoryExcluded = true;
      } else if (x.hsTerritoryExcluded === false) {
        row.hsTerritoryExcluded = false;
      }
      const hsPush =
        x.hsPushDir === "left" || x.hsPushDir === "right" || x.hsPushDir === "split"
          ? x.hsPushDir
          : null;
      if (hsPush) row.hsPushDir = hsPush;
      const contributionPoints = Math.round(Number(x.contributionPoints));
      if (Number.isFinite(contributionPoints) && contributionPoints >= 0) {
        row.contributionPoints = contributionPoints;
      }
      const donorNameEditAtRaw = Number(x.donorNameEditAt);
      if (Number.isFinite(donorNameEditAtRaw) && donorNameEditAtRaw > 0) {
        row.donorNameEditAt = donorNameEditAtRaw;
      }
      if (typeof x.sigPrice === "number" && Number.isFinite(x.sigPrice)) row.sigPrice = x.sigPrice;
      if (x.isSigCredit === true) row.isSigCredit = true;
      if (typeof x.matchedSigName === "string" && x.matchedSigName.trim()) {
        row.matchedSigName = x.matchedSigName.trim();
      }
      if (x.isRandomSig === true) row.isRandomSig = true;
      if (typeof x.actualSigName === "string" && x.actualSigName.trim()) {
        row.actualSigName = x.actualSigName.trim();
      }
      if (x.pongdangMinus === true) row.pongdangMinus = true;
      else if (x.pongdangMinus === false) row.pongdangMinus = false;
      if (x.isZubzubBonus === true) row.isZubzubBonus = true;
      if (typeof x.zubzubQueueId === "string" && x.zubzubQueueId.trim()) {
        row.zubzubQueueId = x.zubzubQueueId.trim();
      }
      if (typeof x.claimedZubzubQueueId === "string" && x.claimedZubzubQueueId.trim()) {
        row.claimedZubzubQueueId = x.claimedZubzubQueueId.trim();
      }
      if (typeof x.claimedDonationId === "string" && x.claimedDonationId.trim()) {
        row.claimedDonationId = x.claimedDonationId.trim();
      }
      if (typeof x.zubzubMultiplier === "number" && Number.isFinite(x.zubzubMultiplier)) {
        row.zubzubMultiplier = x.zubzubMultiplier;
      }
      if (x.donorNameLastEditedBy === "user") row.donorNameLastEditedBy = "user";
      return row;
    });
}

/** Normalize contribution logs while preserving Zubzub and Pongdang metadata fields. */
export function normalizeContributionLogsArray(raw: unknown): ContributionLog[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is ContributionLog => Boolean(x && typeof x === "object"))
    .map((x) => {
      const anyLog = x as ContributionLog & {
        isPongdang?: boolean;
        pongdangBatchId?: string;
        sigName?: string;
        reason?: string;
        doubleContribution?: boolean;
      };
      const out: ContributionLog & Record<string, unknown> = {
        id: String(anyLog.id || `cl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
        memberId: String(anyLog.memberId || ""),
        amount: Math.max(0, Math.floor(Number(anyLog.amount || 0))),
        delta: anyLog.delta === -1 ? -1 : 1,
        note: typeof anyLog.note === "string" ? anyLog.note : "",
        donorName: typeof anyLog.donorName === "string" ? anyLog.donorName.trim() : undefined,
        at: Number.isFinite(Number(anyLog.at)) ? Math.floor(Number(anyLog.at)) : Date.now(),
      };
      if (anyLog.isZubzubBonus === true) out.isZubzubBonus = true;
      if (typeof anyLog.zubzubQueueId === "string" && anyLog.zubzubQueueId.trim()) {
        out.zubzubQueueId = anyLog.zubzubQueueId.trim();
      }
      if (typeof anyLog.claimedDonationId === "string" && anyLog.claimedDonationId.trim()) {
        out.claimedDonationId = anyLog.claimedDonationId.trim();
      }
      if (anyLog.pongdangMinus === true) out.pongdangMinus = true;
      else if (anyLog.pongdangMinus === false) out.pongdangMinus = false;
      if (typeof anyLog.baseSigPrice === "number" && Number.isFinite(anyLog.baseSigPrice)) {
        out.baseSigPrice = Math.max(0, Math.round(anyLog.baseSigPrice));
      }
      if (typeof anyLog.multiplier === "number" && Number.isFinite(anyLog.multiplier)) {
        out.multiplier = anyLog.multiplier;
      }
      if (anyLog.isManualClaim === true) out.isManualClaim = true;
      if (anyLog.isPongdang === true) out.isPongdang = true;
      if (typeof anyLog.pongdangBatchId === "string" && anyLog.pongdangBatchId.trim()) {
        out.pongdangBatchId = anyLog.pongdangBatchId.trim();
      }
      if (typeof anyLog.sigName === "string" && anyLog.sigName.trim()) {
        out.sigName = anyLog.sigName.trim();
      }
      if (typeof anyLog.reason === "string" && anyLog.reason.trim()) {
        out.reason = anyLog.reason.trim();
      }
      if (typeof anyLog.doubleContribution === "boolean") {
        out.doubleContribution = anyLog.doubleContribution;
      }
      return out;
    });
}

// ex) "3.5" => 35,000 (3만5천원), "2" => 20,000, "2.0" => 20,000
// Only first decimal digit is used as thousands; other characters are ignored.
export function parseTenThousandThousand(input: string | number): number {
  if (typeof input === "number") {
    const intPart = Math.trunc(input);
    const frac = Math.abs(input - intPart);
    const thousandDigit = Math.trunc(frac * 10);
    const value = intPart * 10000 + thousandDigit * 1000;
    return Math.max(0, value);
  }
  const s = (input || "").toString().trim();
  const match = s.replace(/,/g, "").match(/(-?\d+)(?:[.,](\d))?/);
  if (!match) return 0;
  const intPart = parseInt(match[1] || "0", 10);
  const thousandDigit = parseInt(match[2] || "0", 10);
  if (isNaN(intPart) || intPart < 0) return 0;
  const td = isNaN(thousandDigit) || thousandDigit < 0 ? 0 : thousandDigit;
  return intPart * 10000 + td * 1000;
}

export function maskTenThousandThousandInput(input: string): string {
  const s = (input || "").toString().replace(/,/g, "").replace(/[^\d.,]/g, "");
  const m = s.match(/^(\d*)([.,]?)(\d?)/);
  if (!m) return "";
  const i = m[1] || "";
  const sep = m[2] ? "." : "";
  const d = m[3] || "";
  return i + sep + d;
}

export function roundToThousand(n: number): number {
  return Math.round((n || 0) / 1000) * 1000;
}

export function loadState(userId?: string | null): AppState {
  if (typeof window === "undefined") return defaultState();
  try {
    const raw = isServerAuthoritativeBroadcastState()
      ? (() => {
          const cached = readSessionBroadcastState(userId);
          return cached ? JSON.stringify(cached) : null;
        })()
      : window.localStorage.getItem(storageKey(userId));
    if (!raw) return defaultState();
    const data = JSON.parse(raw) as AppState;
    data.members = (() => { const v = ensureMembers(data.members); return v.length > 0 ? v : defaultMembers().map(normalizeMember); })();
    data.memberPositions = normalizeMemberPositions((data as AppState).memberPositions, data.members);
    data.memberPositionMode = normalizeMemberPositionMode((data as AppState).memberPositionMode);
    data.memberRankingMetric = normalizeMemberRankingMetric((data as AppState).memberRankingMetric);
    data.memberCustomCells = normalizeMemberCustomCells((data as AppState).memberCustomCells);
    data.memberCustomHeaderLabel = normalizeMemberCustomHeaderLabel(
      (data as AppState).memberCustomHeaderLabel
    );
    const rawRankCustomCells = (data as AppState).rankCustomCells;
    data.rankCustomCells = Array.isArray(rawRankCustomCells)
      ? rawRankCustomCells.map((v) => String(v ?? ""))
      : [];
    data.customCellMode = (data as AppState).customCellMode === "member" ? "member" : (data as AppState).customCellMode === "rank" ? "rank" : undefined;
    data.rankPositionLabels = fitRankPositionLabelsToMemberCount(
      (data as AppState).rankPositionLabels,
      data.members.length
    );
    data.fixedPositionMemberIds = normalizeFixedPositionMemberIds(
      (data as AppState).fixedPositionMemberIds,
      data.members
    );
    data.contributionExcludedMemberIds = normalizeContributionExcludedMemberIds(
      (data as AppState).contributionExcludedMemberIds,
      data.members
    );
    data.donorRankingsTheme = normalizeDonorRankingsTheme((data as AppState).donorRankingsTheme);
    data.donorRankingsFullTheme = normalizeDonorRankingsFullTheme((data as AppState).donorRankingsFullTheme);
    data.donorRankingsPresets = normalizeDonorRankingsPresets((data as AppState).donorRankingsPresets);
    data.donorRankingsPresetId = typeof (data as AppState).donorRankingsPresetId === "string" && (data as AppState).donorRankingsPresetId
      ? (data as AppState).donorRankingsPresetId
      : undefined;
    data.donors = normalizeDonorsArray(data.donors);
    data.donorsFormat = normalizeDonorsFormat((data as AppState).donorsFormat);
    data.contributionFormula = normalizeContributionFormula((data as AppState).contributionFormula);
    data.contributionLogs = normalizeContributionLogsArray((data as AppState).contributionLogs);
    data.restroomLogs = Array.isArray((data as AppState).restroomLogs)
      ? ((data as AppState).restroomLogs as RestroomLog[])
          .filter((x) => x && typeof x === "object")
          .map((x) => ({
            id: String((x as RestroomLog).id || `rl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
            memberId: String((x as RestroomLog).memberId || ""),
            amount: Math.max(0, Math.floor(Number((x as RestroomLog).amount || 0))),
            delta: (x as RestroomLog).delta === -1 ? -1 : 1,
            note: typeof (x as RestroomLog).note === "string" ? (x as RestroomLog).note : "",
            at: Number.isFinite(Number((x as RestroomLog).at)) ? Math.floor(Number((x as RestroomLog).at)) : Date.now(),
          }))
      : [];
    data.territoryLogs = normalizeTerritoryLogs((data as AppState).territoryLogs);
    data.deletedTerritoryLogIds = mergeDeletedTerritoryLogIds(
      (data as AppState).deletedTerritoryLogIds,
      []
    );
    data.forbiddenWords = data.forbiddenWords || [];
    data.missions = ensureMissionItems(data.missions);
    data.sigInventory = normalizeSigInventory((data as AppState).sigInventory);
    data.sigSoldOutStampUrl = normalizeSigImageUrlStored((data as AppState).sigSoldOutStampUrl);
    data.sigSalesMemberPresets =
      (data as AppState).sigSalesMemberPresets && typeof (data as AppState).sigSalesMemberPresets === "object"
        ? Object.fromEntries(
            Object.entries((data as AppState).sigSalesMemberPresets as Record<string, unknown>)
              .map(([memberId, ids]) => [
                memberId,
                Array.isArray(ids) ? ids.map((x) => String(x)).filter(Boolean) : [],
              ])
          )
        : {};
    data.sigSalesExcludedIds = normalizeSigSalesExcludedIds((data as AppState).sigSalesExcludedIds);
    data.donationSyncMode =
      (data as AppState).donationSyncMode === "highSociety"
        ? "none"
        : (data as AppState).donationSyncMode === "none" ||
            (data as AppState).donationSyncMode === "mealBattle" ||
            (data as AppState).donationSyncMode === "sigMatch" ||
            (data as AppState).donationSyncMode === "sigSales"
          ? (data as AppState).donationSyncMode
          : "mealBattle";
    data.sigMatch = data.sigMatch && typeof data.sigMatch === "object" ? data.sigMatch : {};
    data.mealBattle = normalizeMealBattle((data as AppState).mealBattle);
    data.mealMatch = data.mealMatch && typeof data.mealMatch === "object" ? data.mealMatch : {};
    const validSigMemberIds = new Set(
      data.members
        .filter(
          (m: Member) =>
            !Boolean(m.operating) &&
            !/운영비/i.test(String(m.name || "")) &&
            !/운영비/i.test(String((data.memberPositions as Record<string, string> | undefined)?.[m.id] || ""))
        )
        .map((m: Member) => m.id)
    );
    data.sigMatchSettings = {
      isActive: Boolean(data.sigMatchSettings?.isActive),
      targetCount: Number.isFinite(data.sigMatchSettings?.targetCount)
        ? Math.max(1, Math.floor(data.sigMatchSettings!.targetCount))
        : 100,
      title: typeof data.sigMatchSettings?.title === "string" && data.sigMatchSettings.title.trim()
        ? data.sigMatchSettings.title
        : "시그 대전",
      keyword: typeof data.sigMatchSettings?.keyword === "string" ? data.sigMatchSettings.keyword : "시그",
      signatureAmounts: Array.isArray(data.sigMatchSettings?.signatureAmounts)
        ? data.sigMatchSettings.signatureAmounts
            .map((x: unknown) => Number(x))
            .filter((x: number) => Number.isFinite(x) && x > 0)
        : [77, 100, 333],
      scoringMode:
        data.sigMatchSettings?.scoringMode === "amount"
          ? "amount"
          : data.sigMatchSettings?.scoringMode === "contribution"
            ? "contribution"
            : "count",
      includeZubzub: Boolean((data as AppState).sigMatchSettings?.includeZubzub),
      includeDay777: Boolean((data as AppState).sigMatchSettings?.includeDay777),
      countAllDonations: (() => {
        const raw = (data as AppState).sigMatchSettings?.countAllDonations;
        if (typeof raw === "boolean") return raw;
        return (
          data.sigMatchSettings?.scoringMode === "amount" ||
          data.sigMatchSettings?.scoringMode === "contribution"
        );
      })(),
      incentivePerPoint: Number.isFinite(data.sigMatchSettings?.incentivePerPoint)
        ? Math.max(0, Math.floor(data.sigMatchSettings!.incentivePerPoint))
        : 1000,
      manualAddStep: (() => {
        const raw = (data as AppState).sigMatchSettings?.manualAddStep;
        if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return undefined;
        return Math.floor(raw);
      })(),
      manualDeductStep: (() => {
        const raw = (data as AppState).sigMatchSettings?.manualDeductStep;
        if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return undefined;
        return Math.floor(raw);
      })(),
      sigMatchPools: normalizeSigMatchPools(data.sigMatchSettings?.sigMatchPools, validSigMemberIds),
      participantMemberIds: normalizeSigMatchParticipantIds(
        (data as AppState).sigMatchSettings?.participantMemberIds,
        validSigMemberIds
      ),
      participantFilterActive: Boolean((data as AppState).sigMatchSettings?.participantFilterActive),
      donationLinks: normalizeSigMatchDonationLinks(
        (data as AppState).sigMatchSettings?.donationLinks,
        validSigMemberIds
      ),
      donationCountFromAt: normalizeSigMatchDonationCountFromAt(
        (data as AppState).sigMatchSettings?.donationCountFromAt
      ),
      overlayTimerDurationSec: Number.isFinite((data as AppState).sigMatchSettings?.overlayTimerDurationSec)
        ? Math.max(0, Math.min(24 * 60 * 60, Math.floor((data as AppState).sigMatchSettings!.overlayTimerDurationSec as number)))
        : 180,
      overlayTimerEndAt: Number.isFinite((data as AppState).sigMatchSettings?.overlayTimerEndAt)
        ? Math.max(0, Math.floor(Number((data as AppState).sigMatchSettings!.overlayTimerEndAt)))
        : null,
      overlayTimerScalePct: (() => {
        const n = Number((data as AppState).sigMatchSettings?.overlayTimerScalePct);
        if (!Number.isFinite(n)) return 100;
        return Math.max(60, Math.min(250, Math.round(n)));
      })(),
      overlayTimerColor: (() => {
        const raw = typeof (data as AppState).sigMatchSettings?.overlayTimerColor === "string"
          ? String((data as AppState).sigMatchSettings!.overlayTimerColor).trim()
          : "";
        return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw) ? raw : "";
      })(),
      overlayTimerBgColor: (() => {
        const raw = typeof (data as AppState).sigMatchSettings?.overlayTimerBgColor === "string"
          ? String((data as AppState).sigMatchSettings!.overlayTimerBgColor).trim()
          : "";
        if (raw === "transparent") return "transparent";
        return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw) ? raw : "";
      })(),
      rulesText:
        typeof (data as AppState).sigMatchSettings?.rulesText === "string"
          ? String((data as AppState).sigMatchSettings!.rulesText).trim()
          : "",
      rulesFontSize: (() => {
        const n = Number((data as AppState).sigMatchSettings?.rulesFontSize);
        if (!Number.isFinite(n)) return 16;
        return Math.max(10, Math.min(36, Math.round(n)));
      })(),
      donationTableOptions: normalizeDonationTableColumnsOptions(
        (data as AppState).sigMatchSettings?.donationTableOptions
      ),
      vsDesign: normalizeVsDesign((data as AppState).sigMatchSettings?.vsDesign),
    };
    data.rouletteState = normalizeRouletteState((data as AppState).rouletteState);
    data.mealMatchSettings = normalizeMealMatchSettings((data as AppState).mealMatchSettings);
    data.highSocietySettings = normalizeHighSocietySettings(
      (data as AppState).highSocietySettings
    );
    {
      const hsValidIds = new Set(
        resolveHighSocietySeatMembers(
          data.members || [],
          data.highSocietySettings
        ).map((m) => m.id)
      );
      data.highSocietySettings = {
        ...data.highSocietySettings,
        donationLinks: normalizeHighSocietyDonationLinks(
          data.highSocietySettings?.donationLinks,
          hsValidIds
        ),
      };
    }
    data.generalTimer = normalizeTimerState((data as AppState).generalTimer);
    data.matchTimer = normalizeTimerState(
      (data as AppState).matchTimer ?? (data as AppState).generalTimer
    );
    data.matchTimerEnabled = normalizeMatchTimerEnabled((data as AppState).matchTimerEnabled);
    data.timerDisplayStyles = normalizeTimerDisplayStyles((data as AppState).timerDisplayStyles);
    data.donorRankingsOverlayConfig = normalizeDonorRankingsOverlayConfig((data as AppState).donorRankingsOverlayConfig);
    data.donorRankingsFullOverlayConfig = normalizeDonorRankingsOverlayConfig(
      (data as AppState).donorRankingsFullOverlayConfig
    );
    data.donationListsOverlayConfig = normalizeDonationListsOverlayConfig((data as AppState).donationListsOverlayConfig);
    data.sigRolling = normalizeSigRolling((data as AppState).sigRolling);
    data.sigRollingMeta = normalizeSigRollingMeta((data as AppState).sigRollingMeta);
    data.overlayPresets = normalizeOverlayPresetsMedia(
      Array.isArray(data.overlayPresets)
        ? data.overlayPresets
        : Array.isArray(data.overlaySettings?.presets)
          ? data.overlaySettings?.presets
          : []
    );
    return syncBattleStateWithMembers(data);
  } catch {
    return defaultState();
  }
}

/** 세션 만료 시 관리자·정산 화면에서만 로그인 유도(오버레이 등 다른 경로에서는 무시) */
function notifyAdminSessionExpired() {
  if (typeof window === "undefined") return;
  const p = window.location.pathname;
  if (!p.startsWith("/admin") && !p.startsWith("/settlements")) return;
  window.dispatchEvent(new CustomEvent("broadcast-session-expired"));
}

/** 관리자 POST — 세션 쿠키만 사용. `?user=` 를 같이 보내면 쿠키 id 와 어긋날 때 403(user_mismatch) */
async function postAppStateJson(json: string): Promise<Response> {
  return fetch("/api/state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: json,
    credentials: "include",
  });
}

async function postAppStateWithAuthRecovery(json: string): Promise<Response> {
  let res = await postAppStateJson(json);
  if (res.status === 401) {
    notifyAdminSessionExpired();
    return res;
  }
  if (res.status === 403) {
    try {
      const body = (await res.clone().json()) as { error?: string };
      if (body.error === "user_mismatch" || body.error === "login_required") {
        notifyAdminSessionExpired();
      }
    } catch {
      /* confirm_required 등 본문 없는 403 — 세션 만료로 취급하지 않음 */
    }
  }
  return res;
}

/**
 * 동시에 수백 개의 POST가 쌓이면 Chrome이 `net::ERR_INSUFFICIENT_RESOURCES`를 낸다.
 * `/api/state` 저장은 한 번에 하나만 진행하고, 진행 중 추가 요청은 최신 페이로드로 합친다.
 * SSE(`/api/events`)는 POST 성공 후 비동기로 **경량** 페이로드만 전송한다(`state_updated` + updatedAt).
 */
export type SaveStateAsyncOptions = {
  /** 후원 삭제·전체 비우기 — mergeDonorsForMultiTabSave 되살림 방지 */
  donorsAuthoritative?: boolean;
  /**
   * 삭제·단체짠 나누기처럼 클라이언트가 만든 donors 목록을 서버에 그대로 반영.
   * (donorsAuthoritative 만으로는 shrink 가 아닐 때 union 되어 제외 플래그·분배 행이 깨질 수 있음)
   */
  donorsReplace?: boolean;
  /** 정산 리셋 — placeholder member LS 복원·후원 merge 되살림 방지 */
  settlementReset?: boolean;
  /** `/api/state` 정산 리셋 시에만 — 관리자 UI는 `/api/settlement/reset` 사용 */
  userConfirmed?: boolean;
  confirmPhrase?: string;
  /**
   * 멤버 추가·삭제·로스터 교체 — placeholder(멤버1)여도 API에 members 를 보내고
   * 서버·LS 가드가 옛 실멤버를 되살리지 않게 함.
   */
  membersAuthoritative?: boolean;
  /**
   * 시그/테마/오버레이 등 — API 본문에서 members/donors 를 빼 서버 후원을 건드리지 않음.
   * 관리자 persistState 는 기본적으로 이 플래그를 켠다(includeDonationFields 미지정 시).
   */
  omitDonationFields?: boolean;
  /**
   * 시그 대전 후원 연동 등 — API 본문에서 highSocietySettings 를 빼
   * 서버 상류사회 영토 설정을 건드리지 않음.
   */
  omitHighSocietyFields?: boolean;
  /** 판매완료 도장을 기본 도장으로 되돌릴 때만 true — 빈 URL 우연 덮어쓰기 방지 */
  clearSigSoldOutStamp?: boolean;
  /** 시그 목록 전체 삭제·기본 초기화 — 서버 사고방지 축소 차단을 우회 */
  clearSigInventory?: boolean;
  /**
   * 상류사회 OFF·일시정지·좌석 등 — API 에 highSocietySettings(+updatedAt) 만 보내
   * members/donors 가 0원으로 서버 후원·엑셀표를 덮지 않게 함.
   */
  highSocietySettingsOnly?: boolean;
  /**
   * 상류사회 기록부 정본 — 지금 화면 목록으로 서버 기록부를 교체한다.
   * (메인 관리자 leftover 저장이 옛 3건으로 덮지 않게, 팝업 추가·삭제·초기화만 켠다)
   */
  territoryLogsAuthoritative?: boolean;
  /** 오버레이 프리셋 명시 추가·삭제 — 서버의 누락 프리셋 자동 보존을 우회해 삭제 반영 */
  overlayPresetsAuthoritative?: boolean;
  /** 시그 대전 팀 배정 전체 해제·마지막 팀원 해제 등 빈 sigMatchPools 의도적 저장 */
  sigMatchPoolsAuthoritative?: boolean;
  /** 직급(대표 해제·개별 직급 삭제 포함)을 서버 기존값 병합 없이 정본으로 반영 */
  memberPositionsAuthoritative?: boolean;
};

export type SaveStateAsyncResult = {
  ok: boolean;
  serverUpdatedAt?: number;
  donorRankingsUpdatedAt?: number;
  /** Redis 저장 실패 후 서버 메모리만 기록된 경우 — 다른 PC·인스턴스에서는 보이지 않음 */
  storageFallback?: boolean;
  /** POST /api/state HTTP 상태 — 401·403 이면 재시도 루프 중단용 */
  httpStatus?: number;
};

type ServerSaveJob = {
  apiBodyJson: string;
  userId: string | null | undefined;
  ssePayload: unknown;
  resolveAll: Array<(result: SaveStateAsyncResult) => void>;
};

let serverSaveInFlight = false;
let serverSavePending: ServerSaveJob | null = null;

/** 대기 중 POST 본문을 최신 요청과 병합 — 프리셋-only PATCH가 전체 저장(후원순위 테마 등)을 덮어쓰지 않게 함 */
/** 저장 큐 병합 — 정산 리셋 직후 follow-up 이 구 at 후원을 전량 버리지 않게 rebump 후 filter */
export function mergeServerSaveApiBodies(prevJson: string, nextJson: string): string {
  try {
    const prev = JSON.parse(prevJson) as Record<string, unknown>;
    let next = JSON.parse(nextJson) as Record<string, unknown>;
    if (!prev || typeof prev !== "object" || !next || typeof next !== "object") return nextJson;
    if (next.settlementReset === true) {
      if (isSettlementResetExplicitlyConfirmed(next)) return nextJson;
      next = stripUnconfirmedSettlementResetFromApiPayload(next);
    }
    /**
     * 정산 리셋 POST가 큐에 있는 동안 이어진 저장이 settlementReset 플래그·빈 후원을
     * 덮어 구 후원을 되살리지 않게 함. 리셋 이후 신규 후원만 남긴다.
     */
    if (prev.settlementReset === true && next.settlementReset !== true) {
      const resetAt = Math.max(
        Number(prev.settlementResetAt || 0),
        Number(next.settlementResetAt || 0)
      );
      const mergedReset: Record<string, unknown> = { ...prev, ...next };
      delete mergedReset.settlementReset;
      if (resetAt > 0) mergedReset.settlementResetAt = resetAt;
      if (Array.isArray(next.donors)) {
        mergedReset.donors =
          resetAt > 0
            ? filterDonorsAfterSettlementReset(next.donors as Donor[], resetAt)
            : next.donors;
      } else if (Array.isArray(prev.donors)) {
        mergedReset.donors = prev.donors;
      }
      if (!Array.isArray(next.members) && Array.isArray(prev.members)) {
        mergedReset.members = prev.members;
      }
      return JSON.stringify(mergedReset);
    }
    const merged: Record<string, unknown> = { ...prev, ...next };
    const prevDonors = Array.isArray(prev.donors) ? (prev.donors as Donor[]) : null;
    const nextDonors = Array.isArray(next.donors) ? (next.donors as Donor[]) : null;
    const prevAuthoritative = prev.donorsAuthoritative === true;
    const nextAuthoritative = next.donorsAuthoritative === true;
    const nextReplace = next.donorsReplace === true;
    /**
     * 수동 합산·투네 등 donorsAuthoritative 저장이 큐에서 합쳐질 때
     * 나중 POST 가 앞선 후원 목록을 통째로 덮지 않게 union 한다.
     * (의도적 삭제·단체짠 나누기·전체 비우기만 replace)
     */
    if (
      prevDonors &&
      nextDonors &&
      (prevAuthoritative || nextAuthoritative) &&
      next.settlementReset !== true
    ) {
      const intentionalShrink = isIntentionalDonorListShrink(
        nextDonors,
        prevDonors,
        Number(next.updatedAt || 0),
        Number(prev.updatedAt || 0)
      );
      if (nextReplace && nextAuthoritative) {
        merged.donors = nextDonors;
        merged.donorsAuthoritative = true;
        merged.donorsReplace = true;
      } else if (intentionalShrink && nextAuthoritative) {
        merged.donors = nextDonors;
        merged.donorsAuthoritative = true;
      } else {
        merged.donors = mergeDonorsForMultiTabSave(nextDonors, prevDonors, {
          incomingUpdatedAt: Number(next.updatedAt || 0),
          existingUpdatedAt: Number(prev.updatedAt || 0),
        });
        if (prevAuthoritative || nextAuthoritative) {
          merged.donorsAuthoritative = true;
        }
      }
    } else if (!nextAuthoritative && next.settlementReset !== true && nextDonors) {
      /**
       * 시각-only PATCH(후원 키 없음) 뒤에 빈 donors 전체 저장이 붙으면
       * 서버가 후원을 지울 수 있어, 비권한 빈/축소 donors 는 병합본에서 제거한다.
       */
      if (!prevDonors && nextDonors.length === 0) {
        delete merged.donors;
      } else if (prevDonors && nextDonors.length === 0 && prevDonors.length > 0) {
        merged.donors = prevDonors;
      } else if (prevDonors && nextDonors.length < prevDonors.length) {
        merged.donors = mergeDonorsForMultiTabSave(nextDonors, prevDonors, {
          incomingUpdatedAt: Number(next.updatedAt || 0),
          existingUpdatedAt: Number(prev.updatedAt || 0),
        });
      }
    }
    /**
     * 테마 PATCH가 플레이스홀더(멤버1…)만 실어 prev(멤버 없는 시각 저장)와 합쳐질 때
     * members 를 빼 서버 실로스터를 유지한다.
     * 금액 0인 실멤버(추가만 하고 후원 전)는 절대 제거하지 않음 — 새로고침 유실 원인.
     */
    if (
      !nextAuthoritative &&
      next.membersAuthoritative !== true &&
      next.settlementReset !== true &&
      Array.isArray(next.members) &&
      !("members" in prev) &&
      isDefaultPlaceholderMemberList(next.members as Member[])
    ) {
      delete merged.members;
    }
    /**
     * 멤버 추가·삭제(membersAuthoritative)가 큐에서 테마 PATCH와 합쳐질 때
     * 뒤쪽 저장이 옛 로스터·플래그 없이 덮지 않게 한다.
     * 슬림 로스터 POST 가 대형 테마 body 와 합쳐져도 membersAuthoritative 는 유지.
     */
    {
      const prevMembersAuth = prev.membersAuthoritative === true;
      const nextMembersAuth = next.membersAuthoritative === true;
      if (prevMembersAuth || nextMembersAuth) {
        merged.membersAuthoritative = true;
      }
      if (prev.memberPositionsAuthoritative === true || next.memberPositionsAuthoritative === true) {
        merged.memberPositionsAuthoritative = true;
      }
      if (prevMembersAuth || nextMembersAuth) {
        const prevMembers = Array.isArray(prev.members) ? (prev.members as Member[]) : null;
        const nextMembers = Array.isArray(next.members) ? (next.members as Member[]) : null;
        if (prevMembersAuth && !nextMembersAuth && prevMembers) {
          merged.members = prevMembers;
          if (prev.memberPositions !== undefined) merged.memberPositions = prev.memberPositions;
          if (prev.rankPositionLabels !== undefined) merged.rankPositionLabels = prev.rankPositionLabels;
          if (prev.membersRosterUpdatedAt !== undefined) {
            merged.membersRosterUpdatedAt = prev.membersRosterUpdatedAt;
          }
        } else if (nextMembersAuth && !prevMembersAuth && nextMembers) {
          merged.members = nextMembers;
          if (next.memberPositions !== undefined) merged.memberPositions = next.memberPositions;
          if (next.rankPositionLabels !== undefined) merged.rankPositionLabels = next.rankPositionLabels;
          if (next.membersRosterUpdatedAt !== undefined) {
            merged.membersRosterUpdatedAt = next.membersRosterUpdatedAt;
          }
        } else if (prevMembers && nextMembers) {
          merged.members = pickMemberRosterPreferNewer(
            { members: nextMembers, updatedAt: Number(next.updatedAt || 0) },
            { members: prevMembers, updatedAt: Number(prev.updatedAt || 0) }
          );
          const preferNext = Number(next.updatedAt || 0) >= Number(prev.updatedAt || 0);
          const src = preferNext ? next : prev;
          if (src.memberPositions !== undefined) merged.memberPositions = src.memberPositions;
          if (src.rankPositionLabels !== undefined) merged.rankPositionLabels = src.rankPositionLabels;
          if (src.membersRosterUpdatedAt !== undefined) {
            merged.membersRosterUpdatedAt = src.membersRosterUpdatedAt;
          }
        }
      }
    }
    /** overlaySettings 는 얕은 병합으로 키가 날아가지 않게 */
    if (
      prev.overlaySettings &&
      typeof prev.overlaySettings === "object" &&
      next.overlaySettings &&
      typeof next.overlaySettings === "object"
    ) {
      merged.overlaySettings = {
        ...(prev.overlaySettings as Record<string, unknown>),
        ...(next.overlaySettings as Record<string, unknown>),
      };
    }
    const prevTheme = prev.donorRankingsTheme;
    const nextTheme = next.donorRankingsTheme;
    if (
      prevTheme &&
      typeof prevTheme === "object" &&
      nextTheme &&
      typeof nextTheme === "object" &&
      isDefaultLikeDonorRankingsTheme(nextTheme as DonorRankingsTheme) &&
      !isDefaultLikeDonorRankingsTheme(prevTheme as DonorRankingsTheme)
    ) {
      merged.donorRankingsTheme = prevTheme;
    }
    const prevFullTheme = prev.donorRankingsFullTheme;
    const nextFullTheme = next.donorRankingsFullTheme;
    if (
      prevFullTheme &&
      typeof prevFullTheme === "object" &&
      nextFullTheme &&
      typeof nextFullTheme === "object" &&
      isDefaultLikeDonorRankingsTheme(nextFullTheme as DonorRankingsTheme, DEFAULT_DONOR_RANKINGS_FULL_THEME) &&
      !isDefaultLikeDonorRankingsTheme(prevFullTheme as DonorRankingsTheme, DEFAULT_DONOR_RANKINGS_FULL_THEME)
    ) {
      merged.donorRankingsFullTheme = prevFullTheme;
    }
    {
      const prevPresets = Array.isArray(prev.overlayPresets) ? prev.overlayPresets : null;
      const nextPresets = Array.isArray(next.overlayPresets) ? next.overlayPresets : null;
      const prevPresetsAuth = prev.overlayPresetsAuthoritative === true;
      const nextPresetsAuth = next.overlayPresetsAuthoritative === true;
      if (nextPresetsAuth && nextPresets) {
        merged.overlayPresets = nextPresets;
        merged.overlayPresetsAuthoritative = true;
      } else if (prevPresets && prevPresets.length > 0 && nextPresets) {
        if (
          isDefaultLikeOverlayPresets(nextPresets) &&
          !isDefaultLikeOverlayPresets(prevPresets)
        ) {
          merged.overlayPresets = prevPresets;
          if (prevPresetsAuth) merged.overlayPresetsAuthoritative = true;
        } else if (prevPresetsAuth && nextPresets.length <= prevPresets.length) {
          merged.overlayPresets = mergeOverlayPresetsPreservingEscalatedGoals(
            prevPresets,
            nextPresets,
            { preserveMissingBase: !isDefaultLikeOverlayPresets(prevPresets) }
          );
          merged.overlayPresetsAuthoritative = true;
        } else if (!isDefaultLikeOverlayPresets(prevPresets)) {
          merged.overlayPresets = mergeOverlayPresetsPreservingEscalatedGoals(
            prevPresets,
            nextPresets,
            { preserveMissingBase: true }
          );
        }
      } else if (prevPresets && !nextPresets) {
        merged.overlayPresets = prevPresets;
        if (prevPresetsAuth) merged.overlayPresetsAuthoritative = true;
      }
    }
    const prevTimerStyles = prev.timerDisplayStyles as AppState["timerDisplayStyles"] | undefined;
    const nextTimerStyles = next.timerDisplayStyles as AppState["timerDisplayStyles"] | undefined;
    if (
      hasCustomTimerDisplayStyles(prevTimerStyles) &&
      (!nextTimerStyles || isDefaultLikeTimerDisplayStyle(nextTimerStyles.general))
    ) {
      merged.timerDisplayStyles = prevTimerStyles;
    } else if (
      !("timerDisplayStyles" in next) &&
      hasCustomTimerDisplayStyles(prevTimerStyles)
    ) {
      merged.timerDisplayStyles = prevTimerStyles;
    }
    {
      const prevHs = prev.highSocietySettings as AppState["highSocietySettings"] | undefined;
      const nextHs = next.highSocietySettings as AppState["highSocietySettings"] | undefined;
      if (prevHs && nextHs && shouldBlockHighSocietyRegression(prevHs, nextHs)) {
        merged.highSocietySettings = prevHs;
      } else if (!("highSocietySettings" in next) && prevHs) {
        merged.highSocietySettings = prevHs;
      }
    }
    /** 판매완료 도장 — 뒤쪽 PATCH가 빈 값·키 생략으로 앞선 업로드 저장을 지우지 않게 */
    {
      const prevStamp = String(prev.sigSoldOutStampUrl || "").trim();
      const nextStamp = String(next.sigSoldOutStampUrl || "").trim();
      const clearing = next.clearSigSoldOutStamp === true;
      if (prevStamp && !clearing && !nextStamp) {
        merged.sigSoldOutStampUrl = prev.sigSoldOutStampUrl;
      }
    }
    /** 시그 대전 팀 분배(sigMatchPools) — 뒤쪽 stale/빈 저장이 배정된 팀을 지우지 않게 */
    {
      const prevSig = prev.sigMatchSettings as Record<string, unknown> | undefined;
      const nextSig = next.sigMatchSettings as Record<string, unknown> | undefined;
      const prevPools = Array.isArray(prevSig?.sigMatchPools) ? prevSig!.sigMatchPools : [];
      const nextPools = Array.isArray(nextSig?.sigMatchPools) ? nextSig!.sigMatchPools : [];
      const authClear = next.sigMatchPoolsAuthoritative === true;
      if (prevSig && nextSig && prevPools.length > 0 && nextPools.length === 0 && !authClear) {
        merged.sigMatchSettings = {
          ...nextSig,
          sigMatchPools: prevPools,
        };
      }
      if (prev.sigMatchPoolsAuthoritative === true || next.sigMatchPoolsAuthoritative === true) {
        merged.sigMatchPoolsAuthoritative = true;
      }
    }
    {
      const prevDel = Array.isArray(prev.deletedTerritoryLogIds)
        ? (prev.deletedTerritoryLogIds as string[])
        : [];
      const nextDel = Array.isArray(next.deletedTerritoryLogIds)
        ? (next.deletedTerritoryLogIds as string[])
        : [];
      if (prevDel.length > 0 || nextDel.length > 0) {
        merged.deletedTerritoryLogIds = mergeDeletedTerritoryLogIds(prevDel, nextDel);
      }
      /** 저장 큐 — 짧은 목록이 긴 기록부를 덮지 않음. 정본 추가는 더 긴 쪽을 유지 */
      if ((next as { territoryLogsAuthoritative?: boolean }).territoryLogsAuthoritative === true && Array.isArray(next.territoryLogs)) {
        merged.territoryLogs = mergeTerritoryLogsNeverShrink(
          Array.isArray(prev.territoryLogs) ? prev.territoryLogs : [],
          next.territoryLogs,
          {
            deletedIds: mergeDeletedTerritoryLogIds(prevDel, nextDel),
            patchAuthoritative: true,
            patchIsReset: next.territoryLogs.length === 0,
          }
        );
        merged.territoryLogsAuthoritative = true;
      } else if (Array.isArray(prev.territoryLogs) || Array.isArray(next.territoryLogs)) {
        if (Array.isArray(next.territoryLogs)) {
          merged.territoryLogs = mergeTerritoryLogsNeverShrink(
            Array.isArray(prev.territoryLogs) ? prev.territoryLogs : [],
            next.territoryLogs,
            {
              deletedIds: mergeDeletedTerritoryLogIds(prevDel, nextDel),
              /** 빈 목록은 영토 초기화 정본일 때만. updatedAt 만 큰 leftover [] 는 기록부를 지우지 않는다. */
              patchIsReset: false,
            }
          );
        } else if (Array.isArray(prev.territoryLogs)) {
          merged.territoryLogs = prev.territoryLogs;
        }
      }
    }
    /** 시그 전체 삭제 플래그 — 큐 병합 시 유실되지 않게 */
    if (prev.clearSigInventory === true || next.clearSigInventory === true) {
      merged.clearSigInventory = true;
    }
    return JSON.stringify(stripUnconfirmedSettlementResetFromApiPayload(merged));
  } catch {
    return nextJson;
  }
}

/** 저장 큐가 바쁠 때 멤버 heal 재푸시 등을 건너뛰기 위함 */
export function isServerSaveBusy(): boolean {
  return serverSaveInFlight || serverSavePending != null;
}

function enqueueServerSave(
  apiBodyJson: string,
  userId: string | null | undefined,
  ssePayload: unknown
): Promise<SaveStateAsyncResult> {
  return new Promise((resolve) => {
    if (!serverSavePending) {
      serverSavePending = { apiBodyJson, userId, ssePayload, resolveAll: [resolve] };
    } else {
      serverSavePending.apiBodyJson = mergeServerSaveApiBodies(
        serverSavePending.apiBodyJson,
        apiBodyJson
      );
      serverSavePending.userId = userId;
      /** ssePayload 도 병합해 미리보기/로컬 힌트가 최신 필드를 유지 */
      if (
        serverSavePending.ssePayload &&
        typeof serverSavePending.ssePayload === "object" &&
        ssePayload &&
        typeof ssePayload === "object"
      ) {
        const prevPl = serverSavePending.ssePayload as Record<string, unknown>;
        const nextPl = ssePayload as Record<string, unknown>;
        const mergedPl: Record<string, unknown> = { ...prevPl, ...nextPl };
        const prevDonors = Array.isArray(prevPl.donors) ? (prevPl.donors as Donor[]) : null;
        const nextDonors = Array.isArray(nextPl.donors) ? (nextPl.donors as Donor[]) : null;
        if (prevDonors && prevDonors.length > 0 && (!nextDonors || nextDonors.length === 0)) {
          mergedPl.donors = prevDonors;
        } else if (prevDonors && nextDonors && nextDonors.length < prevDonors.length) {
          mergedPl.donors = mergeDonorsForMultiTabSave(nextDonors, prevDonors, {
            incomingUpdatedAt: Number(nextPl.updatedAt || 0),
            existingUpdatedAt: Number(prevPl.updatedAt || 0),
          });
        }
        serverSavePending.ssePayload = mergedPl;
      } else {
        serverSavePending.ssePayload = ssePayload;
      }
      serverSavePending.resolveAll.push(resolve);
    }
    void runServerSaveQueue();
  });
}

async function runServerSaveQueue(): Promise<void> {
  if (serverSaveInFlight || !serverSavePending) return;
  serverSaveInFlight = true;
  const job = serverSavePending;
  serverSavePending = null;
  try {
    let postBodyJson = job.apiBodyJson;
    try {
      const parsed = JSON.parse(postBodyJson) as Record<string, unknown>;
      postBodyJson = JSON.stringify(stripUnconfirmedSettlementResetFromApiPayload(parsed));
    } catch {
      /* use original */
    }
    const res = await postAppStateWithAuthRecovery(postBodyJson);
    const ok = res.ok;
    const httpStatus = res.status;
    let serverUpdatedAt: number | undefined;
    let serverDonorRankingsUpdatedAt: number | undefined;
    let storageFallback = false;
    if (ok) {
      try {
        const raw = await res.text();
        const parsed = raw.trim()
          ? (JSON.parse(raw) as { updatedAt?: unknown; donorRankingsUpdatedAt?: unknown; fallback?: unknown })
          : null;
        const u = parsed?.updatedAt;
        if (typeof u === "number" && Number.isFinite(u)) serverUpdatedAt = u;
        const dr = parsed?.donorRankingsUpdatedAt;
        if (typeof dr === "number" && Number.isFinite(dr)) serverDonorRankingsUpdatedAt = dr;
        if (parsed?.fallback === "memory") storageFallback = true;
      } catch {
        /* ignore malformed body */
      }
      try {
        const { sendSSEUpdate } = require("../lib/sse-post") as { sendSSEUpdate: (d: unknown) => Promise<void> };
        const pl = job.ssePayload as { updatedAt?: number; donorRankingsUpdatedAt?: number } | null;
        const updatedAt =
          typeof serverUpdatedAt === "number" && Number.isFinite(serverUpdatedAt)
            ? serverUpdatedAt
            : typeof pl?.updatedAt === "number" && Number.isFinite(pl.updatedAt)
              ? pl.updatedAt
              : Date.now();
        const donorRankingsUpdatedAt =
          typeof serverDonorRankingsUpdatedAt === "number" && Number.isFinite(serverDonorRankingsUpdatedAt)
            ? serverDonorRankingsUpdatedAt
            : typeof pl?.donorRankingsUpdatedAt === "number" && Number.isFinite(pl.donorRankingsUpdatedAt)
              ? pl.donorRankingsUpdatedAt
              : undefined;
        const obsTextRevision =
          pl && typeof pl === "object" && "overlaySettings" in (pl as object)
            ? revisionForStatePick(pl as AppState, STATE_PICK_OBS_TEXT)
            : 0;
        let membersRosterUpdated = false;
        let timerDisplayStylesUpdated = false;
        let generalTimerUpdated = false;
        let highSocietySettingsUpdated = false;
        let territoryLogsUpdated = false;
        let sseGeneralTimer: unknown = null;
        let sseMatchTimer: unknown = null;
        try {
          const body = JSON.parse(job.apiBodyJson) as {
            membersAuthoritative?: boolean;
            members?: unknown;
            timerDisplayStyles?: unknown;
            generalTimer?: unknown;
            matchTimer?: unknown;
            highSocietySettings?: unknown;
            territoryLogs?: unknown;
            deletedTerritoryLogIds?: unknown;
          };
          /** 테마·시그 PATCH 에 members 가 실려도 OBS forceFull 폭주 방지 — 추가·삭제 권위만 */
          membersRosterUpdated = body.membersAuthoritative === true;
          timerDisplayStylesUpdated =
            body.timerDisplayStyles != null && typeof body.timerDisplayStyles === "object";
          sseGeneralTimer =
            body.generalTimer != null && typeof body.generalTimer === "object"
              ? body.generalTimer
              : null;
          sseMatchTimer =
            body.matchTimer != null && typeof body.matchTimer === "object"
              ? body.matchTimer
              : null;
          generalTimerUpdated = Boolean(sseGeneralTimer || sseMatchTimer);
          highSocietySettingsUpdated =
            body.highSocietySettings != null && typeof body.highSocietySettings === "object";
          territoryLogsUpdated =
            Array.isArray(body.territoryLogs) ||
            (Array.isArray(body.deletedTerritoryLogIds) && body.deletedTerritoryLogIds.length > 0);
        } catch {
          /* ignore */
        }
        void sendSSEUpdate({
          type: "state_updated",
          updatedAt,
          ...(typeof (pl as { settlementResetAt?: number } | null)?.settlementResetAt === "number"
            ? { settlementResetAt: (pl as { settlementResetAt?: number }).settlementResetAt }
            : {}),
          ...(typeof donorRankingsUpdatedAt === "number" && donorRankingsUpdatedAt > 0
            ? { donorRankingsUpdatedAt }
            : {}),
          ...(obsTextRevision > 0 ? { obsTextRevision } : {}),
          /** OBS·오버레이가 멤버 추가/삭제를 디바운스 GET이 아니라 즉시 forceFull 하도록 */
          ...(membersRosterUpdated ? { membersRosterUpdatedAt: updatedAt } : {}),
          /** 타이머 색·투명도 슬라이더 — OBS 즉시 반영 */
          ...(timerDisplayStylesUpdated ? { timerDisplayStylesUpdatedAt: updatedAt } : {}),
          /** 일반·대전 타이머 일시정지/재개 — OBS 즉시 동기화 */
          ...(generalTimerUpdated
            ? {
                generalTimerUpdatedAt: updatedAt,
                ...(sseGeneralTimer ? { generalTimer: sseGeneralTimer } : {}),
                ...(sseMatchTimer ? { matchTimer: sseMatchTimer } : {}),
              }
            : {}),
          /** 상류사회 설정·영토 기록 — OBS forceFull (디바운스 since가 오래된 lastGood을 남기지 않도록) */
          ...(highSocietySettingsUpdated ? { highSocietySettingsUpdatedAt: updatedAt } : {}),
          ...(territoryLogsUpdated ? { territoryLogsUpdatedAt: updatedAt } : {}),
        }).catch(() => {});
      } catch {
        /* ignore */
      }
    }
    for (const fn of job.resolveAll)
      fn({ ok, serverUpdatedAt, donorRankingsUpdatedAt: serverDonorRankingsUpdatedAt, storageFallback, httpStatus });
  } catch {
    for (const fn of job.resolveAll) fn({ ok: false });
  } finally {
    serverSaveInFlight = false;
    if (serverSavePending) void runServerSaveQueue();
  }
}

/** placeholder 멤버를 API에 실어내면 Redis 실멤버를 덮을 수 있어 필드 자체를 생략한다.
 * membersAuthoritative / settlementReset 이면 의도적 로스터 교체이므로 생략하지 않음. */
function omitPlaceholderMembersFromApiPayload(
  payload: Partial<AppState> & {
    donorsAuthoritative?: boolean;
    donorsReplace?: boolean;
    settlementReset?: boolean;
    membersAuthoritative?: boolean;
  }
): Partial<AppState> & {
  donorsAuthoritative?: boolean;
  donorsReplace?: boolean;
  settlementReset?: boolean;
  membersAuthoritative?: boolean;
} {
  if (payload.membersAuthoritative === true || payload.settlementReset === true) {
    return payload;
  }
  if (!isDefaultPlaceholderMemberList(payload.members as Member[] | undefined)) {
    return payload;
  }
  const {
    members: _m,
    memberPositions: _mp,
    memberPositionMode: _mpm,
    rankPositionLabels: _rpl,
    ...rest
  } = payload;
  return rest;
}

/** API POST 본문 마무리 — 승인 없는 settlementReset·donationInit 제거 */
function finalizeAppStateApiPayload<T extends Record<string, unknown>>(
  payload: T,
  options?: SaveStateAsyncOptions
): T {
  const withReset =
    options?.settlementReset &&
    isSettlementResetExplicitlyConfirmed({
      userConfirmed: options.userConfirmed,
      confirmPhrase: options.confirmPhrase,
    })
      ? {
          ...payload,
          settlementReset: true as const,
          userConfirmed: true as const,
          confirmPhrase: options.confirmPhrase,
        }
      : payload;
  const stripped = stripUnconfirmedSettlementResetFromApiPayload(withReset) as T;
  /**
   * 테마·후원 leftover POST 가 본문 React의 옛 기록부를 실어 팝업 추가·초기화를 덮지 않게.
   * 기록부 키는 팝업 정본(territoryLogsAuthoritative)일 때만 보낸다.
   */
  if (options?.territoryLogsAuthoritative === true) return stripped;
  const {
    territoryLogs: _territoryLogs,
    deletedTerritoryLogIds: _deletedTerritoryLogIds,
    territoryLogsAuthoritative: _territoryLogsAuthoritative,
    ...rest
  } = stripped as T & {
    territoryLogs?: unknown;
    deletedTerritoryLogIds?: unknown;
    territoryLogsAuthoritative?: unknown;
  };
  return rest as T;
}

/** 관리자 /api/state 저장 시 — 스핀 결과·historyLogs는 서버 전용(POST 생략으로 대역폭 절감) */
export function appStatePayloadForApi(
  next: AppState,
  userId?: string | null,
  options?: SaveStateAsyncOptions
): Partial<AppState> & {
  donorsAuthoritative?: boolean;
  donorsReplace?: boolean;
  settlementReset?: boolean;
  membersAuthoritative?: boolean;
} {
  const normalizedSigInventory = slimSigInventoryForWire(
    normalizeSigInventory(next.sigInventory),
    userId ?? undefined
  );
  const normalizedSigRolling = normalizeSigRolling(next.sigRolling);
  const spreadSource = {
    ...next,
    sigInventory: normalizedSigInventory,
    sigRolling: normalizedSigRolling,
  } as AppState & {
    settlementReset?: boolean;
    userConfirmed?: boolean;
    confirmPhrase?: string;
    donationInit?: boolean;
    donorsAuthoritative?: boolean;
    donorsReplace?: boolean;
    membersAuthoritative?: boolean;
    clearSigInventory?: boolean;
    clearSigSoldOutStamp?: boolean;
  };
  const {
    rouletteState,
    settlementReset: _sr,
    userConfirmed: _uc,
    confirmPhrase: _cp,
    donationInit: _di,
    donorsAuthoritative: _da,
    donorsReplace: _dr,
    membersAuthoritative: _ma,
    clearSigInventory: _ci,
    clearSigSoldOutStamp: _cs,
    ...rest
  } = spreadSource;
  const donors = Array.isArray(next.donors) ? next.donors : rest.donors;
  const donorRankingsUpdatedAt = next.donorRankingsUpdatedAt;
  const base: Partial<AppState> & {
    donorsAuthoritative?: boolean;
    donorsReplace?: boolean;
    settlementReset?: boolean;
    membersAuthoritative?: boolean;
  } = {
    ...rest,
    donors,
    ...(typeof donorRankingsUpdatedAt === "number" && Number.isFinite(donorRankingsUpdatedAt)
      ? { donorRankingsUpdatedAt }
      : {}),
  };
  const flags = {
    ...(options?.donorsAuthoritative ? { donorsAuthoritative: true as const } : {}),
    ...(options?.donorsReplace ? { donorsReplace: true as const } : {}),
    ...(options?.membersAuthoritative ? { membersAuthoritative: true as const } : {}),
    ...(options?.overlayPresetsAuthoritative ? { overlayPresetsAuthoritative: true as const } : {}),
    ...(options?.sigMatchPoolsAuthoritative ? { sigMatchPoolsAuthoritative: true as const } : {}),
    ...(options?.memberPositionsAuthoritative ? { memberPositionsAuthoritative: true as const } : {}),
  };
  let payload = omitPlaceholderMembersFromApiPayload({ ...base, ...flags });
  /** 상류사회 설정-only — 후원·멤버 금액 필드를 API 에 실지 않음 (OFF·일시정지 회귀 방지) */
  if (
    options?.highSocietySettingsOnly &&
    !options?.settlementReset &&
    !options?.donorsAuthoritative &&
    !options?.membersAuthoritative
  ) {
    return finalizeAppStateApiPayload(
      {
        updatedAt: next.updatedAt,
        highSocietySettings: next.highSocietySettings,
        ...(next.donationSyncMode ? { donationSyncMode: next.donationSyncMode } : {}),
        /** 영토만 초기화 시 [] 전달 — 키 없으면 서버가 기존 기록부 유지.
         * 기록부 정본(추가·삭제)일 때만 목록을 보낸다. leftover 저장이 옛 줄을 실어 덮지 않게. */
        ...(options?.territoryLogsAuthoritative === true && Array.isArray(next.territoryLogs)
          ? { territoryLogs: next.territoryLogs, territoryLogsAuthoritative: true as const }
          : {}),
        ...(options?.territoryLogsAuthoritative === true &&
        Array.isArray(next.deletedTerritoryLogIds) &&
        next.deletedTerritoryLogIds.length > 0
          ? { deletedTerritoryLogIds: next.deletedTerritoryLogIds }
          : {}),
      },
      options
    );
  }
  /**
   * 멤버 추가·삭제 권위: 시그 인벤·프리셋 등 대형 필드를 빼고 로스터(+참가 슬롯)만 전송.
   * 전체 POST 가 저장 큐·서버 연결을 막던 회귀 방지.
   */
  if (
    options?.membersAuthoritative &&
    options?.omitDonationFields &&
    !options?.settlementReset &&
    !options?.donorsAuthoritative
  ) {
    const rosterAt =
      typeof next.membersRosterUpdatedAt === "number" && Number.isFinite(next.membersRosterUpdatedAt)
        ? next.membersRosterUpdatedAt
        : next.updatedAt;
    return finalizeAppStateApiPayload(
      {
        updatedAt: next.updatedAt,
        members: next.members,
        memberPositions: next.memberPositions,
        ...(next.memberPositionsUpdatedAt
          ? { memberPositionsUpdatedAt: next.memberPositionsUpdatedAt }
          : {}),
        memberPositionMode: next.memberPositionMode,
        rankPositionLabels: next.rankPositionLabels,
        rankCustomCells: next.rankCustomCells,
        fixedPositionMemberIds: next.fixedPositionMemberIds,
        contributionExcludedMemberIds: next.contributionExcludedMemberIds,
        memberCustomCells: next.memberCustomCells,
        memberCustomHeaderLabel: next.memberCustomHeaderLabel,
        customCellMode: next.customCellMode,
        membersRosterUpdatedAt: rosterAt,
        membersAuthoritative: true as const,
        ...(options?.memberPositionsAuthoritative ? { memberPositionsAuthoritative: true as const } : {}),
        sigMatch: next.sigMatch,
        mealMatch: next.mealMatch,
        mealBattle: next.mealBattle,
        mealMatchSettings: next.mealMatchSettings,
        sigMatchSettings: next.sigMatchSettings,
      },
      options
    );
  }
  /** 시그/테마/자동 저장 — 후원 금액은 API에서 제거. 실멤버명은 OBS 반영을 위해 유지 */
  if (options?.omitDonationFields && !options?.settlementReset && !options?.donorsAuthoritative) {
    const {
      donors: _d,
      members: _m,
      contributionLogs: _cl,
      deletedContributionLogIds: _dcl,
      memberPositions: _mp,
      memberPositionMode: _mpm,
      rankPositionLabels: _rpl,
      rankCustomCells: _rcc,
      fixedPositionMemberIds: _fpm,
      contributionExcludedMemberIds: _cem,
      memberCustomCells: _mcc,
      settlementResetAt: _sra,
      ...restSafe
    } = payload;
    const keepMemberIdentity =
      options?.membersAuthoritative === true ||
      (Array.isArray(_m) &&
        !isDefaultPlaceholderMemberList(_m as Member[]) &&
        (_m as Member[]).length > 0);
    payload = keepMemberIdentity
      ? {
          ...restSafe,
          members: _m,
          ...(_mp !== undefined ? { memberPositions: _mp } : {}),
          ...(_mpm !== undefined ? { memberPositionMode: _mpm } : {}),
          ...(_rpl !== undefined ? { rankPositionLabels: _rpl } : {}),
          ...(_rcc !== undefined ? { rankCustomCells: _rcc } : {}),
          ...(_fpm !== undefined ? { fixedPositionMemberIds: _fpm } : {}),
          ...(_cem !== undefined ? { contributionExcludedMemberIds: _cem } : {}),
          ...(_mcc !== undefined ? { memberCustomCells: _mcc } : {}),
          ...(options?.membersAuthoritative ? { membersAuthoritative: true as const } : {}),
        }
      : restSafe;
  }
  if (options?.omitHighSocietyFields && !options?.settlementReset) {
    const { highSocietySettings: _hs, ...restWithoutHs } = payload;
    payload = restWithoutHs;
  }
  /** 빈 판매완료 도장 URL은 실수로 커스텀을 지우지 않게 생략(「기본 도장」만 clear 플래그) */
  if (
    !options?.clearSigSoldOutStamp &&
    !options?.settlementReset &&
    !String(payload.sigSoldOutStampUrl || "").trim()
  ) {
    const { sigSoldOutStampUrl: _stamp, ...restWithoutStamp } = payload;
    payload = restWithoutStamp;
  }
  if (options?.clearSigSoldOutStamp) {
    payload = {
      ...payload,
      sigSoldOutStampUrl: "",
      clearSigSoldOutStamp: true,
    } as typeof payload & { clearSigSoldOutStamp: boolean };
  }
  if (options?.clearSigInventory) {
    payload = {
      ...payload,
      clearSigInventory: true,
    } as typeof payload & { clearSigInventory: boolean };
  }
  if (!rouletteState) {
    return finalizeAppStateApiPayload(payload, options);
  }
  return finalizeAppStateApiPayload(
    {
      ...payload,
      rouletteState: {
        menuCount: rouletteState.menuCount,
        menuFillFromAllActive: rouletteState.menuFillFromAllActive,
        overlayOpacity: rouletteState.overlayOpacity,
        sigResultScalePct: rouletteState.sigResultScalePct,
        overlayReloadNonce: rouletteState.overlayReloadNonce,
      },
    },
    options
  ) as Partial<AppState> & { donorsAuthoritative?: boolean; settlementReset?: boolean };
}

/** LS에 실멤버가 있을 때 placeholder 로 덮지 않음 (의도적 로스터 교체 제외) */
function preserveLocalMeaningfulRoster(
  next: AppState,
  userId?: string | null,
  opts?: { membersAuthoritative?: boolean; settlementReset?: boolean }
): AppState {
  if (typeof window === "undefined") return next;
  if (opts?.membersAuthoritative || opts?.settlementReset) return next;
  if (hasMeaningfulMemberRoster(next)) return next;
  const existing = loadState(userId);
  if (!existing || !hasMeaningfulMemberRoster(existing)) return next;
  return {
    ...next,
    members: existing.members,
    memberPositions: existing.memberPositions,
    memberPositionMode: existing.memberPositionMode,
    rankPositionLabels: existing.rankPositionLabels,
  };
}

function normalizeStateForPersistence(state: AppState): AppState {
  const stripped = sanitizeAppStateWheelDemo(state) as AppState & Record<string, unknown>;
  delete stripped.settlementReset;
  delete stripped.userConfirmed;
  delete stripped.confirmPhrase;
  delete stripped.donationInit;
  return {
    ...stripped,
    donorsFormat: normalizeDonorsFormat(stripped.donorsFormat),
    contributionFormula: normalizeContributionFormula(stripped.contributionFormula),
    sigInventory: normalizeSigInventory(stripped.sigInventory),
    sigRolling: normalizeSigRolling(stripped.sigRolling),
    sigSoldOutStampUrl: normalizeSigImageUrlStored(stripped.sigSoldOutStampUrl),
    donationListsOverlayConfig: normalizeDonationListsOverlayConfig(stripped.donationListsOverlayConfig),
    donorRankingsOverlayConfig: normalizeDonorRankingsOverlayConfig(stripped.donorRankingsOverlayConfig),
    donorRankingsFullOverlayConfig: normalizeDonorRankingsOverlayConfig(stripped.donorRankingsFullOverlayConfig),
    overlayPresets: normalizeOverlayPresetsMedia(stripped.overlayPresets),
  };
}

export function saveState(state: AppState, userId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    const next = preserveLocalMeaningfulRoster(
      normalizeStateForPersistence(syncBattleStateWithMembers({ ...state, updatedAt: Date.now() })),
      userId
    );
    /** 오버레이 iframe이 서버 응답 전에 읽도록 세션 캐시 즉시 반영(LS 기록 없음) */
    writeBroadcastStateSnapshot(next, userId);
    notifyBroadcastStateLocalUpdated(userId, next.updatedAt);
    /**
     * 서버 정본 모드: 옵션 없는 전체 POST 금지 — donors/금액을 브라우저 스냅샷으로 덮지 않음.
     * (상류사회 팝업 영토 반영 등에서 엑셀·후원순위 초기화 회귀 방지)
     */
    const apiOpts = clampBrowserPersistOptionsForServerAuthority({
      omitDonationFields: true,
    });
    void enqueueServerSave(JSON.stringify(appStatePayloadForApi(next, userId, apiOpts)), userId, next)
      .then((result) => {
        if (result.ok) {
          writeBroadcastStateSnapshot(next, userId);
        }
      })
      .catch(() => {});
  } catch {
    // ignore
  }
}

export async function saveStateAsync(
  state: AppState,
  userId?: string | null,
  options?: SaveStateAsyncOptions
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  options = clampBrowserPersistOptionsForServerAuthority(options) as SaveStateAsyncOptions | undefined;
  const normalized = normalizeStateForPersistence(
    syncBattleStateWithMembers({ ...state, updatedAt: Date.now() })
  );
  const next =
    options?.settlementReset || options?.membersAuthoritative
      ? normalized
      : preserveLocalMeaningfulRoster(normalized, userId, options);
  let saveOpts: SaveStateAsyncOptions | undefined = options?.settlementReset
    ? { ...options, donorsAuthoritative: true, settlementReset: true }
    : options;
  let guarded = next;
  /**
   * ★ 9중 Heal 원천 봉쇄: reset 의도(settlementReset:true 또는 incoming settlementResetAt > 로컬 또는 intentionalDonationClearAt 활성)
   *   일 경우 아래 모든 Heal 로직이 참조하는 local 변수를 null로 강제 설정.
   *   → 72번 DIN 허브 동기화로 saveStateAsync가 72번 불려도 local==null → baseline 과거 후원 참조 자체가 불가 → 병합 0건.
   *   이전 1~8중 guard가 일일이 if 체크하던 것을 변수 레벨에서 원천 봉쇄 (결정적).
   */
  const preflightIncomingResetAt = Number(
    (normalized as { settlementResetAt?: number }).settlementResetAt || 0
  );
  const preflightLocalRaw = loadState(userId);
  const preflightLocalResetAt = Number(
    (preflightLocalRaw as { settlementResetAt?: number } | null)?.settlementResetAt || 0
  );
  const preflightClearAt = Number(
    (normalized as { intentionalDonationClearAt?: number }).intentionalDonationClearAt || 0
  );
  const isPreflightResetIntent =
    Boolean(saveOpts?.settlementReset) ||
    (preflightIncomingResetAt > 0 && preflightIncomingResetAt > preflightLocalResetAt) ||
    preflightClearAt > 0;
  const local: AppState | null = isPreflightResetIntent ? null : preflightLocalRaw;
  if (
    saveOpts?.donorsAuthoritative &&
    !saveOpts?.settlementReset &&
    !saveOpts?.donorsReplace &&
    local &&
    isDonorListMemberReassignment(normalizeDonorsArray(guarded.donors), normalizeDonorsArray(local.donors))
  ) {
    saveOpts = { ...saveOpts, donorsReplace: true };
  }
  if (
    saveOpts?.donorsAuthoritative &&
    !saveOpts?.settlementReset &&
    !saveOpts?.donorsReplace &&
    isGroupSplitDonorListMutation(normalizeDonorsArray(guarded.donors))
  ) {
    saveOpts = { ...saveOpts, donorsReplace: true };
  }
  guarded =
    saveOpts?.settlementReset
      ? syncMemberTotalsFromDonors(guarded)
      : saveOpts?.membersAuthoritative
        ? (() => {
            /**
             * 멤버 추가·삭제 권위 저장: donors 가 React에 비어 있어도 LS donors 로 합산을 맞춘다.
             * donors 가 통째로 없으면 sync 로 금액을 0 초기화하지 않고 base 금액을 유지한다.
             * — 단, settlementReset:true 이거나 incoming 의 settlementResetAt 이 LS 보다 최신이면
             *   정산 리셋 의도로 donors=[] 이므로 LS 과거 후원을 되살리지 않고 0 그대로 유지 (과거 후원 heal 역류 원천 봉쇄)
             */
            const localDonors = normalizeDonorsArray(local?.donors);
            const nextDonors = normalizeDonorsArray(guarded.donors);
            const incomingResetAt = Number((guarded as { settlementResetAt?: number }).settlementResetAt || 0);
            const localResetAt = Number((local as { settlementResetAt?: number } | null)?.settlementResetAt || 0);
            const isResetIntent = Boolean(saveOpts?.settlementReset) || incomingResetAt > localResetAt;
            let withDonors = guarded;
            if (!isResetIntent && nextDonors.length === 0 && localDonors.length > 0) {
              withDonors = { ...guarded, donors: localDonors };
            }
            if (normalizeDonorsArray(withDonors.donors).length > 0) {
              const synced = syncMemberTotalsFromDonors(withDonors);
              const guardedSync = guardMemberTotalsAgainstAccidentalZeroWipe(synced, local ?? withDonors);
              /**
               * 로스터 id·순서는 이번 저장(guarded)이 정본 — LS/세션은 겹치는 멤버 금액만 보강.
               * (삭제 후 stale 긴 로스터를 base 로 쓰면 안 되고, merge 는 patch 쪽 id 집합을 따름)
               */
              if (local?.members?.length) {
                return {
                  ...guardedSync,
                  members: mergeMemberRosterPreservingAmounts(local.members, guardedSync.members),
                };
              }
              return guardedSync;
            }
            if (local?.members?.length) {
              return {
                ...withDonors,
                members: mergeMemberRosterPreservingAmounts(local.members, withDonors.members),
              };
            }
            return withDonors;
          })()
        : syncAndRepairMemberTotals(guarded, local);
  /**
   * donorsAuthoritative 라도 정산 리셋이 아니면, LS보다 후원이 줄어든 채 올리면
   * 미매칭 반영 등으로 엑셀표가 초기화된다.
   * (삭제는 markAuthoritativeDonationSave 가 먼저 LS를 줄인 뒤 호출하므로 shrink 가 아님)
   */
  if (saveOpts?.donorsAuthoritative && !saveOpts?.settlementReset && local) {
    const localDonors = normalizeDonorsArray(local.donors);
    const nextDonors = normalizeDonorsArray(guarded.donors);
    const skipShrinkUnion =
      Boolean(saveOpts?.donorsReplace) || isGroupSplitDonorListMutation(nextDonors);
    const incomingResetAt = Number((guarded as { settlementResetAt?: number }).settlementResetAt || 0);
    const existingResetAt = Number((local as { settlementResetAt?: number }).settlementResetAt || 0);
    const isIntentionalResetShrink = incomingResetAt > existingResetAt;
    if (
      !skipShrinkUnion &&
      !isIntentionalResetShrink &&
      localDonors.length > 0 &&
      (nextDonors.length < localDonors.length || wouldShrinkDonationData(local, guarded))
    ) {
      const localIds = new Set(localDonors.map((d) => String(d.id || "")));
      const nextIds = nextDonors.map((d) => String(d.id || ""));
      const isSubsetDelete =
        nextIds.every((id) => !id || localIds.has(id)) &&
        Number(guarded.updatedAt || 0) >= Number(local.updatedAt || 0);
      /** 수동 삭제(부분 축소)는 union 하지 않음 — 삭제분이 되살아나 엑셀이 꼬임 */
      if (!isSubsetDelete) {
        const unioned = mergeDonorsForMultiTabSave(nextDonors, localDonors, {
          incomingUpdatedAt: guarded.updatedAt,
          existingUpdatedAt: local.updatedAt,
        });
        if (unioned.length > nextDonors.length) {
          guarded = syncMemberTotalsFromDonors({ ...guarded, donors: unioned });
        }
      }
    }
  }
  if (!saveOpts?.settlementReset && !saveOpts?.donorsAuthoritative) {
    const localDonors = normalizeDonorsArray(local?.donors);
    if (localDonors.length > 0) {
      const mergedDonors = mergeDonorsForMultiTabSave(normalizeDonorsArray(guarded.donors), localDonors, {
        incomingUpdatedAt: guarded.updatedAt,
        existingUpdatedAt: local?.updatedAt,
      });
      if (mergedDonors.length !== normalizeDonorsArray(guarded.donors).length) {
        guarded = syncMemberTotalsFromDonors({ ...guarded, donors: mergedDonors });
      }
    }
    /**
     * 테마·자동저장·stale React 가 실후원을 덮지 않게 LS 금액을 유지.
     * 단, 저장본(settlementResetAt)이 LS보다 최신 리셋이면 구 LS 후원을 되살리지 않음(다른 브라우저 리셋).
     */
    const guardedResetAt = Number(guarded.settlementResetAt || 0);
    const localResetAt = Number(local?.settlementResetAt || 0);
    const sessionDonationEmpty = isEmptyBroadcastDonationSession(local);
    if (
      local &&
      !saveOpts?.membersAuthoritative &&
      !sessionDonationEmpty &&
      guardedResetAt <= localResetAt &&
      (shouldAvoidOverwritingLocalStateWithRemote(local, guarded) || wouldShrinkDonationData(local, guarded))
    ) {
      guarded = {
        ...guarded,
        members: local.members,
        donors: normalizeDonorsArray(local.donors),
        memberPositions: saveOpts?.memberPositionsAuthoritative
          ? { ...(guarded.memberPositions || {}) }
          : mergeMemberPositions(local.memberPositions, guarded.memberPositions, {
              primaryUpdatedAt: local.memberPositionsUpdatedAt,
              fallbackUpdatedAt: guarded.memberPositionsUpdatedAt,
            }),
        settlementResetAt: local.settlementResetAt ?? guarded.settlementResetAt,
      };
      if (normalizeDonorsArray(guarded.donors).length > 0) {
        guarded = syncMemberTotalsFromDonors(guarded);
      }
    }
    /** 시그/테마 전용 저장 — LS에도 후원 필드는 기존·더 풍부한 쪽 유지 */
    if (saveOpts?.omitDonationFields && local) {
      const nextDonors = normalizeDonorsArray(guarded.donors);
      const localDonorsForOmit = normalizeDonorsArray(local.donors);
      const preferLocalDonations =
        !saveOpts?.membersAuthoritative &&
        guardedResetAt <= localResetAt &&
        (wouldShrinkDonationData(local, guarded) ||
          localDonorsForOmit.length > nextDonors.length ||
          totalCombined(local) > totalCombined(guarded));
      guarded = {
        ...guarded,
        members: preferLocalDonations ? local.members : guarded.members,
        donors: preferLocalDonations ? localDonorsForOmit : nextDonors,
        memberPositions: saveOpts?.memberPositionsAuthoritative
          ? { ...(guarded.memberPositions || {}) }
          : preferLocalDonations
            ? mergeMemberPositions(local.memberPositions, guarded.memberPositions, {
                primaryUpdatedAt: local.memberPositionsUpdatedAt,
                fallbackUpdatedAt: guarded.memberPositionsUpdatedAt,
              })
            : mergeMemberPositions(guarded.memberPositions, local.memberPositions, {
                primaryUpdatedAt: guarded.memberPositionsUpdatedAt,
                fallbackUpdatedAt: local.memberPositionsUpdatedAt,
              }),
        settlementResetAt:
          Math.max(guardedResetAt, localResetAt) ||
          local.settlementResetAt ||
          guarded.settlementResetAt,
      };
    }
    /** 시그 후원 연동 등 — LS 상류사회 설정이 구/React 기본값으로 줄지 않게
     *  — 2중 safety net: incoming (guarded) 의 updatedAt 이 local 보다 최신일 경우
     *    regression 판정이 잘못 나와도 무조건 incoming 우선. 최신 수정(소린 10cm expand) 이 구 baseline 0cm 로 revert heal 되는 현상 원천 봉쇄 */
    const guardedUpdatedAtHs = Number(guarded.updatedAt || 0);
    const localUpdatedAtHs = Number(local?.updatedAt || 0);
    const incomingHsMoreRecent = guardedUpdatedAtHs > 0 && guardedUpdatedAtHs >= localUpdatedAtHs;
    if (
      !incomingHsMoreRecent &&
      local?.highSocietySettings &&
      (saveOpts?.omitHighSocietyFields || saveOpts?.omitDonationFields) &&
      shouldBlockHighSocietyRegression(local.highSocietySettings, guarded.highSocietySettings)
    ) {
      guarded = { ...guarded, highSocietySettings: local.highSocietySettings };
    }
  }
  /**
   * 명시적 정산 리셋이 아니면 settlementResetAt 을 올리지 않음.
   * (잘못된 stamp 상승 → filterDonorsAfterSettlementReset 로 후원 전량 탈락 방지)
   */
  if (!saveOpts?.settlementReset) {
    const localReset = Number(local?.settlementResetAt || 0);
    const guardedReset = Number(guarded.settlementResetAt || 0);
    if (guardedReset > localReset) {
      guarded = {
        ...guarded,
        settlementResetAt: localReset > 0 ? localReset : undefined,
      };
    }
  }
  /**
   * donorsAuthoritative 저장만 리셋 이전 at 를 rebump·filter 한다.
   * 테마 등 비권한 저장에서 filter 후 LS setItem 하면 수동 입력이 0으로 초기화된다.
   * (서버 POST 는 route 에서 별도 filter)
   */
  {
    const resetAt = Math.max(
      Number(guarded.settlementResetAt || 0),
      Number(local?.settlementResetAt || 0)
    );
    if (resetAt > 0 && !saveOpts?.settlementReset && saveOpts?.donorsAuthoritative) {
      const before = normalizeDonorsArray(guarded.donors);
      const rebumped = rebumpDonorsPastSettlementReset(before, resetAt);
      const after = applySettlementResetDonorPipeline(before, resetAt);
      const atChanged = rebumped.some((d, i) => Number(d.at) !== Number(before[i]?.at));
      if (
        after.length !== before.length ||
        atChanged ||
        Number(guarded.settlementResetAt || 0) < resetAt
      ) {
        guarded = syncMemberTotalsFromDonors({
          ...guarded,
          donors: after,
          settlementResetAt: resetAt,
        });
      }
    }
  }
  if (local && !saveOpts?.settlementReset) {
    if (
      isDefaultLikeOverlayPresets(guarded.overlayPresets) &&
      !isDefaultLikeOverlayPresets(local.overlayPresets)
    ) {
      guarded = { ...guarded, overlayPresets: local.overlayPresets };
    }
    if (
      isDefaultLikeDonorRankingsTheme(guarded.donorRankingsTheme) &&
      !isDefaultLikeDonorRankingsTheme(local.donorRankingsTheme)
    ) {
      guarded = { ...guarded, donorRankingsTheme: local.donorRankingsTheme };
    }
    if (
      isDefaultLikeDonorRankingsTheme(guarded.donorRankingsFullTheme, DEFAULT_DONOR_RANKINGS_FULL_THEME) &&
      !isDefaultLikeDonorRankingsTheme(local.donorRankingsFullTheme, DEFAULT_DONOR_RANKINGS_FULL_THEME)
    ) {
      guarded = { ...guarded, donorRankingsFullTheme: local.donorRankingsFullTheme };
    }
    if (
      hasCustomTimerDisplayStyles(local.timerDisplayStyles) &&
      isDefaultLikeTimerDisplayStyle(guarded.timerDisplayStyles?.general)
    ) {
      guarded = { ...guarded, timerDisplayStyles: local.timerDisplayStyles };
    }
  }
  /** 명시 리셋 없이 LS 대비 남은 멤버 금액만 0으로 sync 되면 복구
   *  — 단, 정산 리셋(settlementReset:true 또는 incoming settlementResetAt 이 LS 보다 최신)일 경우
   *    리셋 의도이므로 멤버 금액 0원을 그대로 허용 (과거 금액 heal 역류 방지) */
  if (local && !saveOpts?.settlementReset) {
    const incomingResetAtGuard = Number((guarded as { settlementResetAt?: number }).settlementResetAt || 0);
    const localResetAtGuard = Number((local as { settlementResetAt?: number }).settlementResetAt || 0);
    if (!(incomingResetAtGuard > 0 && incomingResetAtGuard >= localResetAtGuard)) {
      guarded = guardMemberTotalsAgainstAccidentalZeroWipe(guarded, local);
    }
  }
  /** 멤버 삭제 — donorsReplace 가 불완전하면 서버 roster-shrink 에 맡기고 금액만 LS 유지
   *  — 단, 정산 리셋으로 incoming settlementResetAt 이 LS 보다 최신일 경우 금액 되살리지 않음 */
  const resetAtIncomingDel = Number((guarded as { settlementResetAt?: number }).settlementResetAt || 0);
  const resetAtLocalDel = Number((local as { settlementResetAt?: number } | null)?.settlementResetAt || 0);
  const isResetIntentDel = Boolean(saveOpts?.settlementReset) || resetAtIncomingDel > resetAtLocalDel;
  if (
    !isResetIntentDel &&
    local &&
    saveOpts?.membersAuthoritative &&
    saveOpts?.donorsReplace &&
    !saveOpts?.settlementReset &&
    wouldAccidentallyZeroRemainingMembers(local, guarded)
  ) {
    saveOpts = {
      ...saveOpts,
      donorsReplace: false,
      donorsAuthoritative: false,
      omitDonationFields: true,
    };
    guarded = {
      ...guarded,
      members: mergeMemberRosterPreservingAmounts(local.members, guarded.members),
    };
  }
  if (saveOpts?.membersAuthoritative) {
    const rosterAt = Number(guarded.updatedAt || Date.now());
    guarded = { ...guarded, membersRosterUpdatedAt: rosterAt };
  }
  /** 후원이 여전히 비거나 줄어든 채 전체 POST 되면 API에서 후원 필드 제외 (서버 기존값 유지)
   *  단, incoming 의 settlementResetAt 이 로컬보다 최신이면 정산 리셋 의도 → omit 하지 않고 0원 그대로 서버에 저장 */
  const incomingResetAt = Number((guarded as { settlementResetAt?: number }).settlementResetAt || 0);
  const localResetAtSave = Number((local as { settlementResetAt?: number } | null)?.settlementResetAt || 0);
  const isIntentionalResetShrink = incomingResetAt > localResetAtSave;
  const omitDonations =
    !isIntentionalResetShrink &&
    (Boolean(saveOpts?.omitDonationFields) ||
      (!saveOpts?.settlementReset &&
        !saveOpts?.donorsAuthoritative &&
        local != null &&
        wouldShrinkDonationData(local, guarded)));
  /** 후원·테마 저장은 상류사회 영토를 보내지 않는다. 기록부·좌석 저장만 영토를 갱신한다. */
  const omitHighSociety =
    Boolean(saveOpts?.omitHighSocietyFields) ||
    (!saveOpts?.highSocietySettingsOnly &&
      !saveOpts?.territoryLogsAuthoritative &&
      (Boolean(saveOpts?.donorsAuthoritative) || omitDonations));
  const apiOpts: SaveStateAsyncOptions = {
    ...saveOpts,
    ...(omitDonations ? { omitDonationFields: true } : {}),
    ...(omitHighSociety ? { omitHighSocietyFields: true } : {}),
  };
  /**
   * 영토·HS·omitDonation 저장: API 본문은 후원을 안 보내도
   * 세션 스냅샷에 0원 React state 를 쓰면 엑셀·후원순위 미리보기가 즉시 초기화됨.
   * 기존 세션 후원·금액을 유지한 뒤 알림한다.
   *
   * ★ 최후방 8중 Heal 봉쇄: 정산 리셋 의도(saveOpts.settlementReset=true 또는
   *   incoming settlementResetAt > local settlementResetAt 또는 intentionalDonationClearAt 활성)
   *   일 경우 기존 세션 donors / 멤버 금액을 절대 합치지 않고 0원 그대로 유지 강제.
   */
  const snapIncomingResetAt = Number(guarded.settlementResetAt || 0);
  const snapLocalResetAt = Number(local?.settlementResetAt || 0);
  const snapClearAt = Number((guarded as { intentionalDonationClearAt?: number }).intentionalDonationClearAt || 0);
  const isIntentionalSnapshotReset =
    Boolean(saveOpts?.settlementReset) ||
    (snapIncomingResetAt > 0 && snapIncomingResetAt > snapLocalResetAt) ||
    snapClearAt > 0;
  const shouldPreserveSnapshotDonors =
    !isIntentionalSnapshotReset &&
    (apiOpts?.highSocietySettingsOnly || apiOpts?.omitDonationFields);
  const sessionSnap = shouldPreserveSnapshotDonors
    ? mergeBroadcastSessionPreservingDonations(local, guarded)
    : guarded;
  writeBroadcastStateSnapshot(sessionSnap, userId);
  notifyBroadcastStateLocalUpdated(userId, sessionSnap.updatedAt);
  try {
    const result = await enqueueServerSave(
      JSON.stringify(appStatePayloadForApi(guarded, userId, apiOpts)),
      userId,
      sessionSnap
    );
    if (result.ok) {
      writeBroadcastStateSnapshot(sessionSnap, userId);
    }
    return result;
  } catch {
    return { ok: false };
  }
}

export type SaveOverlayPresetsPatchOptions = {
  overlaySettingsPatch?: Record<string, unknown>;
  /** React 등 최신 상태 — LS보다 실멤버면 우선 */
  foundation?: AppState | null;
  /** 프리셋 명시 삭제 시 true — 서버가 삭제된 프리셋을 되살리지 않게 */
  overlayPresetsAuthoritative?: boolean;
};

/**
 * 테마·시각 프리셋만 저장 — members/donors 를 보내지 않아 테마 변경 시 멤버 유실을 막는다.
 */
export async function saveOverlayPresetsPatchAsync(
  overlayPresets: unknown[],
  userId?: string | null,
  options?: SaveOverlayPresetsPatchOptions | Record<string, unknown>
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  const opts: SaveOverlayPresetsPatchOptions =
    options &&
    typeof options === "object" &&
    ("foundation" in options ||
      "overlaySettingsPatch" in options ||
      "overlayPresetsAuthoritative" in options)
      ? (options as SaveOverlayPresetsPatchOptions)
      : { overlaySettingsPatch: options as Record<string, unknown> | undefined };
  const now = Date.now();
  const local = loadState(userId);
  const foundation = opts.foundation;
  const base =
    foundation && hasMeaningfulMemberRoster(foundation)
      ? foundation
      : local && hasMeaningfulMemberRoster(local)
        ? local
        : foundation || local;
  const nextSettings = {
    ...((base.overlaySettings && typeof base.overlaySettings === "object"
      ? base.overlaySettings
      : {}) as Record<string, unknown>),
    ...(opts.overlaySettingsPatch || {}),
  };
  const existingMeaningful = local && hasMeaningfulMemberRoster(local);
  /** LS가 빈 donors여도 React foundation 후원을 덮어쓰지 않음 (1·2·3위 이펙트 저장 시 초기화 방지) */
  const foundationDonors = normalizeDonorsArray(foundation?.donors);
  const localDonors = normalizeDonorsArray(local?.donors);
  const preservedDonors =
    foundationDonors.length === 0
      ? localDonors
      : localDonors.length === 0
        ? foundationDonors
        : mergeDonorsForMultiTabSave(foundationDonors, localDonors, {
            incomingUpdatedAt: Number(foundation?.updatedAt || 0),
            existingUpdatedAt: Number(local?.updatedAt || 0),
          });
  let preservedMembers =
    foundation && hasMeaningfulMemberRoster(foundation)
      ? foundation.members
      : local && hasMeaningfulMemberRoster(local)
        ? local.members
        : base.members;
  /** 테마 PATCH용 foundation이 0원이면 LS 실금액을 유지 */
  if (local && totalCombined(local) > 0) {
    const foundationTotal = foundation ? totalCombined(foundation) : 0;
    if (foundationTotal === 0 || shouldAvoidOverwritingLocalStateWithRemote(local, {
      ...local,
      members: preservedMembers,
      donors: preservedDonors,
    })) {
      preservedMembers = local.members;
    }
  }
  const mergedLocal: AppState = normalizeStateForPersistence(
    syncBattleStateWithMembers(
      existingMeaningful
        ? {
            ...local!,
            members: preservedMembers,
            donors: preservedDonors,
            overlayPresets: overlayPresets as AppState["overlayPresets"],
            overlaySettings: {
              ...((local!.overlaySettings && typeof local!.overlaySettings === "object"
                ? local!.overlaySettings
                : {}) as Record<string, unknown>),
              ...nextSettings,
            } as AppState["overlaySettings"],
            timerDisplayStyles: resolveTimerDisplayStylesForVisualSave(foundation, local, base),
            updatedAt: now,
          }
        : {
            ...base,
            members: preservedMembers,
            donors: preservedDonors,
            overlayPresets: overlayPresets as AppState["overlayPresets"],
            overlaySettings: nextSettings as AppState["overlaySettings"],
            timerDisplayStyles: resolveTimerDisplayStylesForVisualSave(foundation, local, base),
            updatedAt: now,
          }
    )
  );
  try {
    /** placeholder 멤버로 캐시를 덮어 OBS·관리자 탭 동기화를 망가뜨리지 않음 */
    if (hasMeaningfulMemberRoster(mergedLocal) || !existingMeaningful) {
      writeBroadcastStateSnapshot(mergedLocal, userId);
    }
  } catch {}
  notifyBroadcastStateLocalUpdated(userId, mergedLocal.updatedAt);
  const patch = {
    updatedAt: now,
    overlayPresets: normalizeOverlayPresetsMedia(mergedLocal.overlayPresets),
    ...(opts.overlayPresetsAuthoritative ? { overlayPresetsAuthoritative: true as const } : {}),
    overlaySettings: overlaySettingsPatchWithoutObsText(mergedLocal.overlaySettings),
    ...(hasCustomTimerDisplayStyles(mergedLocal.timerDisplayStyles)
      ? { timerDisplayStyles: mergedLocal.timerDisplayStyles }
      : {}),
  };
  try {
    return await enqueueServerSave(JSON.stringify(patch), userId, mergedLocal);
  } catch {
    return { ok: false };
  }
}

/** 오버레이 시각 옵션만 — members/donors 를 API에 실지 않음(금액색 등 저장 시 후원 초기화 방지) */
export type VisualSettingsPatch = Partial<
  Pick<
    AppState,
    | "donorRankingsTheme"
    | "donorRankingsFullTheme"
    | "donorRankingsOverlayConfig"
    | "donorRankingsFullOverlayConfig"
    | "donationListsOverlayConfig"
    | "donorRankingsPresets"
    | "donorRankingsPresetId"
    | "timerDisplayStyles"
    | "sigRolling"
    | "sigRollingMeta"
    | "sigMatchSettings"
    | "donorRankingsUpdatedAt"
    | "overlaySettings"
  >
>;

/**
 * 후원순위·리스트 등 시각 설정만 PATCH.
 * 전체 saveStateAsync 가 React 빈 후원 스냅샷을 올리면 누적 금액이 초기화되던 회귀 방지.
 */
export async function saveVisualSettingsPatchAsync(
  patch: VisualSettingsPatch,
  userId?: string | null,
  foundation?: AppState | null
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  const now = Date.now();
  const local = loadState(userId);
  const base =
    foundation && hasMeaningfulMemberRoster(foundation)
      ? foundation
      : local && hasMeaningfulMemberRoster(local)
        ? local
        : foundation || local || defaultState();
  const localDonors = normalizeDonorsArray(local?.donors);
  const foundationDonors = normalizeDonorsArray(foundation?.donors);
  const incomingResetAtPreset = Number((foundation as { settlementResetAt?: number } | null)?.settlementResetAt || 0);
  const existingResetAtPreset = Number((local as { settlementResetAt?: number } | null)?.settlementResetAt || 0);
  const resetIntentionalShrink = incomingResetAtPreset > existingResetAtPreset;
  const preservedDonors =
    resetIntentionalShrink
      ? foundationDonors
      : localDonors.length === 0
      ? foundationDonors
      : foundationDonors.length === 0
        ? localDonors
        : wouldShrinkDonationData(local, foundation)
          ? localDonors
          : foundationDonors.length >= localDonors.length
            ? foundationDonors
            : localDonors;
  let preservedMembers =
    foundation && totalCombined(foundation) > 0
      ? foundation.members
      : local && totalCombined(local) > 0
        ? local.members
        : base.members;
  if (local && totalCombined(local) > 0 && totalCombined({ ...base, members: preservedMembers }) === 0) {
    preservedMembers = local.members;
  }
  /** 시각 PATCH가 React 빈/기본 시그 목록으로 LS 실재고를 덮지 않게 */
  const preservedSigInventory = shouldPreferLocalSigInventoryOverIncoming(
    local?.sigInventory,
    base.sigInventory,
    {
      localUpdatedAt: Number(local?.updatedAt || 0),
      incomingUpdatedAt: Number(base.updatedAt || 0),
    }
  )
    ? local!.sigInventory
    : base.sigInventory;
  const sanitizedPatchOverlaySettings =
    patch.overlaySettings && typeof patch.overlaySettings === "object"
      ? overlaySettingsPatchWithoutObsText(patch.overlaySettings)
      : undefined;
  const mergedOverlaySettings =
    sanitizedPatchOverlaySettings
      ? ({
          ...((base.overlaySettings && typeof base.overlaySettings === "object"
            ? (base.overlaySettings as Record<string, unknown>)
            : {})),
          ...((sanitizedPatchOverlaySettings as Record<string, unknown>) || {}),
        } as AppState["overlaySettings"])
      : base.overlaySettings;
  const mergedLocal: AppState = normalizeStateForPersistence({
    ...base,
    ...patch,
    ...(sanitizedPatchOverlaySettings ? { overlaySettings: mergedOverlaySettings } : {}),
    members: preservedMembers,
    donors: preservedDonors,
    sigInventory: preservedSigInventory,
    /** 다른 시각 옵션 저장 시 타이머 커스텀 색이 기본값으로 LS에 덮이지 않게 */
    timerDisplayStyles:
      patch.timerDisplayStyles ??
      resolveTimerDisplayStylesForVisualSave(foundation, local, base),
    memberPositions: mergeMemberPositions(
      foundation?.memberPositions,
      mergeMemberPositions(local?.memberPositions, base.memberPositions)
    ),
    settlementResetAt: foundation?.settlementResetAt ?? local?.settlementResetAt ?? base.settlementResetAt,
    updatedAt: now,
  });
  writeBroadcastStateSnapshot(mergedLocal, userId);
  notifyBroadcastStateLocalUpdated(userId, now);
  const apiPatch: Record<string, unknown> = { updatedAt: now };
  for (const key of Object.keys(patch) as (keyof VisualSettingsPatch)[]) {
    if (key === "overlaySettings" && sanitizedPatchOverlaySettings) {
      apiPatch.overlaySettings = sanitizedPatchOverlaySettings;
    } else if (patch[key] !== undefined) {
      apiPatch[key] = patch[key];
    }
  }
  try {
    return await enqueueServerSave(JSON.stringify(apiPatch), userId, mergedLocal);
  } catch {
    return { ok: false };
  }
}

/**
 * 일반 타이머만 PATCH — members/donors 를 실지 않음.
 * 타이머 만료·일시정지 시 전체 saveStateAsync 가 빈 후원 스냅샷을 올리면 누적 금액이 초기화되던 회귀 방지.
 */
export async function saveGeneralTimerPatchAsync(
  generalTimer: TimerState,
  userId?: string | null,
  extras?: {
    matchTimerEnabled?: AppState["matchTimerEnabled"];
    timerDisplayStyles?: AppState["timerDisplayStyles"];
    overlayPresets?: AppState["overlayPresets"];
  }
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  const now = Date.now();
  const timer = snapshotTimerForPersist(generalTimer, now);
  const local = loadState(userId);
  const foundation = local ?? defaultState();
  const mergedLocal: AppState = normalizeStateForPersistence({
    ...foundation,
    generalTimer: timer,
    ...(extras?.matchTimerEnabled ? { matchTimerEnabled: extras.matchTimerEnabled } : {}),
    ...(extras?.timerDisplayStyles
      ? { timerDisplayStyles: extras.timerDisplayStyles }
      : {}),
    ...(extras?.overlayPresets ? { overlayPresets: extras.overlayPresets } : {}),
    updatedAt: now,
  });
  writeBroadcastStateSnapshot(mergedLocal, userId);
  notifyBroadcastStateLocalUpdated(userId, now);
  const patch: Record<string, unknown> = {
    updatedAt: now,
    generalTimer: timer,
  };
  if (extras?.matchTimerEnabled) patch.matchTimerEnabled = extras.matchTimerEnabled;
  if (extras?.timerDisplayStyles) {
    patch.timerDisplayStyles = extras.timerDisplayStyles;
    patch.timerDisplayStylesUpdatedAt = now;
  }
  if (extras?.overlayPresets) {
    patch.overlayPresets = normalizeOverlayPresetsMedia(extras.overlayPresets);
  }
  try {
    return await enqueueServerSave(JSON.stringify(patch), userId, mergedLocal);
  } catch {
    return { ok: false };
  }
}

/** 대전(시그·식사) 타이머만 PATCH — generalTimer·후원 필드는 건드리지 않음 */
export async function saveMatchTimerPatchAsync(
  matchTimer: TimerState,
  userId?: string | null,
  extras?: {
    matchTimerEnabled?: AppState["matchTimerEnabled"];
  }
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  const now = Date.now();
  const timer = snapshotTimerForPersist(matchTimer, now);
  const local = loadState(userId);
  const foundation = local ?? defaultState();
  const mergedLocal: AppState = normalizeStateForPersistence({
    ...foundation,
    matchTimer: timer,
    ...(extras?.matchTimerEnabled ? { matchTimerEnabled: extras.matchTimerEnabled } : {}),
    updatedAt: now,
  });
  writeBroadcastStateSnapshot(mergedLocal, userId);
  notifyBroadcastStateLocalUpdated(userId, now);
  const patch: Record<string, unknown> = {
    updatedAt: now,
    matchTimer: timer,
  };
  if (extras?.matchTimerEnabled) patch.matchTimerEnabled = extras.matchTimerEnabled;
  try {
    return await enqueueServerSave(JSON.stringify(patch), userId, mergedLocal);
  } catch {
    return { ok: false };
  }
}

/**
 * OBS 텍스트 오버레이만 PATCH — members·sigInventory·overlayPresets 를 건드리지 않음.
 * `userId` 필수(OBS URL `u=` 와 동일 계정).
 */
export async function saveObsTextRegistryAsync(
  registry: ObsTextOverlayRegistry,
  userId?: string | null
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  const now = Date.now();
  const normalized = normalizeObsTextRegistry(registry);
  const local = loadState(userId);
  const existingOs =
    local?.overlaySettings && typeof local.overlaySettings === "object"
      ? (local.overlaySettings as Record<string, unknown>)
      : {};
  const nextOs = {
    ...existingOs,
    [OBS_TEXT_OVERLAY_STATE_KEY]: normalized,
  };
  const sseHint: AppState = {
    ...(local ?? defaultState()),
    overlaySettings: nextOs as AppState["overlaySettings"],
    updatedAt: now,
  };
  if (local) {
    const mergedLocal = normalizeStateForPersistence(
      syncBattleStateWithMembers({
        ...local,
        overlaySettings: nextOs as AppState["overlaySettings"],
        updatedAt: now,
      })
    );
    writeBroadcastStateSnapshot(mergedLocal, userId);
  }
  notifyBroadcastStateLocalUpdated(userId, now);
  const patch = {
    updatedAt: now,
    overlaySettings: { [OBS_TEXT_OVERLAY_STATE_KEY]: normalized },
  };
  try {
    return await enqueueServerSave(JSON.stringify(patch), userId, sseHint);
  } catch {
    return { ok: false };
  }
}

export type BuildSigSalesManualApiPatchOptions = {
  /** 리롤 등 — sigInventory 서버 merge 생략(회전판 재고·다른 기능 보호) */
  omitSigInventory?: boolean;
};

/** 수동 시그 리롤·판매 확정 — 재고·초안·수동 방송만 PATCH(회전판·멤버 덮어쓰기 방지) */
export function buildSigSalesManualApiPatch(
  next: AppState,
  userId?: string | null,
  options?: BuildSigSalesManualApiPatchOptions
): Partial<AppState> {
  const normalizedSigInventory = slimSigInventoryForWire(
    normalizeSigInventory(next.sigInventory),
    userId ?? undefined
  );
  const os =
    next.overlaySettings && typeof next.overlaySettings === "object"
      ? (next.overlaySettings as Record<string, unknown>)
      : {};
  const manualDraft = os[MANUAL_SIG_DRAFT_STATE_KEY];
  const manualBroadcast = os[MANUAL_SIG_BROADCAST_STATE_KEY];
  const patch: Partial<AppState> = {
    updatedAt: next.updatedAt ?? Date.now(),
    ...(options?.omitSigInventory ? {} : { sigInventory: normalizedSigInventory }),
    sigSalesExcludedIds: next.sigSalesExcludedIds,
    sigSoldOutStampUrl: next.sigSoldOutStampUrl,
    sigRolling: next.sigRolling,
    sigRollingMeta: next.sigRollingMeta,
  };
  const overlayPatch: Record<string, unknown> = {};
  if (manualDraft && typeof manualDraft === "object") {
    overlayPatch[MANUAL_SIG_DRAFT_STATE_KEY] = manualDraft;
  }
  if (manualBroadcast && typeof manualBroadcast === "object") {
    overlayPatch[MANUAL_SIG_BROADCAST_STATE_KEY] = manualBroadcast;
  }
  /** 당첨 개수·판넬 그리드 — 빠지면 저장 후 GET이 기본 5로 되돌림 */
  for (const key of [
    MANUAL_SIG_PICK_COUNT_KEY,
    MANUAL_SIG_GRID_ROWS_KEY,
    MANUAL_SIG_GRID_COLS_KEY,
    MANUAL_SIG_PANEL_ORIENTATION_KEY,
    MANUAL_SIG_WORKBENCH_KEY,
    MANUAL_SIG_SLOT_PRICE_BANDS_KEY,
    TOONA_DEFAULT_ALERT_IMAGE_KEY,
    MANUAL_SIG_OVERLAY_THEME_KEY,
    MANUAL_SIG_THEME_PRESET_KEY,
  ] as const) {
    if (os[key] != null && os[key] !== "") {
      overlayPatch[key] = os[key];
    }
  }
  if (Object.keys(overlayPatch).length > 0) {
    patch.overlaySettings = overlayPatch as AppState["overlaySettings"];
  }
  return patch;
}

function obsTextRegistryMaxRevision(raw: unknown): number {
  if (!raw || typeof raw !== "object") return 0;
  try {
    const reg = normalizeObsTextRegistry(raw);
    return Math.max(0, ...reg.instances.map((inst) => Number(inst.config.revision || 0)));
  } catch {
    return 0;
  }
}

export function overlaySettingsPatchWithoutObsText(
  overlaySettings: AppState["overlaySettings"] | undefined | null
): Record<string, unknown> {
  if (!overlaySettings || typeof overlaySettings !== "object") return {};
  const os = { ...(overlaySettings as Record<string, unknown>) };
  delete os[OBS_TEXT_OVERLAY_STATE_KEY];
  return os;
}

/**
 * 수동 시그 리롤·판매 저장 — 탭에 남아 있던 stale 스냅샷이 타이틀 텍스트 오버레이를 되돌리지 않게 함.
 * (로컬에 더 최신 revision 이 있으면 유지, next 가 더 새로우면 next 채택)
 */
export function mergeOverlaySettingsPreservingObsText(
  foundationOs: Record<string, unknown>,
  nextOs: Record<string, unknown>
): AppState["overlaySettings"] {
  const merged = { ...foundationOs, ...nextOs };
  const foundationObs = foundationOs[OBS_TEXT_OVERLAY_STATE_KEY];
  const nextObs = nextOs[OBS_TEXT_OVERLAY_STATE_KEY];
  if (!foundationObs || typeof foundationObs !== "object") {
    return merged as AppState["overlaySettings"];
  }
  const foundationRev = obsTextRegistryMaxRevision(foundationObs);
  const nextRev = nextObs && typeof nextObs === "object" ? obsTextRegistryMaxRevision(nextObs) : 0;
  merged[OBS_TEXT_OVERLAY_STATE_KEY] = nextRev > foundationRev ? nextObs : foundationObs;
  return merged as AppState["overlaySettings"];
}

export function mergeSigSalesManualIntoLocalState(
  base: AppState,
  next: AppState,
  options?: BuildSigSalesManualApiPatchOptions
): AppState {
  /**
   * 로컬에 실데이터가 있으면 그 위에 수동 필드만 얹음.
   * (수동 탭의 stale `next`가 generalTimer·멤버·후원을 덮어 관리자/OBS 타이머가 리셋되던 문제 방지)
   */
  const foundation = hasMeaningfulBroadcastData(base) ? base : next;
  const baseOs =
    base.overlaySettings && typeof base.overlaySettings === "object"
      ? (base.overlaySettings as Record<string, unknown>)
      : {};
  const foundationOs =
    foundation.overlaySettings && typeof foundation.overlaySettings === "object"
      ? (foundation.overlaySettings as Record<string, unknown>)
      : {};
  const nextOs =
    next.overlaySettings && typeof next.overlaySettings === "object"
      ? (next.overlaySettings as Record<string, unknown>)
      : {};
  const manualOverlayOs = { ...foundationOs, ...nextOs };
  const nextInv = next.sigInventory ?? foundation.sigInventory;
  const baseInv = base.sigInventory;
  let sigInventory = options?.omitSigInventory
    ? foundation.sigInventory
    : nextInv;
  /** omit 시에도 LS·next 중 더 풍부한 재고를 유지(시각 저장으로 LS가 비면 리롤 후 풀이 사라지던 문제) */
  if (options?.omitSigInventory) {
    if (
      shouldPreferLocalSigInventoryOverIncoming(next.sigInventory, sigInventory, {
        localUpdatedAt: Number(next.updatedAt || 0),
        incomingUpdatedAt: Number(foundation.updatedAt || 0),
      })
    ) {
      sigInventory = next.sigInventory;
    } else if (
      shouldPreferLocalSigInventoryOverIncoming(baseInv, sigInventory, {
        localUpdatedAt: Number(base.updatedAt || 0),
        incomingUpdatedAt: Number(foundation.updatedAt || 0),
      })
    ) {
      sigInventory = baseInv;
    }
  }
  return normalizeStateForPersistence(
    syncBattleStateWithMembers({
      ...foundation,
      sigInventory,
      sigSalesExcludedIds: next.sigSalesExcludedIds ?? foundation.sigSalesExcludedIds,
      sigSoldOutStampUrl: next.sigSoldOutStampUrl ?? foundation.sigSoldOutStampUrl,
      sigRolling: next.sigRolling ?? foundation.sigRolling,
      sigRollingMeta: next.sigRollingMeta ?? foundation.sigRollingMeta,
      /** obs 텍스트는 localStorage(base) 기준 — 수동 탭 stale 스냅샷이 덮어쓰지 않음 */
      overlaySettings: mergeOverlaySettingsPreservingObsText(baseOs, manualOverlayOs),
      /** 수동 저장은 회전판 상태를 건드리지 않음 */
      rouletteState: foundation.rouletteState,
      updatedAt: Date.now(),
    })
  );
}

export async function saveSigSalesManualStateAsync(
  state: AppState,
  userId?: string | null,
  options?: BuildSigSalesManualApiPatchOptions
): Promise<SaveStateAsyncResult> {
  if (typeof window === "undefined") return { ok: false };
  const next = normalizeStateForPersistence(syncBattleStateWithMembers({ ...state, updatedAt: Date.now() }));
  const baseLocal = loadState(userId);
  const mergedLocal = mergeSigSalesManualIntoLocalState(baseLocal || next, next, options);
  writeBroadcastStateSnapshot(mergedLocal, userId);
  try {
    const patch = buildSigSalesManualApiPatch(next, userId, options);
    return await enqueueServerSave(JSON.stringify(patch), userId, mergedLocal);
  } catch {
    return { ok: false };
  }
}

const loadStateInflight = new Map<string, Promise<LoadStateFromApiResult>>();

let warnedMemoryStateBackend = false;

/** 직전 `/api/state` GET 메타 — admin 동기화 배지가 실제 영속 저장소 응답인지 판별 */
export type StateApiFetchMeta = {
  ok: boolean;
  httpStatus: number;
  storage: string | null;
  notModified: boolean;
};

let lastStateApiFetchMeta: StateApiFetchMeta | null = null;

function recordStateApiFetchMeta(meta: StateApiFetchMeta): void {
  lastStateApiFetchMeta = meta;
}

export function getLastStateApiFetchMeta(): StateApiFetchMeta | null {
  return lastStateApiFetchMeta;
}

/** MySQL-only EC2도 헤더값 `redis`(영속 KV 경로) · mysql-rev 를 정상으로 본다 */
export function isPersistentStateStorageHeader(storage: string | null | undefined): boolean {
  if (!storage) return false;
  const s = storage.toLowerCase();
  return s === "redis" || s === "mysql" || s === "mysql-rev";
}

export function isStateServerSyncVerified(
  meta: StateApiFetchMeta | null | undefined,
  hasBody: boolean
): boolean {
  if (!meta?.ok) return false;
  if (!isPersistentStateStorageHeader(meta.storage)) return false;
  return hasBody || meta.notModified;
}

export type LoadStateFromApiResult = {
  state: AppState | null;
  meta: StateApiFetchMeta;
};

function stateFetchResult(state: AppState | null, meta: StateApiFetchMeta): LoadStateFromApiResult {
  recordStateApiFetchMeta(meta);
  return { state, meta };
}

function maybeWarnMemoryStateBackend(res: Response): void {
  if (typeof window === "undefined" || warnedMemoryStateBackend) return;
  if (res.headers.get("x-broadcast-state-storage") !== "memory") return;
  const h = window.location.hostname;
  if (h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".local")) return;
  warnedMemoryStateBackend = true;
  console.warn(
    "[방송 정산] 서버가 상태를 메모리에만 두고 있습니다. DATABASE_URL(MySQL) 또는 UPSTASH_REDIS_* 를 설정하거나 인스턴스를 1개로 맞추세요."
  );
}

export type LoadStateFromApiOptions = {
  /** 클라이언트가 이미 가진 `updatedAt` — 서버가 같거나 오래되면 304(본문 없음) */
  ifUpdatedSince?: number;
  /** true면 since 무시·캐시 버스터로 전체 본문 수신(OBS 새로고침·pageshow) */
  forceFull?: boolean;
  /** admin 초기 hydrate — 백업·23MB daily-log enrich 생략(서버 fast=1) */
  fast?: boolean;
  /** OBS·오버레이: 서버가 축소 JSON 반환 (`overlay` | `overlay-donors` | `sig-sales`) */
  pick?: StateApiPick;
};

export async function loadStateFromApiWithMeta(
  userId?: string,
  options?: LoadStateFromApiOptions
): Promise<LoadStateFromApiResult> {
  /** forceFull(리롤·OBS 새로고침)은 dedupe 제외 — 동시 요청이 구 스냅샷을 공유하는 회귀 방지 */
  if (!options?.forceFull) {
    const dedupeKey = `${userId ?? "__cookie__"}:${options?.ifUpdatedSince ?? 0}:${options?.pick ?? "full"}:${options?.fast ? "fast" : "std"}`;
    const existing = loadStateInflight.get(dedupeKey);
    if (existing) return existing;
    const created = doLoadStateFromApi(userId, options);
    loadStateInflight.set(dedupeKey, created);
    created.finally(() => {
      if (loadStateInflight.get(dedupeKey) === created) loadStateInflight.delete(dedupeKey);
    });
    return created;
  }
  return doLoadStateFromApi(userId, options);
}

export async function loadStateFromApi(
  userId?: string,
  options?: LoadStateFromApiOptions
): Promise<AppState | null> {
  const r = await loadStateFromApiWithMeta(userId, options);
  return r.state;
}

async function doLoadStateFromApi(
  userId?: string,
  options?: LoadStateFromApiOptions
): Promise<LoadStateFromApiResult> {
  try {
    const since = options?.forceFull ? 0 : Number(options?.ifUpdatedSince || 0);
    const q = new URLSearchParams();
    /** since 조회에도 `_t` 를 붙여 Cloudflare/중간 캐시가 옛 304 를 재사용하지 않게 한다.
     *  (후원자 리스트 창: 새로고침만 되고 자동 갱신이 안 되던 원인) */
    q.set("_t", String(Date.now()));
    if (since > 0) q.set("since", String(Math.floor(since)));
    if (userId) {
      q.set("user", userId);
      /** `/api/state` 가 `u` 만 받는 프록시·구버전 호환 */
      q.set("u", userId);
    }
    if (options?.pick) q.set("pick", options.pick);
    if (options?.fast) q.set("fast", "1");
    /** `userId` 있으면 URL로 사용자 특정 → 쿠키 불필요(OBS·브라우저 소스는 쿠키 없음). 없으면 관리자 세션 쿠키로 조회 */
    const credentials = userId ? "omit" : "include";
    const timeoutMs = options?.fast ? 35_000 : options?.forceFull ? 45_000 : 12_000;
    const signal =
      typeof AbortSignal !== "undefined" &&
      typeof (AbortSignal as unknown as { timeout?: (ms: number) => AbortSignal }).timeout === "function"
        ? (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout(timeoutMs)
        : undefined;
    const res = await fetch(`/api/state?${q.toString()}`, { cache: "no-store", credentials, signal });
    const storageHdr = res.headers.get("x-broadcast-state-storage");
    if (res.status === 401) {
      notifyAdminSessionExpired();
      return stateFetchResult(null, { ok: false, httpStatus: 401, storage: storageHdr, notModified: false });
    }
    if (res.status === 304) {
      return stateFetchResult(null, { ok: true, httpStatus: 304, storage: storageHdr, notModified: true });
    }
    if (!res.ok) {
      return stateFetchResult(null, { ok: false, httpStatus: res.status, storage: storageHdr, notModified: false });
    }
    maybeWarnMemoryStateBackend(res);
    const text = await res.text();
    if (!text.trim()) {
      return stateFetchResult(null, { ok: false, httpStatus: res.status, storage: storageHdr, notModified: false });
    }
    let data: AppState;
    try {
      data = JSON.parse(text) as AppState;
    } catch {
      return stateFetchResult(null, { ok: false, httpStatus: res.status, storage: storageHdr, notModified: false });
    }
    if (isDonorRankingsPickPartial(data)) {
      const base = defaultState();
      data = { ...base, ...data } as AppState;
    } else if (options?.pick === STATE_PICK_OBS_TEXT) {
      data = {
        ...defaultState(),
        updatedAt: Number(data.updatedAt || 0),
        overlaySettings:
          data.overlaySettings && typeof data.overlaySettings === "object"
            ? data.overlaySettings
            : {},
      } as AppState;
    } else if (isOverlayPickPartial(data)) {
      let base = defaultState();
      if (typeof window !== "undefined") {
        const local = loadState(userId);
        if (local && hasMeaningfulMemberRoster(local)) {
          base = local;
        } else if (
          options?.pick === STATE_PICK_SIG_SALES &&
          local &&
          hasMeaningfulBroadcastData(local)
        ) {
          base = local;
        }
      }
      const patchOs =
        data.overlaySettings && typeof data.overlaySettings === "object"
          ? data.overlaySettings
          : {};
      const baseOs =
        base.overlaySettings && typeof base.overlaySettings === "object"
          ? base.overlaySettings
          : {};
      data = {
        ...base,
        ...data,
        overlaySettings: { ...baseOs, ...patchOs },
        generalTimer: mergeGeneralTimerPreferEffective(base.generalTimer, (data as AppState).generalTimer),
        matchTimer: mergeGeneralTimerPreferEffective(
          base.matchTimer ?? base.generalTimer,
          (data as AppState).matchTimer ?? (data as AppState).generalTimer
        ),
        rouletteState: {
          ...base.rouletteState,
          ...(data.rouletteState && typeof data.rouletteState === "object" ? data.rouletteState : {}),
        },
      } as AppState;
      /** pick 응답에 멤버가 비었거나 placeholder 면 로컬 실멤버를 유지 */
      if (
        hasMeaningfulMemberRoster(base) &&
        (!Array.isArray(data.members) ||
          data.members.length === 0 ||
          isDefaultPlaceholderMemberList(data.members))
      ) {
        data.members = base.members;
        data.memberPositions = base.memberPositions;
        data.memberPositionMode = base.memberPositionMode;
        data.rankPositionLabels = base.rankPositionLabels;
      }
      /** pick 응답 donors 가 비었는데 로컬·베이스에 후원이 있으면 유지 (폴링·OBS 깜빡임·0원 초기화 방지)
       *  단, incoming 의 settlementResetAt 이 베이스보다 최신일 경우: 정산 리셋 의도이므로 베이스 과거 후원 되살리지 않음 */
      const patchDonors = normalizeDonorsArray(data.donors);
      const baseDonors = normalizeDonorsArray(base.donors);
      const incomingResetAt = Number((data as { settlementResetAt?: number }).settlementResetAt || 0);
      const baseResetAt = Number((base as { settlementResetAt?: number }).settlementResetAt || 0);
      const skipResetHeal = incomingResetAt > baseResetAt;
      if (
        !skipResetHeal &&
        baseDonors.length > 0 &&
        (patchDonors.length === 0 || wouldShrinkDonationData(base, data as AppState))
      ) {
        data.donors = baseDonors;
        if (totalCombined(data as AppState) < totalCombined(base)) {
          /** 서버(짧은) 로스터가 정본 — last-good 로 삭제 멤버를 되살리지 않고 금액만 보강 */
          data.members = mergeMemberRosterPreservingAmounts(
            base.members || [],
            (data as AppState).members || []
          );
        }
      }
    }
    if (data && data.members) {
      data.members = (() => { const v = ensureMembers(data.members); return v.length > 0 ? v : defaultMembers().map(normalizeMember); })();
      data.memberPositions = normalizeMemberPositions((data as AppState).memberPositions, data.members);
      data.memberPositionMode = normalizeMemberPositionMode((data as AppState).memberPositionMode);
      data.memberRankingMetric = normalizeMemberRankingMetric((data as AppState).memberRankingMetric);
      data.memberCustomCells = normalizeMemberCustomCells((data as AppState).memberCustomCells);
      data.memberCustomHeaderLabel = normalizeMemberCustomHeaderLabel(
        (data as AppState).memberCustomHeaderLabel
      );
      const rawRankCustomCells = (data as AppState).rankCustomCells;
      data.rankCustomCells = Array.isArray(rawRankCustomCells)
        ? rawRankCustomCells.map((v) => String(v ?? ""))
        : [];
      data.customCellMode = (data as AppState).customCellMode === "member" ? "member" : (data as AppState).customCellMode === "rank" ? "rank" : undefined;
      data.rankPositionLabels = fitRankPositionLabelsToMemberCount(
        (data as AppState).rankPositionLabels,
        data.members.length
      );
      data.fixedPositionMemberIds = normalizeFixedPositionMemberIds(
        (data as AppState).fixedPositionMemberIds,
        data.members
      );
      data.contributionExcludedMemberIds = normalizeContributionExcludedMemberIds(
        (data as AppState).contributionExcludedMemberIds,
        data.members
      );
      data.donorRankingsTheme = normalizeDonorRankingsTheme((data as AppState).donorRankingsTheme);
      data.donorRankingsFullTheme = normalizeDonorRankingsFullTheme((data as AppState).donorRankingsFullTheme);
      data.donorRankingsPresets = normalizeDonorRankingsPresets((data as AppState).donorRankingsPresets);
      data.donorRankingsPresetId = typeof (data as AppState).donorRankingsPresetId === "string" && (data as AppState).donorRankingsPresetId
        ? (data as AppState).donorRankingsPresetId
        : undefined;
      data.donors = normalizeDonorsArray(data.donors);
      data.donorsFormat = normalizeDonorsFormat((data as AppState).donorsFormat);
      data.contributionFormula = normalizeContributionFormula((data as AppState).contributionFormula);
      data.contributionLogs = normalizeContributionLogsArray((data as AppState).contributionLogs);
      /** pick/병합 후 donors·기여도 로그 대비 members 합계가 비면 엑셀표만 0 — 여기서 맞춤 */
      if (data.donors.length > 0 || data.contributionLogs.length > 0) {
        data = syncMemberTotalsFromDonors(data);
      }
      data.restroomLogs = Array.isArray((data as AppState).restroomLogs)
        ? ((data as AppState).restroomLogs as RestroomLog[])
            .filter((x) => x && typeof x === "object")
            .map((x) => ({
              id: String((x as RestroomLog).id || `rl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
              memberId: String((x as RestroomLog).memberId || ""),
              amount: Math.max(0, Math.floor(Number((x as RestroomLog).amount || 0))),
              delta: (x as RestroomLog).delta === -1 ? -1 : 1,
              note: typeof (x as RestroomLog).note === "string" ? (x as RestroomLog).note : "",
              at: Number.isFinite(Number((x as RestroomLog).at)) ? Math.floor(Number((x as RestroomLog).at)) : Date.now(),
            }))
        : [];
      data.territoryLogs = normalizeTerritoryLogs((data as AppState).territoryLogs);
    data.deletedTerritoryLogIds = mergeDeletedTerritoryLogIds(
      (data as AppState).deletedTerritoryLogIds,
      []
    );
      data.forbiddenWords = data.forbiddenWords || [];
      data.missions = ensureMissionItems(data.missions);
      data.sigInventory = normalizeSigInventory((data as AppState).sigInventory);
      data.sigSoldOutStampUrl = normalizeSigImageUrlStored((data as AppState).sigSoldOutStampUrl);
      data.sigSalesMemberPresets =
        (data as AppState).sigSalesMemberPresets && typeof (data as AppState).sigSalesMemberPresets === "object"
          ? Object.fromEntries(
              Object.entries((data as AppState).sigSalesMemberPresets as Record<string, unknown>)
                .map(([memberId, ids]) => [
                  memberId,
                  Array.isArray(ids) ? ids.map((x) => String(x)).filter(Boolean) : [],
                ])
            )
          : {};
      data.sigSalesExcludedIds = normalizeSigSalesExcludedIds((data as AppState).sigSalesExcludedIds);
      data.donationSyncMode =
        (data as AppState).donationSyncMode === "highSociety"
          ? "none"
          : (data as AppState).donationSyncMode === "none" ||
              (data as AppState).donationSyncMode === "mealBattle" ||
              (data as AppState).donationSyncMode === "sigMatch" ||
              (data as AppState).donationSyncMode === "sigSales"
            ? (data as AppState).donationSyncMode
            : "mealBattle";
      data.sigMatch = data.sigMatch && typeof data.sigMatch === "object" ? data.sigMatch : {};
      data.mealBattle = normalizeMealBattle((data as AppState).mealBattle);
      data.mealMatch = data.mealMatch && typeof data.mealMatch === "object" ? data.mealMatch : {};
      const validSigMemberIdsApi = new Set<string>(
        (data.members as Member[])
          .filter(
            (m) =>
              !Boolean(m.operating) &&
              !/운영비/i.test(String(m.name || "")) &&
              !/운영비/i.test(String((data.memberPositions as Record<string, string> | undefined)?.[m.id] || ""))
          )
          .map((m) => m.id)
      );
      data.sigMatchSettings = {
        isActive: Boolean(data.sigMatchSettings?.isActive),
        targetCount: Number.isFinite(data.sigMatchSettings?.targetCount)
          ? Math.max(1, Math.floor(data.sigMatchSettings!.targetCount))
          : 100,
        title: typeof data.sigMatchSettings?.title === "string" && data.sigMatchSettings.title.trim()
          ? data.sigMatchSettings.title
          : "시그 대전",
        keyword: typeof data.sigMatchSettings?.keyword === "string" ? data.sigMatchSettings.keyword : "시그",
        signatureAmounts: Array.isArray(data.sigMatchSettings?.signatureAmounts)
          ? data.sigMatchSettings.signatureAmounts
              .map((x: unknown) => Number(x))
              .filter((x: number) => Number.isFinite(x) && x > 0)
          : [77, 100, 333],
        scoringMode:
          data.sigMatchSettings?.scoringMode === "amount"
            ? "amount"
            : data.sigMatchSettings?.scoringMode === "contribution"
              ? "contribution"
              : "count",
        includeZubzub: Boolean((data as AppState).sigMatchSettings?.includeZubzub),
        includeDay777: Boolean((data as AppState).sigMatchSettings?.includeDay777),
        countAllDonations: (() => {
          const raw = (data as AppState).sigMatchSettings?.countAllDonations;
          if (typeof raw === "boolean") return raw;
          return (
            data.sigMatchSettings?.scoringMode === "amount" ||
            data.sigMatchSettings?.scoringMode === "contribution"
          );
        })(),
        incentivePerPoint: Number.isFinite(data.sigMatchSettings?.incentivePerPoint)
          ? Math.max(0, Math.floor(data.sigMatchSettings!.incentivePerPoint))
          : 1000,
        manualAddStep: (() => {
          const raw = (data as AppState).sigMatchSettings?.manualAddStep;
          if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return undefined;
          return Math.floor(raw);
        })(),
        manualDeductStep: (() => {
          const raw = (data as AppState).sigMatchSettings?.manualDeductStep;
          if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return undefined;
          return Math.floor(raw);
        })(),
        sigMatchPools: normalizeSigMatchPools(data.sigMatchSettings?.sigMatchPools, validSigMemberIdsApi),
        participantMemberIds: normalizeSigMatchParticipantIds(
          (data as AppState).sigMatchSettings?.participantMemberIds,
          validSigMemberIdsApi
        ),
        participantFilterActive: Boolean((data as AppState).sigMatchSettings?.participantFilterActive),
        donationLinks: normalizeSigMatchDonationLinks(
          (data as AppState).sigMatchSettings?.donationLinks,
          validSigMemberIdsApi
        ),
        donationCountFromAt: normalizeSigMatchDonationCountFromAt(
          (data as AppState).sigMatchSettings?.donationCountFromAt
        ),
        overlayTimerDurationSec: Number.isFinite((data as AppState).sigMatchSettings?.overlayTimerDurationSec)
          ? Math.max(0, Math.min(24 * 60 * 60, Math.floor((data as AppState).sigMatchSettings!.overlayTimerDurationSec as number)))
          : 180,
        overlayTimerEndAt: Number.isFinite((data as AppState).sigMatchSettings?.overlayTimerEndAt)
          ? Math.max(0, Math.floor(Number((data as AppState).sigMatchSettings!.overlayTimerEndAt)))
          : null,
        overlayTimerScalePct: (() => {
          const n = Number((data as AppState).sigMatchSettings?.overlayTimerScalePct);
          if (!Number.isFinite(n)) return 100;
          return Math.max(60, Math.min(250, Math.round(n)));
        })(),
        overlayTimerColor: (() => {
          const raw = typeof (data as AppState).sigMatchSettings?.overlayTimerColor === "string"
            ? String((data as AppState).sigMatchSettings!.overlayTimerColor).trim()
            : "";
          return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw) ? raw : "";
        })(),
        overlayTimerBgColor: (() => {
          const raw = typeof (data as AppState).sigMatchSettings?.overlayTimerBgColor === "string"
            ? String((data as AppState).sigMatchSettings!.overlayTimerBgColor).trim()
            : "";
          if (raw === "transparent") return "transparent";
          return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw) ? raw : "";
        })(),
        rulesText:
          typeof (data as AppState).sigMatchSettings?.rulesText === "string"
            ? String((data as AppState).sigMatchSettings!.rulesText).trim()
            : "",
        rulesFontSize: (() => {
          const n = Number((data as AppState).sigMatchSettings?.rulesFontSize);
          if (!Number.isFinite(n)) return 16;
          return Math.max(10, Math.min(36, Math.round(n)));
        })(),
        donationTableOptions: normalizeDonationTableColumnsOptions(
          (data as AppState).sigMatchSettings?.donationTableOptions
        ),
        vsDesign: normalizeVsDesign((data as AppState).sigMatchSettings?.vsDesign),
      };
      data.rouletteState = normalizeRouletteState((data as AppState).rouletteState);
      data.mealMatchSettings = normalizeMealMatchSettings((data as AppState).mealMatchSettings);
    data.highSocietySettings = normalizeHighSocietySettings(
      (data as AppState).highSocietySettings
    );
    {
      const hsValidIds = new Set(
        resolveHighSocietySeatMembers(
          data.members || [],
          data.highSocietySettings
        ).map((m) => m.id)
      );
      data.highSocietySettings = {
        ...data.highSocietySettings,
        donationLinks: normalizeHighSocietyDonationLinks(
          data.highSocietySettings?.donationLinks,
          hsValidIds
        ),
      };
    }
      data.generalTimer = normalizeTimerState((data as AppState).generalTimer);
      data.matchTimer = normalizeTimerState(
        (data as AppState).matchTimer ?? (data as AppState).generalTimer
      );
      data.matchTimerEnabled = normalizeMatchTimerEnabled((data as AppState).matchTimerEnabled);
      data.timerDisplayStyles = normalizeTimerDisplayStyles((data as AppState).timerDisplayStyles);
      data.donorRankingsOverlayConfig = normalizeDonorRankingsOverlayConfig((data as AppState).donorRankingsOverlayConfig);
    data.donorRankingsFullOverlayConfig = normalizeDonorRankingsOverlayConfig(
      (data as AppState).donorRankingsFullOverlayConfig
    );
      data.donationListsOverlayConfig = normalizeDonationListsOverlayConfig((data as AppState).donationListsOverlayConfig);
      data.sigRolling = normalizeSigRolling((data as AppState).sigRolling);
      data.sigRollingMeta = normalizeSigRollingMeta((data as AppState).sigRollingMeta);
      data.overlayPresets = normalizeOverlayPresetsMedia(
        Array.isArray(data.overlayPresets)
          ? data.overlayPresets
          : Array.isArray(data.overlaySettings?.presets)
            ? data.overlaySettings?.presets
            : []
      );
      const synced = syncBattleStateWithMembers(data as AppState);
      const toPersist = preserveLocalMeaningfulRoster(synced, userId);
      if (options?.pick === STATE_PICK_OBS_TEXT) {
        return stateFetchResult(toPersist, {
          ok: true,
          httpStatus: res.status,
          storage: storageHdr,
          notModified: false,
        });
      }
      if (typeof window !== "undefined") {
        try {
          if (isServerAuthoritativeBroadcastState()) {
            writeBroadcastStateSnapshot(toPersist, userId);
          } else {
            const existing = loadState(userId);
            if (!shouldAvoidOverwritingLocalStateWithRemote(existing, toPersist)) {
              writeBroadcastStateSnapshot(toPersist, userId);
            }
          }
        } catch {}
      }
      return stateFetchResult(toPersist, {
        ok: true,
        httpStatus: res.status,
        storage: storageHdr,
        notModified: false,
      });
    }
    return stateFetchResult(null, {
      ok: false,
      httpStatus: res.status,
      storage: storageHdr,
      notModified: false,
    });
  } catch {
    return stateFetchResult(null, { ok: false, httpStatus: 0, storage: null, notModified: false });
  }
}

export type MergeDonorsForMultiTabSaveOptions = {
  incomingUpdatedAt?: number;
  existingUpdatedAt?: number;
  /** 관리자 후원 삭제 등 — 서버 병합으로 삭제분을 되살리지 않음 */
  donorsAuthoritative?: boolean;
};

/** 동일 id 집합에서 memberId·금액·메시지 등 내용 차이 */
export function donorsListContentDiffers(
  a: Donor[] | undefined,
  b: Donor[] | undefined
): boolean {
  const an = normalizeDonorsArray(a);
  const bn = normalizeDonorsArray(b);
  if (an.length !== bn.length) return true;
  const bMap = new Map(bn.map((d) => [String(d.id), d]));
  return an.some((ld) => {
    const rd = bMap.get(String(ld.id));
    if (!rd) return true;
    return (
      String(rd.memberId || "") !== String(ld.memberId || "") ||
      Math.round(Number(rd.amount) || 0) !== Math.round(Number(ld.amount) || 0) ||
      String(rd.message || "").trim() !== String(ld.message || "").trim() ||
      Boolean(rd.donationExcluded) !== Boolean(ld.donationExcluded) ||
      rd.hsTerritoryExcluded !== ld.hsTerritoryExcluded ||
      String(rd.hsPushDir || "") !== String(ld.hsPushDir || "") ||
      Boolean(rd.groupSplit) !== Boolean(ld.groupSplit) ||
      Boolean(rd.groupSplitSource) !== Boolean(ld.groupSplitSource)
    );
  });
}

/** 건수·금액 동일, memberId만 바뀐 재배치 — union 시 구 배치로 되돌아가면 안 됨 */
export function isDonorListMemberReassignment(
  incoming: Donor[] | undefined,
  existing: Donor[] | undefined
): boolean {
  const inc = normalizeDonorsArray(incoming);
  const ex = normalizeDonorsArray(existing);
  if (inc.length === 0 || inc.length !== ex.length) return false;
  const exMap = new Map(ex.map((d) => [String(d.id), d]));
  let memberChanges = 0;
  for (const d of inc) {
    const prev = exMap.get(String(d.id));
    if (!prev) return false;
    if (Math.round(Number(prev.amount) || 0) !== Math.round(Number(d.amount) || 0)) return false;
    if (String(prev.memberId || "") !== String(d.memberId || "")) memberChanges += 1;
  }
  return memberChanges > 0;
}

function unionDonorsById(existing: Donor[], incoming: Donor[]): Donor[] {
  const map = new Map<string, Donor>();
  const put = (d: Donor) => {
    const raw = String(d.id || "");
    const key = donationHubIdentity(raw) || raw;
    if (!key) return;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, d);
      return;
    }
    const prevAt = donorAtEpochMs(prev);
    const nextAt = donorAtEpochMs(d);
    if (nextAt > prevAt) map.set(key, mergeDonorRowFields(d, prev));
    else if (nextAt < prevAt) map.set(key, mergeDonorRowFields(prev, d));
    else map.set(key, mergeDonorRowFields(d, prev));
  };
  for (const d of existing) put(d);
  for (const d of incoming) put(d);
  return Array.from(map.values()).sort((a, b) => donorAtEpochMs(b) - donorAtEpochMs(a));
}

/**
 * 여러 브라우저/탭이 동시에 저장할 때 오래된 탭이 후원 목록을 덮어쓰는 것을 완화합니다.
 * - 라이브 방송: 명시적 삭제(`donorsAuthoritative`)·정산 리셋 외에는 id union — 후원 누락·자동 초기화 방지.
 * - incoming에 새 id가 있으면 기존과 병합(최신 at 우선).
 * - `incomingUpdatedAt` 이 서버보다 오래되면 삭제·추가 모두 무시(existing 유지).
 */
export function mergeDonorsForMultiTabSave(
  incoming: Donor[],
  existing: Donor[] | undefined,
  opts?: MergeDonorsForMultiTabSaveOptions
): Donor[] {
  const incomingAt = Number(opts?.incomingUpdatedAt || 0);
  const existingAt = Number(opts?.existingUpdatedAt || 0);
  const incomingStale = incomingAt > 0 && existingAt > 0 && incomingAt < existingAt;

  if (!existing || existing.length === 0) return incoming;
  if (incoming.length === 0) {
    if (opts?.donorsAuthoritative && !incomingStale) return incoming;
    return existing;
  }

  if (incomingStale) return existing;

  if (opts?.donorsAuthoritative) {
    return [...incoming].sort((a, b) => b.at - a.at);
  }

  return unionDonorsById(existing, incoming);
}

/** React·ref·LS 등 여러 소스 donors 를 id union */
export function resolveRichestDonorsFromSources(
  sources: Array<Donor[] | null | undefined>,
  opts?: { incomingUpdatedAt?: number; existingUpdatedAt?: number }
): Donor[] {
  let merged: Donor[] = [];
  for (const source of sources) {
    const norm = normalizeDonorsArray(source);
    if (norm.length === 0) continue;
    merged =
      merged.length === 0
        ? norm
        : mergeDonorsForMultiTabSave(merged, norm, {
            incomingUpdatedAt: opts?.incomingUpdatedAt ?? 0,
            existingUpdatedAt: opts?.existingUpdatedAt ?? 0,
          });
  }
  return merged;
}

/** 단순 n건 삭제 fast-path — incoming id 가 100% existing id 부분집합이고 1~10건 사이 소규모 삭제면 무조건 shrink 로 간주 */
function isSimpleSmallDonorShrink(incomingNorm: Donor[], existingNorm: Donor[]): boolean {
  const removedCount = existingNorm.length - incomingNorm.length;
  if (removedCount <= 0 || removedCount > 10) return false;
  if (incomingNorm.length === 0) return removedCount <= 10;
  const existingIds = new Set(existingNorm.map((d) => String(d.id || "")).filter(Boolean));
  if (existingIds.size === 0) return false;
  return incomingNorm.every((d) => {
    const id = String(d.id || "").trim();
    return Boolean(id) && existingIds.has(id);
  });
}

/**
 * 수동 삭제처럼 incoming 이 existing 의 부분집합이고 시각이 앞설 때만 true.
 * 합산 추가(신규 id)·투네와 경합 시에는 false → 서버는 replace 대신 union.
 * v2: donorListVersion 이 양쪽 모두 있으면 O(1) version 비교로 early return —
 *   incoming 이 bump 되었으면 shrink 의도한 것으로 간주 true · 구 버전이 신 버전 덮으려 하면 false.
 * ✅ 2026-09-13 A-1 Fix: "multi-donor 6→2 shrink SQL wipe Bug"
 *   기존: isSimpleSmallDonorShrink (removedCount ≤ 10 허용) 통과시 무조건 return true →
 *         관리자 실수로 6명 중 4명 일괄 삭제한 경우도 "의도적 shrink" 로 오판정되어
 *         서버 union 복구가 차단 → 4명 후원 데이터 영구 유실.
 *   Fix: ① 단일 donor 삭제 (removedCount === 1) 만 shrink 로 간주.
 *        ② 다중 donor 삭제 (removedCount > 1) 는 절대 의도적 shrink 로 보지 않음 →
 *           서버에서 union 복구 수행 → 데이터 유실 0%
 */
export function isIntentionalDonorListShrink(
  incoming: Donor[] | undefined,
  existing: Donor[] | undefined,
  incomingUpdatedAt = 0,
  existingUpdatedAt = 0,
  incomingDonorListVersion?: number,
  existingDonorListVersion?: number
): boolean {
  const inV = Number(incomingDonorListVersion || 0);
  const exV = Number(existingDonorListVersion || 0);
  if (inV > 0 && exV > 0) {
    /** incoming 이 명시적 bump +1 이상 → 의도적 shrink */
    if (inV > exV) return true;
    /** incoming 버전이 더 낮음(구 스냅) → 의도적 shrink 로 간주하지 않음 */
    if (inV < exV) return false;
  }
  const incomingNorm = normalizeDonorsArray(incoming);
  const existingNorm = normalizeDonorsArray(existing);
  if (existingNorm.length === 0) return false;
  if (incomingNorm.length >= existingNorm.length) return false;

  const removedCount = existingNorm.length - incomingNorm.length;

  if (isSimpleSmallDonorShrink(incomingNorm, existingNorm)) {
    const inAt = Number(incomingUpdatedAt || 0);
    const exAt = Number(existingUpdatedAt || 0);
    if (inAt > 0 && exAt > 0 && inAt < exAt - 60_000) return false;
    /** ✅ A-1 Fix 추가: removedCount === 1 (단일 삭제) 일때만 의도적 shrink 로 인정.
     *  removedCount > 1 이면 관리자 실수나 저장소 race 이므로 union 복구 시행 */
    if (removedCount === 1) return true;
    return false;
  }

  if (removedCount > 1) return false;
  const existingIds = new Set(existingNorm.map((d) => String(d.id || "")).filter(Boolean));
  const incomingIds = incomingNorm.map((d) => String(d.id || "")).filter(Boolean);
  if (incomingIds.some((id) => !existingIds.has(id))) return false;
  if (incomingIds.some((id) => !id)) return false;
  const inAt = Number(incomingUpdatedAt || 0);
  const exAt = Number(existingUpdatedAt || 0);
  if (inAt > 0 && exAt > 0 && inAt < exAt) return false;
  return true;
}

/** 정산 리셋은 at < resetAt 인 후원을 남기지 않는다. (시계 오차만 500ms 는 ingest discard 쪽) */
const SETTLEMENT_RESET_DONOR_GRACE_MS = 0;

/**
 * Donor.at 필드 (number | string | undefined) 를 항상 유효한 epoch ms 로 정규화.
 *
 * 우선순위:
 *   1. raw number (epoch ms) — Number.isFinite + min threshold 통과 시 그대로
 *   2. numeric string ("1788...") — Number() 캐스팅 후 통과 시
 *   3. ISO 8601 / 타임존 포함 문자열 ("2026-09-02T14:21:06.000Z") — Date.parse
 *   4. KST 로컬 문자열 ("2026. 09. 02. 24:59:34") — parseKstLocalTimestampToMs
 *   5. 전부 실패 → 0 반환 (caller 에서 fallback 처리 책임)
 *
 * 최소 threshold 1_000_000_000_000 (2001-09-09) 이하 값은 유효하지 않은 것으로 간주.
 */
export function donorAtEpochMs(donor: { at?: number | string }): number {
  const raw = donor.at;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1_000_000_000_000 ? Math.floor(raw) : 0;
  }
  if (raw === undefined || raw === null) return 0;
  const asNum = Number(raw);
  if (Number.isFinite(asNum) && asNum > 1_000_000_000_000) {
    return Math.floor(asNum);
  }
  const str = String(raw).trim();
  if (!str) return 0;
  const parsedIso = Date.parse(str);
  if (Number.isFinite(parsedIso) && parsedIso > 1_000_000_000_000) {
    return parsedIso;
  }
  const parsedKst = parseKstLocalTimestampToMs(str);
  return Number.isFinite(parsedKst) && parsedKst > 1_000_000_000_000 ? parsedKst : 0;
}

/**
 * 일일 로그·브라우저 복구 시 리셋 이전 at 이면 서버 저장 직후 전부 걸림.
 * 의도적 복구에서는 reset 이후로 at 을 올려 엑셀·후원순위에 반영되게 한다.
 * ✅ 2026-09-13 A-2 Fix: "settlement rebump 미상승 Bug"
 *  Problem: donorAtEpochMs 는 최소 유효성 threshold 1_000_000_000_000 미만 at을 0 반환 →
 *           TC/레거시 엑셀 데이터의 작은 숫자 at (5000 등) 은 donorAtEpochMs = 0 이 되고
 *           `at <= 0` early return 으로 bump 로직 진입 자체가 차단 → bumped[0].at = 5000 그대로 유지 →
 *           filterDonorsAfterSettlementReset 에서 5000 < 7000 (resetAt-3000) 이라 필터링 → donor 유실 Bug
 *  Fix: donorAtEpochMs = 0 나왔을때 A-2 normalize 와 동일 정책으로 **원본 at 필드가 명시적 양수 유한숫자인지 2차 확인**
 *       → 유효하면 그 at 을 가지고 threshold 비교 · bump 실행
 */
export function rebumpDonorsPastSettlementReset(
  donors: Donor[] | undefined,
  settlementResetAt: number
): Donor[] {
  const resetAt = Number(settlementResetAt || 0);
  const normalized = normalizeDonorsArray(donors);
  if (!resetAt) return normalized;
  const threshold = resetAt - SETTLEMENT_RESET_DONOR_GRACE_MS;
  let seq = 0;
  return normalized.map((d) => {
    const rawD = d.at as unknown as number | string | undefined | null;
    let at = donorAtEpochMs(d);
    /** ✅ A-2 Fix 추가: donorAtEpochMs 가 유효성 threshold 미만으로 0 반환했을 경우
     *  원본 at 이 명시적으로 Number.isFinite + 양수면 유지 (TC 단위테스트 · 레거시 엑셀 복구 데이터 보존) */
    if (!at) {
      const numericAt =
        typeof rawD === "number" ? rawD :
        (typeof rawD === "string" && rawD.trim()) ? Number(rawD.trim()) : NaN;
      if (Number.isFinite(numericAt) && numericAt > 0) {
        at = Math.floor(numericAt);
      }
    }
    if (!Number.isFinite(at) || at <= 0 || at >= threshold) return d;
    const bumped = resetAt + seq;
    seq += 1;
    return { ...d, at: bumped };
  });
}

/** ✅ 2026-09-13 A-2 Fix 추가: filterDonorsAfterSettlementReset 에도 동일 donorAtEpochMs fallback 적용
 *  TC 작은 at 숫자도 필터 통과시켜 정상적으로 donor 수 유지되도록 (rebump 를 거치지 않고 직접 호출되는 경우 대응) */
const _resolveAtForSettlement = (d: { at?: number | string }): number => {
  const at = donorAtEpochMs(d);
  if (at) return at;
  const numericAt =
    typeof d.at === "number" ? d.at :
    (typeof d.at === "string" && d.at.trim()) ? Number(d.at.trim()) : NaN;
  return Number.isFinite(numericAt) && numericAt > 0 ? Math.floor(numericAt) : 0;
};

/** 정산 리셋 이후 구 탭·다른 PC가 실어낸 후원(at < reset) 제거.
 * 시각이 없거나 0 이면 리셋 이전으로 본다.
 * normalizeDonorsArray 가 빈 at 에 Date.now() 를 넣기 전에 원본 at 으로 판정한다. */
export function filterDonorsAfterSettlementReset(
  donors: Donor[] | undefined,
  settlementResetAt: number
): Donor[] {
  const resetAt = Number(settlementResetAt || 0);
  const raw = Array.isArray(donors) ? donors : [];
  if (!resetAt) return normalizeDonorsArray(raw);
  const threshold = resetAt - SETTLEMENT_RESET_DONOR_GRACE_MS;
  const kept = raw.filter((d) => {
    if (!d || typeof d !== "object") return false;
    const at = _resolveAtForSettlement(d);
    if (!Number.isFinite(at) || at <= 0) return false;
    return at >= threshold;
  });
  return normalizeDonorsArray(kept);
}

/**
 * 자동 보정(시각 복구·나누기·방송 종료 스냅샷)용 rebump.
 * `original` 에서 이미 리셋 이전이던 행은 버리고, 원래 리셋 이후였던 행만 rebump 한다.
 * 옛 탭이 들고 있던 구 후원을 리셋 이후 시각으로 되살리지 않게 한다.
 */
export function rebumpOnlyPostResetDonors(
  original: Donor[] | undefined,
  next: Donor[] | undefined,
  settlementResetAt: number
): Donor[] {
  const resetAt = Number(settlementResetAt || 0);
  const normalizedNext = normalizeDonorsArray(next);
  if (!resetAt) return normalizedNext;
  const threshold = resetAt - SETTLEMENT_RESET_DONOR_GRACE_MS;
  const preResetIds = new Set(
    normalizeDonorsArray(original)
      .filter((d) => {
        const at = _resolveAtForSettlement(d);
        return Number.isFinite(at) && at > 0 && at < threshold;
      })
      .map((d) => String(d.id))
  );
  return rebumpDonorsPastSettlementReset(
    normalizedNext.filter((d) => !preResetIds.has(String(d.id))),
    resetAt
  );
}

/** 정산 리셋 시각보다 앞선 후원은 시간을 고쳐 되살리지 않고 뺀다. */
export function applySettlementResetDonorPipeline(
  donors: Donor[] | undefined,
  settlementResetAt: number,
  _opts?: { allowFullWipe?: boolean; intentionalClearAt?: number }
): Donor[] {
  const resetAt = Number(settlementResetAt || 0);
  const normalized = normalizeDonorsArray(donors);
  if (!resetAt) return normalized;
  return filterDonorsAfterSettlementReset(normalized, resetAt);
}

/**
 * 서버 정본 모드: UI·세션이 비었는데 서버 스냅샷에 후원이 있으면 반영.
 * 단, 로컬에 settlementResetAt 이 있고 서버 후원이 전부 리셋 이전이면
 * rebump 로 되돌리지 않음(정산 리셋 직후·새로고침 회귀 방지).
 */
export function resolveServerDonorsForEmptyLocal(opts: {
  local: AppState;
  incomingDonors: Donor[] | undefined;
  settlementResetAt?: number;
}): Donor[] | null {
  if (!isServerAuthoritativeBroadcastState()) return null;
  const localDonors = normalizeDonorsArray(opts.local.donors);
  const incomingDonors = normalizeDonorsArray(opts.incomingDonors);
  if (localDonors.length > 0 || incomingDonors.length === 0) return null;
  const localReset = Number(opts.local.settlementResetAt || 0);
  const resetAt = Math.max(Number(opts.settlementResetAt || 0), localReset);
  /** 의도적 정산 리셋(로컬 비움+stamp): 구 후원 rebump 금지 — 리셋 이후 건만 수용 */
  if (localReset > 0 && isEmptyBroadcastDonationSession(opts.local)) {
    const surviving = filterDonorsAfterSettlementReset(incomingDonors, localReset);
    return surviving.length > 0 ? surviving : null;
  }
  const restored = applySettlementResetDonorPipeline(incomingDonors, resetAt);
  return restored.length > 0 ? restored : null;
}

/** 세션·UI 후원이 비었을 때 서버(또는 union) donors 를 정산 리셋 파이프라인으로 반영 */
export function pickAuthoritativeDonorsForEmptySession(
  local: AppState,
  serverDonors: Donor[] | undefined,
  mergedDonors?: Donor[] | undefined,
  settlementResetAt?: number
): Donor[] {
  const fromServer = normalizeDonorsArray(serverDonors);
  const fromMerged = normalizeDonorsArray(mergedDonors);
  const bestIncoming = fromServer.length >= fromMerged.length ? fromServer : fromMerged;
  const localDonors = normalizeDonorsArray(local.donors);
  const localReset = Number(local.settlementResetAt || 0);
  const resetAt = Math.max(Number(settlementResetAt || 0), localReset);
  const applyPipeline = (donors: Donor[]) =>
    applySettlementResetDonorPipeline(donors, resetAt);
  /** 의도적 정산 리셋 직후 — 구 후원(at < reset) 을 rebump 해 되살리지 않음 */
  const respectLocalSettlementReset =
    localDonors.length === 0 &&
    localReset > 0 &&
    isEmptyBroadcastDonationSession(local);
  if (respectLocalSettlementReset) {
    return filterDonorsAfterSettlementReset(bestIncoming, localReset);
  }
  /** 서버(MySQL)가 UI보다 많으면 — 읽기 경로, 로컬 축소본으로 덮지 않음 */
  if (bestIncoming.length > localDonors.length) {
    return applyPipeline(bestIncoming);
  }
  if (!isEmptyBroadcastDonationSession(local)) {
    return localDonors.length > 0 ? localDonors : bestIncoming;
  }
  if (bestIncoming.length === 0) return [];
  return applyPipeline(bestIncoming);
}

/**
 * DB→UI 단방향: 서버(MySQL) donors 를 React admin 화면에 반영. POST·브라우저 저장 없음.
 * UI donor 행이 서버보다 적으면 stale member 합계와 무관하게 서버 donors 를 우선한다.
 * `forceReplace`: 화면이 서버보다 많아도(고착) 서버 donors·합계로 맞춤.
 */
export function buildUiStateFromServerDonorPull(
  local: AppState,
  remote: AppState,
  opts?: { forceReplace?: boolean }
): AppState | null {
  const remoteDonors = normalizeDonorsArray(remote.donors);
  if (remoteDonors.length === 0) return null;
  const localDonors = normalizeDonorsArray(local.donors);
  const localReset = Number(local.settlementResetAt || 0);
  const remoteReset = Number(remote.settlementResetAt || 0);
  const resetAt = Math.max(localReset, remoteReset);
  const localIntentionalEmpty =
    localDonors.length === 0 &&
    isEmptyBroadcastDonationSession(local) &&
    (Number(local.intentionalDonationClearAt || 0) > 0 || localReset > 0);

  /** 정산 리셋으로 비운 UI — 리셋 이전 후원은 어떤 forceReplace 로도 되살리지 않음 */
  if (localIntentionalEmpty) {
    const surviving = filterDonorsAfterSettlementReset(remoteDonors, localReset || resetAt);
    if (surviving.length === 0) return null;
    const members = pickMemberRosterPreferNewer(local, remote);
    return syncMemberTotalsFromDonors({
      ...local,
      ...remote,
      members,
      memberPositions: normalizeMemberPositions(
        mergeMemberPositions(local.memberPositions, remote.memberPositions, {
          primaryUpdatedAt: local.memberPositionsUpdatedAt,
          fallbackUpdatedAt: remote.memberPositionsUpdatedAt,
        }),
        members
      ),
      memberPositionsUpdatedAt:
        Math.max(
          Number(local.memberPositionsUpdatedAt || 0),
          Number(remote.memberPositionsUpdatedAt || 0)
        ) || undefined,
      donors: surviving,
      overlayPresets: pickOverlayPresetsPreferCustom(remote.overlayPresets, local.overlayPresets),
      settlementResetAt: Math.max(localReset, remoteReset) || local.settlementResetAt,
      intentionalDonationClearAt:
        surviving.length === 0
          ? Math.max(Number(local.intentionalDonationClearAt || 0), localReset)
          : undefined,
      updatedAt: Math.max(Number(remote.updatedAt || 0), Date.now()),
      donorRankingsUpdatedAt: Math.max(
        Number(local.donorRankingsUpdatedAt || 0),
        Number(remote.donorRankingsUpdatedAt || 0),
        Date.now()
      ),
    });
  }

  const localIds = new Set(localDonors.map((d) => String(d.id || "")));
  const remoteMissingInLocal = remoteDonors.filter((d) => !localIds.has(String(d.id || "")));
  if (
    !opts?.forceReplace &&
    localDonors.length >= remoteDonors.length &&
    localDonors.length > 0 &&
    totalCombined(local) >= totalCombined(remote) &&
    remoteMissingInLocal.length === 0
  ) {
    return null;
  }

  let donors = opts?.forceReplace
    ? filterDonorsAfterSettlementReset(remoteDonors, resetAt || localReset)
    : pickAuthoritativeDonorsForEmptySession(local, remoteDonors, remoteDonors, resetAt);

  if (donors.length === 0) {
    /** 구 후원 rebump로 리셋을 무력화하지 않음 — 생존분 없으면 복구 포기 */
    return null;
  }

  const members = pickMemberRosterPreferNewer(local, remote);
  return syncMemberTotalsFromDonors({
    ...local,
    ...remote,
    members,
    memberPositions: normalizeMemberPositions(
      mergeMemberPositions(local.memberPositions, remote.memberPositions, {
        primaryUpdatedAt: local.memberPositionsUpdatedAt,
        fallbackUpdatedAt: remote.memberPositionsUpdatedAt,
      }),
      members
    ),
    memberPositionsUpdatedAt:
      Math.max(
        Number(local.memberPositionsUpdatedAt || 0),
        Number(remote.memberPositionsUpdatedAt || 0)
      ) || undefined,
    donors,
    overlayPresets: pickOverlayPresetsPreferCustom(remote.overlayPresets, local.overlayPresets),
    settlementResetAt: resetAt || local.settlementResetAt || remote.settlementResetAt,
    updatedAt: Math.max(Number(remote.updatedAt || 0), Date.now()),
    donorRankingsUpdatedAt: Math.max(
      Number(local.donorRankingsUpdatedAt || 0),
      Number(remote.donorRankingsUpdatedAt || 0),
      Date.now()
    ),
  });
}

/** 세션 캐시에 후원·합계가 없음 — 서버 스냅샷을 거부하지 않을 때 */
export function isEmptyBroadcastDonationSession(state: AppState | null | undefined): boolean {
  if (!state) return true;
  return (
    normalizeDonorsArray(state.donors).length === 0 && totalCombined(state) === 0
  );
}

/**
 * 영토·HS·테마 등 비후원 저장이 세션/미리보기에 0원·빈 donors 를 뿌리지 않게
 * 기존 세션의 후원·멤버 금액을 유지한 채 패치 필드를 얹는다.
 */
export function mergeBroadcastSessionPreservingDonations(
  existing: AppState | null | undefined,
  patch: AppState
): AppState {
  if (!existing || isEmptyBroadcastDonationSession(existing)) return patch;
  if (!wouldShrinkDonationData(existing, patch) && !isEmptyBroadcastDonationSession(patch)) {
    return patch;
  }
  const patchResetAt = Number(patch.settlementResetAt || 0);
  const existingResetAt = Number(existing.settlementResetAt || 0);
  const patchClearAt = Number((patch as { intentionalDonationClearAt?: number }).intentionalDonationClearAt || 0);
  const isIntentionalZeroPatch =
    patchResetAt > 0 && patchResetAt > existingResetAt ? true : patchClearAt > 0;
  if (isIntentionalZeroPatch) {
    return {
      ...patch,
      donors: normalizeDonorsArray(patch.donors),
      memberPositions: mergeMemberPositions(patch.memberPositions, existing.memberPositions, {
        primaryUpdatedAt: patch.memberPositionsUpdatedAt,
        fallbackUpdatedAt: existing.memberPositionsUpdatedAt,
        primaryAuthoritative: Boolean(
          (patch as { memberPositionsAuthoritative?: boolean }).memberPositionsAuthoritative
        ),
      }),
      memberPositionsUpdatedAt:
        Math.max(
          Number(patch.memberPositionsUpdatedAt || 0),
          Number(existing.memberPositionsUpdatedAt || 0)
        ) || undefined,
      settlementResetAt: Math.max(patchResetAt, existingResetAt),
      highSocietySettings: patch.highSocietySettings ?? existing.highSocietySettings,
      territoryLogs: Array.isArray(patch.territoryLogs) ? patch.territoryLogs : existing.territoryLogs,
    };
  }
  return {
    ...patch,
    donors: normalizeDonorsArray(existing.donors),
    members: mergeMemberRosterPreservingAmounts(existing.members || [], patch.members || []),
    memberPositions: mergeMemberPositions(existing.memberPositions, patch.memberPositions, {
      primaryUpdatedAt: existing.memberPositionsUpdatedAt,
      fallbackUpdatedAt: patch.memberPositionsUpdatedAt,
    }),
    memberPositionsUpdatedAt:
      Math.max(
        Number(existing.memberPositionsUpdatedAt || 0),
        Number(patch.memberPositionsUpdatedAt || 0)
      ) || undefined,
    settlementResetAt: existing.settlementResetAt ?? patch.settlementResetAt,
    highSocietySettings: patch.highSocietySettings ?? existing.highSocietySettings,
    territoryLogs: Array.isArray(patch.territoryLogs) ? patch.territoryLogs : existing.territoryLogs,
  };
}

/**
 * 정산 리셋 시각 병합.
 * - `settlementReset: true` 일 때는 새 stamp 허용 (사용자 명시 리셋).
 * - 그 외에도 settlementResetAt은 **단조 증가만 허용 = MAX(base, patch)** 원칙:
 *   리셋 시각이 클라이언트 어느 한쪽에서라도 상승했으면 절대 과거로 되돌리지 않는다.
 *   (과거로 되돌리면 리셋 이전 후원이 리셋 이후로 오판 → 쓰레기값 누적 Bug 발생)
 * - 정책: MAX(0, baseResetAt, patchResetAt) — 최대값을 사용해 어떤 경우에도 resetAt은 내려가지 않는다.
 *   악용 방지: 만약 donors=[] 가 아니고 멤버 금액합 > 0 이면서 patchResetAt 만 급상승 한 경우는
 *   정상 reset 이 아닐 확률이 높으므로 baseResetAt 유지하는 guard 추가 (빈 상태일 때만 상승 허용)
 */
export function coalesceSettlementResetAt(opts: {
  baseResetAt?: number;
  patchResetAt?: number;
  settlementReset?: boolean;
  resetStamp?: number;
  donorCount?: number;
  memberCombinedTotal?: number;
}): number {
  if (opts.settlementReset) {
    const stamp = Number(opts.resetStamp || 0);
    return stamp > 0 ? stamp : Date.now();
  }
  const baseR = Math.max(0, Number(opts.baseResetAt || 0));
  const patchR = Math.max(0, Number(opts.patchResetAt || 0));
  if (patchR <= baseR) return baseR; // patch 가 더 과거면 base 사용 (단조 감소 금지 = 당연)
  // patchResetAt > baseResetAt 인 경우 (리셋 시각 상승 시도): 암묵적 reset 증거 있을 때만 허용
  const dEmpty = typeof opts.donorCount === "number" && opts.donorCount === 0;
  const mZero =
    typeof opts.memberCombinedTotal === "number" &&
    Number.isFinite(opts.memberCombinedTotal) &&
    opts.memberCombinedTotal < 0.1;
  const implicitResetEvidence = dEmpty || mZero;
  if (implicitResetEvidence) return patchR; // donors=[] 또는 멤버합=0 → 진짜 reset 행위로 간주 → patch 상승 승인
  // 애매한 경우 (후원/금액 남은 상태에서 reset 시각만 급상승): base 유지 + MAX 내림차순 없도록 둘중 큰 값은 아님에 주의
  // ★ ROOT CAUSE 봉쇄: 그래도 0 으로 날리지 않는다. baseResetAt 그대로 유지하되, 둘 중 더 과거가 아닌 값을 써서 후원 사라짐 막음
  return Math.max(baseR, 0); // 원칙 지킴: baseResetAt 유지, 절대 0 이하 아님. patchR 상승은 불허하되 날리지 않음.
}

export function totalAccount(state: AppState): number {
  return state.members.reduce((sum, m) => sum + (m.account || 0), 0);
}

export function totalToon(state: AppState): number {
  return state.members.reduce((sum, m) => sum + (m.toon || 0), 0);
}

export function totalCombined(state: AppState): number {
  return totalAccount(state) + totalToon(state);
}

/** 기본(한방 시그만) 또는 구 데모 프리셋(+한방)만 남은 축소 목록인지 */
export function isShrunkToDefaultSigInventory(inv: SigItem[] | null | undefined): boolean {
  if (!Array.isArray(inv) || inv.length === 0) return false;
  if (inv.length > DEFAULT_SIG_INVENTORY.length + 2) return false;
  const defaultIds = new Set(DEFAULT_SIG_INVENTORY.map((x: any) => x.id));
  return inv.every(
    (x) => defaultIds.has(String(x.id || "")) || String(x.id || "") === ONE_SHOT_SIG_ID
  );
}

/** PC 업로드·엑셀 등으로 늘어난 커스텀 시그 목록인지 */
export function hasExpandedSigInventory(inv: SigItem[] | null | undefined): boolean {
  if (!Array.isArray(inv) || inv.length === 0) return false;
  const nonOneShot = inv.filter((x) => x.id !== ONE_SHOT_SIG_ID);
  if (nonOneShot.length > DEFAULT_SIG_INVENTORY.length) return true;
  const presetNames = new Set<string>(BROADCAST_SIG_PRESET_NAMES);
  return nonOneShot.some((x) => !presetNames.has(String(x.name || "").trim()));
}

function sigInventoryNonOneShotCount(inv: SigItem[] | null | undefined): number {
  return (inv || []).filter((x) => x.id !== ONE_SHOT_SIG_ID).length;
}

/**
 * toona 가져오기·서버 동기화 등 — incoming 이 로컬보다 풍부하면 로컬 보호를 깨고 수용.
 * (보호창이 빈/구 목록을 유지해 가져오기가 UI에 안 보이던 회귀 방지)
 */
export function isRicherSigInventory(
  candidate: SigItem[] | null | undefined,
  baseline: SigItem[] | null | undefined
): boolean {
  const a = candidate || [];
  const b = baseline || [];
  const aN = sigInventoryNonOneShotCount(a);
  const bN = sigInventoryNonOneShotCount(b);
  if (aN > bN) return true;
  if (aN < bN) return false;
  if (aN === 0) return false;
  if (hasExpandedSigInventory(a) && !hasExpandedSigInventory(b)) return true;
  const aToona = a.filter((x) => String(x.id || "").startsWith("toona_")).length;
  const bToona = b.filter((x) => String(x.id || "").startsWith("toona_")).length;
  return aToona > bToona;
}

/** 멤버별 시그 판매 프리셋이 하나라도 저장돼 있는지 */
export function hasSigSalesMemberPresets(
  presets: AppState["sigSalesMemberPresets"] | null | undefined
): boolean {
  if (!presets || typeof presets !== "object") return false;
  return Object.values(presets).some((ids) => Array.isArray(ids) && ids.length > 0);
}

/**
 * 원격 GET·다른 탭 storage merge 시 로컬 시그 목록을 유지할지.
 * 서버 재시작·기본 프리셋 복귀·구버전 탭 저장으로 목록이 줄어드는 회귀를 막는다.
 */
export function shouldPreferLocalSigInventoryOverIncoming(
  localInv: SigItem[] | null | undefined,
  incomingInv: SigItem[] | null | undefined,
  opts?: { localUpdatedAt?: number; incomingUpdatedAt?: number }
): boolean {
  const local = localInv || [];
  const incoming = incomingInv || [];
  if (local.length === 0) return false;
  /** toona 가져오기·서버가 더 긴 목록이면 로컬 보호하지 않음 */
  if (isRicherSigInventory(incoming, local)) return false;
  if (hasExpandedSigInventory(local) && isShrunkToDefaultSigInventory(incoming)) {
    return true;
  }
  if (!hasExpandedSigInventory(local) || incoming.length >= local.length) {
    return false;
  }
  const localIds = new Set(local.map((x) => String(x.id)));
  if (!incoming.every((x) => localIds.has(String(x.id)))) {
    return false;
  }
  const lost = local.length - incoming.length;
  if (lost < 3 && lost / local.length < 0.15) {
    return false;
  }
  const localAt = Number(opts?.localUpdatedAt || 0);
  const incomingAt = Number(opts?.incomingUpdatedAt || 0);
  if (incomingAt > localAt + 1000) {
    return false;
  }
  return true;
}

/** 서버/동기화 시 기본값으로 덮어쓰기 방지: remote가 기본 상태처럼 보이는지 확인 */
export function isDefaultLikeState(state: AppState): boolean {
  const def = defaultMembers();
  const m = state.members || [];
  if (m.length !== def.length) return false;
  const allDefaultNames = m.every((mm, i) => mm.id === def[i].id && mm.name === def[i].name);
  const donorsSafe = normalizeDonorsArray(state.donors);
  const noData = totalCombined(state) === 0 && donorsSafe.length === 0;
  return allDefaultNames && noData;
}

/**
 * 사용자 「정산 리셋」이 아닌 사고성 빈 상태.
 * - 멤버1·2… 플레이스홀더(또는 멤버 없음) + 후원 0 + 합계 0
 * - 정상 정산 리셋은 실멤버명을 유지하므로 여기에 해당하지 않음
 */
export function isAccidentalEmptyRosterState(state: AppState | null | undefined): boolean {
  if (!state) return true;
  const members = state.members;
  if (!Array.isArray(members) || members.length === 0) {
    return normalizeDonorsArray(state.donors).length === 0 && totalCombined(state) === 0;
  }
  if (!isDefaultPlaceholderMemberList(members)) return false;
  return normalizeDonorsArray(state.donors).length === 0 && totalCombined(state) === 0;
}

/** 사고성 빈 원격이 실데이터를 stamp만으로 덮지 못하게 */
export function shouldBlockAccidentalEmptyOverwrite(
  existing: AppState | null | undefined,
  incoming: AppState | null | undefined
): boolean {
  if (!existing || !incoming) return false;
  if (!isAccidentalEmptyRosterState(incoming)) return false;
  if (isAccidentalEmptyRosterState(existing)) return false;
  /**
   * 🔥 O(1) version guard: incoming.rosterVersion 이 명시적 bump (>0) 이고
   * existing 보다 크거나 같으면 → 의도적 정산/멤버 리셋으로 발생한 빈 로스터.
   * block 하지 않고 그대로 통과 (fallback O(N) 가드로 정확성 100% 유지)
   */
  const inRosterV = Number(incoming.rosterVersion || 0);
  const exRosterV = Number(existing.rosterVersion || 0);
  if (inRosterV > 0 && inRosterV >= exRosterV) return false;
  /**
   * 의도적 정산 리셋 마커 — 「멤버 초기화」플레이스홀더도 사고성으로 취급하지 않음.
   * settlementResetAt 상승은 서버가 settlementReset 플래그로만 허용.
   */
  if (Number(incoming.intentionalDonationClearAt || 0) > 0) {
    return false;
  }
  if (Number(incoming.settlementResetAt || 0) > Number(existing.settlementResetAt || 0)) {
    return false;
  }
  return (
    hasMeaningfulMemberRoster(existing) ||
    normalizeDonorsArray(existing.donors).length > 0 ||
    totalCombined(existing) > 0
  );
}

/** 멤버1·멤버2… 초기 슬롯만 있고 금액·후원이 없는 목록(인원 수는 1~30) */
export function isDefaultPlaceholderMemberList(members: Member[] | null | undefined): boolean {
  if (!Array.isArray(members) || members.length === 0) return true;
  return members.every((m, i) => {
    const n = i + 1;
    const idOk = m.id === `m${n}`;
    const nameOk = !String(m.name || "").trim() || m.name === `멤버${n}`;
    return idOk && nameOk;
  });
}

/** 단일 멤버명이 초기 슬롯(멤버N) 또는 빈 이름인지 */
export function isPlaceholderMemberName(name: string | null | undefined, id?: string): boolean {
  const n = String(name || "").trim();
  if (!n) return true;
  if (/^멤버\d+$/.test(n)) return true;
  const idMatch = String(id || "").match(/^m(\d+)$/);
  if (idMatch && n === `멤버${idMatch[1]}`) return true;
  return false;
}

/**
 * 로컬에서 바꾼 실멤버명·목표·운영비를 원격 스냅샷에 얹음.
 * (관리자에서 이름만 바꾼 뒤 서버 후원 금액을 받을 때 OBS에 이름이 남도록)
 *
 * 이름 우선순위:
 * - 원격이 멤버N 플레이스홀더이고 로컬이 실명 → 로컬
 * - 둘 다 실명인데 로컬 updatedAt 이 같거나 더 최신 → 로컬(방금 관리자 개명)
 * - 그 외(OBS last-good 옛 실명 vs 서버 새 이름) → 원격 유지
 */
export function mergeLocalMemberIdentityOntoRemote(
  remote: AppState,
  local: AppState | null | undefined
): AppState {
  if (!remote || !local || !hasMeaningfulMemberRoster(local)) return remote;
  const localById = new Map((local.members || []).map((m) => [m.id, m]));
  const localNewerOrEqual =
    Number(local.updatedAt || 0) >= Number(remote.updatedAt || 0);
  let changed = false;
  const members = (remote.members || []).map((rm) => {
    const lm = localById.get(rm.id);
    if (!lm) return rm;
    const localName = String(lm.name || "").trim();
    if (!localName || isPlaceholderMemberName(localName, lm.id)) return rm;
    const remoteName = String(rm.name || "").trim();
    const nameDiff = remoteName !== localName;
    const goalDiff = lm.goal !== rm.goal;
    const opDiff = Boolean(lm.operating) !== Boolean(rm.operating);
    if (!nameDiff && !goalDiff && !opDiff) return rm;
    const remoteRosterAt = Number(remote.membersRosterUpdatedAt || 0);
    const localRosterAt = Number(local.membersRosterUpdatedAt || 0);
    const preferLocalName =
      nameDiff &&
      (isPlaceholderMemberName(remoteName, rm.id) ||
        (localNewerOrEqual && remoteRosterAt <= localRosterAt));
    if (!preferLocalName && !goalDiff && !opDiff) return rm;
    changed = true;
    return {
      ...rm,
      name: preferLocalName ? localName : rm.name,
      goal: lm.goal !== undefined ? lm.goal : rm.goal,
      operating: Boolean(lm.operating),
    };
  });
  if (!changed) return remote;
  return { ...remote, members };
}

export function membersDifferByIds(a: Member[], b: Member[]): boolean {
  const sig = (list: Member[]) =>
    list
      .map((m) => m.id)
      .sort()
      .join("\u001e");
  return sig(a) !== sig(b);
}

/**
 * local 로스터가 remote 의 모든 id 를 포함하고 더 김 — 멤버 추가 직후 옛 원격으로 덮이면 안 됨.
 * (placeholder 여부·stamp 와 무관하게 구조적 상위집합만 본다)
 */
export function isMemberRosterStrictSuperset(
  local: Member[] | null | undefined,
  remote: Member[] | null | undefined
): boolean {
  const localMembers = Array.isArray(local) ? local : [];
  const remoteMembers = Array.isArray(remote) ? remote : [];
  if (localMembers.length <= remoteMembers.length) return false;
  if (remoteMembers.length === 0) return localMembers.length > 0;
  const localIds = new Set(
    localMembers.map((m) => String(m.id || "").trim()).filter(Boolean)
  );
  if (localIds.size === 0) return false;
  return remoteMembers.every((m) => localIds.has(String(m.id || "").trim()));
}

/**
 * 멤버 추가·삭제 후 새로고침/병합 시 — stamp가 같거나 더 최신인 로스터를 고른다.
 * (후원 금액은 syncMemberTotalsFromDonors 가 donors 기준으로 다시 맞춘다)
 */
export function pickMemberRosterPreferNewer(
  primary: { members?: Member[] | null; updatedAt?: number } | null | undefined,
  secondary: { members?: Member[] | null; updatedAt?: number } | null | undefined
): Member[] {
  const a = Array.isArray(primary?.members) ? primary!.members! : [];
  const b = Array.isArray(secondary?.members) ? secondary!.members! : [];
  const aAt = Number(primary?.updatedAt || 0);
  const bAt = Number(secondary?.updatedAt || 0);
  /**
   * 멤버 추가분(상위집합)은 stamp가 살짝 뒤처져도 유지(테마 PATCH 경합).
   * 다만 상대 stamp가 멀리 앞서면(다른 기기 삭제) 긴 쪽을 강제하지 않음.
   */
  const SUPERSET_GRACE_MS = 120_000;
  if (isMemberRosterStrictSuperset(a, b) && (aAt >= bAt || aAt + SUPERSET_GRACE_MS >= bAt)) {
    return a;
  }
  if (isMemberRosterStrictSuperset(b, a) && (bAt >= aAt || bAt + SUPERSET_GRACE_MS >= aAt)) {
    return b;
  }
  const aState = { members: a } as AppState;
  const bState = { members: b } as AppState;
  const aOk = hasMeaningfulMemberRoster(aState);
  const bOk = hasMeaningfulMemberRoster(bState);
  if (aOk && !bOk) return a;
  if (bOk && !aOk) return b;
  if (!a.length && !b.length) return a;
  if (!aOk && !bOk) return a.length >= b.length ? a : b;
  if (!membersDifferByIds(a, b)) {
    return Number(secondary?.updatedAt || 0) > Number(primary?.updatedAt || 0) ? b : a;
  }
  return Number(primary?.updatedAt || 0) >= Number(secondary?.updatedAt || 0) ? a : b;
}

/**
 * 엑셀 표에 쓸 멤버 로스터가 실데이터인지.
 * `멤버1·2·3` 초기 슬롯이면 금액·후원이 있어도 false —
 * 테마 변경 직후 placeholder 가 last-good/미리보기 억제로 굳는 것을 막는다.
 */
export function hasMeaningfulMemberRoster(state: AppState | null | undefined): boolean {
  if (!state) return false;
  const members = state.members || [];
  if (members.length === 0) return false;
  if (isDefaultPlaceholderMemberList(members)) return false;
  return true;
}

/** 로컬에 실제 방송 데이터(커스텀 멤버·금액·후원·시그 목록)가 있는지 */
export function hasMeaningfulBroadcastData(state: AppState): boolean {
  if (hasMeaningfulMemberRoster(state)) return true;
  if (hasExpandedSigInventory(state.sigInventory)) return true;
  return false;
}

/**
 * 원격 GET 스냅샷으로 localStorage를 덮으면 안 되는지.
 * 서버(메모리/빈 Redis) 0원·빈 후원·후원 축소가 로컬 실데이터를 지우는 것을 막는다.
 * 의도적 정산 리셋(`settlementResetAt` 원격이 더 최신)은 덮어쓰기를 허용한다.
 * 서버 `updatedAt`이 더 최신이면(EC2 정렬·다른 기기 저장) 축소도 서버 정본으로 허용한다.
 */
export function shouldAvoidOverwritingLocalStateWithRemote(
  existing: AppState | null | undefined,
  incoming: AppState | null | undefined
): boolean {
  if (!existing || !incoming) return false;
  const existingReset = Number(existing.settlementResetAt || 0);
  const incomingReset = Number(incoming.settlementResetAt || 0);
  /** 의도적 정산 리셋(멤버 유지·초기화) — stamp 또는 clear 마커 */
  if (incomingReset > existingReset) return false;
  if (Number(incoming.intentionalDonationClearAt || 0) > 0 && isEmptyBroadcastDonationSession(incoming)) {
    return false;
  }
  /** 사고성 멤버1…/빈 후원(stamp 동일·미상승)은 실로스터를 덮지 않음 */
  if (shouldBlockAccidentalEmptyOverwrite(existing, incoming)) {
    return true;
  }
  const existingAt = Number(existing.updatedAt || 0);
  const incomingAt = Number(incoming.updatedAt || 0);
  /** 서버 리비전이 더 새면 후원 축소·목록 정리도 정본으로 받아들임 */
  if (incomingAt > 0 && existingAt > 0 && incomingAt > existingAt) {
    return false;
  }
  if (hasMeaningfulMemberRoster(existing) && !hasMeaningfulMemberRoster(incoming)) {
    /**
     * 로컬만 실멤버명(이름 변경)이고 원격은 멤버1·2… 이어도,
     * 원격 후원·합계가 더 풍부하면 덮어쓰기를 허용한다(이름은 apply 측에서 병합).
     * 단 빈 플레이스홀더는 위에서 already blocked.
     */
    const incomingRicher =
      totalCombined(incoming) > totalCombined(existing) ||
      normalizeDonorsArray(incoming.donors).length > normalizeDonorsArray(existing.donors).length;
    if (!incomingRicher) return true;
  }

  return wouldShrinkDonationData(existing, incoming);
}

/** 후원 건수·합계가 줄어드는지 (명시적 리셋 없이 덮어쓰면 안 되는 경우)
 *  settlementResetAt 이 incoming 이 더 최신일 경우: 정산 리셋으로 의도적인 축소이므로 shrink=false (과거 후원 되살리지 않음) */
export function wouldShrinkDonationData(
  existing: AppState | null | undefined,
  incoming: AppState | null | undefined
): boolean {
  if (!existing || !incoming) return false;
  const incomingResetAt = Number((incoming as { settlementResetAt?: number }).settlementResetAt || 0);
  const existingResetAt = Number((existing as { settlementResetAt?: number }).settlementResetAt || 0);
  if (incomingResetAt > existingResetAt) return false;

  const existingDonors = normalizeDonorsArray(existing.donors);
  const incomingDonors = normalizeDonorsArray(incoming.donors);
  const existingTotal = totalCombined(existing);
  const incomingTotal = totalCombined(incoming);

  if (existingDonors.length > 0 && incomingDonors.length === 0) return true;
  if (existingDonors.length > 0 && incomingDonors.length < existingDonors.length) return true;
  if (existingTotal > 0 && incomingTotal === 0) return true;
  if (existingTotal > 0 && incomingTotal < existingTotal * 0.5 && incomingDonors.length <= existingDonors.length) {
    return true;
  }
  return false;
}

export function formatManThousand(n: number): string {
  const isNeg = n < 0;
  const abs = Math.abs(n);
  const safe = Math.round(abs / 1000) * 1000;
  const man = Math.floor(safe / 10000);
  const thousandDigit = Math.floor((safe % 10000) / 1000);
  const res = thousandDigit ? `${man}.${thousandDigit}` : `${man}`;
  return isNeg && res !== "0" ? `-${res}` : res;
}

/** 원 단위 전 자리 표기(관리자 후원 목록·누적 등). 비음수 정수로 반올림 후 천 단위 구분 */
export function formatWonFull(n: number): string {
  const num = Math.round(Number(n) || 0);
  return num.toLocaleString("ko-KR");
}

export function normalizeDonorsFormat(raw: unknown, fallback: DonorsAmountFormat = "full"): DonorsAmountFormat {
  const v = String(raw ?? "").trim();
  if (v === "full") return "full";
  if (v === "short") return "short";
  return fallback;
}

/** 후원·오버레이 공통 금액 문자열 (full=원 단위 그대로 / short=만원 축약) */
export function formatDonorsAmount(n: number, format: DonorsAmountFormat, locale = "ko-KR"): string {
  const num = Math.round(Number(n) || 0);
  if (format === "full") return num.toLocaleString(locale);
  return formatManThousand(num);
}

export function formatChatLine(state: AppState): string {
  const members = state.members
    .map((m) => `${m.name}${formatManThousand(m.account)}(${formatManThousand(m.toon)})`)
    .join(",");
  const accAgg = new Map<string, number>();
  for (const d of normalizeDonorsArray(state.donors)) {
    if (d.donationExcluded) continue;
    if ((d.target || "account") === "toon") continue;
    accAgg.set(d.name, (accAgg.get(d.name) || 0) + d.amount);
  }
  const accPairs = Array.from(accAgg.entries()).map(([name, amt]) => `${String(name).replace(/\s+/g, "")}${formatManThousand(amt)}`);
  const accStr = accPairs.length ? ` 후원:${accPairs.join(",")}` : "";
  const total = totalAccount(state);
  return `${members}${accStr} 총합:${formatManThousand(total)}`
    .replace(/\s+,/g, ",")
    .replace(/,\s+/g, ",")
    .trim();
}

/** 방송 일자(한국 시간) — 일일 로그·정산 날짜 버킷 */
export function broadcastDateKey(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
}

/** @deprecated broadcastDateKey 사용 */
export function todaysDateKey(d = new Date()): string {
  return broadcastDateKey(d);
}

const KST_TZ = "Asia/Seoul";

/**
 * 한국 현지 시각 문자열 (DIN/투네 허브 로그 용) 을 절대적 epoch ms 로 파싱.
 *
 * 지원 포맷 (시간대 정보 없는 로컬 KST 문자열 전부):
 *   "2026. 09. 02. 24:59:34" — 점 구분 + 공백 + 24시 표기 (자정 넘김)
 *   "2026-09-02 01:21:06" — 하이픈 구분
 *   "2026/09/02T01:21:06" — ISO-ish 구분자
 *   "2026년 09월 02일 01시 21분 06초" — 한글 구분자
 *
 * 24시 이상 시간 처리: "24:59" → 다음날 "00:59", "25:30" → 2일 후 "01:30"
 *
 * 이미 타임존 오프셋이 포함된 ISO 문자열 ("...Z" / "...+09:00") 은 그대로 Date.parse 로 위임.
 * 파싱 실패시 NaN 반환 → caller 에서 Date.now() 등 fallback 처리.
 */
export function parseKstLocalTimestampToMs(input: unknown): number {
  if (input instanceof Date) {
    const t = input.getTime();
    return Number.isFinite(t) ? t : NaN;
  }
  if (typeof input === "number") {
    return Number.isFinite(input) && input > 1_000_000_000_000 ? input : NaN;
  }
  const raw = String(input || "").trim();
  if (!raw) return NaN;
  if (/[Zz]$|[+\-]\d{2}:?\d{2}$/.test(raw)) {
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : NaN;
  }
  const m = raw.match(
    /(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2})(?:\D+(\d{1,2}))?/
  );
  if (!m) {
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : NaN;
  }
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  let day = Number(m[3]);
  let hours = Number(m[4]);
  const minutes = Number(m[5]);
  const seconds = m[6] !== undefined ? Number(m[6]) : 0;
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds)
  ) {
    return NaN;
  }
  if (hours >= 24) {
    const extraDays = Math.floor(hours / 24);
    hours = hours % 24;
    day += extraDays;
  }
  const utcYear = year;
  const utcMonth = month;
  const utcDay = day;
  const utcHour = hours - 9;
  const t = Date.UTC(utcYear, utcMonth, utcDay, utcHour, minutes, seconds, 0);
  return Number.isFinite(t) ? t : NaN;
}

/**
 * epoch ms / Date / ISO string → "YYYY-MM-DD HH:mm:ss" **한국 시각(KST) 고정** 출력.
 * EC2 서버 process TZ 가 UTC 여도 항상 KST 기준 동일 출력 보장 (formatExportDateTime 용)
 */
export function formatKstDateTime(at: number | string | Date): string {
  const d = at instanceof Date ? at : new Date(at);
  const t = d.getTime();
  if (!Number.isFinite(t)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: KST_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const pick = (t: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === t)?.value ?? "";
  const y = pick("year");
  const mo = pick("month");
  const da = pick("day");
  const hh = pick("hour");
  const mi = pick("minute");
  const se = pick("second");
  if (!y || !mo || !da || !hh || !mi || !se) return "";
  return `${y}-${mo}-${da} ${hh}:${mi}:${se}`;
}

export function appendDailyLog(snapshot: AppState, userId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    const storageKeyForLog = dailyLogStorageKey(userId);
    const raw = window.localStorage.getItem(storageKeyForLog);
    const logs = raw ? (JSON.parse(raw) as Record<string, unknown[]>) : {};
    const dateKey = todaysDateKey();
    const entry = {
      at: new Date().toISOString(),
      total: totalAccount(snapshot),
      members: snapshot.members,
      donors: snapshot.donors,
    };
    if (!logs[dateKey]) logs[dateKey] = [];
    (logs[dateKey] as unknown[]).push(entry);
    /** LS: 최신 3개만 full donors, 최대 24 스냅샷 — 1만 건×다수 스냅샷 quota 폭주 방지 */
    const dayArr = logs[dateKey] as Array<{
      at: string;
      total: number;
      members: unknown[];
      donors: unknown[];
      donorCount?: number;
      summaryOnly?: boolean;
    }>;
    const maxLs = 24;
    const fullKeep = 3;
    let nextDay = dayArr.length > maxLs ? dayArr.slice(-maxLs) : dayArr;
    if (nextDay.length > fullKeep) {
      const cut = nextDay.length - fullKeep;
      nextDay = nextDay.map((e, i) => {
        if (i >= cut) return e;
        const dc = Array.isArray(e.donors) ? e.donors.length : Number(e.donorCount) || 0;
        return {
          at: e.at,
          total: e.total,
          members: e.members,
          donors: [],
          donorCount: dc,
          summaryOnly: true,
        };
      });
    }
    logs[dateKey] = nextDay;
    const merged = JSON.stringify(logs);
    window.localStorage.setItem(storageKeyForLog, merged);
    /** 서버: 오늘 1 entry만 append (거대 GET→merge→POST 제거) */
    const q = new URLSearchParams();
    if (userId) q.set("user", userId);
    const baseUrl = q.toString() ? `/api/daily-log?${q.toString()}` : "/api/daily-log";
    void fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ append: true, dateKey, entry }),
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export type DailyLogEntry = {
  at: string;
  total: number;
  members: Member[];
  donors: Donor[];
  /** summaryOnly 스냅샷 — 전체 donors 대신 건수만 (1만 건/일 규모 대응) */
  donorCount?: number;
  summaryOnly?: boolean;
};

/** 일일 로그에서 가장 최근 스냅샷(후원·멤버 복구용) */
export function pickLatestDailyLogEntry(
  log: Record<string, DailyLogEntry[] | unknown[]> | null | undefined
): DailyLogEntry | null {
  if (!log || typeof log !== "object") return null;
  let best: DailyLogEntry | null = null;
  let bestTs = 0;
  for (const entries of Object.values(log)) {
    if (!Array.isArray(entries)) continue;
    for (const raw of entries) {
      if (!raw || typeof raw !== "object") continue;
      const e = raw as DailyLogEntry;
      const ts = Date.parse(String(e.at || ""));
      if (!Number.isFinite(ts) || ts <= bestTs) continue;
      if (!Array.isArray(e.donors) && !Array.isArray(e.members)) continue;
      bestTs = ts;
      best = e;
    }
  }
  return best;
}

export function loadDailyLog(userId?: string | null): Record<string, DailyLogEntry[]> {
  if (typeof window === "undefined") return {};
  try {
    let raw = window.localStorage.getItem(dailyLogStorageKey(userId));
    if (!raw && userId) {
      raw = window.localStorage.getItem(DAILY_LOG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, DailyLogEntry[]>;
        if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
          window.localStorage.setItem(dailyLogStorageKey(userId), raw);
          return parsed;
        }
      }
    }
    return raw ? (JSON.parse(raw) as Record<string, DailyLogEntry[]>) : {};
  } catch {
    return {};
  }
}

export async function loadDailyLogFromApi(
  userId?: string | null,
  opts?: { full?: boolean; days?: number; maxEntries?: number; bust?: boolean }
): Promise<Record<string, DailyLogEntry[]>> {
  if (typeof window === "undefined") return {};
  try {
    const q = new URLSearchParams();
    if (userId) q.set("user", userId);
    if (opts?.full) q.set("full", "1");
    if (typeof opts?.days === "number" && opts.days > 0) q.set("days", String(opts.days));
    if (typeof opts?.maxEntries === "number" && opts.maxEntries > 0) {
      q.set("maxEntries", String(opts.maxEntries));
    }
    if (opts?.bust) q.set("bust", "1");
    const timeoutMs = opts?.full ? 60_000 : 20_000;
    const signal =
      typeof AbortSignal !== "undefined" &&
      typeof (AbortSignal as unknown as { timeout?: (ms: number) => AbortSignal }).timeout ===
        "function"
        ? (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout(timeoutMs)
        : undefined;
    const res = await fetch(`/api/daily-log?${q.toString()}`, {
      cache: "no-store",
      credentials: "include",
      signal,
    });
    if (!res.ok) return {};
    const data = await res.json();
    if (data && typeof data === "object") return data as Record<string, DailyLogEntry[]>;
    return {};
  } catch {
    return {};
  }
}

export function clearDailyLog(userId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(dailyLogStorageKey(userId));
  } catch {
    // ignore
  }
}

export type ForbidEvent = { at: number; author: string; message: string; word: string };
export function appendForbidEvent(ev: ForbidEvent) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(FORBID_EVENTS_KEY);
    const arr: ForbidEvent[] = raw ? JSON.parse(raw) : [];
    arr.unshift(ev);
    const next = arr.slice(0, 200);
    window.localStorage.setItem(FORBID_EVENTS_KEY, JSON.stringify(next));
  } catch {}
}

export function loadForbidEvents(): ForbidEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FORBID_EVENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function confirmHighAmount(amount: number): boolean {
  if (amount >= 1_000_000) {
    return typeof window !== "undefined"
      ? window.confirm("정말 이 금액이 맞습니까?")
      : false;
  }
  return true;
}
