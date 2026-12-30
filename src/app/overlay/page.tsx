"use client";
import React, { Suspense, Component, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { AppState, Member, Donor, MissionItem, roundToThousand, formatManThousand, formatDonorsAmount, loadStateFromApi, loadState, storageKey, defaultState, ensureMissionItems, ensureMembers, defaultMembers, normalizeDonationListsOverlayConfig, overlayPresetsStorageKey, hasMeaningfulMemberRoster, mergeDonorsForMultiTabSave, donorsListContentDiffers, mergeLocalMemberIdentityOntoRemote, normalizeDonorsArray, membersDifferByIds, isMemberRosterStrictSuperset, mergeRemoteTimerDisplayStyles, isIntentionalDonorListShrink, totalCombined, resolveEffectiveDonorTarget } from "@/lib/state";
import { isServerAuthoritativeBroadcastState, readSessionBroadcastState } from "@/lib/server-authoritative-broadcast-state";
import {
  countableDonorTotal,
  syncAndRepairMemberTotals,
  syncMemberTotalsFromDonors,
} from "@/lib/donation/apply-donation-state";
import { guardMemberTotalsAgainstAccidentalZeroWipe } from "@/lib/donation/zero-wipe-guard";
import { useAdminPreviewDonorsOverride } from "@/hooks/useAdminPreviewDonorsOverride";
import { mergeMemberRosterPreservingAmounts } from "@/lib/member-roster-merge";
import { mergeDonationApplyBase } from "@/lib/donation/merge-donation-apply-base";
import { maxOverlayAmountDisplayLength } from "@/lib/overlay-amount-display";
import {
  membersWithOverlayDonationAggregate,
  isRestoredContributionLog,
  parseOverlayContributionNumber,
  resolveOverlayContributionSource,
} from "@/lib/overlay-donation-aggregate";
import {
  formatRestroomDisplay,
  isRestroomUnlimited,
  normalizeRestroomCount,
  RESTROOM_UNLIMITED,
} from "@/lib/restroom-utils";
import {
  resolveGoalFontSizePx,
  resolveGoalTextColor,
  resolveGoalTextOutlineColor,
  resolveGoalTextOutlineWidthPx,
  resolveGoalBarBgColor,
  resolveGoalBarFillColorParam,
  resolveGoalFontFamilyCss,
  resolveGoalBarAnimationMode,
  resolveGoalBarGifUrl,
  resolveGoalBarGifOpacity,
  resolveGoalBarGifBrightness,
  resolveTableFrameUrl,
  resolveTableFrameEnabled,
  resolveTableFrameOpacity,
  resolveTableFrameInsetPx,
  resolveOverlayTextSharpRender,
  shouldDefaultSharpRenderOnBroadcastHost,
  resolveGoalFontWeight,
  resolveTableTextColor,
  resolveTotalTextColor,
  resolveTableBgColor,
  resolveTableHeaderBgColor,
  resolveTableHeaderTextColor,
  resolveTableLineColor,
  resolveContributionColor,
  resolveTableColumnBgColor,
  resolveTableColumnTextColor,
  resolveDonationAggregateFromAt,
  resolveDay777Calc,
  resolvePongdangManualMode,
  resolvePongdangIncludeZubzub,
  resolvePongdangShowContributionExcluded,
  resolveNormalShowContributionExcluded,
  resolveMemberRankingMetric,
  resolveTableRowEvenBg,
  resolveTableRowOddBg,
  resolveTableRowEvenTextColor,
  resolveTableRowOddTextColor,
  resolveTablePanelBorderColor,
  resolveTableBorderGlow,
  resolveTableBorderRadius,
  resolveTablePanelBorderWidth,
  resolveTableBorderGlowColor,
  resolveTableVerticalLines,
  resolveTableGridLines,
  resolveTableTextOutlineColor,
  resolveTableTextOutlineWidthPx,
  resolveTableHeaderTextOutlineColor,
  resolveTableHeaderTextOutlineWidthPx,
  resolveTableFontWeight,
  resolveTableFontFamilyId,
  resolveLivePresetStyleParam,
  presetToParams,
  isOverlayBroadcastHost,
  isAdminDashboardPreviewEmbed,
  isEmbeddedInSameOriginAdminFrame,
  isExternalOverlayBroadcastHost,
  isOverlayServerAuthoritativeUrl,
  isTimerOnlyOverlayBroadcastUrl,
  shouldSuppressOverlaySseConnection,
  resolveScopedOverlayUserId,
  mergeOverlayPresetsForOverlayView,
  resolveTimerOverlayStyle,
  applyHiddenTimerStyleFromState,
  timerOverlayStyleHasCustomColors,
  applyTimerBackgroundOpacity,
  getTimerPillPaddingPx,
  isTimerBackgroundHidden,
  isTimerBorderVisuallyHidden,
  isHiddenTimerDisplayStyle,
  TIMER_PILL_BORDER_PX,
  type OverlayPresetLike,
  type ResolvedTimerOverlayStyle,
} from "@/lib/overlay-params";
import { resolveTableFontFamilyCss } from "@/lib/table-font-style";
import {
  ensureTimerGoogleFontsLoaded,
  resolveTimerFontFamilyCss,
} from "@/lib/timer-font-style";
import { getEffectiveRemainingTime, mergeGeneralTimerPreferEffective } from "@/lib/timer-utils";
import { useFlip } from "@/lib/flip";
import MissionBoard from "@/components/MissionBoard";
import MissionBoardSlot from "@/components/MissionBoardSlot";
import OverlayToonationRelayHost from "@/components/OverlayToonationRelayHost";
import { GoalBar } from "@/components/GoalBar";
import {
  readCachedTimerDisplayStyle,
  writeCachedTimerDisplayStyle,
} from "@/lib/timer-style-cache";
import { FlipCountdownTimer } from "@/components/FlipCountdownTimer";
import { LedMatrixTimer } from "@/components/LedMatrixTimer";
import { CircularImageTimer } from "@/components/CircularImageTimer";
import {
  isImageFrameTimerDesign,
  normalizeTimerDesign,
  resolveCircularImageTimerFontSize,
  formatTimerClockText,
} from "@/lib/timer-design";
import BattleTeamColumnBoard from "@/components/battle/BattleTeamColumnBoard";
import { isDefaultContributionFormula } from "@/lib/contribution-formula";
import { resolveMemberContributionTotal } from "@/lib/donation/apply-donation-state";
import { mealBattleUsesRawDonationScore } from "@/lib/meal-battle-donation";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import {
  buildBroadcastTextOutlineShadowCss,
  buildBroadcastTextOutlineStyle,
  DEFAULT_OVERLAY_TEXT_OUTLINE_COLOR,
} from "@/lib/text-outline-style";
import { useSSEConnection } from "@/lib/sse-client";
import { ZubzubOverlayBanner, type ZubzubClaimedEvent } from "@/components/overlay/ZubzubOverlayBanner";
import { buildPersonalGoalBoardModel } from "@/lib/personal-goal-board";
import { PersonalGoalGridBoard } from "@/components/overlay/PersonalGoalGridBoard";
import { MarqueeTickerOverlay } from "@/components/overlay/MarqueeTickerOverlay";
import { useGoalPresetAutoEscalate } from "@/hooks/useGoalPresetAutoEscalate";
import { resolveAnimatedSourceForEmbed } from "@/lib/gif-url";
import {
  createStateUpdatedScheduler,
  DEFAULT_ADMIN_PREVIEW_POLL_MS,
  DONOR_STATE_UPDATED_DEBOUNCE_MS,
  DONOR_STATE_UPDATED_MAX_WAIT_MS,
  readDonationListsOverlayPollMs,
  readOverlayLiveSyncPollMs,
  TIMER_ONLY_OVERLAY_POLL_MS,
} from "@/lib/overlay-pull-policy";
import { startStaggeredOverlayPoll } from "@/lib/overlay-poll-stagger";
import { buildOverlaySyncSignature, isRicherDonationSnapshot, isNewerIntentionalDonationShrink, shouldRejectPoorerDonationRemote, shouldKeepStaleOverlayOverRemote, isEmptyDonationRemote, isIntentionalMemberRosterShrink, isServerAuthoritativeMemberRosterShrink, isLocalMemberRosterGrowOverRemote, isMemberRosterRevisionShrinkFromLocal } from "@/lib/overlay-sync-signature";
import { readDonorRankingsRevision } from "@/lib/donor-rankings-rev";
import {
  overlayUserIdsMatch,
  readLocalBroadcastState,
  subscribeBroadcastStateLocalUpdated,
  subscribeOverlayPresetsLocalUpdated,
} from "@/lib/broadcast-state-local-sync";
import { shouldSuppressAutoRosterRestore } from "@/lib/intentional-donation-clear";
import {
  buildOverlayRankedMembers,
  buildMemberCreationOrderIndex,
  compareMembersByRankingMetric,
  normalizeMemberRankingMetric,
  resolveOverlayContributionExcludedMemberIds,
  OVERLAY_EXCEL_COLUMN_SLOTS,
  splitOverlayListAtHalf,
  shouldEnableOverlayExcelSplit,
  type MemberRankingMetric,
} from "@/lib/utils";
import {
  isDonationTableBoolKey,
  mergeDonationTablePresetFields,
  resolveDonationTableColumnsOptions,
} from "@/lib/donation-table-options";
import {
  EXCEL_GOLD_RANK_TEXT_COLORS,
  isExcelGoldTableTheme,
  isExcelMemberTableTheme,
  resolveExcelMemberTableAccent,
  resolveTableThemeHeaderBgCss,
  resolveTableThemePanelBorderCss,
  resolveTableThemeTotalBorderCss,
  resolveTableThemeRowStripeCss,
  resolveTableThemeContributionColorCss,
  buildTableBorderGlowBoxShadow,
} from "@/lib/excel-member-table-theme";
import { applyTableTintToCssColor, excelZebraChromeTintAlpha } from "@/lib/table-tint-opacity";
import {
  overlayTableCellGridCss,
  overlayTableExcelOuterEdgeRestoreCss,
  overlayTableGridLineWidthPx,
  overlayTableHairlineShadow,
  overlayTableOuterFrameShadow,
  snapOverlayScaleForCrispLines,
} from "@/lib/overlay-table-crisp-lines";
import {
  EXCEL_RANK_FX_CSS_NOT,
  EXCEL_RANK_TOP3_EFFECTS_CSS,
  isExcelRankTop3TextMode,
  resolveExcelRankTop3RowStyle,
  resolveExcelRankTop3Style,
  shouldApplyExcelRankTop3Highlight,
} from "@/lib/excel-rank-top3-style";
import { useMemberRankChangeFx } from "@/hooks/useMemberRankChangeFx";
import {
  isMemberRankChangeFxEnabled,
} from "@/lib/excel-member-rank-change";
import { resolveExcelMemberRankChangeStyle } from "@/lib/excel-member-rank-change-style";
import { ExcelMemberRankChangeOverlay } from "@/components/overlay/ExcelMemberRankChangeOverlay";
import { clampWidthToViewport, computeReadableCanvasScale, ensureCanvasFontPx, isNarrowBroadcastViewport } from "@/lib/overlay-mobile-fit";
import { useOverlayViewportSize } from "@/hooks/useOverlayViewportSize";
import {
  loadOverlayLastGood,
  saveOverlayLastGood,
  shouldKeepLastGoodInsteadOf,
} from "@/lib/overlay-last-good";
import { STATE_PICK_OVERLAY_DONORS } from "@/lib/state-api-pick";

function tryDecodeSnapshot(str: string | null): AppState | null {
  if (!str) return null;
  try {
    const json = decodeURIComponent(atob(str));
    const obj = JSON.parse(json);
    if (obj && typeof obj === "object" && Array.isArray(obj.members)) {
      const now = Date.now();
      const merged = { ...defaultState(), ...obj, updatedAt: obj.updatedAt || now };
      const v = ensureMembers(merged.members);
      merged.members = v.length > 0 ? v : defaultMembers();
      merged.missions = ensureMissionItems(merged.missions);
      return merged;
    }
  } catch {}
  return null;
}

function tryReadSnapshotFromStorage(snapKey: string | null): AppState | null {
  if (!snapKey || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(snapKey);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object" && Array.isArray(obj.members)) {
      const now = Date.now();
      const merged = { ...defaultState(), ...obj, updatedAt: obj.updatedAt || now };
      const v = ensureMembers(merged.members);
      merged.members = v.length > 0 ? v : defaultMembers();
      merged.missions = ensureMissionItems(merged.missions);
      return merged;
    }
  } catch {}
  return null;
}

function migrateLegacyOverlayLastGood(userId?: string): AppState | null {
  if (typeof window === "undefined") return null;
  const legacyKey = `overlay-last-good-${userId || "default"}`;
  try {
    const raw = window.localStorage.getItem(legacyKey);
    if (!raw) return null;
    const obj = JSON.parse(raw) as AppState;
    if (obj && hasMeaningfulMemberRoster(obj)) {
      saveOverlayLastGood(obj, userId, STATE_PICK_OVERLAY_DONORS);
      window.localStorage.removeItem(legacyKey);
      return obj;
    }
  } catch {}
  return null;
}

function useRemoteState(userId?: string, enabled = true): { state: AppState | null; ready: boolean } {
  /** OBS/Prism·일반 URL 공통 — localStorage 옛 stale 스냅샷이 강제 새로고침시 1~2초간 먼저 노출되는 flash 원천 봉쇄 — 기본 서버 우선 + 폴백은 fetch 실패시 restoreLastGood 으로만 처리 */
  const preferServerOnly =
    typeof window !== "undefined" &&
    (isOverlayServerAuthoritativeUrl() || true);
  const preferServerOnlyRef = useRef(preferServerOnly);
  preferServerOnlyRef.current = preferServerOnly;

  const readInitialLastGood = (): AppState | null => {
    if (preferServerOnly) return null;
    return (
      loadOverlayLastGood(userId, STATE_PICK_OVERLAY_DONORS) ||
      migrateLegacyOverlayLastGood(userId)
    );
  };
  const [state, setState] = useState<AppState | null>(() => {
    if (typeof window === "undefined") return null;
    if (preferServerOnly) return null;
    try {
      const local = loadState(userId);
      if (local && hasMeaningfulMemberRoster(local)) {
        return local;
      }
      const lastGood = readInitialLastGood();
      if (lastGood && hasMeaningfulMemberRoster(lastGood)) {
        return lastGood;
      }
    } catch {}
    return null;
  });
  const lastUpdatedRef = useRef(
    state && hasMeaningfulMemberRoster(state) ? state.updatedAt || 0 : 0
  );
  const lastDonorRevRef = useRef(0);
  const lastVisualSigRef = useRef("");
  const overlaySinceRef = useRef(0);
  overlaySinceRef.current = Math.max(lastUpdatedRef.current, lastDonorRevRef.current);
  const syncingRef = useRef(false);
  const pendingForceSyncRef = useRef(false);
  const membersRosterSyncUntilRef = useRef(0);
  const syncOnceRef = useRef<
    (opts?: { forceFull?: boolean; membersRosterSync?: boolean }) => Promise<void>
  >(async () => {});
  const scheduleStateUpdatedRef = useRef<(() => void) | null>(null);
  const lastGoodRef = useRef<AppState | null>(
    preferServerOnly
      ? null
      : state && hasMeaningfulMemberRoster(state)
        ? state
        : readInitialLastGood()
  );
  const isViable = (s: AppState | null) => !!(s && hasMeaningfulMemberRoster(s));
  const loadLastGood = useCallback((): AppState | null => {
    if (preferServerOnlyRef.current) return null;
    const cached = loadOverlayLastGood(userId, STATE_PICK_OVERLAY_DONORS);
    if (cached && hasMeaningfulMemberRoster(cached)) return cached;
    return migrateLegacyOverlayLastGood(userId);
  }, [userId]);
  const saveLastGood = useCallback((s: AppState) => {
    if (!hasMeaningfulMemberRoster(s)) return;
    /** OBS CEF LS에 옛 금액을 쌓지 않음 — 세션 lastGoodRef 만 사용 */
    if (preferServerOnlyRef.current) return;
    saveOverlayLastGood(s, userId, STATE_PICK_OVERLAY_DONORS);
  }, [userId]);
  const restoreLastGood = useCallback(() => {
    /** OBS: LS 복원 금지, 이번 세션에 받은 서버 스냅샷만 복구 */
    const cached = preferServerOnlyRef.current
      ? lastGoodRef.current
      : lastGoodRef.current || loadLastGood();
    if (!cached || !hasMeaningfulMemberRoster(cached)) return;
    const nextSig = buildOverlaySyncSignature(cached);
    if (nextSig !== lastVisualSigRef.current) {
      lastVisualSigRef.current = nextSig;
      setState(cached);
    }
    lastGoodRef.current = cached;
  }, [loadLastGood]);
  const mergeKeepingStrongRoster = useCallback((incoming: AppState): AppState => {
    const good = lastGoodRef.current;
    let merged = incoming;
    const remoteRosterChanged =
      Boolean(good) &&
      Array.isArray(incoming.members) &&
      incoming.members.length > 0 &&
      membersDifferByIds(good!.members || [], incoming.members) &&
      Number(incoming.updatedAt || 0) >= Number(good!.updatedAt || 0);
    if (preferServerOnlyRef.current) {
      /**
       * OBS: 서버 이름·금액·로스터가 정본. last-good 옛 실명/옛 인원으로 덮지 않음.
       * 원격만 플레이스홀더/빈 로스터일 때만 세션 로스터 유지 —
       * 단, 멤버 추가·삭제·교체(id 집합 변경 + 최신 stamp)는 서버 로스터를 수용.
       */
      if (
        good &&
        hasMeaningfulMemberRoster(good) &&
        !hasMeaningfulMemberRoster(incoming) &&
        !remoteRosterChanged
      ) {
        merged = {
          ...incoming,
          members: good.members,
          memberPositions: good.memberPositions,
          memberPositionMode: good.memberPositionMode,
          memberRankingMetric: good.memberRankingMetric,
          memberCustomCells: good.memberCustomCells,
          memberCustomHeaderLabel: good.memberCustomHeaderLabel,
          rankPositionLabels: good.rankPositionLabels,
        };
      }
      /** else: incoming 그대로 — 개명·멤버 추가가 last-good에 막히지 않음 */
    } else if (
      good &&
      hasMeaningfulMemberRoster(good) &&
      !hasMeaningfulMemberRoster(incoming) &&
      !remoteRosterChanged
    ) {
      merged = {
        ...incoming,
        members: good.members,
        memberPositions: good.memberPositions,
        memberPositionMode: good.memberPositionMode,
        memberRankingMetric: good.memberRankingMetric,
        memberCustomCells: good.memberCustomCells,
        memberCustomHeaderLabel: good.memberCustomHeaderLabel,
        rankPositionLabels: good.rankPositionLabels,
      };
    } else if (good && hasMeaningfulMemberRoster(good) && !remoteRosterChanged) {
      /**
       * 미리보기: 서버가 더 최신 실명이면 서버 이름 유지.
       * (예전에는 localNewerOrEqual 만으로 last-good 옛 이름이 OBS/미리보기를 덮을 수 있었음)
       */
      const remoteNewer = Number(incoming.updatedAt || 0) > Number(good.updatedAt || 0);
      if (remoteNewer) {
        merged = incoming;
      } else {
        merged = mergeLocalMemberIdentityOntoRemote(incoming, good);
      }
    }
    const prevTimer = lastGoodRef.current?.generalTimer ?? merged.generalTimer;
    const prevMatchTimer =
      lastGoodRef.current?.matchTimer ??
      lastGoodRef.current?.generalTimer ??
      merged.matchTimer ??
      merged.generalTimer;
    merged = {
      ...merged,
      generalTimer: mergeGeneralTimerPreferEffective(prevTimer, merged.generalTimer),
      matchTimer: mergeGeneralTimerPreferEffective(
        prevMatchTimer,
        merged.matchTimer ?? merged.generalTimer
      ),
    };
    /** 타이머 제어 색·투명도 — 원격이 기본색·키 생략이면 last-good 커스텀 유지 (디자인은 서버) */
    const lastTimerStyles = good?.timerDisplayStyles;
    const incomingTimerStyles = merged.timerDisplayStyles;
    const hasIncomingTimerKey = Object.prototype.hasOwnProperty.call(merged, "timerDisplayStyles");
    const mergedTimerStyles = mergeRemoteTimerDisplayStyles({
      last: lastTimerStyles,
      incoming: incomingTimerStyles,
      hasIncomingKey: hasIncomingTimerKey,
    });
    if (mergedTimerStyles) {
      merged = { ...merged, timerDisplayStyles: mergedTimerStyles };
    }
    return merged;
  }, []);
  /** donors → members 재계산 + 로스터 불일치 보정(단체짠 split 후 엑셀 0 방지) */
  const applyOverlayDonationSync = useCallback(
    (incoming: AppState): AppState => {
      const good = lastGoodRef.current;
      const serverAuthoritative = preferServerOnlyRef.current;
      let merged = mergeKeepingStrongRoster(incoming);
      /**
       * wire donors 축소(구 300 cap 등) — last-good 과 union 후 재계산.
       * OBS(host=obs)는 서버가 정본: last-good union 하면 관리자/서버보다 금액이 높게 고착됨.
       */
      if (good?.donors?.length && !serverAuthoritative) {
        const incomingDonors = normalizeDonorsArray(merged.donors);
        const goodDonors = normalizeDonorsArray(good.donors);
        const intentionalShrink = isIntentionalDonorListShrink(
          incomingDonors,
          goodDonors,
          Number(merged.updatedAt || 0),
          Number(good.updatedAt || 0)
        );
        if (!intentionalShrink) {
          const incomingCountable = countableDonorTotal(incomingDonors);
          const goodCountable = countableDonorTotal(goodDonors);
          if (
            goodCountable > 0 &&
            (incomingDonors.length < goodDonors.length ||
              incomingCountable < goodCountable * 0.99)
          ) {
            merged = {
              ...merged,
              donors: mergeDonorsForMultiTabSave(incomingDonors, goodDonors, {
                incomingUpdatedAt: Number(merged.updatedAt || 0),
                existingUpdatedAt: Number(good.updatedAt || 0),
              }),
            };
          }
        }
      }
      const synced = syncMemberTotalsFromDonors(merged);
      /** OBS: donors→members 재계산 결과만 사용 (last-good 금액 재주입 금지) */
      if (serverAuthoritative && !isEmptyDonationRemote(synced)) {
        return synced;
      }
      /**
       * 멤버 추가·삭제(id 집합 변경) 직후는 옛 last-good 로스터로 되돌리지 않되,
       * 공통 멤버 금액이 0으로 오면 last-good 금액을 유지한다.
       */
      if (
        good &&
        Array.isArray(synced.members) &&
        membersDifferByIds(synced.members, good.members || []) &&
        Number(synced.updatedAt || 0) >= Number(good.updatedAt || 0)
      ) {
        if (isServerAuthoritativeMemberRosterShrink(good, synced)) {
          return guardMemberTotalsAgainstAccidentalZeroWipe(synced, good);
        }
        return guardMemberTotalsAgainstAccidentalZeroWipe(
          {
            ...synced,
            members: mergeMemberRosterPreservingAmounts(good.members || [], synced.members),
          },
          good
        );
      }
      return guardMemberTotalsAgainstAccidentalZeroWipe(
        syncAndRepairMemberTotals(synced, lastGoodRef.current, merged),
        good ?? lastGoodRef.current
      );
    },
    [mergeKeepingStrongRoster]
  );
  const onSSE = useCallback((incoming: any) => {
    if (!incoming) return;
    if (incoming.userId && userId && String(incoming.userId) !== String(userId)) return;
    if (incoming.type === "zubzub_claimed") {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("zubzub_claimed", { detail: incoming }));
      }
      void syncOnceRef.current({ forceFull: true });
      return;
    }
    if (
      incoming.type === "zubzub_waiting" ||
      incoming.type === "zubzub_enqueued" ||
      incoming.type === "zubzub_canceled" ||
      incoming.type === "zubzub_canceled_all" ||
      incoming.type === "zubzub_settings_updated"
    ) {
      void syncOnceRef.current({ forceFull: true });
      return;
    }
    if (incoming.type === "state_updated") {
      if (incoming.donationApplied) {
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      const pdAt = Number(incoming.pongdangUpdatedAt);
      if (Number.isFinite(pdAt) && pdAt > 0) {
        void syncOnceRef.current({ forceFull: true });
        window.setTimeout(() => void syncOnceRef.current({ forceFull: true }), 450);
        return;
      }
      const membersRosterAt = Number(incoming.membersRosterUpdatedAt);
      if (Number.isFinite(membersRosterAt) && membersRosterAt > 0) {
        membersRosterSyncUntilRef.current = Date.now() + 45_000;
        void syncOnceRef.current({ forceFull: true, membersRosterSync: true });
        /** 저장·GET 경합 — 서버 로스터 반영 전 stale GET 재시도 */
        window.setTimeout(
          () => void syncOnceRef.current({ forceFull: true, membersRosterSync: true }),
          450
        );
        window.setTimeout(
          () => void syncOnceRef.current({ forceFull: true, membersRosterSync: true }),
          1400
        );
        return;
      }
      const timerStylesAt = Number(incoming.timerDisplayStylesUpdatedAt);
      if (Number.isFinite(timerStylesAt) && timerStylesAt > 0) {
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      const generalTimerAt = Number(incoming.generalTimerUpdatedAt);
      if (Number.isFinite(generalTimerAt) && generalTimerAt > 0) {
        const sseGeneral =
          incoming.generalTimer && typeof incoming.generalTimer === "object"
            ? (incoming.generalTimer as AppState["generalTimer"])
            : null;
        const sseMatch =
          incoming.matchTimer && typeof incoming.matchTimer === "object"
            ? (incoming.matchTimer as AppState["matchTimer"])
            : null;
        if (sseGeneral || sseMatch) {
          setState((prev) => {
            if (!prev) return prev;
            const nextState: AppState = {
              ...prev,
              ...(sseGeneral ? { generalTimer: sseGeneral } : {}),
              ...(sseMatch ? { matchTimer: sseMatch } : {}),
            };
            if (lastGoodRef.current) {
              lastGoodRef.current = {
                ...lastGoodRef.current,
                ...(sseGeneral ? { generalTimer: sseGeneral } : {}),
                ...(sseMatch ? { matchTimer: sseMatch } : {}),
              };
            }
            return nextState;
          });
        }
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      const dr = Number(incoming.donorRankingsUpdatedAt);
      if (Number.isFinite(dr) && dr > 0) {
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      if (typeof incoming.updatedAt === "number") {
        scheduleStateUpdatedRef.current?.();
      }
      return;
    }
    if (shouldKeepLastGoodInsteadOf(incoming as AppState, STATE_PICK_OVERLAY_DONORS, lastGoodRef.current)) {
      restoreLastGood();
      return;
    }
    if (!Array.isArray((incoming as AppState).members)) return;
    const ts = (incoming as any).updatedAt || Date.now();
    const next = applyOverlayDonationSync(incoming as AppState);
    const nextSig = buildOverlaySyncSignature(next);
    if (nextSig === lastVisualSigRef.current) {
      lastUpdatedRef.current = Math.max(lastUpdatedRef.current, ts);
      return;
    }
    lastVisualSigRef.current = nextSig;
    lastUpdatedRef.current = ts;
    setState(next);
    if (isViable(next) && hasMeaningfulMemberRoster(next)) {
      lastGoodRef.current = next;
      saveLastGood(next);
    }
  }, [saveLastGood, applyOverlayDonationSync, restoreLastGood]);
  const _sse = useSSEConnection(onSSE);
  const readLocalStateIfExists = useCallback((): AppState | null => {
    if (typeof window === "undefined") return null;
    if (isServerAuthoritativeBroadcastState()) {
      return readSessionBroadcastState(userId) ?? loadState(userId ?? undefined);
    }
    try {
      const key = storageKey(userId);
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      return loadState(userId ?? undefined);
    } catch {
      return null;
    }
  }, [userId]);
  useEffect(() => {
    if (!enabled) return;
    const preferServer = preferServerOnlyRef.current;
    const local = preferServer ? null : readLocalStateIfExists();
    const lastGood = preferServer ? null : loadLastGood();
    const hasStrongRosterRef = { current: false };
    const preferLocal =
      local && isViable(local)
        ? local
        : lastGood && isViable(lastGood)
          ? lastGood
          : null;
    if (preferLocal && !preferServer) {
      lastVisualSigRef.current = buildOverlaySyncSignature(preferLocal);
      setState(preferLocal);
      /** placeholder 로컬의 updatedAt 이 API since/비교를 막지 않게 함 */
      if (hasMeaningfulMemberRoster(preferLocal)) {
        hasStrongRosterRef.current = true;
        lastUpdatedRef.current = preferLocal.updatedAt || 0;
        lastDonorRevRef.current = readDonorRankingsRevision(preferLocal);
        lastGoodRef.current = preferLocal;
        saveLastGood(preferLocal);
      } else {
        lastUpdatedRef.current = 0;
        lastDonorRevRef.current = 0;
      }
    } else {
      lastUpdatedRef.current = 0;
      lastDonorRevRef.current = 0;
      lastGoodRef.current = null;
    }
    const syncOnce = async (opts?: { forceFull?: boolean; membersRosterSync?: boolean }) => {
      if (syncingRef.current) {
        if (opts?.forceFull) pendingForceSyncRef.current = true;
        return;
      }
      syncingRef.current = true;
      try {
        const localNow = preferServerOnlyRef.current ? null : readLocalStateIfExists();
        const localStrong = hasMeaningfulMemberRoster(localNow);
        const shownForCompare = lastGoodRef.current;
        if (
          !preferServerOnlyRef.current &&
          localNow &&
          localStrong &&
          localNow.updatedAt &&
          localNow.updatedAt > lastUpdatedRef.current &&
          !shouldKeepLastGoodInsteadOf(localNow, STATE_PICK_OVERLAY_DONORS, lastGoodRef.current) &&
          !(
            shownForCompare &&
            isRicherDonationSnapshot(shownForCompare, localNow) &&
            !isNewerIntentionalDonationShrink(localNow, shownForCompare)
          )
        ) {
          const mergedLocal = applyOverlayDonationSync(localNow);
          const nextSig = buildOverlaySyncSignature(mergedLocal);
          lastUpdatedRef.current = mergedLocal.updatedAt || localNow.updatedAt;
          hasStrongRosterRef.current = true;
          if (nextSig !== lastVisualSigRef.current) {
            lastVisualSigRef.current = nextSig;
            setState(mergedLocal);
          }
          if (isViable(mergedLocal)) {
            lastGoodRef.current = mergedLocal;
            saveLastGood(mergedLocal);
          }
        }
        /** 관리자 iframe 미리보기 — 세션 캐시(즉시) 우선, LS donors 기준으로 엑셀 금액 재계산 */
        if (
          !opts?.forceFull &&
          !preferServerOnlyRef.current &&
          (isAdminDashboardPreviewEmbed() || isEmbeddedInSameOriginAdminFrame())
        ) {
          const peek = readLocalBroadcastState(userId) || readLocalStateIfExists();
          if (peek && (peek.updatedAt || 0) > 0 && hasMeaningfulMemberRoster(peek)) {
            const peekStamp = Math.max(
              Number(peek.membersRosterUpdatedAt || 0),
              Number(peek.updatedAt || 0)
            );
            const goodStamp = Math.max(
              Number(lastGoodRef.current?.membersRosterUpdatedAt || 0),
              Number(lastGoodRef.current?.updatedAt || 0)
            );
            /** 멤버 삭제 직후 stale LS 폴링이 구 로스터로 되돌리지 않게 */
            if (
              lastGoodRef.current &&
              peekStamp < goodStamp &&
              isMemberRosterStrictSuperset(lastGoodRef.current.members, peek.members || [])
            ) {
              return;
            }
            const rosterApply = applyLocalMemberRosterIfNewer(peek);
            if (rosterApply) return;
            const syncedPeek = applyOverlayDonationSync(peek);
            const peekSig = buildOverlaySyncSignature(syncedPeek);
            lastUpdatedRef.current = Math.max(
              lastUpdatedRef.current,
              syncedPeek.updatedAt || peek.updatedAt || 0
            );
            lastDonorRevRef.current = Math.max(
              lastDonorRevRef.current,
              readDonorRankingsRevision(syncedPeek)
            );
            if (peekSig !== lastVisualSigRef.current) {
              lastVisualSigRef.current = peekSig;
            }
            setState(syncedPeek);
            if (isViable(syncedPeek)) {
              lastGoodRef.current = syncedPeek;
              saveLastGood(syncedPeek);
            }
            return;
          }
        }
        const needRosterHydration = !hasStrongRosterRef.current;
        /**
         * OBS(preferServerOnly)도 매 tick forceFull 금지 — since/304로 본문·서버 부하를 줄인다.
         * 최초 로스터 미확보·명시 forceFull(SSE/visibility)만 전체 수신.
         */
        const forceFull = Boolean(opts?.forceFull) || needRosterHydration;
        const data = await loadStateFromApi(userId, {
          pick: "overlay-donors",
          ifUpdatedSince: forceFull ? 0 : overlaySinceRef.current,
          forceFull,
        });
        /** 304·일시 실패: 이미 동기화된 화면을 restoreLastGood 으로 깜빡이지 않음 */
        if (!data) {
          if (overlaySinceRef.current > 0 || lastGoodRef.current) return;
          restoreLastGood();
          return;
        }
        const remoteRosterRev = Number(data?.membersRosterUpdatedAt || 0);
        const lastRosterRev = Number(lastGoodRef.current?.membersRosterUpdatedAt || 0);
        if (remoteRosterRev > 0 && remoteRosterRev > lastRosterRev) {
          membersRosterSyncUntilRef.current = Date.now() + 45_000;
        }
        const remoteRev = Math.max(data?.updatedAt || 0, readDonorRankingsRevision(data || ({} as AppState)));
        const remoteStrong = hasMeaningfulMemberRoster(data);
        let remoteForApply = data;
        if (data && lastGoodRef.current && !preferServerOnlyRef.current) {
          const localReset = Number(lastGoodRef.current.settlementResetAt || 0);
          const remoteReset = Number(data.settlementResetAt || 0);
          if (remoteReset <= localReset) {
            const localDonors = Array.isArray(lastGoodRef.current.donors) ? lastGoodRef.current.donors : [];
            const remoteDonors = Array.isArray(data.donors) ? data.donors : [];
            const localIds = new Set(localDonors.map((d) => String(d.id || "")).filter(Boolean));
            const remoteIds = new Set(remoteDonors.map((d) => String(d.id || "")).filter(Boolean));
            const hasLocalOnly = localDonors.some((d) => {
              const id = String(d.id || "");
              return Boolean(id) && !remoteIds.has(id);
            });
            const hasRemoteOnly = remoteDonors.some((d) => {
              const id = String(d.id || "");
              return Boolean(id) && !localIds.has(id);
            });
            if (hasLocalOnly && hasRemoteOnly) {
              remoteForApply = mergeDonationApplyBase(data, lastGoodRef.current) ?? data;
            } else if (
              !hasLocalOnly &&
              !hasRemoteOnly &&
              localDonors.length > 0 &&
              donorsListContentDiffers(localDonors, remoteDonors)
            ) {
              remoteForApply = {
                ...data,
                donors: mergeDonorsForMultiTabSave(remoteDonors, localDonors, {
                  incomingUpdatedAt: Number(data.updatedAt || 0),
                  existingUpdatedAt: Number(lastGoodRef.current.updatedAt || 0),
                }),
              };
            }
          }
        }
        const remoteRicher = Boolean(
          remoteForApply && isRicherDonationSnapshot(remoteForApply, lastGoodRef.current)
        );
        /** 서버에 멤버가 늘어난 경우(추가) — last-good 로스터로 막지 않되, 금액이 빈약하면 last-good 금액을 합침 */
        const trustMemberRosterSync =
          Boolean(opts?.membersRosterSync) || Date.now() < membersRosterSyncUntilRef.current;
        let localRosterGrowPending =
          Boolean(remoteForApply) &&
          Boolean(lastGoodRef.current) &&
          isLocalMemberRosterGrowOverRemote(lastGoodRef.current, remoteForApply!);
        const rosterRevisionShrink =
          Boolean(remoteForApply) &&
          Boolean(lastGoodRef.current) &&
          isMemberRosterRevisionShrinkFromLocal(lastGoodRef.current, remoteForApply!);
        let rosterGrowMerged = false;
        /** 추가 SSE 직후 stale GET — last-good/LS 상위집합을 remote에 병합 (삭제 rev 상승 시 skip) */
        if (
          trustMemberRosterSync &&
          localRosterGrowPending &&
          !rosterRevisionShrink &&
          remoteForApply &&
          lastGoodRef.current
        ) {
          remoteForApply = {
            ...remoteForApply,
            members: mergeMemberRosterPreservingAmounts(
              remoteForApply.members || [],
              lastGoodRef.current.members
            ),
            memberPositions:
              lastGoodRef.current.memberPositions ?? remoteForApply.memberPositions,
            rankPositionLabels:
              lastGoodRef.current.rankPositionLabels ?? remoteForApply.rankPositionLabels,
            updatedAt: Math.max(
              Number(lastGoodRef.current.updatedAt || 0),
              Number(remoteForApply.updatedAt || 0)
            ),
          };
          rosterGrowMerged = true;
          localRosterGrowPending = false;
        }
        const remoteAddedMembers =
          Boolean(remoteForApply) &&
          Boolean(lastGoodRef.current) &&
          isMemberRosterStrictSuperset(
            remoteForApply!.members,
            lastGoodRef.current!.members
          );
        /**
         * 멤버 추가 직후: 서버 GET이 옛(짧은) 로스터면 last-good/LS 상위집합을 유지.
         * 멤버 삭제 SSE 직후에는 짧은 서버 로스터를 localHint 로 되돌리지 않음.
         */
        const remoteRosterShrinkEarly =
          Boolean(remoteForApply) &&
          Boolean(lastGoodRef.current) &&
          isServerAuthoritativeMemberRosterShrink(lastGoodRef.current, remoteForApply!);
        if (
          remoteForApply &&
          preferServerOnlyRef.current &&
          !remoteRosterShrinkEarly &&
          !rosterRevisionShrink
        ) {
          const localHint =
            lastGoodRef.current &&
            isMemberRosterStrictSuperset(
              lastGoodRef.current.members,
              remoteForApply.members || []
            )
              ? lastGoodRef.current
              : readLocalStateIfExists();
          if (
            localHint &&
            isMemberRosterStrictSuperset(localHint.members, remoteForApply.members || [])
          ) {
            const localAt = Number(localHint.updatedAt || 0);
            const ageMs = Date.now() - localAt;
            if (localAt > 0 && ageMs >= 0 && ageMs < 120_000) {
              remoteForApply = {
                ...remoteForApply,
                members: mergeMemberRosterPreservingAmounts(
                  remoteForApply.members || [],
                  localHint.members
                ),
                memberPositions: localHint.memberPositions ?? remoteForApply.memberPositions,
                rankPositionLabels:
                  localHint.rankPositionLabels ?? remoteForApply.rankPositionLabels,
                updatedAt: Math.max(localAt, Number(remoteForApply.updatedAt || 0)),
              };
            }
          }
        }
        if (
          remoteAddedMembers &&
          remoteForApply &&
          lastGoodRef.current &&
          isRicherDonationSnapshot(lastGoodRef.current, remoteForApply)
        ) {
          const goodDonors = normalizeDonorsArray(lastGoodRef.current.donors);
          const remoteDonors = normalizeDonorsArray(remoteForApply.donors);
          remoteForApply = {
            ...remoteForApply,
            members: mergeMemberRosterPreservingAmounts(
              lastGoodRef.current.members,
              remoteForApply.members
            ),
            donors: remoteDonors.length > 0 ? remoteDonors : goodDonors,
          };
        }
        /**
         * OBS: 서버에 후원·금액이 있으면 last-good 옛 값을 버리지 않고 서버를 따름.
         * 멤버 삭제 SSE(membersRosterSync) 직후에는 의도적 짧은 로스터만 poorer 로 막지 않음.
         */
        const remoteRosterShrink =
          rosterRevisionShrink ||
          (Boolean(remoteForApply) &&
            Boolean(lastGoodRef.current) &&
            isServerAuthoritativeMemberRosterShrink(lastGoodRef.current, remoteForApply!));
        const rejectPoorer =
          !remoteRosterShrink &&
          !remoteAddedMembers &&
          !(trustMemberRosterSync && localRosterGrowPending) &&
          !(trustMemberRosterSync && remoteRosterShrink) &&
          (preferServerOnlyRef.current
            ? shouldKeepStaleOverlayOverRemote(lastGoodRef.current, remoteForApply)
            : shouldRejectPoorerDonationRemote(lastGoodRef.current, remoteForApply));
        const shouldApplyRemote =
          !!remoteForApply &&
          !shouldKeepLastGoodInsteadOf(remoteForApply, STATE_PICK_OVERLAY_DONORS, lastGoodRef.current) &&
          !rejectPoorer &&
          (Boolean(opts?.forceFull) ||
            preferServerOnlyRef.current ||
            remoteAddedMembers ||
            remoteRosterShrink ||
            rosterGrowMerged ||
            remoteRev > overlaySinceRef.current ||
            remoteRicher ||
            (needRosterHydration && remoteStrong) ||
            (preferServerOnlyRef.current && !isEmptyDonationRemote(remoteForApply)));
        if (shouldApplyRemote && remoteForApply) {
          /** donors 는 있는데 members 합계가 비면 엑셀만 0 — 순위와 맞추기 */
          const toApply = applyOverlayDonationSync(remoteForApply);
          const appliedStrong = hasMeaningfulMemberRoster(toApply);
          const hasDonationData =
            normalizeDonorsArray(toApply.donors).length > 0 ||
            (toApply.members || []).some(
              (m) => Math.max(0, Number(m.account || 0)) + Math.max(0, Number(m.toon || 0)) > 0
            );
          const nextSig = buildOverlaySyncSignature(toApply);
          lastUpdatedRef.current = toApply.updatedAt || 0;
          lastDonorRevRef.current = readDonorRankingsRevision(toApply);
          if (appliedStrong || (preferServerOnlyRef.current && hasDonationData)) {
            hasStrongRosterRef.current = true;
          }
          if (nextSig !== lastVisualSigRef.current) {
            lastVisualSigRef.current = nextSig;
            setState(toApply);
          }
          if (isViable(toApply) && appliedStrong) {
            lastGoodRef.current = toApply;
            saveLastGood(toApply);
          } else if (preferServerOnlyRef.current && hasDonationData) {
            /** placeholder 로스터여도 OBS 세션 last-good으로 서버 스냅샷 유지 */
            lastGoodRef.current = toApply;
          }
        } else if (!localNow && !data) {
          restoreLastGood();
        }
      } catch {
        const localNow = preferServerOnlyRef.current ? null : readLocalStateIfExists();
        if (!localNow || !hasMeaningfulMemberRoster(localNow)) {
          restoreLastGood();
        }
      } finally {
        syncingRef.current = false;
        if (pendingForceSyncRef.current) {
          pendingForceSyncRef.current = false;
          void syncOnce({ forceFull: true });
        }
      }
    };
    const { schedule, cancel: cancelStateUpdatedSchedule } = createStateUpdatedScheduler(
      () => {
        void syncOnceRef.current();
      },
      { debounceMs: DONOR_STATE_UPDATED_DEBOUNCE_MS, maxWaitMs: DONOR_STATE_UPDATED_MAX_WAIT_MS }
    );
    scheduleStateUpdatedRef.current = schedule;
    syncOnceRef.current = syncOnce;
    const applyLocalMemberRosterIfNewer = (localNow: AppState | null): "grew" | "shrunk" | false => {
      if (!localNow || !Array.isArray(localNow.members) || localNow.members.length === 0) {
        return false;
      }
      if (shouldKeepLastGoodInsteadOf(localNow, STATE_PICK_OVERLAY_DONORS, lastGoodRef.current)) {
        return false;
      }
      const good = lastGoodRef.current;
      const localStamp = Math.max(
        Number(localNow.membersRosterUpdatedAt || 0),
        Number(localNow.updatedAt || 0)
      );
      const goodStamp = Math.max(
        Number(good?.membersRosterUpdatedAt || 0),
        Number(good?.updatedAt || 0)
      );
      const rosterGrew =
        !good ||
        (isMemberRosterStrictSuperset(localNow.members, good.members || []) &&
          localStamp >= goodStamp);
      const rosterShrunk =
        Boolean(good) &&
        hasMeaningfulMemberRoster(localNow) &&
        isMemberRosterStrictSuperset(good!.members || [], localNow.members) &&
        membersDifferByIds(good!.members || [], localNow.members) &&
        localStamp >= goodStamp;
      if (!rosterGrew && !rosterShrunk) return false;
      if (!hasMeaningfulMemberRoster(localNow)) return false;
      /**
       * 추가: last-good 금액 유지하며 로스터 확장.
       * 삭제: localNow id 집합을 따르고 남은 멤버 금액만 last-good 에서 보강.
       */
      const withRoster =
        good && membersDifferByIds(good.members || [], localNow.members)
          ? {
              ...localNow,
              members: mergeMemberRosterPreservingAmounts(good.members || [], localNow.members),
              donors:
                normalizeDonorsArray(localNow.donors).length > 0
                  ? localNow.donors
                  : good.donors,
              memberPositions: localNow.memberPositions ?? good.memberPositions,
              rankPositionLabels: localNow.rankPositionLabels ?? good.rankPositionLabels,
            }
          : localNow;
      const syncedLocal = applyOverlayDonationSync(withRoster);
      const nextSig = buildOverlaySyncSignature(syncedLocal);
      lastUpdatedRef.current = Math.max(
        lastUpdatedRef.current,
        Number(syncedLocal.updatedAt || localNow.updatedAt || 0)
      );
      if (nextSig !== lastVisualSigRef.current) {
        lastVisualSigRef.current = nextSig;
        setState(syncedLocal);
      }
      if (isViable(syncedLocal)) {
        lastGoodRef.current = syncedLocal;
        saveLastGood(syncedLocal);
      }
      return rosterShrunk ? "shrunk" : "grew";
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== storageKey(userId ?? undefined)) return;
      const localNow = readLocalStateIfExists();
      const rosterApply = applyLocalMemberRosterIfNewer(localNow);
      if (rosterApply === "grew") {
        void syncOnceRef.current({ forceFull: true, membersRosterSync: true });
        return;
      }
      if (rosterApply === "shrunk") {
        if (preferServerOnlyRef.current) {
          void syncOnceRef.current({ forceFull: true, membersRosterSync: true });
        }
        return;
      }
      if (preferServerOnlyRef.current) {
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      if (
        localNow &&
        hasMeaningfulMemberRoster(localNow) &&
        localNow.updatedAt &&
        localNow.updatedAt > lastUpdatedRef.current &&
        !shouldKeepLastGoodInsteadOf(localNow, STATE_PICK_OVERLAY_DONORS, lastGoodRef.current)
      ) {
        const syncedLocal = applyOverlayDonationSync(localNow);
        const nextSig = buildOverlaySyncSignature(syncedLocal);
        lastUpdatedRef.current = syncedLocal.updatedAt || localNow.updatedAt;
        if (nextSig !== lastVisualSigRef.current) {
          lastVisualSigRef.current = nextSig;
          setState(syncedLocal);
        }
        if (isViable(syncedLocal)) {
          lastGoodRef.current = syncedLocal;
          saveLastGood(syncedLocal);
        }
      } else {
        void syncOnceRef.current();
      }
    };
    const adminPreview =
      isAdminDashboardPreviewEmbed() || isEmbeddedInSameOriginAdminFrame();
    const liveSyncPoll =
      shouldSuppressOverlaySseConnection() ||
      isExternalOverlayBroadcastHost() ||
      isOverlayServerAuthoritativeUrl();
    const pollMs = isTimerOnlyOverlayBroadcastUrl()
      ? TIMER_ONLY_OVERLAY_POLL_MS
      : adminPreview
        ? DEFAULT_ADMIN_PREVIEW_POLL_MS
        : liveSyncPoll
          ? readOverlayLiveSyncPollMs()
          : readDonationListsOverlayPollMs();
    let stopPoll: (() => void) | undefined;
    if (pollMs > 0) {
      stopPoll = startStaggeredOverlayPoll(
        () => void syncOnceRef.current(),
        pollMs,
        `overlay-excel:${userId || "default"}`
      );
    }
    window.addEventListener("storage", onStorage);
    const unsubscribeLocal = subscribeBroadcastStateLocalUpdated((detail) => {
      if (!overlayUserIdsMatch(userId, detail.userId)) return;
      const localNow = readLocalBroadcastState(userId) || readLocalStateIfExists();
      /** 멤버 추가·삭제: richer 가드·preferServerOnly 보다 먼저 로스터 반영 */
      const rosterApply = applyLocalMemberRosterIfNewer(localNow);
      if (rosterApply === "grew") {
        void syncOnceRef.current({ forceFull: true, membersRosterSync: true });
        return;
      }
      if (rosterApply === "shrunk") {
        if (preferServerOnlyRef.current) {
          void syncOnceRef.current({ forceFull: true, membersRosterSync: true });
        }
        return;
      }
      if (preferServerOnlyRef.current) {
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      if (!localNow || shouldKeepLastGoodInsteadOf(localNow, STATE_PICK_OVERLAY_DONORS, lastGoodRef.current)) return;
      if (!hasMeaningfulMemberRoster(localNow)) {
        void syncOnceRef.current();
        return;
      }
      /**
       * 구 LS가 이미 맞은 투네·계좌를 덮지 않음 — 서버 force sync로 보정.
       * 단, 수동 삭제처럼 더 최신 LS 가 의도적으로 줄어든 경우 forceFull(빈/구 서버)로
       * 엑셀표를 0 초기화하지 않고 로컬 삭제를 그대로 적용한다.
       */
      if (lastGoodRef.current && isRicherDonationSnapshot(lastGoodRef.current, localNow)) {
        if (isNewerIntentionalDonationShrink(localNow, lastGoodRef.current)) {
          const mergedLocal = applyOverlayDonationSync(localNow);
          const nextSig = buildOverlaySyncSignature(mergedLocal);
          lastUpdatedRef.current = Math.max(lastUpdatedRef.current, mergedLocal.updatedAt || 0);
          lastDonorRevRef.current = Math.max(
            lastDonorRevRef.current,
            readDonorRankingsRevision(mergedLocal)
          );
          if (nextSig !== lastVisualSigRef.current) {
            lastVisualSigRef.current = nextSig;
            setState(mergedLocal);
          }
          if (isViable(mergedLocal)) {
            lastGoodRef.current = mergedLocal;
            saveLastGood(mergedLocal);
          }
          return;
        }
        void syncOnceRef.current({ forceFull: true });
        return;
      }
      const syncedLocal = applyOverlayDonationSync(localNow);
      const nextSig = buildOverlaySyncSignature(syncedLocal);
      lastUpdatedRef.current = Math.max(lastUpdatedRef.current, syncedLocal.updatedAt || 0);
      lastDonorRevRef.current = Math.max(
        lastDonorRevRef.current,
        readDonorRankingsRevision(syncedLocal)
      );
      if (nextSig !== lastVisualSigRef.current) {
        lastVisualSigRef.current = nextSig;
        setState(syncedLocal);
      }
      if (isViable(syncedLocal)) {
        lastGoodRef.current = syncedLocal;
        saveLastGood(syncedLocal);
      }
    });
    void syncOnce();
    return () => {
      cancelStateUpdatedSchedule();
      scheduleStateUpdatedRef.current = null;
      stopPoll?.();
      window.removeEventListener("storage", onStorage);
      unsubscribeLocal();
    };
  }, [enabled, userId, loadLastGood, readLocalStateIfExists, saveLastGood, mergeKeepingStrongRoster, restoreLastGood]);

  return { state, ready: state !== null };
}

function useCountUp(value: number, durationMs = 600) {
  const [display, setDisplay] = useState(value);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const prevValueRef = useRef<number>(value);

  useEffect(() => {
    const from = prevValueRef.current;
    const to = value;
    prevValueRef.current = to;
    if (durationMs <= 0 || Math.abs(to - from) < 1) {
      setDisplay(to);
      return;
    }
    startRef.current = performance.now();
    const loop = (t: number) => {
      const elapsed = t - startRef.current;
      const p = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (p < 1) rafRef.current = requestAnimationFrame(loop);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setDisplay(to);
    };
  }, [value, durationMs]);

  return display;
}

function OverlayTableNumCell({
  value,
  format,
  animate,
  className,
  style,
  allowNegative = false,
}: {
  value: number;
  format: (n: number) => string;
  animate: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** 퐁당퐁당 엑셀표처럼 마이너스 기여도를 음수 그대로 표기할 때 true */
  allowNegative?: boolean;
}) {
  const rounded = Math.round(Number(value) || 0);
  const safe = allowNegative || rounded < 0 ? rounded : Math.max(0, rounded);
  const display = useCountUp(safe, animate ? 600 : 0);
  return (
    <span className={className} style={style}>
      {format(animate ? display : safe)}
    </span>
  );
}

function useElapsed(startTs: number | null) {
  const [now, setNow] = useState(startTs || 0);
  useEffect(() => {
    setNow(Date.now());
    if (!startTs) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startTs]);
  if (!startTs) return null;
  const diff = Math.max(0, Math.floor((now - startTs) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const sec = diff % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function useServerTimer(timer: AppState["generalTimer"] | null): { text: string | null; paused: boolean; remainingSeconds: number | null } {
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const lastStableRef = useRef<{ remaining: number; paused: boolean } | null>(null);
  const holdUntilRef = useRef(0);
  const [remaining, setRemaining] = useState<number>(() => {
    const initial = timer ? getEffectiveRemainingTime(timer) : 0;
    if (timer && (initial > 0 || !timer.isActive)) {
      lastStableRef.current = { remaining: initial, paused: !timer.isActive };
    }
    return initial;
  });
  const timerKey = timer
    ? `${timer.remainingTime}:${timer.isActive}:${timer.lastUpdated}`
    : "none";

  useEffect(() => {
    if (!timer) return;
    holdUntilRef.current = 0;
    const tick = () => {
      const current = timerRef.current;
      if (!current) return;
      const eff = getEffectiveRemainingTime(current);
      if (eff > 0 || !current.isActive) {
        lastStableRef.current = { remaining: eff, paused: !current.isActive };
        holdUntilRef.current = 0;
        setRemaining(eff);
      } else if (lastStableRef.current && lastStableRef.current.remaining > 0 && current.isActive) {
        /** 동기화 직후 일시적 0 — 최대 1.5초만 직전 표시 유지 (1초 영구 고정 방지) */
        if (!holdUntilRef.current) holdUntilRef.current = Date.now() + 1500;
        if (Date.now() < holdUntilRef.current) {
          setRemaining(lastStableRef.current.remaining);
        } else {
          lastStableRef.current = { remaining: 0, paused: false };
          setRemaining(0);
        }
      } else {
        setRemaining(eff);
      }
    };
    tick();
    if (!timer.isActive) return;
    const id = window.setInterval(tick, 250);
    return () => clearInterval(id);
  }, [timerKey]);

  if (!timer) {
    const held = lastStableRef.current;
    if (!held) return { text: null, paused: false, remainingSeconds: null };
    const safe = Math.max(0, held.remaining);
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const sec = safe % 60;
    return {
      text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`,
      paused: held.paused,
      remainingSeconds: safe,
    };
  }
  const safe = Math.max(0, remaining);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const sec = safe % 60;
  return {
    text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`,
    paused: !timer.isActive,
    remainingSeconds: safe,
  };
}

function formatTimerText(elapsed: string | null, remainingSeconds?: number | null, showHours = false): string | null {
  if (remainingSeconds != null && Number.isFinite(remainingSeconds)) {
    return formatTimerClockText(remainingSeconds, showHours);
  }
  if (!elapsed) return null;
  const parts = elapsed.split(":").map((x) => parseInt(x, 10));
  if (parts.some((x) => Number.isNaN(x))) return elapsed;
  const h = parts.length === 3 ? parts[0] : 0;
  const m = parts.length >= 2 ? parts[parts.length - 2] : 0;
  const sec = parts[parts.length - 1] ?? 0;
  const totalSec = h * 3600 + m * 60 + sec;
  return formatTimerClockText(totalSec, showHours);
}

type ThemeId = "default" | "excel" | "excelLive" | "excelBlue" | "excelSlate" | "excelAmber" | "excelGold" | "excelPongdang" | "excelRose" | "excelNavy" | "excelTeal" | "excelPurple" | "excelEmerald" | "excelOrange" | "excelIndigo" | "excelViolet" | "neon" | "retro" | "minimal" | "rpg" | "pastel" | "neonExcel" | "rainbow" | "sunset" | "ocean" | "forest" | "aurora" | "violet" | "coral" | "mint" | "lava" | "ice";

const TABLE_BG_RGB: Record<string, [number, number, number]> = {
  default: [15, 20, 30],
  excel: [15, 20, 30],
  excelLive: [15, 20, 30],
  excelBlue: [15, 20, 30],
  excelAmber: [15, 20, 30],
  excelGold: [8, 8, 12],
  excelPongdang: [20, 16, 10],
  excelRose: [15, 20, 30],
  excelTeal: [15, 20, 30],
  excelPurple: [15, 20, 30],
  excelEmerald: [15, 20, 30],
  excelOrange: [15, 20, 30],
  excelIndigo: [15, 20, 30],
  excelSlate: [15, 20, 30],
  excelNavy: [15, 20, 30],
  excelViolet: [18, 5, 32],
  pastel: [15, 20, 30],
  neonExcel: [15, 20, 30],
};
const defaultTableBgRgb: [number, number, number] = [15, 20, 30];

function resolveTableSheetRgb(
  theme: ThemeId,
  overrideHex?: string
): [number, number, number] {
  if (overrideHex) {
    const parsed = parseHexRgb(overrideHex);
    if (parsed) return parsed;
  }
  return TABLE_BG_RGB[theme] ?? defaultTableBgRgb;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const norm = hex.trim();
  if (!/^#[0-9a-fA-F]{3,8}$/.test(norm)) return null;
  if (norm.length === 4) {
    return [
      parseInt(norm[1] + norm[1], 16),
      parseInt(norm[2] + norm[2], 16),
      parseInt(norm[3] + norm[3], 16),
    ];
  }
  if (norm.length >= 7) {
    return [
      parseInt(norm.slice(1, 3), 16),
      parseInt(norm.slice(3, 5), 16),
      parseInt(norm.slice(5, 7), 16),
    ];
  }
  return null;
}

function isLightTextHex(hex: string): boolean {
  const rgb = parseHexRgb(hex);
  if (!rgb) return true;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 >= 140;
}

/** 밝은 배경(흰 시트) 위 진한 글자용 — 흰색 기본 강제 대신 테마/시트에 맞춤 */
const TABLE_TEXT_OUTLINE_LIGHT_ON_DARK =
  "-1px -1px 0 rgba(6, 12, 24, 0.95), 1px -1px 0 rgba(6, 12, 24, 0.95), -1px 1px 0 rgba(6, 12, 24, 0.95), 1px 1px 0 rgba(6, 12, 24, 0.95), 0 2px 6px rgba(0,0,0,0.42)";
const TABLE_TEXT_OUTLINE_DARK_ON_LIGHT =
  "0 1px 2px rgba(255,255,255,0.92), 0 0 1px rgba(15,23,42,0.42), 0 1px 3px rgba(0,0,0,0.16)";
const TABLE_NUMERIC_OUTLINE_LIGHT_ON_DARK =
  "-1px -1px 0 rgba(6, 12, 24, 0.92), 1px -1px 0 rgba(6, 12, 24, 0.92), -1px 1px 0 rgba(6, 12, 24, 0.92), 1px 1px 0 rgba(6, 12, 24, 0.92), 0 0 3px rgba(6, 12, 24, 0.55), 0 2px 6px rgba(0, 0, 0, 0.45)";
const TABLE_NUMERIC_OUTLINE_DARK_ON_LIGHT =
  "0 1px 2px rgba(255,255,255,0.88), 0 0 1px rgba(15,23,42,0.38), 0 1px 3px rgba(0,0,0,0.14)";
/** Studio Glass — 방송 표 크롬 (다크 글래스 + violet/blue 액센트) */
const TABLE_BROADCAST_PANEL_BORDER = "rgba(255, 255, 255, 0.12)";
const TABLE_BROADCAST_PANEL_BG = "rgba(15, 20, 30, 0.70)";
/** 테마 자동(본문·헤더) — OBS 기본 흰색(+어두운 외곽선). 검은 글자는 본문 글자색에서 지정 */
const TABLE_BROADCAST_TEXT_AUTO = "#ffffff";
const TABLE_BROADCAST_PANEL_SHADOW = "0 8px 32px 0 rgba(0, 0, 0, 0.37)";
/** 엑셀 계열 본문(이름·금액) — OBS 기본은 흰색 */
const EXCEL_BODY_TEXT_DEFAULT = "#ffffff";
const EXCEL_BODY_TEXT_ON_LIGHT = EXCEL_BODY_TEXT_DEFAULT;
const EXCEL_BODY_TEXT_ON_DARK = EXCEL_BODY_TEXT_DEFAULT;
const EXCEL_LIGHT_NAME_CLS = "text-white font-semibold";
const EXCEL_LIGHT_ACCOUNT_CLS =
  "text-white font-bold whitespace-nowrap font-mono tabular-nums overflow-hidden";
const EXCEL_LIGHT_TOON_CLS =
  "text-white/90 font-semibold whitespace-nowrap font-mono tabular-nums overflow-hidden";
const EXCEL_DARK_NAME_CLS = "text-white font-semibold";
const EXCEL_DARK_ACCOUNT_CLS =
  "text-white font-bold whitespace-nowrap font-mono tabular-nums overflow-hidden";
const EXCEL_DARK_TOON_CLS =
  "text-white/90 font-semibold whitespace-nowrap font-mono tabular-nums overflow-hidden";

const THEMES: Record<ThemeId, {
  label: string;
  memberCls: string;
  nameCls: string;
  accountCls: string;
  toonCls: string;
  totalCls: string;
  totalWrapCls: string;
  rowCls: string;
  tableCls: string;
  headerCls: string;
  goalBarBg: string;
  goalBarFill: string;
  goalText: string;
  goalWrap: string;
  tickerCls: string;
  timerCls: string;
}> = {
  default: {
    label: "스튜디오 글래스",
    memberCls: "font-bold tracking-tight",
    nameCls: "text-white font-semibold studio-text-shadow",
    accountCls: "text-white font-bold studio-text-shadow",
    toonCls: "text-white/90 font-semibold studio-text-shadow",
    totalCls: "font-extrabold text-white studio-text-shadow",
    totalWrapCls: "bg-[rgba(15,20,30,0.7)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio shadow-glass",
    rowCls: "px-2 py-1 bg-white/[0.04] hover:bg-white/[0.08] transition-colors",
    tableCls: "bg-[rgba(15,20,30,0.55)] border border-white/12 rounded-studio overflow-hidden border-collapse backdrop-blur-studio shadow-glass",
    headerCls: "bg-gradient-to-r from-studio-violet/80 to-studio-blue/80 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-white/10",
    goalBarFill: "bg-gradient-to-r from-studio-violet to-studio-blue",
    goalText: "text-white font-bold studio-text-shadow",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] rounded-studio p-1 backdrop-blur-studio shadow-glass",
    tickerCls: "text-white font-semibold studio-text-shadow",
    timerCls: "font-mono text-white/90 studio-text-shadow",
  },
  excel: {
    label: "엑셀(녹색)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white studio-text-shadow",
    totalWrapCls: "bg-[rgba(33,115,70,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "px-2 py-1 align-middle bg-white/[0.03]",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(33,115,70,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-white/10",
    goalBarFill: "bg-[#217346]",
    goalText: "text-white font-mono font-bold studio-text-shadow",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-studio-mint font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelLive: {
    label: "방송 엑셀(청록·줄무늬)",
    memberCls: "font-mono font-semibold",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white studio-text-shadow",
    totalWrapCls: "bg-[rgba(26,82,118,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "px-2 py-1 align-middle bg-white/[0.03]",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(26,82,118,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-white/10",
    goalBarFill: "bg-[#1a5276]",
    goalText: "text-white font-mono font-bold studio-text-shadow",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-sky-300 font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelBlue: {
    label: "엑셀(파랑)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(37,99,235,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "px-2 py-1 align-middle bg-white/[0.03]",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(37,99,235,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-white/10",
    goalBarFill: "bg-[#2563eb]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#2563eb] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelSlate: {
    label: "엑셀(슬레이트)",
    memberCls: "font-mono",
    nameCls: EXCEL_DARK_NAME_CLS,
    accountCls: EXCEL_DARK_ACCOUNT_CLS,
    toonCls: EXCEL_DARK_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(51,65,85,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "px-2 py-1 align-middle bg-white/[0.03]",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(51,65,85,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-700",
    goalBarFill: "bg-slate-500",
    goalText: "text-slate-200 font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-slate-300 font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelAmber: {
    label: "엑셀(앰버)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(217,119,6,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-amber-200 px-2 py-1 align-middle bg-amber-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(217,119,6,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-amber-200",
    goalBarFill: "bg-[#d97706]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#d97706] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelGold: {
    label: "엑셀(웹후원 골드)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[#ffc107] border border-[#ffc107] px-2 py-1",
    rowCls: "px-2 py-1 align-middle",
    tableCls: "bg-transparent border-collapse overflow-visible",
    headerCls: "bg-[#ffc107] text-[#1a1408] font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-amber-900/40",
    goalBarFill: "bg-[#ffc107]",
    goalText: "text-[#ffc107] font-mono font-bold",
    goalWrap: "border border-[#ffc107]/50 bg-transparent p-1 rounded-studio",
    tickerCls: "text-[#ffc107] font-mono font-bold",
    timerCls: "font-mono text-white bg-black/80 px-2 rounded-lg border border-[#ffc107]",
  },
  excelPongdang: {
    label: "엑셀(퐁당퐁당)",
    memberCls: "font-mono",
    nameCls: "text-emerald-100 font-semibold",
    accountCls: "text-emerald-100 font-semibold tabular-nums overflow-hidden",
    toonCls: "text-emerald-100 font-semibold tabular-nums overflow-hidden",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[#064e3b] border border-[#10b981] px-2 py-1",
    rowCls: "px-2 py-1 align-middle text-emerald-100",
    tableCls: "bg-transparent border-collapse overflow-visible",
    headerCls: "bg-[#064e3b] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-emerald-950/60",
    goalBarFill: "bg-[#10b981]",
    goalText: "text-[#34d399] font-mono font-bold",
    goalWrap: "border border-[#10b981]/60 bg-transparent p-1 rounded-studio",
    tickerCls: "text-[#34d399] font-mono font-bold",
    timerCls: "font-mono text-white bg-black/80 px-2 rounded-lg border border-[#10b981]",
  },
  excelRose: {
    label: "엑셀(로즈)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(225,29,72,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-rose-200 px-2 py-1 align-middle bg-rose-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(225,29,72,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-rose-200",
    goalBarFill: "bg-[#e11d48]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#e11d48] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelNavy: {
    label: "엑셀(네이비)",
    memberCls: "font-mono",
    nameCls: EXCEL_DARK_NAME_CLS,
    accountCls: EXCEL_DARK_ACCOUNT_CLS,
    toonCls: EXCEL_DARK_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(30,58,138,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "px-2 py-1 align-middle bg-white/[0.03]",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(30,58,138,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-600",
    goalBarFill: "bg-[#1e40af]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-sky-300 font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelTeal: {
    label: "엑셀(틸)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(13,148,136,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-teal-200 px-2 py-1 align-middle bg-teal-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(13,148,136,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-teal-200",
    goalBarFill: "bg-[#0d9488]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#0d9488] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelPurple: {
    label: "엑셀(퍼플)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(124,58,237,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-purple-200 px-2 py-1 align-middle bg-purple-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(124,58,237,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-purple-200",
    goalBarFill: "bg-[#7c3aed]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#7c3aed] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelEmerald: {
    label: "엑셀(에메랄드)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(5,150,105,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-emerald-200 px-2 py-1 align-middle bg-emerald-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(5,150,105,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-emerald-200",
    goalBarFill: "bg-[#059669]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#059669] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelOrange: {
    label: "엑셀(오렌지)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(234,88,12,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-orange-200 px-2 py-1 align-middle bg-orange-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(234,88,12,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-orange-200",
    goalBarFill: "bg-[#ea580c]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#ea580c] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelIndigo: {
    label: "엑셀(인디고)",
    memberCls: "font-mono",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-[rgba(79,70,229,0.72)] border border-white/12 px-2 py-1 rounded-studio backdrop-blur-studio",
    rowCls: "border border-indigo-200 px-2 py-1 align-middle bg-indigo-50",
    tableCls: "bg-[rgba(15,20,30,0.55)] border-collapse backdrop-blur-studio shadow-glass rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(79,70,229,0.72)] text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-indigo-200",
    goalBarFill: "bg-[#4f46e5]",
    goalText: "text-white font-mono font-bold",
    goalWrap: "border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 rounded-studio backdrop-blur-studio",
    tickerCls: "text-[#4f46e5] font-mono font-bold",
    timerCls: "font-mono text-white/80 bg-white/10 px-2 rounded-studio",
  },
  excelViolet: {
    label: "엑셀(바이올렛 럭셔리)",
    memberCls: "font-mono font-semibold",
    nameCls: EXCEL_LIGHT_NAME_CLS,
    accountCls: EXCEL_LIGHT_ACCOUNT_CLS,
    toonCls: EXCEL_LIGHT_TOON_CLS,
    totalCls: "font-bold text-white studio-text-shadow",
    totalWrapCls: "bg-[rgba(46,8,84,0.85)] border border-purple-500/50 px-2 py-1 rounded-studio backdrop-blur-studio shadow-[0_0_12px_rgba(168,85,247,0.35)]",
    rowCls: "px-2 py-1 align-middle",
    tableCls: "bg-[rgba(18,5,32,0.85)] border border-purple-500/70 border-collapse backdrop-blur-studio shadow-[0_0_16px_rgba(168,85,247,0.45)] rounded-studio overflow-hidden",
    headerCls: "bg-[rgba(46,8,84,0.92)] text-white font-bold px-2 py-1 text-sm border-b border-purple-500/40",
    goalBarBg: "bg-purple-950/60",
    goalBarFill: "bg-gradient-to-r from-purple-700 via-purple-500 to-fuchsia-400",
    goalText: "text-white font-mono font-bold studio-text-shadow",
    goalWrap: "border border-purple-500/50 bg-[rgba(18,5,32,0.75)] p-1 rounded-studio backdrop-blur-studio shadow-[0_0_12px_rgba(168,85,247,0.35)]",
    tickerCls: "text-purple-300 font-mono font-bold",
    timerCls: "font-mono text-purple-200 bg-purple-950/80 px-2 rounded-studio border border-purple-500/50 shadow-[0_0_10px_rgba(168,85,247,0.35)]",
  },
  neon: {
    label: "네온",
    memberCls: "font-black tracking-wide",
    nameCls: "text-cyan-300 studio-text-shadow",
    accountCls: "text-fuchsia-400 studio-text-shadow tabular-nums overflow-hidden",
    toonCls: "text-yellow-300 studio-text-shadow tabular-nums overflow-hidden",
    totalCls: "font-black text-lime-300 studio-text-shadow",
    totalWrapCls: "bg-neutral-900/90 border border-cyan-500/50 px-2 py-1 rounded",
    rowCls: "border-b border-cyan-500/30 px-2 py-1 bg-black/40",
    tableCls: "bg-black/60 border border-cyan-500/50 rounded-lg overflow-hidden border-collapse shadow-lg",
    headerCls: "bg-gradient-to-r from-cyan-600/80 to-fuchsia-600/80 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-neutral-900/80 border border-cyan-500/40",
    goalBarFill: "bg-gradient-to-r from-fuchsia-500 via-cyan-400 to-lime-400 shadow-glass",
    goalText: "text-white font-black studio-text-shadow",
    goalWrap: "border border-cyan-500/40 bg-black/60 rounded p-1",
    tickerCls: "text-cyan-300 font-bold studio-text-shadow",
    timerCls: "font-mono text-fuchsia-300 studio-text-shadow",
  },
  retro: {
    label: "레트로",
    memberCls: "font-mono font-bold",
    nameCls: "text-amber-100",
    accountCls: "text-green-400",
    toonCls: "text-green-600",
    totalCls: "font-mono font-bold text-green-300",
    totalWrapCls: "border-2 border-green-500/60 bg-black/70 px-4 py-2 rounded",
    rowCls: "border-b border-green-500/40 px-2 py-1 bg-black/50",
    tableCls: "bg-black/70 border-2 border-green-500/60 rounded overflow-hidden border-collapse shadow-lg",
    headerCls: "bg-green-800/90 text-amber-100 font-bold px-2 py-1 border-b border-green-500 text-sm",
    goalBarBg: "bg-black/80 border border-green-500/50",
    goalBarFill: "bg-green-500",
    goalText: "text-green-300 font-mono font-bold",
    goalWrap: "border border-green-500/50 bg-black/70",
    tickerCls: "text-green-400 font-mono",
    timerCls: "font-mono text-green-300/80",
  },
  minimal: {
    label: "미니멀",
    memberCls: "font-light tracking-widest",
    nameCls: "text-white/90",
    accountCls: "text-white/70",
    toonCls: "text-white/40",
    totalCls: "font-thin text-white/80 tracking-[0.2em]",
    totalWrapCls: "bg-white/5 border border-white/10 px-2 py-1",
    rowCls: "border-b border-white/5 px-2 py-1",
    tableCls: "bg-black/30 border border-white/10 rounded overflow-hidden border-collapse",
    headerCls: "bg-white/10 text-white/80 font-light px-2 py-1 text-sm tracking-wider",
    goalBarBg: "bg-white/10",
    goalBarFill: "bg-white/50",
    goalText: "text-white/70 font-light tracking-wider",
    goalWrap: "border border-white/10 bg-black/30 rounded p-1",
    tickerCls: "text-white/60 font-light",
    timerCls: "font-mono text-white/40 font-light",
  },
  rpg: {
    label: "RPG",
    memberCls: "font-bold",
    nameCls: "text-yellow-200 studio-text-shadow",
    accountCls: "text-red-400",
    toonCls: "text-sky-400",
    totalCls: "font-extrabold text-yellow-300",
    totalWrapCls: "bg-gradient-to-r from-amber-900/80 via-amber-800/80 to-amber-900/80 border-2 border-yellow-600/70 px-4 py-2 rounded-lg shadow-glass",
    rowCls: "bg-slate-900/70 border-b border-slate-600/50 px-3 py-1",
    tableCls: "bg-slate-900/90 border-2 border-yellow-600/60 rounded-lg overflow-hidden border-collapse shadow-lg",
    headerCls: "bg-gradient-to-r from-amber-800 to-yellow-700 text-yellow-200 font-bold px-3 py-1 border-b border-yellow-600/70 text-sm",
    goalBarBg: "bg-slate-900/80 border-2 border-yellow-700/60 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-red-600 via-orange-500 to-yellow-400 rounded-lg shadow-glass",
    goalText: "text-yellow-200 font-extrabold studio-text-shadow",
    goalWrap: "bg-slate-900/70 border border-yellow-700/50 rounded-lg p-1",
    tickerCls: "text-yellow-300 font-bold",
    timerCls: "font-mono text-sky-300",
  },
  pastel: {
    label: "파스텔",
    memberCls: "font-semibold studio-text-shadow",
    nameCls: "text-white font-semibold studio-text-shadow",
    accountCls: "text-white font-medium tabular-nums studio-text-shadow",
    toonCls: "text-white/85 tabular-nums studio-text-shadow",
    totalCls: "font-bold text-white studio-text-shadow",
    totalWrapCls: "rounded-studio border border-white/12 bg-[rgba(15,20,30,0.7)] px-3 py-1 backdrop-blur-studio shadow-glass",
    rowCls: "px-2 py-1 align-middle bg-white/[0.03]",
    tableCls: "overflow-hidden rounded-studio border border-white/12 border-collapse bg-[rgba(15,20,30,0.55)] shadow-glass backdrop-blur-studio",
    headerCls: "bg-gradient-to-r from-studio-violet/70 to-studio-blue/70 px-2 py-1 text-sm font-bold text-white studio-text-shadow",
    goalBarBg: "rounded-full border border-white/12 bg-white/10 backdrop-blur-studio",
    goalBarFill: "rounded-full bg-gradient-to-r from-studio-violet to-studio-blue",
    goalText: "font-semibold text-white studio-text-shadow",
    goalWrap: "rounded-studio border border-white/12 bg-[rgba(15,20,30,0.55)] p-1 backdrop-blur-studio shadow-glass",
    tickerCls: "font-semibold text-white studio-text-shadow",
    timerCls: "font-mono text-white/90 studio-text-shadow",
  },
  neonExcel: {
    label: "네온 엑셀",
    memberCls: "font-mono font-bold",
    nameCls: "text-white",
    accountCls: "text-center text-slate-400 font-mono whitespace-nowrap",
    toonCls: "text-right text-slate-400 font-mono whitespace-nowrap",
    totalCls: "font-mono font-black text-cyan-300 tabular-nums whitespace-nowrap",
    totalWrapCls: "bg-[rgba(15,20,30,0.7)] px-1 py-1 border-t border-studio-blue/50 rounded-studio",
    rowCls: "bg-slate-900/40 py-1.5 px-1 border-b border-slate-800 last:border-none",
    tableCls: "border border-white/12 bg-[rgba(15,20,30,0.55)] rounded-studio overflow-hidden backdrop-blur-studio shadow-glass",
    headerCls: "bg-cyan-900/30 text-cyan-300 font-mono py-1 px-1 border-b border-cyan-500/50 uppercase",
    goalBarBg: "bg-black/60 border border-cyan-500/30 rounded",
    goalBarFill: "bg-gradient-to-r from-cyan-500 to-fuchsia-500 shadow-glass",
    goalText: "text-cyan-300 font-mono font-bold",
    goalWrap: "border border-cyan-500/30 bg-black/40 rounded p-1",
    tickerCls: "text-cyan-300 font-mono font-bold",
    timerCls: "font-mono text-cyan-400 studio-text-shadow",
  },
  rainbow: {
    label: "무지개",
    memberCls: "font-bold",
    nameCls: "text-white studio-text-shadow",
    accountCls: "text-amber-200 tabular-nums",
    toonCls: "text-cyan-200 tabular-nums",
    totalCls: "font-black text-white studio-text-shadow",
    totalWrapCls: "bg-gradient-to-r from-red-500 via-orange-500 via-yellow-500 via-green-500 via-blue-500 to-purple-500 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-white/20 px-2 py-1 bg-black/50",
    tableCls: "bg-black/70 border-2 border-white/30 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-red-600 via-orange-500 via-yellow-500 via-green-500 via-blue-600 to-purple-600 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-black/60 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-red-500 via-orange-400 via-yellow-400 via-green-400 via-blue-500 to-purple-500 rounded-lg shadow-glass",
    goalText: "text-white font-bold studio-text-shadow",
    goalWrap: "border border-white/20 bg-black/60 rounded-lg p-1",
    tickerCls: "text-amber-200 font-bold",
    timerCls: "font-mono text-cyan-300",
  },
  sunset: {
    label: "일몰",
    memberCls: "font-semibold",
    nameCls: "text-orange-100",
    accountCls: "text-amber-200 tabular-nums",
    toonCls: "text-rose-300 tabular-nums",
    totalCls: "font-bold text-yellow-100",
    totalWrapCls: "bg-gradient-to-r from-orange-600 via-rose-500 to-purple-600 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-orange-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-orange-950/80 border border-orange-500/40 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-orange-600 to-rose-600 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-orange-500 via-rose-500 to-purple-500 rounded-lg shadow-glass",
    goalText: "text-orange-100 font-bold",
    goalWrap: "border border-orange-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-amber-200 font-semibold",
    timerCls: "font-mono text-rose-300",
  },
  ocean: {
    label: "오션",
    memberCls: "font-semibold",
    nameCls: "text-cyan-100",
    accountCls: "text-sky-300 tabular-nums",
    toonCls: "text-teal-300 tabular-nums",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-600 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-cyan-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-cyan-950/60 border border-cyan-500/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-cyan-400 via-blue-400 to-indigo-500 rounded-lg shadow-glass",
    goalText: "text-cyan-100 font-bold",
    goalWrap: "border border-cyan-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-cyan-300 font-semibold",
    timerCls: "font-mono text-sky-300",
  },
  forest: {
    label: "포레스트",
    memberCls: "font-semibold",
    nameCls: "text-emerald-100",
    accountCls: "text-lime-300 tabular-nums",
    toonCls: "text-green-400 tabular-nums",
    totalCls: "font-bold text-lime-100",
    totalWrapCls: "bg-gradient-to-r from-emerald-600 via-green-500 to-teal-600 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-emerald-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-emerald-950/60 border border-emerald-500/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-emerald-500 via-green-400 to-teal-500 rounded-lg shadow-glass",
    goalText: "text-emerald-100 font-bold",
    goalWrap: "border border-emerald-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-lime-300 font-semibold",
    timerCls: "font-mono text-emerald-300",
  },
  aurora: {
    label: "오로라",
    memberCls: "font-semibold",
    nameCls: "text-purple-100",
    accountCls: "text-fuchsia-300 tabular-nums",
    toonCls: "text-cyan-300 tabular-nums",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-gradient-to-r from-purple-500 via-fuchsia-500 via-cyan-500 to-emerald-500 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-purple-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 via-purple-950/50 to-cyan-950/40 border border-purple-500/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-purple-600 via-fuchsia-500 to-cyan-500 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-purple-400 via-fuchsia-400 via-cyan-400 to-emerald-400 rounded-lg shadow-glass",
    goalText: "text-purple-100 font-bold",
    goalWrap: "border border-purple-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-fuchsia-300 font-semibold",
    timerCls: "font-mono text-cyan-300",
  },
  violet: {
    label: "바이올렛",
    memberCls: "font-semibold",
    nameCls: "text-violet-100",
    accountCls: "text-purple-300 tabular-nums",
    toonCls: "text-fuchsia-300 tabular-nums",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-gradient-to-r from-violet-600 via-purple-500 to-fuchsia-600 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-violet-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-violet-950/70 border border-violet-500/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-violet-500 via-purple-400 to-fuchsia-500 rounded-lg shadow-glass",
    goalText: "text-violet-100 font-bold",
    goalWrap: "border border-violet-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-purple-300 font-semibold",
    timerCls: "font-mono text-fuchsia-300",
  },
  coral: {
    label: "코랄",
    memberCls: "font-semibold",
    nameCls: "text-rose-100",
    accountCls: "text-orange-300 tabular-nums",
    toonCls: "text-pink-300 tabular-nums",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-gradient-to-r from-rose-500 via-orange-400 to-amber-500 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-rose-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-rose-950/60 border border-rose-500/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-rose-600 to-amber-500 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-rose-500 via-orange-400 to-amber-400 rounded-lg shadow-glass",
    goalText: "text-rose-100 font-bold",
    goalWrap: "border border-rose-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-orange-300 font-semibold",
    timerCls: "font-mono text-pink-300",
  },
  mint: {
    label: "민트",
    memberCls: "font-semibold",
    nameCls: "text-teal-100",
    accountCls: "text-emerald-300 tabular-nums",
    toonCls: "text-cyan-300 tabular-nums",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-gradient-to-r from-teal-500 via-emerald-500 to-cyan-500 px-4 py-2 rounded-lg shadow-lg",
    rowCls: "border-b border-teal-500/30 px-2 py-1 bg-slate-900/70",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-teal-950/60 border border-teal-500/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-teal-600 to-cyan-500 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-teal-400 via-emerald-400 to-cyan-400 rounded-lg shadow-glass",
    goalText: "text-teal-100 font-bold",
    goalWrap: "border border-teal-500/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-emerald-300 font-semibold",
    timerCls: "font-mono text-cyan-300",
  },
  lava: {
    label: "라바",
    memberCls: "font-bold",
    nameCls: "text-red-100",
    accountCls: "text-orange-300 tabular-nums",
    toonCls: "text-yellow-300 tabular-nums",
    totalCls: "font-black text-yellow-100",
    totalWrapCls: "bg-gradient-to-r from-red-600 via-orange-500 to-yellow-500 px-4 py-2 rounded-lg shadow-glass",
    rowCls: "border-b border-red-500/40 px-2 py-1 bg-slate-900/80",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-red-950/70 border-2 border-red-500/60 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-red-600 via-orange-500 to-yellow-500 text-white font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-red-500 via-orange-400 to-yellow-400 rounded-lg shadow-glass",
    goalText: "text-red-100 font-bold",
    goalWrap: "border border-red-500/50 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-orange-300 font-bold",
    timerCls: "font-mono text-yellow-300",
  },
  ice: {
    label: "아이스",
    memberCls: "font-semibold",
    nameCls: "text-sky-100",
    accountCls: "text-cyan-200 tabular-nums",
    toonCls: "text-blue-200 tabular-nums",
    totalCls: "font-bold text-white",
    totalWrapCls: "bg-gradient-to-r from-cyan-300 via-sky-300 to-blue-400 px-4 py-2 rounded-lg shadow-glass",
    rowCls: "border-b border-cyan-400/30 px-2 py-1 bg-slate-900/80",
    tableCls: "bg-gradient-to-b from-slate-900/95 to-cyan-950/50 border border-cyan-400/50 rounded-xl overflow-hidden border-collapse shadow-glass",
    headerCls: "bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 text-slate-900 font-bold px-2 py-1 text-sm",
    goalBarBg: "bg-slate-800/80 rounded-lg",
    goalBarFill: "bg-gradient-to-r from-cyan-300 via-sky-300 to-blue-400 rounded-lg shadow-glass",
    goalText: "text-sky-100 font-bold",
    goalWrap: "border border-cyan-400/40 bg-slate-900/80 rounded-lg p-1",
    tickerCls: "text-cyan-200 font-semibold",
    timerCls: "font-mono text-sky-300",
  },
};

function PersonalGoalBoard({
  items,
  themeId,
  fontSize,
}: {
  items: Array<{ id: string; name: string; current: number; goal: number; pct: number }>;
  themeId: "goalClassic" | "goalNeon";
  fontSize: number;
}) {
  const palette = themeId === "goalNeon"
    ? ["#7C4DFF", "#FFD54F", "#FF4D8D", "#63E6BE", "#4FC3F7", "#FFB74D"]
    : ["#8C7DFF", "#F7D44A", "#E45C8B", "#6FC1FF", "#7ED39E", "#FDBA74"];
  const cardClass = themeId === "goalNeon"
    ? "bg-slate-900/85 border border-cyan-300/40 shadow-glass"
    : "bg-slate-800/90 border border-white/20";
  const dimTextClass = themeId === "goalNeon" ? "text-cyan-100/80" : "text-white/75";
  const currentTextClass = themeId === "goalNeon" ? "text-white" : "text-white";
  const barBgClass = themeId === "goalNeon" ? "bg-slate-700/80" : "bg-slate-600/60";
  const num = (n: number) => Math.max(0, Math.round(n)).toLocaleString("ko-KR");

  return (
    <div className="min-w-[300px] max-w-[440px]">
      {items.length === 0 && (
        <div className={`rounded ${cardClass} p-2 ${dimTextClass}`} style={{ fontSize: Math.max(10, Math.round(fontSize * 0.72)) }}>
          목표(원) 입력된 멤버가 없습니다.
        </div>
      )}
      <div className="space-y-3">
        {items.map((it, idx) => {
          const accent = palette[idx % palette.length];
          const remain = Math.max(0, it.goal - it.current);
          const barH = Math.max(16, Math.round(fontSize * 0.55));
          return (
          <div key={it.id} className={`overlay-goal-card rounded-xl ${cardClass}`} style={{ padding: "0.75rem 1rem" }}>
            <div className="flex items-center justify-between gap-3 flex-wrap" style={{ paddingBottom: "0.5rem" }}>
              <span
                className="px-3 py-1 rounded-md border font-bold tracking-wide text-white shrink-0"
                style={{ borderColor: accent, fontSize: Math.max(14, Math.round(fontSize * 0.72)), minWidth: 90 }}
              >
                {it.name}
              </span>
              <span className={dimTextClass} style={{ fontSize: Math.max(12, Math.round(fontSize * 0.66)) }}>
                남은 금액: {num(remain)}
              </span>
              <span className={dimTextClass} style={{ fontSize: Math.max(12, Math.round(fontSize * 0.66)) }}>
                {Math.round(it.pct)}%
              </span>
            </div>
            <div className="flex items-center justify-end gap-2" style={{ paddingBottom: "0.5rem" }}>
              <span className={currentTextClass} style={{ color: accent, fontWeight: 800, fontSize: Math.max(14, Math.round(fontSize * 0.72)) }}>
                {num(it.current)}원
              </span>
              <span className={dimTextClass} style={{ fontSize: Math.max(12, Math.round(fontSize * 0.66)) }}>
                / {num(it.goal)}
              </span>
            </div>
            <div className={`overlay-goal-bar ${barBgClass} overflow-hidden`} style={{ height: barH, borderRadius: 999 }}>
              <div style={{ width: `${Math.min(100, Math.max(0, it.pct))}%`, height: "100%", background: accent, borderRadius: 999 }} />
            </div>
          </div>
        )})}
      </div>
    </div>
  );
}

function DonorTicker({ donors, theme, fontSize, color, bgColor, bgOpacity, full, duration, gap, limit, unit, locale, placeholderText, previewGuide, tickerTheme, tickerGlow, tickerShadow }: { donors: Donor[]; theme: typeof THEMES.default; fontSize: number; color?: string; bgColor?: string; bgOpacity?: number; full?: boolean; duration?: number; gap?: number; limit?: number; unit?: string; locale?: string; placeholderText?: string; previewGuide?: boolean; tickerTheme?: string; tickerGlow?: number; tickerShadow?: number }) {
  const recent = useMemo(() => {
    const lim = Math.max(1, limit || 5);
    const sorted = donors.slice().sort((a, b) => b.at - a.at);
    const byName = new Map<string, { name: string; at: number; account: number; toon: number }>();
    for (const d of sorted) {
      if (resolveEffectiveDonorTarget(d) === "toon") continue;
      const key = (d.name || "무명").trim() || "무명";
      const prev = byName.get(key);
      if (!prev) {
        byName.set(key, {
          name: key,
          at: d.at || 0,
          account: (d.amount || 0),
          toon: 0,
        });
        continue;
      }
      byName.set(key, {
        name: key,
        at: Math.max(prev.at, d.at || 0),
        account: prev.account + (d.amount || 0),
        toon: prev.toon,
      });
    }
    return Array.from(byName.values())
      .sort((a, b) => b.at - a.at)
      .slice(0, lim);
  }, [donors, limit]);
  const stream = useMemo(() => {
    if (!recent.length) return [];
    const minItems = Math.max(24, (limit || 5) * 10);
    const out: { name: string; at: number; account: number; toon: number }[] = [];
    while (out.length < minItems) out.push(...recent);
    return out.slice(0, minItems);
  }, [recent, limit]);

  const runtimeTickerCfg = typeof window !== "undefined" ? (window as any).__overlayTickerConfig : null;
  const shouldShowGuide = typeof previewGuide === "boolean"
    ? previewGuide
    : (runtimeTickerCfg && typeof runtimeTickerCfg.previewGuide === "boolean")
      ? runtimeTickerCfg.previewGuide
      : (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("previewGuide") === "true" : false);
  const tickerThemeValue = tickerTheme || (runtimeTickerCfg?.tickerTheme || (typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search).get("tickerTheme") || "auto")
    : "auto"));
  const tickerGlowValue = typeof tickerGlow === "number"
    ? Math.max(0, Math.min(100, tickerGlow))
    : (typeof runtimeTickerCfg?.tickerGlow === "number")
      ? Math.max(0, Math.min(100, runtimeTickerCfg.tickerGlow))
      : (typeof window !== "undefined" ? Math.max(0, Math.min(100, parseInt(new URLSearchParams(window.location.search).get("tickerGlow") || "45", 10))) : 45);
  const tickerShadowValue = typeof tickerShadow === "number"
    ? Math.max(0, Math.min(100, tickerShadow))
    : (typeof runtimeTickerCfg?.tickerShadow === "number")
      ? Math.max(0, Math.min(100, runtimeTickerCfg.tickerShadow))
      : (typeof window !== "undefined" ? Math.max(0, Math.min(100, parseInt(new URLSearchParams(window.location.search).get("tickerShadow") || "35", 10))) : 35);
  const baseTickerThemeStyle: React.CSSProperties =
    tickerThemeValue === "neon"
      ? { color: "#8cf4ff", fontWeight: 700 }
      : tickerThemeValue === "warm"
      ? { color: "#ffd28a", fontWeight: 700 }
      : tickerThemeValue === "ice"
      ? { color: "#c5e9ff", fontWeight: 700 }
      : tickerThemeValue === "mono"
      ? { color: "#e5e7eb", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontWeight: 700 }
      : tickerThemeValue === "accent"
      ? { color: "#fcd34d", fontWeight: 700 }
      : {};
  const colorWithAlpha = (hex: string, alpha: number): string => {
    const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return hex;
    const raw = m[1];
    const normalized = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
    const r = parseInt(normalized.slice(0, 2), 16);
    const g = parseInt(normalized.slice(2, 4), 16);
    const b = parseInt(normalized.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
  };
  const normalizeColorWithAlpha = (input: string, alpha: number): string => {
    const trimmed = input.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("#")) return colorWithAlpha(trimmed, alpha);
    const rgb = trimmed.match(/^rgb\(\s*([^\)]*)\s*\)$/i);
    if (rgb) {
      return `rgba(${rgb[1]}, ${Math.max(0, Math.min(1, alpha))})`;
    }
    const rgba = trimmed.match(/^rgba\(\s*([^\)]*)\s*\)$/i);
    if (rgba) {
      const parts = rgba[1].split(",").map((p) => p.trim());
      if (parts.length >= 3) {
        return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${Math.max(0, Math.min(1, alpha))})`;
      }
    }
    return trimmed;
  };
  const glowColor = (color || (typeof baseTickerThemeStyle.color === "string" ? baseTickerThemeStyle.color : "")) as string;
  const glowBlur = Math.round((tickerGlowValue / 100) * 16);
  const shadowBlur = Math.round((tickerShadowValue / 100) * 8);
  const shadowAlpha = (tickerShadowValue / 100) * 0.72;
  const glowAlpha = (tickerGlowValue / 100) * 0.65;
  const shadowParts: string[] = [];
  if (shadowBlur > 0) shadowParts.push(`0 1px ${shadowBlur}px rgba(0, 0, 0, ${shadowAlpha.toFixed(2)})`);
  if (glowBlur > 0 && glowColor) {
    shadowParts.push(`0 0 ${glowBlur}px ${colorWithAlpha(glowColor, glowAlpha)}`);
  }
  const tickerThemeStyle: React.CSSProperties = {
    ...baseTickerThemeStyle,
    ...(shadowParts.length ? { textShadow: shadowParts.join(", ") } : {}),
  };
  const backgroundOpacity = Math.max(0, Math.min(100, bgOpacity ?? 0)) / 100;
  const tickerBackground =
    bgColor && backgroundOpacity > 0 ? normalizeColorWithAlpha(bgColor, backgroundOpacity) : "";
  const tickerContainerStyle: React.CSSProperties = {
    fontSize,
    width: "100%",
    ...(tickerBackground
      ? {
          background: tickerBackground,
          borderRadius: 8,
          padding: "0.12em 0.3em",
        }
      : {}),
  };
  const amountText = (d: { account: number; toon: number }) => {
    const f = (n: number) => {
      const base = full
        ? formatDonorsAmount(n, "full", locale || "ko-KR")
        : formatManThousand(n);
      return unit ? `${base} ${unit}` : base;
    };
    const accountPart = d.account > 0 ? f(d.account) : "";
    const toonPart = d.toon > 0 ? `(${f(d.toon)})` : "";
    if (accountPart && toonPart) return `${accountPart} ${toonPart}`;
    return accountPart || toonPart || "0";
  };
  if (!recent.length) {
    if (!shouldShowGuide) return null;
    return (
      <div className="overflow-hidden whitespace-nowrap" style={tickerContainerStyle}>
        <div className={theme.tickerCls} style={{ ...tickerThemeStyle, ...(color ? { color } : {}) }}>
          {placeholderText || "후원티커는 이곳에 출력됩니다."}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden whitespace-nowrap" style={tickerContainerStyle}>
      <div
        className="inline-block"
        style={{
          ...tickerThemeStyle,
          ...(color ? { color } : {}),
          animation: `ticker ${Math.max(10, duration || 60)}s linear infinite`,
        }}
      >
        {stream.map((d, i) => (
          <span
            key={`${d.name}-${d.at}-${i}`}
            className={theme.tickerCls}
            style={{ marginLeft: gap ?? 10, marginRight: gap ?? 10, ...(color ? { color } : {}) }}
          >
            ♥ {d.name} {amountText(d)}
          </span>
        ))}
        {stream.map((d, i) => (
          <span
            key={`dup-${d.name}-${d.at}-${i}`}
            className={theme.tickerCls}
            style={{ marginLeft: gap ?? 10, marginRight: gap ?? 10, ...(color ? { color } : {}) }}
          >
            ♥ {d.name} {amountText(d)}
          </span>
        ))}
      </div>
    </div>
  );
}

function Timer({
  elapsed,
  fontSize,
  fontFamily,
  fontColor,
  bgColor,
  borderColor,
  outlineColor,
  outlineWidth,
  bgOpacity,
}: {
  elapsed: string | null;
  fontSize: number;
  fontFamily?: string;
  fontColor?: string;
  bgColor?: string;
  borderColor?: string;
  outlineColor?: string;
  outlineWidth?: number;
  bgOpacity?: number;
}) {
  if (!elapsed) return null;
  /** 관리자 「기본」(빈 값) = 흰 글자·흰 배경(투명도) — color picker placeholder(#ffffff)와 일치 */
  const effectiveFontColor = (fontColor || "").trim() || "#ffffff";
  const effectiveOutlineColor = outlineColor && outlineColor.trim() ? outlineColor : "rgba(6, 12, 24, 0.95)";
  const effectiveOutlineWidth = Number.isFinite(outlineWidth) ? Math.max(0, Math.min(3, outlineWidth as number)) : 0.8;
  const opacity = Math.max(0, Math.min(100, bgOpacity ?? 40));
  const noBackground = isTimerBackgroundHidden(bgColor, opacity);
  const hideBorder = noBackground || isTimerBorderVisuallyHidden(bgColor, borderColor, opacity);
  const backgroundColor = noBackground ? "transparent" : applyTimerBackgroundOpacity(bgColor, opacity);
  const resolvedBorderColor = hideBorder
    ? "transparent"
    : applyTimerBackgroundOpacity(borderColor || bgColor, opacity);
  const { padX, padY } = getTimerPillPaddingPx(fontSize);
  const fontFamilyCss = resolveTimerFontFamilyCss(fontFamily);
  /** 배경 없음 = pill·테두리·글자 외곽선 모두 제거(숫자만) */
  const showTextOutline = !noBackground;
  const textOutlineStyle = showTextOutline
    ? {
        textShadow: `0 0 1px ${effectiveOutlineColor}, 0 1px 0 ${effectiveOutlineColor}, 0 -1px 0 ${effectiveOutlineColor}, 1px 0 0 ${effectiveOutlineColor}, -1px 0 0 ${effectiveOutlineColor}`,
        WebkitTextStroke: `${effectiveOutlineWidth}px ${effectiveOutlineColor}`,
        paintOrder: "stroke fill" as const,
      }
    : {
        textShadow: "none",
        WebkitTextStroke: "0 transparent",
      };
  const pillMinHeight = Math.round(fontSize * 1.1 + padY * 2);
  return (
    <div
      className={`inline-flex min-w-[4.5ch] items-center justify-center ${noBackground ? "" : "rounded-full backdrop-blur-md"}`}
      style={{
        boxSizing: "border-box",
        padding: `${padY}px ${padX}px`,
        ...(hideBorder
          ? {
              borderWidth: 0,
              borderStyle: "none",
              minHeight: pillMinHeight,
            }
          : {
              borderColor: resolvedBorderColor,
              borderWidth: TIMER_PILL_BORDER_PX,
              borderStyle: "solid",
            }),
        backgroundColor,
      }}
      suppressHydrationWarning
    >
      <span
        className="font-bold tabular-nums"
        style={{
          fontFamily: fontFamilyCss,
          fontSize,
          lineHeight: 1.1,
          color: effectiveFontColor,
          ...textOutlineStyle,
        }}
      >
        {elapsed}
      </span>
    </div>
  );
}

function OverlayInner() {
  const rawSp = useSearchParams();
  const rawUserId = (rawSp.get("u") || "").trim();
  const hostObs = isOverlayBroadcastHost(rawSp);
  const userId = resolveScopedOverlayUserId(rawUserId);
  const isAdminPreview =
    rawSp.get("adminPreviewEmbed") === "1" || rawSp.get("hubPreview") === "1";
  const adminPreviewDonors = useAdminPreviewDonorsOverride(isAdminPreview, userId);
  const snapKey = (rawSp.get("snapKey") || "").trim();
  const snap = tryReadSnapshotFromStorage(snapKey || null) || tryDecodeSnapshot(rawSp.get("snap"));
  const { state: remoteState, ready: remoteReady } = useRemoteState(userId || undefined, !snap && Boolean(userId));
  const s = snap || remoteState;
  const ready = !!snap || remoteReady;
  const [localPresets, setLocalPresets] = useState<OverlayPresetLike[]>([]);
  const [zubzubClaimedEvent, setZubzubClaimedEvent] = useState<ZubzubClaimedEvent | null>(null);
  const clearZubzubClaimedEvent = useCallback(() => setZubzubClaimedEvent(null), []);
  const zubzubMountAtRef = useRef(Date.now());
  const seenZubzubClaimKeysRef = useRef<Set<string>>(new Set());

  const pushZubzubClaimedEvent = useCallback(
    (incoming: any, opts?: { requireRecentMount?: boolean }) => {
      if (!incoming || incoming.type !== "zubzub_claimed" || !incoming.queueItem) return;
      if (incoming.userId && userId && String(incoming.userId) !== String(userId)) return;
      const ts = Number(incoming.timestamp || 0);
      if (opts?.requireRecentMount && ts > 0 && ts < zubzubMountAtRef.current - 5000) return;
      const key = `${incoming.queueItem?.id || ""}:${ts}`;
      if (seenZubzubClaimKeysRef.current.has(key)) return;
      seenZubzubClaimKeysRef.current.add(key);
      if (seenZubzubClaimKeysRef.current.size > 60) {
        const first = seenZubzubClaimKeysRef.current.values().next().value;
        if (first) seenZubzubClaimKeysRef.current.delete(first);
      }
      setZubzubClaimedEvent(incoming as ZubzubClaimedEvent);
    },
    [userId]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) pushZubzubClaimedEvent(detail);
    };
    window.addEventListener("zubzub_claimed", handler);
    let bc: BroadcastChannel | null = null;
    if (userId && typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel(`din-zubzub:${userId}`);
        bc.onmessage = (ev) => {
          if (ev.data?.type === "zubzub_claimed") {
            pushZubzubClaimedEvent(ev.data);
          }
        };
      } catch {
        bc = null;
      }
    }
    return () => {
      window.removeEventListener("zubzub_claimed", handler);
      try {
        bc?.close();
      } catch {}
    };
  }, [pushZubzubClaimedEvent, userId]);

  const isZubzubOverlayVisible =
    s?.zubzubSettings?.enabled !== false || s?.zubzubSettings?.offMode === "queue_only";

  const zubzubEmbedActive =
    !isAdminPreview &&
    Boolean(userId) &&
    (rawSp.get("zubzub") === "1" ||
      (Boolean(s?.zubzubSettings?.embedInMainOverlay) && isZubzubOverlayVisible));

  useEffect(() => {
    if (!zubzubEmbedActive || !userId) return;
    let cancelled = false;
    const pollClaim = async () => {
      try {
        const res = await fetch(`/api/zubzub?u=${encodeURIComponent(userId)}`, { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (data?.ok && data.lastClaimEvent && !cancelled) {
          pushZubzubClaimedEvent(data.lastClaimEvent, { requireRecentMount: true });
        }
      } catch {}
    };
    const timer = window.setInterval(pollClaim, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [zubzubEmbedActive, userId, pushZubzubClaimedEvent]);
  const readLocalPresets = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const perUserKey = overlayPresetsStorageKey(userId);
      const raw = window.localStorage.getItem(perUserKey)
        || window.localStorage.getItem("excel-broadcast-overlay-presets");
      if (!raw) {
        setLocalPresets([]);
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) setLocalPresets(parsed as OverlayPresetLike[]);
    } catch {
      setLocalPresets([]);
    }
  }, [userId]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    readLocalPresets();
    const perUserKey = overlayPresetsStorageKey(userId);
    const onStorage = (e: StorageEvent) => {
      if (e.key === perUserKey || e.key === "excel-broadcast-overlay-presets") readLocalPresets();
    };
    window.addEventListener("storage", onStorage);
    const unsubscribePresets = subscribeOverlayPresetsLocalUpdated(() => readLocalPresets());
    return () => {
      window.removeEventListener("storage", onStorage);
      unsubscribePresets();
    };
  }, [userId, readLocalPresets]);
  const membersRemote = useMemo(() => {
    if (!ready || !s) return ensureMembers([]);
    const syncMembersFromDonors = (donors: Donor[]) => {
      const logs = (s.contributionLogs ||
        (s as { zubzubContributionLogs?: ContributionLog[] }).zubzubContributionLogs ||
        []) as ContributionLog[];
      const base = { ...(s as AppState), donors, contributionLogs: logs };
      return ensureMembers(
        syncAndRepairMemberTotals(base).members
      );
    };
    /** 부모 탭 donors 스냅샷(빈 배열 포함) — 정산 리셋 직후 iframe 세션 구 금액으로 되돌아가지 않게 */
    if (isAdminPreview && adminPreviewDonors !== undefined) {
      return syncMembersFromDonors(adminPreviewDonors as Donor[]);
    }
    const donors = Array.isArray(s.donors) ? (s.donors as Donor[]) : [];
    if (donors.length > 0) {
      return syncMembersFromDonors(donors);
    }
    if (shouldSuppressAutoRosterRestore(s as AppState)) {
      return syncMembersFromDonors([]);
    }
    const localSnap =
      isAdminPreview && typeof window !== "undefined"
        ? readLocalBroadcastState(userId)
        : null;
    /** 관리자 미리보기 — 부모 donors 요청 전, 서버 donors 비었을 때만 세션 스냅샷 */
    if (isAdminPreview && localSnap && !shouldSuppressAutoRosterRestore(localSnap)) {
      const serverResetAt = Number((s as AppState).settlementResetAt || 0);
      const snapResetAt = Number(localSnap.settlementResetAt || 0);
      if (serverResetAt <= snapResetAt) {
        const lbDonors = normalizeDonorsArray(localSnap.donors);
        if (lbDonors.length > 0) {
          const base = {
            ...(s as AppState),
            donors: lbDonors,
            members: localSnap.members ?? s.members,
          };
          return ensureMembers(
            syncAndRepairMemberTotals(base).members
          );
        }
        if (totalCombined(localSnap) > 0) {
          return ensureMembers(localSnap.members ?? s.members);
        }
      }
    }
    return ensureMembers(s.members);
  }, [ready, s, isAdminPreview, adminPreviewDonors, userId]);
  const donorsRemote = useMemo(() => (ready && s ? s.donors : []), [ready, s]);
  const missions = useMemo(() => {
    const raw = ready && s ? (s.missions || []) : [];
    const base = ensureMissionItems(raw);
    if (base.length > 0) return base;
    const spLocal = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const preview = spLocal.get("previewGuide") === "true";
    const pId = (spLocal.get("p") || "").trim();
    let showMissionEffective = (spLocal.get("showMission") || "").toLowerCase() === "true";
    if (!showMissionEffective && s) {
      const presets = (s as any).overlayPresets || [];
      let active: any = null;
      if (pId) active = presets.find((x: any) => x.id === pId) || null;
      if (!active) {
        const prefId = (s as any).overlaySettings?.currentPresetId;
        if (prefId) active = presets.find((x: any) => x.id === prefId) || null;
        if (!active && Array.isArray(presets) && presets.length) active = presets[0];
      }
      showMissionEffective = Boolean(active?.showMission);
    }
    // 관리자 프리뷰(iframe)에서만 미션이 비었을 때 예시 표시
    if (preview) showMissionEffective = true;
    if (showMissionEffective && preview) {
      return [
        { id: "mis_ph_1", title: "예시 미션 · 셋리스트 요청", price: "2만", isHot: true },
        { id: "mis_ph_2", title: "즉흥 노래 한 곡", price: "3만" },
        { id: "mis_ph_3", title: "게임 미션 클리어 도전", price: "5만" },
      ] as MissionItem[];
    }
    return base;
  }, [ready, s]);
  const overlayPresets = useMemo(() => {
    const remote = ready && s && Array.isArray(s.overlayPresets) ? (s.overlayPresets as OverlayPresetLike[]) : [];
    return mergeOverlayPresetsForOverlayView(remote, localPresets, rawSp);
  }, [ready, s, localPresets, rawSp]);
  const memberPositionsMap = useMemo<Record<string, string>>(
    () => ((ready && s && typeof (s as AppState).memberPositions === "object") ? ((s as AppState).memberPositions || {}) : {}),
    [ready, s]
  );
  const memberPositionMode = useMemo<"fixed" | "rankLinked">(
    () => ((ready && s && (s as AppState).memberPositionMode === "rankLinked") ? "rankLinked" : "fixed"),
    [ready, s]
  );
  const rankPositionLabels = useMemo<string[]>(
    () => ((ready && s && Array.isArray((s as AppState).rankPositionLabels)) ? (s as AppState).rankPositionLabels : []),
    [ready, s]
  );
  const presetId = (rawSp.get("p") || "").trim();
  const activePreset = useMemo(() => {
    if (presetId) return overlayPresets.find((x) => x.id === presetId) || null;
    const preferredId = ready && s && (s as any).overlaySettings?.currentPresetId;
    if (preferredId) {
      const byPreferred = overlayPresets.find((x) => x.id === preferredId);
      if (byPreferred) return byPreferred;
    }
    return overlayPresets.length ? overlayPresets[0] : null;
  }, [presetId, overlayPresets, ready, s]);
  const lastStablePresetRef = useRef<OverlayPresetLike | null>(null);
  const lastStableTimerStyleRef = useRef<ResolvedTimerOverlayStyle | null>(null);
  const timerStyleEmptySinceRef = useRef<number | null>(null);
  /** OBS: 프리셋 필드가 잠깐 빠질 때만 직전 값 유지. 명시 false는 항상 반영 */
  const restroomColumnLatchRef = useRef<boolean | null>(null);
  if (activePreset) {
    lastStablePresetRef.current = lastStablePresetRef.current
      ? mergeDonationTablePresetFields(activePreset, lastStablePresetRef.current)
      : activePreset;
  }
  const effectivePreset = activePreset || lastStablePresetRef.current;
  const presetParams = useMemo(() => presetToParams(effectivePreset), [effectivePreset]);

  /** 엑셀표(프리셋)별 커스텀 열 연동 — 프리셋에 설정되어 있으면 프리셋 값 우선, 없으면 전역 state 연동 */
  const memberCustomCellsMap = useMemo<Record<string, string>>(() => {
    if (
      effectivePreset &&
      (effectivePreset as any).customCellLinkMode !== "global" &&
      typeof (effectivePreset as any).memberCustomCells === "object" &&
      (effectivePreset as any).memberCustomCells &&
      Object.keys((effectivePreset as any).memberCustomCells).length > 0
    ) {
      return (effectivePreset as any).memberCustomCells;
    }
    return ready && s && typeof (s as AppState).memberCustomCells === "object"
      ? ((s as AppState).memberCustomCells || {})
      : {};
  }, [ready, s, effectivePreset]);

  const memberCustomHeaderFromState = useMemo<string>(() => {
    if (effectivePreset && (effectivePreset as any).customCellLinkMode === "preset") {
      const fromPreset = String((effectivePreset as any)?.customHeaderLabel || "").trim();
      if (fromPreset) return fromPreset;
    }
    const fromState = String((ready && s && (s as AppState).memberCustomHeaderLabel) || "").trim();
    if (fromState) return fromState;
    const fromPreset = String((effectivePreset as any)?.customHeaderLabel || "").trim();
    return fromPreset || "상벌금";
  }, [ready, s, effectivePreset]);

  const rankCustomCells = useMemo<string[]>(() => {
    if (
      effectivePreset &&
      (effectivePreset as any).customCellLinkMode !== "global" &&
      Array.isArray((effectivePreset as any).rankCustomCells) &&
      (effectivePreset as any).rankCustomCells.length > 0
    ) {
      return (effectivePreset as any).rankCustomCells as string[];
    }
    return ((ready && s && Array.isArray((s as AppState).rankCustomCells)) ? ((s as AppState).rankCustomCells as string[]) : []);
  }, [ready, s, effectivePreset]);
  const hostParam = (rawSp.get("host") || "").toLowerCase();
  const externalHost = hostParam === "prism" || hostParam === "obs" || hostParam === "external";
  const sp = useMemo(
    () => ({
      get: (key: string) =>
        resolveLivePresetStyleParam(key, rawSp, presetParams, { ready }) ?? "",
    }),
    [rawSp, presetParams, ready]
  );
  const memberRankingMetric = useMemo<MemberRankingMetric>(
    () =>
      resolveMemberRankingMetric(rawSp, effectivePreset, { ready }, s as AppState),
    [rawSp, effectivePreset, ready, s]
  );
  // OBS/Prism는 렌더러 특성상 텍스트·transform 미세 떨림이 발생하기 쉬워 기본 안전 모드 ON.
  const externalSafeMode = externalHost && (rawSp.get("externalSafe") || "true").toLowerCase() !== "false";
  // 강제 고정 모드: 미세 떨림 원인(자동 맞춤/스케일/모션)을 진단용으로 일괄 차단한다.
  const stableMode = (sp.get("stable") || "false").toLowerCase() === "true";
  const demoMode = ((sp.get("demo") || "").toLowerCase() === "true") || ((sp.get("test") || "").toLowerCase() === "true");
  useEffect(() => {
    let cancelled = false;
    if (!presetId) return;
    const needFetch = presetId && (!activePreset || (overlayPresets.length === 0 && localPresets.length === 0));
    if (!needFetch) return;
    const q = new URLSearchParams();
    q.set("user", userId);
    fetch(`/api/overlays?${q.toString()}`, { cache: "no-store" })
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (cancelled) return;
        if (data && Array.isArray(data.overlayPresets)) {
          try { window.localStorage.setItem("excel-broadcast-overlay-presets", JSON.stringify(data.overlayPresets)); } catch {}
          setLocalPresets(data.overlayPresets as OverlayPresetLike[]);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [presetId, userId, activePreset, overlayPresets.length, localPresets.length]);
  const parsePct = (raw: string | null, fallback: number) => {
    if (raw === null || raw.trim() === "") return fallback;
    const n = Number.parseFloat(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, n));
  };
  const fitWidthToViewport = (px: number, margin = 24) => `min(${Math.max(1, Math.round(px))}px, calc(100vw - ${margin}px))`;

  const compact = (sp.get("compact") || "false").toLowerCase() === "true";
  const autoFont = !stableMode && (sp.get("autoFont") || "false").toLowerCase() === "true";
  const tight = (sp.get("tight") || "false").toLowerCase() === "true";
  const verticalParam = (sp.get("vertical") || "false").toLowerCase() === "true";
  const [isVertical, setIsVertical] = useState(verticalParam);
  useEffect(() => {
    if (verticalParam) { setIsVertical(true); return; }
    const check = () => setIsVertical(typeof window !== "undefined" && window.innerHeight > window.innerWidth);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [verticalParam]);
  const fitBase = Math.max(240, Math.min(1600, parseInt(sp.get("fitBase") || (isVertical ? "400" : "480"), 10)));
  const fitMinMember = Math.max(8, Math.min(40, parseInt(sp.get("fitMinMember") || (isVertical ? "22" : "10"), 10)));
  const fitMaxMember = Math.max(fitMinMember, Math.min(80, parseInt(sp.get("fitMaxMember") || (isVertical ? "44" : "24"), 10)));
  // OBS/Prism도 프리셋 scale 핫리로드(`OVERLAY_LIVE_PRESET_STYLE_KEYS`) — 컴팩트 URL에 scale 없음
  const rawUrlScale = (rawSp.get("tableScale") || rawSp.get("scale") || "").trim();
  const livePresetScale = (sp.get("tableScale") || sp.get("scale") || "").trim();
  const scaleRaw = livePresetScale || rawUrlScale;
  const parsedScale = Math.max(0.5, Math.min(4, parseFloat(scaleRaw || (isVertical ? "1" : (compact ? "0.9" : "1")))));
  const scale = stableMode ? 1 : parsedScale;
  const hasExplicitScale = (scaleRaw || "") !== "";
  const rawUrlMemberSize = (
    rawSp.get("memberSize") ||
    rawSp.get("fontSize") ||
    rawSp.get("memberFontSize") ||
    rawSp.get("tableFontSize") ||
    rawSp.get("mSize") ||
    ""
  ).trim();
  const rawMemberSize =
    rawUrlMemberSize ||
    sp.get("memberSize") ||
    sp.get("fontSize") ||
    sp.get("memberFontSize") ||
    sp.get("tableFontSize") ||
    sp.get("mSize") ||
    "";
  const memberSize = Math.max(
    12,
    Math.min(
      80,
      parseInt(
        rawMemberSize || (compact ? "16" : (isVertical ? "40" : "24")),
        10
      )
    )
  );
  const totalSize = Math.max(14, Math.min(160, parseInt(sp.get("totalSize") || (isVertical ? "48" : "30"), 10)));
  const dense = (sp.get("dense") || "false").toLowerCase() === "true";
  const layoutMode = (sp.get("layout") || "center-fixed").toLowerCase();
  const centerFixed = layoutMode === "center-fixed" || layoutMode === "center";
  const anchor = centerFixed ? "cc" : (sp.get("anchor") || "cc").toLowerCase();
  const tableFree = (sp.get("tableFree") || "false").toLowerCase() === "true";
  const tableXParam = sp.get("tableX");
  const tableYParam = sp.get("tableY");
  const hasTableFreePos = centerFixed ? false : (tableFree || (tableXParam !== null && tableYParam !== null));
  const tableMarginTop = parseInt(sp.get("tableMarginTop") || "0", 10) || 0;
  const tableMarginRight = parseInt(sp.get("tableMarginRight") || "0", 10) || 0;
  const tableMarginBottom = parseInt(sp.get("tableMarginBottom") || "0", 10) || 0;
  const tableMarginLeft = parseInt(sp.get("tableMarginLeft") || "0", 10) || 0;
  const sumAnchor = (sp.get("sumAnchor") || "bc").toLowerCase();
  const sumXParam = sp.get("sumX");
  const sumYParam = sp.get("sumY");
  const hasFreePos = centerFixed ? false : (sumXParam !== null && sumYParam !== null);
  const sumX = hasFreePos ? parsePct(sumXParam, 50) : 0;
  const sumY = hasFreePos ? parsePct(sumYParam, 90) : 0;
  const themeId: ThemeId = "default";
  const baseTheme = THEMES.default;
  const totalHeaderLabel = "합계";
  const resolvePresetBool = (key: string, defaultVal: boolean): boolean => {
    const fromUrl = rawSp.get(key);
    if (fromUrl === "true") return true;
    if (fromUrl === "false") return false;
    const isPongdang =
      Boolean(effectivePreset?.day777Calc) ||
      String(effectivePreset?.name || "").includes("퐁당") ||
      effectivePreset?.theme === "excelPongdang" ||
      effectivePreset?.membersTheme === "excelPongdang";
    if (key === "showRoleColumn" && isPongdang && effectivePreset?.showRoleColumn === undefined) {
      return false;
    }
    if (effectivePreset && isDonationTableBoolKey(key)) {
      const explicitVal = (effectivePreset as any)[key];
      if (typeof explicitVal === "boolean") return explicitVal;
      // State 레벨(프리셋 미사용 또는 프리셋 미지정 시 기본값) 연동
      if (s) {
        const stateTableOpts = (s as any).donationTableOptions;
        if (stateTableOpts && typeof stateTableOpts[key] === "boolean") {
          return stateTableOpts[key];
        }
        if (typeof (s as any)[key] === "boolean") {
          return (s as any)[key];
        }
      }
      const resolved = resolveDonationTableColumnsOptions(effectivePreset);
      return resolved[key as keyof typeof resolved] as boolean;
    }
    if (effectivePreset && typeof (effectivePreset as Record<string, unknown>)[key] === "boolean") {
      return (effectivePreset as Record<string, boolean>)[key]!;
    }
    // State 레벨(프리셋 미사용 또는 기본 상태) 설정 연동
    if (s && isDonationTableBoolKey(key)) {
      const stateTableOpts = (s as any).donationTableOptions;
      if (stateTableOpts && typeof stateTableOpts[key] === "boolean") {
        return stateTableOpts[key];
      }
      if (typeof (s as any)[key] === "boolean") {
        return (s as any)[key];
      }
    }
    const fromPreset = presetParams.get(key);
    if (fromPreset === "true") return true;
    if (fromPreset === "false") return false;
    return defaultVal;
  };
  const resolvePresetLabel = (
    key: "accountHeaderLabel" | "toonHeaderLabel" | "restroomHeaderLabel" | "contributionHeaderLabel",
    fallback: string
  ): string => {
    const fromPreset = ready ? String((effectivePreset as Record<string, unknown> | null)?.[key] || "").trim() : "";
    const merged = (fromPreset || rawSp.get(key) || presetParams.get(key) || fallback).trim() || fallback;
    /** 구 프리셋「캐쉬후원」→「계좌」 */
    if (key === "accountHeaderLabel" && (merged === "캐쉬후원" || merged === "캐시후원")) return "계좌";
    if (key === "contributionHeaderLabel" && (merged === "누적기여도" || merged === "누적 기여도")) return "기여도";
    return merged;
  };
  const resolveThemeId = (key: string): ThemeId => {
    const directUrl = (rawSp.get(key) || rawSp.get("theme") || "").trim();
    if (
      directUrl &&
      directUrl !== "auto" &&
      Object.prototype.hasOwnProperty.call(THEMES, directUrl)
    ) {
      return directUrl as ThemeId;
    }
    const raw = (sp.get(key) || sp.get("theme") || "auto").trim();
    if (raw === "auto" || !raw) {
      if (key === "membersTheme" || key === "totalTheme" || key === "tickerBaseTheme" || key === "missionTheme") {
        const fromPresetKey = String(
          (effectivePreset as Record<string, unknown> | null)?.[key] || ""
        ).trim();
        if (
          fromPresetKey &&
          fromPresetKey !== "auto" &&
          Object.prototype.hasOwnProperty.call(THEMES, fromPresetKey)
        ) {
          return fromPresetKey as ThemeId;
        }
        const presetTheme = String((effectivePreset as { theme?: string })?.theme || "").trim();
        if (presetTheme && Object.prototype.hasOwnProperty.call(THEMES, presetTheme)) {
          return presetTheme as ThemeId;
        }
      }
      return "default";
    }
    if (Object.prototype.hasOwnProperty.call(THEMES, raw)) {
      return raw as ThemeId;
    }
    return "default";
  };
  const membersThemeId = resolveThemeId("membersTheme");
  const isExcelPongdang =
    membersThemeId === "excelPongdang" ||
    effectivePreset?.theme === "excelPongdang" ||
    effectivePreset?.membersTheme === "excelPongdang" ||
    String(effectivePreset?.name || "").replace(/\s+/g, "").includes("퐁당") ||
    Boolean(effectivePreset?.day777Calc) ||
    rawSp.get("theme") === "excelPongdang" ||
    rawSp.get("membersTheme") === "excelPongdang" ||
    rawSp.get("day777Calc") === "true";
  const excelMemberAccent = resolveExcelMemberTableAccent(membersThemeId);
  const useBroadcastTableChrome = !isExcelMemberTableTheme(membersThemeId);
  const totalThemeId = resolveThemeId("totalTheme");
  const tickerBaseThemeId = resolveThemeId("tickerBaseTheme");
  const missionThemeId = resolveThemeId("missionTheme");
  const membersTheme = THEMES[membersThemeId];
  const totalTheme = THEMES[totalThemeId];
  const tickerBaseTheme = THEMES[tickerBaseThemeId];
  const missionTheme = THEMES[missionThemeId];
  const missionThemeVariant = (() => {
    const excelThemes = ["excel", "excelLive", "excelBlue", "excelSlate", "excelAmber", "excelGold", "excelPongdang", "excelRose", "excelNavy", "excelTeal", "excelPurple", "excelEmerald", "excelOrange", "excelIndigo"];
    return excelThemes.includes(missionThemeId) ? "excel" : (["rainbow", "sunset", "ocean", "forest", "aurora", "violet", "coral", "mint", "lava", "ice"].includes(missionThemeId) ? "neon" : missionThemeId);
  })() as "default" | "excel" | "neon" | "retro" | "minimal" | "rpg" | "pastel" | "neonExcel";

  const timerTypeRaw = (
    sp.get("timerType") ||
    sp.get("timertype") ||
    sp.get("timer") ||
    sp.get("type") ||
    ""
  ).trim();
  const timerOnlyMode = Boolean(timerTypeRaw);
  const timerType = useMemo<"general" | null>(() => {
    if (!timerTypeRaw) return null;
    const normalized = timerTypeRaw.toLowerCase();
    if (normalized === "general" || normalized === "generaltimer" || normalized === "timer") return "general";
    return null;
  }, [timerTypeRaw]);
  const tableOnly = timerOnlyMode ? false : (sp.get("tableOnly") === "true");
  const showGoalRequested = (() => {
    const raw = sp.get("showGoal");
    if (raw === "true") return true;
    if (raw === "false") return false;
    return Boolean(activePreset?.showGoal);
  })();
  // tableOnly가 켜져 있어도 목표바를 명시적으로 켠 프리셋/URL에서는 목표바를 우선한다.
  const effectiveTableOnly = tableOnly && !showGoalRequested;
  const showMembers = effectiveTableOnly ? true : (timerOnlyMode ? false : (sp.get("showMembers") !== "false"));
  const showTotal = effectiveTableOnly ? true : (timerOnlyMode ? false : (sp.get("showTotal") !== "false"));
  const showAccountColumn = resolvePresetBool("showAccountColumn", true);
  const showToonColumn = resolvePresetBool("showToonColumn", true);
  const showCombinedColumn = resolvePresetBool("showCombinedColumn", true);
  const showContributionColumn = resolvePresetBool("showContributionColumn", true);
  const showCumulativeContributionColumn = resolvePresetBool("showCumulativeContributionColumn", false);
  const rankNonRepFixedMembers = resolvePresetBool("rankNonRepFixedMembers", false);
  const showCustomColumn = (() => {
    // 1. URL 파라미터 강제 지정 (?showCustomColumn=false, ?hideCustom=1, ?custom=0 등)
    if (
      rawSp.get("hideCustom") === "1" ||
      rawSp.get("custom") === "0" ||
      rawSp.get("showCustomColumn") === "false"
    ) {
      return false;
    }
    if (rawSp.get("showCustomColumn") === "true" || rawSp.get("custom") === "1") {
      return true;
    }

    // 2. 현재 프리셋의 명시적 showCustomColumn 설정이 있으면 우선 반영
    if (effectivePreset && typeof effectivePreset.showCustomColumn === "boolean") {
      return effectivePreset.showCustomColumn;
    }

    // 3. 메인 엑셀표(첫 번째 프리셋 또는 p 파라미터 없는 기본 표) 커스텀 제외 판정
    const isMainTable =
      !presetId ||
      presetId === "main" ||
      (effectivePreset && overlayPresets[0]?.id === effectivePreset.id);

    const excludeMainSetting =
      (ready && s && (s as any).excludeMainTableCustomCell) ??
      (ready && s && (s as any).overlaySettings?.excludeMainTableCustomCell);
    // 기본값: 메인 엑셀표에는 커스텀 필드 사용 안 함 (true)
    const excludeMain = excludeMainSetting !== false;

    if (isMainTable && excludeMain) {
      return false;
    }

    return resolvePresetBool("showCustomColumn", true);
  })();
  const showRoleColumn = resolvePresetBool("showRoleColumn", true);
  const showRankColumn =
    resolvePresetBool("showRankColumn", true) &&
    rawSp.get("hideRank") !== "1" &&
    rawSp.get("hideRank") !== "true" &&
    rawSp.get("rank") !== "0" &&
    rawSp.get("rank") !== "false" &&
    rawSp.get("showRank") !== "0" &&
    rawSp.get("showRank") !== "false" &&
    rawSp.get("showRankColumn") !== "0" &&
    rawSp.get("showRankColumn") !== "false";
  const showRestroomColumn = (() => {
    const url = (rawSp.get("showRestroomColumn") || "").toLowerCase();
    if (url === "false") {
      restroomColumnLatchRef.current = false;
      return false;
    }
    if (url === "true") {
      restroomColumnLatchRef.current = true;
      return true;
    }
    const mergedPreset = effectivePreset
      ? mergeDonationTablePresetFields(effectivePreset, lastStablePresetRef.current)
      : lastStablePresetRef.current;
    /** 프리셋에 명시된 true/false는 즉시 반영(관리자 체크 해제 포함) */
    if (mergedPreset && typeof mergedPreset.showRestroomColumn === "boolean") {
      restroomColumnLatchRef.current = mergedPreset.showRestroomColumn;
      return mergedPreset.showRestroomColumn;
    }
    const resolved = mergedPreset
      ? resolveDonationTableColumnsOptions(mergedPreset).showRestroomColumn
      : true;
    /** OBS·ready 전: 필드 누락 깜빡임만 latch로 방지 */
    if (hostObs && !ready && restroomColumnLatchRef.current != null) {
      return restroomColumnLatchRef.current;
    }
    restroomColumnLatchRef.current = resolved;
    return resolved;
  })();
  const showContributionSum =
    (showContributionColumn || showCumulativeContributionColumn) &&
    resolvePresetBool("showContributionSum", true);
  const showTableSumRow = (() => {
    if (ready && effectivePreset && typeof effectivePreset.showTableSumRow === "boolean") {
      return effectivePreset.showTableSumRow;
    }
    const v = rawSp.get("showTableSumRow") ?? presetParams.get("showTableSumRow");
    if (v === "true") return true;
    if (v === "false") return false;
    return showTotal;
  })();
  const accountHeaderLabel = resolvePresetLabel("accountHeaderLabel", "계좌");
  const customHeaderLabel = (() => {
    const isDedicatedMode =
      effectivePreset &&
      (effectivePreset as any).customCellLinkMode === "preset";
    if (isDedicatedMode) {
      const fromPreset = String(
        (effectivePreset as { customHeaderLabel?: string } | null)
          ?.customHeaderLabel || ""
      ).trim();
      if (fromPreset) return fromPreset;
    }
    const fromState = memberCustomHeaderFromState;
    if (fromState) return fromState;
    const fromLive = resolveLivePresetStyleParam(
      "customHeaderLabel",
      rawSp,
      presetParams,
      { ready }
    );
    if (fromLive) return fromLive;
    const fromUrl = (rawSp.get("customHeaderLabel") || "").trim();
    if (fromUrl) return fromUrl;
    return "상벌금";
  })();
  const donationAggregateFromAt = resolveDonationAggregateFromAt(rawSp, effectivePreset, { ready });
  const day777Calc =
    resolveDay777Calc(rawSp, effectivePreset, { ready });
  const pongdangManualMode =
    resolvePongdangManualMode(rawSp, effectivePreset, { ready }, s as AppState);
  const pongdangIncludeZubzub =
    resolvePongdangIncludeZubzub(rawSp, effectivePreset, { ready }, s as AppState);
  const pongdangShowContributionExcluded =
    resolvePongdangShowContributionExcluded(rawSp, effectivePreset, { ready }, s as AppState);
  const normalShowContributionExcluded =
    resolveNormalShowContributionExcluded(rawSp, effectivePreset, { ready }, s as AppState);
  /** 퐁당퐁당 엑셀표(777데이 계산 또는 excelPongdang 테마 또는 퐁당 프리셋): 마이너스 기여도를 음수 그대로 표기 */
  const isPongdangTable = Boolean(
    day777Calc ||
    isExcelPongdang ||
    Boolean(effectivePreset?.day777Calc) ||
    effectivePreset?.pongdangManualMode === true ||
    effectivePreset?.theme === "excelPongdang" ||
    effectivePreset?.membersTheme === "excelPongdang" ||
    String(effectivePreset?.name || "").replace(/\s+/g, "").includes("퐁당") ||
    rawSp.get("theme") === "excelPongdang" ||
    rawSp.get("membersTheme") === "excelPongdang" ||
    rawSp.get("day777Calc") === "true" ||
    rawSp.get("pongdangManualMode") === "true"
  );
  const restoredContributionMemberIds = useMemo(
    () =>
      new Set(
        (s?.contributionLogs || [])
          .filter(isRestoredContributionLog)
          .map((log) => String(log.memberId || "").trim())
          .filter(Boolean)
      ),
    [s?.contributionLogs]
  );
  const hasRestoredStandardContribution = restoredContributionMemberIds.size > 0;
  const toonHeaderLabel = resolvePresetLabel("toonHeaderLabel", "투네");
  const contributionHeaderLabel = (() => {
    if (isPongdangTable) {
      const fromUrl = (rawSp.get("pongdangHeader") || "").trim();
      if (fromUrl) return fromUrl;
      const fromState = String((s as AppState | null)?.pongdangContributionHeaderLabel || "").trim();
      if (fromState) return fromState;
    }
    const resolved = resolvePresetLabel("contributionHeaderLabel", "기여도");
    if (resolved === "기여도" || resolved === "누적기여도") {
      return "기여도";
    }
    return resolved || "기여도";
  })();
  const restroomHeaderLabel = resolvePresetLabel("restroomHeaderLabel", "화장실");
  const showGoal = (() => {
    if (effectiveTableOnly) return false;
    const raw = sp.get("showGoal");
    if (timerOnlyMode) return raw === "true";
    if (raw === "true") return true;
    if (raw === "false") return false;
    // URL에 설정이 없으면 프리셋 값을 따름
    return Boolean(activePreset?.showGoal);
  })();
  const showTicker = false;
  const tickerInMembers = false;
  const tickerInPersonalGoal = false;
  const tickerInGoal = false;
  const hasContextTicker = false;
  const showTimerRaw = (sp.get("showTimer") || "").toLowerCase();
  const showTimer = (() => {
    if (effectiveTableOnly) return false;
    if (timerOnlyMode) return showTimerRaw !== "false";
    if (showTimerRaw === "true") return true;
    if (showTimerRaw === "false") return false;
    return Boolean(activePreset?.showTimer);
  })();
  const goal = useMemo(() => {
    const fromPreset = Number((activePreset as any)?.goal || 0);
    const presetGoalOk = Number.isFinite(fromPreset) && fromPreset > 0;
    /** Prism/OBS 등(`host`): 저장된 프리셋이 우선 → 자동 목표 상향 후 새로고침해도 반영됨(URL의 goal= 고정 해제) */
    if (externalHost && ready && presetGoalOk) return Math.floor(fromPreset);
    const fromMerged = parseInt(sp.get("goal") || "0", 10);
    if (Number.isFinite(fromMerged) && fromMerged > 0) return fromMerged;
    if (presetGoalOk) return Math.floor(fromPreset);
    return 0;
  }, [sp, activePreset, externalHost, ready]);
  const goalLabel = (sp.get("goalLabel") || (activePreset as any)?.goalLabel || "후원").trim();
  const goalWidth = useMemo(() => {
    const fromUrl = parseInt(sp.get("goalWidth") || "0", 10);
    if (Number.isFinite(fromUrl) && fromUrl > 0) return Math.max(200, Math.min(800, fromUrl));
    const fromPreset = Number((activePreset as any)?.goalWidth || 0);
    if (Number.isFinite(fromPreset) && fromPreset > 0) return Math.max(200, Math.min(800, Math.floor(fromPreset)));
    return 400;
  }, [sp, activePreset]);
  const goalAnchor = (sp.get("goalAnchor") || "bc").toLowerCase();
  const showTeamBattle = (() => {
    const raw = (sp.get("showTeamBattle") || "").trim().toLowerCase();
    if (raw === "true") return true;
    if (raw === "false") return false;
    return Boolean(activePreset?.showTeamBattle);
  })();
  const teamBattleAnchor = (sp.get("teamBattleAnchor") || activePreset?.teamBattleAnchor || "tc").toLowerCase();
  const personalGoalAnchor = (sp.get("personalGoalAnchor") || activePreset?.personalGoalAnchor || "tl").toLowerCase();
  const personalGoalTheme = (
    sp.get("personalGoalTheme") ||
    activePreset?.personalGoalTheme ||
    "goalClassic"
  ) as "goalClassic" | "goalNeon" | "goalGrid";
  const personalGoalLimit = Math.max(
    1,
    Math.min(
      36,
      parseInt(
        sp.get("personalGoalLimit") ||
          activePreset?.personalGoalLimit ||
          (personalGoalTheme === "goalGrid" ? "12" : "3"),
        10
      ) || (personalGoalTheme === "goalGrid" ? 12 : 3)
    )
  );
  const personalGoalFree = (sp.get("personalGoalFree") || "false").toLowerCase() === "true";
  const personalGoalXParam = sp.get("personalGoalX");
  const personalGoalYParam = sp.get("personalGoalY");
  const hasPersonalGoalFreePos = centerFixed ? false : (personalGoalFree || (personalGoalXParam !== null && personalGoalYParam !== null));
  const personalGoalX = hasPersonalGoalFreePos ? parsePct(personalGoalXParam, 78) : 0;
  const personalGoalY = hasPersonalGoalFreePos ? parsePct(personalGoalYParam, 82) : 0;
  const goalCurrent = useMemo(() => {
    const fromUrlRaw = sp.get("goalCurrent");
    if (fromUrlRaw !== null) {
      const fromUrl = parseInt(fromUrlRaw || "0", 10);
      return Math.max(0, Number.isFinite(fromUrl) ? fromUrl : 0);
    }
    const fromPreset = Number((activePreset as any)?.goalCurrent || NaN);
    if (Number.isFinite(fromPreset) && fromPreset >= 0) return Math.floor(fromPreset);
    return null;
  }, [sp, activePreset]);
  const timerStart = sp.get("timerStart") ? parseInt(sp.get("timerStart")!, 10) : null;
  const timerAnchorParam = (sp.get("timerAnchor") || "").trim().toLowerCase();
  const timerAnchor = timerAnchorParam || (timerOnlyMode ? "cc" : "tr");
  const tickerAnchor = (sp.get("tickerAnchor") || "bc").toLowerCase();
  const tickerWidth = Math.max(200, Math.min(1200, parseInt(sp.get("tickerWidth") || "600", 10)));
  const tickerXParam = sp.get("tickerX");
  const tickerYParam = sp.get("tickerY");
  const hasTickerFreePos = centerFixed ? false : (tickerXParam !== null && tickerYParam !== null);
  const tickerX = hasTickerFreePos ? parsePct(tickerXParam, 50) : 0;
  const tickerY = hasTickerFreePos ? parsePct(tickerYParam, 86) : 0;
  const showMission = (() => {
    if (effectiveTableOnly) return false;
    if (timerOnlyMode) return sp.get("showMission") === "true";
    const raw = sp.get("showMission");
    if (raw === "true") return true;
    if (raw === "false") return false;
    // URL에 설정이 없으면 프리셋 값을 따름(프리뷰/외부 호스트 모두)
    return Boolean(activePreset?.showMission);
  })();
  // 미션 관련 세부 옵션은 외부 호스트 여부에 따라 프리셋 또는 URL에서 해석
  const confettiMilestoneMan = (() => {
    const raw = (sp.get("confettiMilestone") || "").trim();
    if (!raw) return 0;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? Math.max(1, Math.min(1000, n)) : 0;
  })();

  const resolvedTimerType = useMemo<"general" | null>(() => {
    if (timerType) return timerType;
    return timerOnlyMode ? "general" : null;
  }, [timerOnlyMode, timerType]);
  const timerFromState = useMemo(() => {
    if (!s) return null;
    if (!resolvedTimerType) return null;
    return s.generalTimer;
  }, [resolvedTimerType, s]);
  const matchTimerFromState = useMemo(() => {
    if (!s) return null;
    return s.matchTimer ?? s.generalTimer;
  }, [s]);
  const timerStyleFromState = useMemo(() => {
    if (!s) return null;
    if (resolvedTimerType) {
      return s.timerDisplayStyles?.[resolvedTimerType] || s.timerDisplayStyles?.general || null;
    }
    return s.timerDisplayStyles?.general || null;
  }, [resolvedTimerType, s]);
  const [cachedTimerStyle, setCachedTimerStyle] = useState<NonNullable<AppState["timerDisplayStyles"]>["general"] | null>(null);
  useLayoutEffect(() => {
    const cached = readCachedTimerDisplayStyle(userId);
    if (cached) setCachedTimerStyle(cached);
  }, [userId]);
  useEffect(() => {
    if (!timerStyleFromState) return;
    writeCachedTimerDisplayStyle(userId, timerStyleFromState);
    setCachedTimerStyle(timerStyleFromState);
  }, [timerStyleFromState, userId]);
  const timerStyleForResolve = timerStyleFromState || cachedTimerStyle;
  const timerStyleResolved = useMemo(() => {
    /** 배경/테두리 없음 — state 가 정본이면 stale ref·프리셋 fallback 없이 즉시 반영 */
    if (timerStyleForResolve && isHiddenTimerDisplayStyle(timerStyleForResolve)) {
      const hiddenOnly = applyHiddenTimerStyleFromState(
        resolveTimerOverlayStyle(rawSp, effectivePreset, timerStyleForResolve, {
          ready: ready || Boolean(cachedTimerStyle),
          timerOnlyDefaultShowHours: timerOnlyMode,
        }),
        timerStyleForResolve
      );
      lastStableTimerStyleRef.current = hiddenOnly;
      timerStyleEmptySinceRef.current = null;
      return hiddenOnly;
    }
    const resolvedBase = resolveTimerOverlayStyle(rawSp, effectivePreset, timerStyleForResolve, {
      ready: ready || Boolean(cachedTimerStyle),
      timerOnlyDefaultShowHours: timerOnlyMode,
    });
    /** timerDisplayStyles 가 정본 — 프리셋·URL·stale ref 가 배경/테두리/투명도를 덮지 않게 */
    const next = applyHiddenTimerStyleFromState(resolvedBase, timerStyleForResolve);
    const stateHiddenBg =
      timerStyleForResolve &&
      isTimerBackgroundHidden(
        timerStyleForResolve.bgColor,
        timerStyleForResolve.bgOpacity ?? next.bgOpacity ?? 40
      );
    const stateHiddenBorder =
      timerStyleForResolve &&
      isTimerBorderVisuallyHidden(
        timerStyleForResolve.bgColor,
        timerStyleForResolve.borderColor,
        timerStyleForResolve.bgOpacity ?? next.bgOpacity ?? 40
      );
    if (timerOverlayStyleHasCustomColors(next) || stateHiddenBg || stateHiddenBorder) {
      lastStableTimerStyleRef.current = next;
      timerStyleEmptySinceRef.current = null;
      return next;
    }
    /** 다른 옵션 저장·동기화로 잠깐 기본색이 오면 색만 유지 — 글꼴·크기·시:분:초는 최신 반영 */
    if (lastStableTimerStyleRef.current) {
      if (normalizeTimerDesign(next.design) !== normalizeTimerDesign(lastStableTimerStyleRef.current.design)) {
        lastStableTimerStyleRef.current = next;
        timerStyleEmptySinceRef.current = null;
        return next;
      }
      const now = Date.now();
      if (timerStyleEmptySinceRef.current == null) timerStyleEmptySinceRef.current = now;
      if (now - timerStyleEmptySinceRef.current < 2800) {
        const merged = {
          ...lastStableTimerStyleRef.current,
          fontFamily: next.fontFamily,
          design: next.design,
          showHours: next.showHours,
          scalePercent: next.scalePercent,
          outlineWidth: next.outlineWidth,
        };
        /** 배경/테두리 없음 — state·next hidden 유지, stale bgOpacity 로 pill 복원 방지 */
        const keepHiddenFrom = (
          src: { bgColor?: string; borderColor?: string; outlineColor?: string; bgOpacity?: number } | null
        ) => {
          if (!src) return merged;
          const op = src.bgOpacity ?? merged.bgOpacity ?? 40;
          if (isTimerBackgroundHidden(src.bgColor, op)) {
            return {
              ...merged,
              bgColor: src.bgColor || "transparent",
              borderColor: src.borderColor || "transparent",
              outlineColor: src.outlineColor ?? "",
              bgOpacity: src.bgOpacity ?? 0,
            };
          }
          if (isTimerBorderVisuallyHidden(src.bgColor ?? merged.bgColor, src.borderColor, op)) {
            return { ...merged, borderColor: src.borderColor || "transparent", bgOpacity: op };
          }
          return { ...merged, bgOpacity: op };
        };
        if (
          isTimerBackgroundHidden(next.bgColor, next.bgOpacity) ||
          isTimerBackgroundHidden(timerStyleForResolve?.bgColor, timerStyleForResolve?.bgOpacity ?? 40)
        ) {
          return applyHiddenTimerStyleFromState(
            keepHiddenFrom(
              isTimerBackgroundHidden(next.bgColor, next.bgOpacity) ? next : timerStyleForResolve
            ),
            timerStyleForResolve
          );
        }
        if (
          isTimerBorderVisuallyHidden(next.bgColor, next.borderColor, next.bgOpacity) ||
          (timerStyleForResolve &&
            isTimerBorderVisuallyHidden(
              timerStyleForResolve.bgColor,
              timerStyleForResolve.borderColor,
              timerStyleForResolve.bgOpacity ?? 40
            ))
        ) {
          return applyHiddenTimerStyleFromState(
            keepHiddenFrom(
              isTimerBorderVisuallyHidden(next.bgColor, next.borderColor, next.bgOpacity)
                ? next
                : timerStyleForResolve
            ),
            timerStyleForResolve
          );
        }
        return applyHiddenTimerStyleFromState(
          { ...merged, bgOpacity: next.bgOpacity },
          timerStyleForResolve
        );
      }
      lastStableTimerStyleRef.current = null;
      timerStyleEmptySinceRef.current = null;
    }
    return applyHiddenTimerStyleFromState(next, timerStyleForResolve);
  }, [rawSp, effectivePreset, timerStyleForResolve, cachedTimerStyle, ready, timerOnlyMode]);
  const timerShowHours = timerStyleResolved.showHours;
  const timerDesign = normalizeTimerDesign(timerStyleResolved.design);
  const timerFontFamily = timerStyleResolved.fontFamily;
  const timerFontColor = timerStyleResolved.fontColor;
  const timerBgColor = timerStyleResolved.bgColor;
  const timerBorderColor = timerStyleResolved.borderColor;
  const timerOutlineColor = timerStyleResolved.outlineColor;
  const timerOutlineWidth = timerStyleResolved.outlineWidth;
  const timerBgOpacity = timerStyleResolved.bgOpacity;
  const timerScalePercent = timerStyleResolved.scalePercent;
  const timerFontSize = resolveCircularImageTimerFontSize({
    timerOnlyMode,
    memberSizePx: memberSize,
    scalePercent: timerScalePercent,
  });
  useEffect(() => {
    if (showTimer) ensureTimerGoogleFontsLoaded();
  }, [showTimer, timerFontFamily]);
  const matchTimerAllowed = useMemo(() => {
    if (!s?.matchTimerEnabled) return true;
    return s.matchTimerEnabled.match !== false;
  }, [s]);
  const generalTimerAllowed = useMemo(() => {
    if (!s?.matchTimerEnabled) return true;
    return s.matchTimerEnabled.general;
  }, [s]);
  const effectiveTimerAllowed = timerOnlyMode ? generalTimerAllowed : matchTimerAllowed;
  const serverTimer = useServerTimer(timerFromState);
  const matchServerTimer = useServerTimer(matchTimerFromState);
  const elapsed = useElapsed(timerStart);
  const timerBaseText = serverTimer.text || elapsed || (timerOnlyMode ? "00:00:00" : null);
  const timerText = formatTimerText(timerBaseText, serverTimer.remainingSeconds, timerShowHours);
  const matchTimerBaseText = matchServerTimer.text || null;
  const matchTimerText = formatTimerText(
    matchTimerBaseText,
    matchServerTimer.remainingSeconds,
    timerShowHours
  );

  const teamBattleBoard = useMemo(() => {
    const mb = s?.mealBattle;
    if (!showTeamBattle || !mb?.teamBattleEnabled) return null;
    const teamAIds = new Set(mb.teamAMemberIds || []);
    const teamBIds = new Set(mb.teamBMemberIds || []);
    const memberById = new Map((s?.members || []).map((m) => [m.id, m]));
    const positions = s?.memberPositions || {};
    const participants = (mb.participants || []).filter((p) => {
      const m = memberById.get(p.memberId);
      if (!m) return false;
      return !isOperatingSettlementMember(m, positions);
    });
    let aScore = 0;
    let bScore = 0;
    const aNames: string[] = [];
    const bNames: string[] = [];
    for (const p of participants) {
      if (teamAIds.has(p.memberId)) {
        aScore += Math.max(0, Number(p.score) || 0);
        aNames.push(String(p.name || "").trim() || p.memberId);
      } else if (teamBIds.has(p.memberId)) {
        bScore += Math.max(0, Number(p.score) || 0);
        bNames.push(String(p.name || "").trim() || p.memberId);
      }
    }
    if (aNames.length === 0 && bNames.length === 0) return null;
    if (donationAggregateFromAt === -1) {
      return {
        aScore: 0,
        bScore: 0,
        aNames: aNames.join(","),
        bNames: bNames.join(","),
        useRaw: mealBattleUsesRawDonationScore(mb),
      };
    }
    return {
      aScore,
      bScore,
      aNames: aNames.join(","),
      bNames: bNames.join(","),
      useRaw: mealBattleUsesRawDonationScore(mb),
    };
  }, [s?.mealBattle, s?.members, s?.memberPositions, showTeamBattle, donationAggregateFromAt]);

  // 숫자 컬럼 가독성 우선: 이름 기본 폭을 확보하고 계좌·투네 열을 넓혀 백만원대 겹침을 줄인다(URL nameCh·bankCh·toonCh 로 조정 가능).
  const nameCh = Math.max(4, Math.min(40, parseInt(sp.get("nameCh") || (compact ? "7" : (isVertical ? "11" : "7")), 10)));
  const nameGrow = (sp.get("nameGrow") || "true").toLowerCase() === "true";
  const currencyFull = (sp.get("currencyFull") || "false").toLowerCase() === "true";
  const nameMaxCh = Math.max(nameCh, Math.min(80, parseInt(sp.get("nameMaxCh") || String(nameCh + 8), 10)));
  const donorsFormat = useMemo(() => {
    const fromPresetStyle = sp.get("donorsFormat");
    if (fromPresetStyle === "full" || fromPresetStyle === "short") return fromPresetStyle;
    if (ready && s?.donorsFormat) return s.donorsFormat === "full" ? "full" : "short";
    const urlFmt = (rawSp.get("donorsFormat") || "").trim();
    if (urlFmt === "full" || urlFmt === "short") return urlFmt;
    return "short";
  }, [sp, rawSp, ready, s?.donorsFormat]);
  const fullAmountMode = donorsFormat === "full" || currencyFull;
  // 기본 열 폭: 백만원(2,000,000=9자) + 아웃라인 여유. URL bankCh·toonCh 로 조정 가능.
  const defBankCh = (sp.get("bankCh") && parseInt(sp.get("bankCh")!, 10)) || (fullAmountMode ? (compact ? 12 : 14) : (compact ? 10 : 11));
  const defToonCh = (sp.get("toonCh") && parseInt(sp.get("toonCh")!, 10)) || (fullAmountMode ? (compact ? 12 : 14) : (compact ? 10 : 11));
  const defTotalCh = (sp.get("totalCh") && parseInt(sp.get("totalCh")!, 10)) || (fullAmountMode ? (compact ? 11 : 13) : (compact ? 6 : 7));
  const contributionChParam = externalHost ? rawSp.get("contributionCh") : sp.get("contributionCh");
  const defContributionCh =
    (contributionChParam && parseInt(contributionChParam, 10)) || (fullAmountMode ? (compact ? 12 : 13) : (compact ? 11 : 12));
  const bankChBase = Math.max(8, Math.min(24, defBankCh));
  const toonChBase = Math.max(8, Math.min(24, defToonCh));
  const totalChBase = Math.max(6, Math.min(22, defTotalCh));
  /** 순위 열: 헤더「순위」·「#12」 등이 잘리지 않도록 `ch` 하한 확보(URL `rankCh`) */
  const rankColCh = Math.max(6, Math.min(12, parseInt(sp.get("rankCh") || "6", 10)));
  /** 기여도 열: 복원 시 누적 헤더와 숫자가 잘리지 않도록 최소폭 확보 */
  const contributionChBase = Math.max(11, Math.min(20, defContributionCh));
  const restroomChParam = externalHost ? rawSp.get("restroomCh") : sp.get("restroomCh");
  const defRestroomCh =
    (restroomChParam && parseInt(restroomChParam, 10)) || (compact ? 6 : 7);
  const restroomChBase = Math.max(5, Math.min(12, defRestroomCh));
  const showSideDonors = false;
  const donorsSide = (sp.get("donorsSide") || "right").toLowerCase();
  const donorsWidth = Math.max(120, Math.min(600, parseInt(sp.get("donorsWidth") || "220", 10)));
  const donorsSize = Math.max(10, Math.min(60, parseInt(sp.get("donorsSize") || String(Math.round(memberSize * 0.9)), 10)));
  const donorsColor = sp.get("donorsColor") || undefined;
  const donorsBgColor = sp.get("donorsBgColor") || undefined;
  const rankColumnColor = resolveTableColumnTextColor("rankColor", rawSp, effectivePreset, { ready });
  const customColumnColor = resolveTableColumnTextColor("customColor", rawSp, effectivePreset, { ready });
  const roleColumnColor = resolveTableColumnTextColor("roleColor", rawSp, effectivePreset, { ready });
  const nameColumnColor = resolveTableColumnTextColor("nameColor", rawSp, effectivePreset, { ready });
  const accountColor =
    resolveTableColumnTextColor("accountColor", rawSp, effectivePreset, { ready }) || undefined;
  const toonColor =
    resolveTableColumnTextColor("toonColor", rawSp, effectivePreset, { ready }) || undefined;
  const combinedColumnColor = resolveTableColumnTextColor("combinedColor", rawSp, effectivePreset, { ready });
  const contributionColorRaw = resolveContributionColor(rawSp, effectivePreset, { ready });
  const cumulativeContributionColumnColor = resolveTableColumnTextColor(
    "cumulativeContributionColor",
    rawSp,
    effectivePreset,
    { ready }
  );
  const restroomColumnColor = resolveTableColumnTextColor("restroomColor", rawSp, effectivePreset, { ready });
  const rankColumnBg = resolveTableColumnBgColor("rankBg", rawSp, effectivePreset, { ready });
  const customColumnBg = resolveTableColumnBgColor("customBg", rawSp, effectivePreset, { ready });
  const roleColumnBg = resolveTableColumnBgColor("roleBg", rawSp, effectivePreset, { ready });
  const nameColumnBg = resolveTableColumnBgColor("nameBg", rawSp, effectivePreset, { ready });
  const accountColumnBg = resolveTableColumnBgColor("accountBg", rawSp, effectivePreset, { ready });
  const toonColumnBg = resolveTableColumnBgColor("toonBg", rawSp, effectivePreset, { ready });
  const combinedColumnBg = resolveTableColumnBgColor("combinedBg", rawSp, effectivePreset, { ready });
  const contributionColumnBg = resolveTableColumnBgColor("contributionBg", rawSp, effectivePreset, { ready });
  const cumulativeContributionColumnBg = resolveTableColumnBgColor(
    "cumulativeContributionBg",
    rawSp,
    effectivePreset,
    { ready }
  );
  const restroomColumnBg = resolveTableColumnBgColor("restroomBg", rawSp, effectivePreset, { ready });
  const tableRowEvenBgRaw = resolveTableRowEvenBg(rawSp, effectivePreset, { ready });
  const tableRowOddBgRaw = resolveTableRowOddBg(rawSp, effectivePreset, { ready });
  const tableRowEvenTextColorRaw = resolveTableRowEvenTextColor(rawSp, effectivePreset, { ready });
  const tableRowOddTextColorRaw = resolveTableRowOddTextColor(rawSp, effectivePreset, { ready });
  const tablePanelBorderColorRaw = resolveTablePanelBorderColor(rawSp, effectivePreset, { ready });
  const tableBorderGlow = resolveTableBorderGlow(rawSp, effectivePreset, { ready });
  const tableBorderRadiusCustom = resolveTableBorderRadius(rawSp, effectivePreset, { ready });
  const tablePanelBorderWidthCustom = resolveTablePanelBorderWidth(rawSp, effectivePreset, { ready });
  const tableBorderGlowColorRaw = resolveTableBorderGlowColor(rawSp, effectivePreset, { ready });
  const tableTextColorRaw = resolveTableTextColor(rawSp, effectivePreset, { ready });
  const totalTextColorRaw = resolveTotalTextColor(rawSp, effectivePreset, { ready });
  const tableBgColorRaw = resolveTableBgColor(rawSp, effectivePreset, { ready });
  const tableHeaderBgColorRaw = resolveTableHeaderBgColor(rawSp, effectivePreset, { ready });
  const tableHeaderTextColorRaw = resolveTableHeaderTextColor(rawSp, effectivePreset, { ready });
  const tableLineColorRaw = resolveTableLineColor(rawSp, effectivePreset, { ready });
  const tableVerticalLines = resolveTableVerticalLines(rawSp, effectivePreset, { ready });
  const tableGridLines = resolveTableGridLines(rawSp, effectivePreset, { ready });
  const excelRankTop3Style = useMemo(
    () => resolveExcelRankTop3Style(rawSp, effectivePreset, { ready }),
    [rawSp, effectivePreset, ready]
  );
  const memberRankChangeStyle = useMemo(
    () => resolveExcelMemberRankChangeStyle(rawSp, effectivePreset, { ready }),
    [rawSp, effectivePreset, ready]
  );
  const tableSheetRgb = resolveTableSheetRgb(membersThemeId, tableBgColorRaw || undefined);
  const donorsBgOpacity = Math.max(0, Math.min(100, parseInt(sp.get("donorsBgOpacity") || "0", 10)));
  const showBottomDonors = false;
  const effectiveShowTicker = false;
  const donorsGap = Math.max(0, Math.min(48, parseInt(sp.get("donorsGap") || (tight ? "8" : "16"), 10)));
  const donorsSpeed = Math.max(10, Math.min(7200, parseFloat(sp.get("donorsSpeed") || "60"))); // seconds per loop (기본 60초, 최대 2시간)
  const donorsLimit = Math.max(1, Math.min(50, parseInt(sp.get("donorsLimit") || "8", 10)));
  const donorsUnit = sp.get("donorsUnit") || sp.get("currencyUnit") || "";
  const currencyLocale = sp.get("currencyLocale") || "ko-KR";
  const previewGuide = sp.get("previewGuide") === "true";
  const tickerThemeCfg = sp.get("tickerTheme") || "auto";
  const tickerGlowCfg = Math.max(0, Math.min(100, parseInt(sp.get("tickerGlow") || "45", 10)));
  const tickerShadowCfg = Math.max(0, Math.min(100, parseInt(sp.get("tickerShadow") || "35", 10)));
  const tableBgOpacity = (() => {
    const rawUrl = (sp.get("tableBgOpacity") || "").trim();
    const rawPreset = String((activePreset as any)?.tableBgOpacity || "").trim();
    const raw = rawUrl || rawPreset;
    if (!raw) {
      const neonThemes = ["rainbow", "sunset", "ocean", "forest", "aurora", "violet", "coral", "mint", "lava", "ice"];
      return neonThemes.includes(membersThemeId) ? 92 : 100;
    }
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 100;
  })();
  const goalOpacity = (() => {
    const rawUrl = (sp.get("goalOpacity") || "").trim();
    const rawPreset = String((activePreset as any)?.goalOpacity || "").trim();
    const raw = rawUrl || rawPreset;
    if (!raw) return 100;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 100;
  })();
  const goalOpacityAffectsText = (() => {
    const rawUrl = (sp.get("goalOpacityText") || "").trim().toLowerCase();
    if (rawUrl === "true") return true;
    if (rawUrl === "false") return false;
    const rawPreset = String((activePreset as any)?.goalOpacityText ?? "").trim().toLowerCase();
    if (rawPreset === "true") return true;
    if (rawPreset === "false") return false;
    return false;
  })();
  const goalTextColor = resolveGoalTextColor(rawSp, effectivePreset, { ready });
  const goalFontSizePx = resolveGoalFontSizePx(rawSp, effectivePreset, { ready });
  const goalTextOutlineColor = resolveGoalTextOutlineColor(rawSp, effectivePreset, { ready });
  const goalTextOutlineWidthPx = resolveGoalTextOutlineWidthPx(rawSp, effectivePreset, { ready });
  const goalBarBgColor = resolveGoalBarBgColor(rawSp, effectivePreset, { ready });
  const goalBarFillColor = resolveGoalBarFillColorParam(rawSp, effectivePreset, { ready });
  const goalFontFamilyCss = resolveGoalFontFamilyCss(rawSp, effectivePreset, { ready });
  const goalBarAnimationMode = resolveGoalBarAnimationMode(rawSp, effectivePreset, { ready });
  const goalBarGifUrl = resolveGoalBarGifUrl(rawSp, effectivePreset, { ready });
  const goalBarGifOpacity = resolveGoalBarGifOpacity(rawSp, effectivePreset, { ready });
  const goalBarGifBrightness = resolveGoalBarGifBrightness(rawSp, effectivePreset, { ready });
  const showGoalBarGif = !stableMode && Boolean(goalBarGifUrl);
  const overlayTextSharpRender = resolveOverlayTextSharpRender(rawSp, effectivePreset, {
    ready,
    defaultSharpOnBroadcast: shouldDefaultSharpRenderOnBroadcastHost(rawSp),
  });
  const goalFontWeight = resolveGoalFontWeight(rawSp, effectivePreset, { ready });
  const tableTextOutlineColor = resolveTableTextOutlineColor(rawSp, effectivePreset, { ready });
  const tableTextOutlineWidthPx = resolveTableTextOutlineWidthPx(rawSp, effectivePreset, { ready });
  const tableHeaderTextOutlineColor = resolveTableHeaderTextOutlineColor(rawSp, effectivePreset, { ready });
  const tableHeaderTextOutlineWidthPx = resolveTableHeaderTextOutlineWidthPx(rawSp, effectivePreset, { ready });
  const tableFontWeight = resolveTableFontWeight(rawSp, effectivePreset, { ready });
  const tableHeaderFontWeight = Math.min(900, tableFontWeight + 100);
  const tableFontFamilyId = resolveTableFontFamilyId(rawSp, effectivePreset, { ready });
  const tableFontFamilyCss = resolveTableFontFamilyCss(tableFontFamilyId);
  const donationListsCfg = normalizeDonationListsOverlayConfig(s?.donationListsOverlayConfig);
  const tableBgGifUrl = (
    (sp.get("tableBgGifUrl") || "").trim() ||
    (donationListsCfg.isBgEnabled ? donationListsCfg.bgGifUrl.trim() : "") ||
    String((activePreset as any)?.tableBgGifUrl || "").trim()
  );
  const tableBgGifOpacity = (() => {
    const rawUrl = (sp.get("tableBgGifOpacity") || "").trim();
    const rawFromLists = donationListsCfg.isBgEnabled ? String(donationListsCfg.bgOpacity) : "";
    const rawPreset = String((activePreset as any)?.tableBgGifOpacity || "").trim();
    const raw = rawUrl || rawFromLists || rawPreset;
    if (!raw) return 45;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 45;
  })();
  const tableBgGifBrightness = (() => {
    const rawUrl = (sp.get("tableBgGifBrightness") || "").trim();
    const rawPreset = String((activePreset as any)?.tableBgGifBrightness || "").trim();
    const raw = rawUrl || rawPreset;
    if (!raw) return 100;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? Math.max(40, Math.min(200, n)) : 100;
  })();
  const totalLineVisible = (() => {
    const raw = (sp.get("totalLineVisible") || "").trim().toLowerCase();
    return raw === "true";
  })();
  const showTableBgGif = !stableMode && Boolean(tableBgGifUrl);
  const tableBgAnimated = useMemo(() => resolveAnimatedSourceForEmbed(tableBgGifUrl), [tableBgGifUrl]);
  const tableFrameUrl = resolveTableFrameUrl(rawSp, effectivePreset, { ready });
  const tableFrameEnabled = resolveTableFrameEnabled(rawSp, effectivePreset, { ready });
  const tableFrameOpacity = resolveTableFrameOpacity(rawSp, effectivePreset, { ready });
  const tableFrameInsetPx = resolveTableFrameInsetPx(rawSp, effectivePreset, { ready });
  const showTableFrame = !stableMode && tableFrameEnabled;
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__overlayTickerConfig = {
      previewGuide,
      tickerTheme: tickerThemeCfg,
      tickerGlow: tickerGlowCfg,
      tickerShadow: tickerShadowCfg,
    };
  }, [previewGuide, tickerThemeCfg, tickerGlowCfg, tickerShadowCfg]);
  // Keep member/total amount format aligned with donor ticker format.
  const fmt = (n: number) =>
    donorsFormat === "full"
      ? formatDonorsAmount(n, "full", currencyLocale)
      : formatManThousand(n);
  const fmtTotalCell = (n: number) => fmt(n);
  const stripBg = (cls: string) =>
    cls
      // Remove any solid bg-* utilities
      .replace(/\bbg-[^\s]+/g, "bg-transparent")
      // Remove gradient-related utilities so they don't apply per-cell
      .replace(/\bbg-gradient-[^\s]+/g, "")
      .replace(/\bfrom-[^\s]+/g, "")
      .replace(/\bvia-[^\s]+/g, "")
      .replace(/\bto-[^\s]+/g, "");
  const stripBorder = (cls: string) =>
    cls
      .replace(/\bborder(?:-[trblxy])?(?:-[^\s]+)?/g, "")
      .replace(/\brounded(?:-[^\s]+)?/g, "")
      .replace(/\bshadow(?:-[^\s]+)?/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const hasTableTextColorOverride = /^#[0-9a-fA-F]{3,8}$/.test(tableTextColorRaw);
  const hasTotalTextColorOverride = /^#[0-9a-fA-F]{3,8}$/.test(totalTextColorRaw);
  const hasTableHeaderTextColorOverride = /^#[0-9a-fA-F]{3,8}$/.test(tableHeaderTextColorRaw);
  const hasTableHeaderBgColorOverride = /^#[0-9a-fA-F]{3,8}$/.test(tableHeaderBgColorRaw);
  /** 테마 자동 = 흰색(+외곽선). 검은 글자는 본문/헤더 글자색에서 직접 지정 */
  const tableTextIsLight = hasTableTextColorOverride
    ? isLightTextHex(tableTextColorRaw)
    : true;
  const tableThemeAutoTextColor = TABLE_BROADCAST_TEXT_AUTO;
  const totalRowTextColor = hasTotalTextColorOverride
    ? totalTextColorRaw
    : tableThemeAutoTextColor;
  /** 본문 글자색(헤더·총합 행 제외) */
  const tableBodyForcedTextColorCss = hasTableTextColorOverride
    ? `
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td,
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td span${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td strong${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td .overlay-cell-text-inner${EXCEL_RANK_FX_CSS_NOT} {
          color: ${tableTextColorRaw} !important;
        }`
    : "";
  const tableTotalForcedTextColorCss =
    hasTotalTextColorOverride || hasTableTextColorOverride
      ? `
        .overlay-root .overlay-elegant-table .overlay-total-row td,
        .overlay-root .overlay-elegant-table .overlay-total-row td span,
        .overlay-root .overlay-elegant-table .overlay-total-row td .overlay-cell-text-inner {
          color: ${totalRowTextColor} !important;
        }`
      : "";
  /** 헤더(상단) 글자색 — 본문 tableTextColor 와 분리 */
  const tableHeaderForcedTextColorCss = hasTableHeaderTextColorOverride
    ? `
        .overlay-root .overlay-elegant-table thead td,
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong,
        .overlay-root .overlay-elegant-table thead td .overlay-cell-text-inner {
          color: ${tableHeaderTextColorRaw} !important;
        }`
    : "";
  const tableForcedTextColorCss = `${tableBodyForcedTextColorCss}${tableTotalForcedTextColorCss}${tableHeaderForcedTextColorCss}`;
  /** 테마 자동: 방송 테마 본문·헤더 기본 흰색(엑셀 테마는 별도 excelAutoBodyTextCss) */
  const tableAutoTextColorCss =
    useBroadcastTableChrome && !hasTableTextColorOverride && !hasTableHeaderTextColorOverride
      ? `
        .overlay-root .overlay-elegant-table td,
        .overlay-root .overlay-elegant-table thead td,
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong,
        .overlay-root .overlay-elegant-table tbody td span${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table tbody td strong${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table tbody td .overlay-cell-text-inner${EXCEL_RANK_FX_CSS_NOT} {
          color: ${tableThemeAutoTextColor} !important;
        }`
      : useBroadcastTableChrome && !hasTableHeaderTextColorOverride && hasTableTextColorOverride
        ? `
        .overlay-root .overlay-elegant-table thead td,
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong,
        .overlay-root .overlay-elegant-table thead td .overlay-cell-text-inner {
          color: ${tableThemeAutoTextColor} !important;
        }`
        : "";
  /** 엑셀 테마: 본문 기본 흰색(헤더·총합 행 테마 유지). 테마 자동=흰색 */
  const excelReadableBodyText = EXCEL_BODY_TEXT_ON_DARK;
  const excelAutoBodyTextCss =
    !useBroadcastTableChrome && !hasTableTextColorOverride
      ? `
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td,
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td span${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td strong${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row) td .overlay-cell-text-inner${EXCEL_RANK_FX_CSS_NOT} {
          color: ${excelReadableBodyText} !important;
        }`
      : "";
  const tableBodyTextStroke =
    (hasTableTextColorOverride ? isLightTextHex(tableTextColorRaw) : true) && !externalSafeMode
      ? "0.75px rgba(6, 12, 24, 0.95)"
      : "0";
  const stripTextColor = (cls: string) =>
    hasTableTextColorOverride || hasTableHeaderTextColorOverride || Boolean(excelAutoBodyTextCss)
      ? cls.replace(/\btext-[^\s]+/g, "").replace(/\s+/g, " ").trim()
      : cls;
  /** GIF 모드에서도 관리자 tableBgOpacity(0~100)를 그대로 반영 */
  const tableTintAlpha = Math.max(0, Math.min(1, tableBgOpacity / 100));
  /** 100% + GIF 없음 → 완전 불투명(rgb). GIF 있으면 선명도 슬라이더로 시트를 투명하게 해 뒤 애니메이션이 보이게 */
  const tableSheetFullyOpaque = tableBgOpacity >= 100 && !showTableBgGif;
  const tableGifClarity = Math.max(0, Math.min(100, tableBgGifOpacity)) / 100;
  const effectiveTableTintAlpha = showTableBgGif
    ? Math.max(0.04, Math.min(tableTintAlpha, 1 - tableGifClarity * 0.95))
    : tableSheetFullyOpaque
      ? 1
      : tableTintAlpha;
  /** 본문 시트 배경 — 100%일 때 rgb()로 OBS/Prism 합성 투명 이슈 완화 */
  const tableBodySheetBgCss = tableSheetFullyOpaque
    ? `rgb(${tableSheetRgb.join(", ")})`
    : `rgba(${tableSheetRgb.join(", ")}, ${effectiveTableTintAlpha})`;
  /** 미리보기와 동일하게 항상 시트 틴트+colgroup 경로 사용 → 테이블 클래스 배경·테두리는 제거 */
  const effectiveTableCls = stripBorder(stripBg(membersTheme.tableCls));
  // Strip row backgrounds for tinted/GIF sheet; keep header & total bar colors when shown.
  // 행 사이 가로 구분선은 헤더(테두리 없음)와 일관성을 위해 제거 → 순위 없음(—) 행 위·아래가 동일하게 보임.
  const effectiveRowCls = stripBorder(stripBg(stripTextColor(membersTheme.rowCls)));
  const effectiveNameCls = stripTextColor(membersTheme.nameCls);
  const effectiveAccountCls = stripTextColor(membersTheme.accountCls);
  const effectiveToonCls = stripTextColor(membersTheme.toonCls);
  /** 멤버 표 thead: 테마별 색 띠·테두리 없이 텍스트만 (방송 오버레이용) */
  const effectiveHeaderCls = stripBorder(stripBg(stripTextColor(membersTheme.headerCls)));
  const lockWidth = (sp.get("lockWidth") || "false").toLowerCase() === "true";
  const effectiveNameGrow = lockWidth ? false : nameGrow;
  const scaledMainStyle: React.CSSProperties = {};
  const BASE_W = isVertical ? 1080 : 1920;
  const BASE_H = isVertical ? 1920 : 1080;
  const viewportSize = useOverlayViewportSize();
  const mobileBroadcast = isNarrowBroadcastViewport(viewportSize.w, viewportSize.h);
  const mobileCanvasFitScale = useMemo(
    () =>
      mobileBroadcast
        ? computeReadableCanvasScale(BASE_W, BASE_H, viewportSize.w, viewportSize.h, memberSize)
        : 1,
    [mobileBroadcast, BASE_W, BASE_H, viewportSize.w, viewportSize.h, memberSize]
  );
  const responsiveGoalWidth = useMemo(
    () => clampWidthToViewport(goalWidth, viewportSize.w),
    [goalWidth, viewportSize.w]
  );
  const renderW = sp.get("renderWidth") ? parseInt(sp.get("renderWidth")!, 10) : null;
  const renderH = sp.get("renderHeight") ? parseInt(sp.get("renderHeight")!, 10) : null;
  const isPreviewGuide = sp.get("previewGuide") === "true";
  const autoFitParam = externalHost ? rawSp.get("autoFit") : sp.get("autoFit");
  const autoFitRaw = ((autoFitParam || "none").toLowerCase()) as "none" | "width" | "height" | "contain" | "cover";
  const autoFit = stableMode ? "none" : autoFitRaw;
  const zoomModeParam = externalHost ? rawSp.get("zoomMode") : sp.get("zoomMode");
  const zoomMode = (
    (zoomModeParam || (externalHost ? "neutral" : "follow")).toLowerCase() as "follow" | "invert" | "neutral"
  );
  const fitPin = centerFixed ? "cc" : ((sp.get("fitPin") || "cc").toLowerCase() as "cc" | "tl" | "tr" | "bl" | "br" | "tc" | "bc" | "cl" | "cr");
  const showGuide = (sp.get("guide") || "false").toLowerCase() === "true";
  const boxMode = (sp.get("box") || "full").toLowerCase() as "full" | "tight";
  const noCrop = (sp.get("noCrop") || "true").toLowerCase() !== "false";
  const useRenderDims = isPreviewGuide && Number.isFinite(renderW) && Number.isFinite(renderH) && renderW! > 0 && renderH! > 0;
  const [viewportScale, setViewportScale] = useState(1);
  const [containLimitScale, setContainLimitScale] = useState(1);
  const baseViewportRef = useRef<{ w: number; h: number } | null>(null);
  const [centerZoomScale, setCenterZoomScale] = useState(1);
  useEffect(() => {
    if (!centerFixed) { setCenterZoomScale(1); return; }
    // Prism/OBS 등 외부 호스트는 고정 캔버스이며 visualViewport/윈도우 변화에 맞출 필요가 없다.
    // 잦은 scale 갱신이 transform: scale()을 흔들리게 만드는 주요 원인이 됨.
    if (externalHost) { setCenterZoomScale(1); return; }
    if (typeof window === "undefined") return;
    if (!baseViewportRef.current) {
      baseViewportRef.current = { w: window.innerWidth, h: window.innerHeight };
    }
    const update = () => {
      const vv: any = (window as any).visualViewport;
      let s = 1;
      if (vv && typeof vv.scale === "number") {
        s = vv.scale || 1;
      } else {
        const b = baseViewportRef.current!;
        const sx = window.innerWidth / Math.max(1, b.w);
        const sy = window.innerHeight / Math.max(1, b.h);
        s = Math.min(sx, sy);
      }
      const nextScale = Math.max(0.1, Math.min(8, Math.round(s * 1000) / 1000));
      setCenterZoomScale((prev) => (Math.abs(prev - nextScale) < 0.01 ? prev : nextScale));
    };
    update();
    const vv: any = (window as any).visualViewport;
    vv?.addEventListener?.("resize", update);
    window.addEventListener("resize", update);
    return () => {
      vv?.removeEventListener?.("resize", update);
      window.removeEventListener("resize", update);
    };
  }, [centerFixed, externalHost]);
  // 외부 호스트 판단 이후에 미션 옵션을 계산
  const missionAnchor = (externalHost && activePreset?.missionAnchor)
    ? String(activePreset.missionAnchor).toLowerCase()
    : (sp.get("missionAnchor") || "bc").toLowerCase();
  const missionWidth = Math.max(
    400,
    Math.min(
      1600,
      parseInt(
        (externalHost && activePreset?.missionWidth)
          ? String(activePreset.missionWidth)
          : (sp.get("missionWidth") || "800"),
        10,
      ),
    ),
  );
  const missionDuration = Math.max(
    15,
    Math.min(
      60,
      parseInt(
        (externalHost && activePreset?.missionDuration)
          ? String(activePreset.missionDuration)
          : (sp.get("missionDuration") || "25"),
        10,
      ),
    ),
  );
  const missionFontSize = Math.max(
    10,
    Math.min(
      80,
      parseInt(
        (externalHost && activePreset?.missionFontSize)
          ? String(activePreset.missionFontSize)
          : (sp.get("missionFontSize") || "18"),
        10,
      ),
    ),
  );
  const missionBgOpacityCfg = Math.max(
    0,
    Math.min(
      100,
      parseInt(
        (externalHost && activePreset?.missionBgOpacity)
          ? String(activePreset.missionBgOpacity)
          : (sp.get("missionBgOpacity") || "85"),
        10,
      ),
    ),
  );
  const missionBgColorCfg =
    ((externalHost && activePreset?.missionBgColor)
      ? String(activePreset.missionBgColor)
      : (sp.get("missionBgColor") || "")).trim() || undefined;
  const missionItemColorCfg =
    ((externalHost && activePreset?.missionItemColor)
      ? String(activePreset.missionItemColor)
      : (sp.get("missionItemColor") || "")).trim() || undefined;
  const missionTitleColorCfg =
    ((externalHost && activePreset?.missionTitleColor)
      ? String(activePreset.missionTitleColor)
      : (sp.get("missionTitleColor") || "")).trim() || undefined;
  const missionTitleTextCfg =
    ((externalHost && (activePreset as any)?.missionTitleText)
      ? String((activePreset as any).missionTitleText)
      : (sp.get("missionTitleText") || "")).trim() || "MISSION";
  const missionTitleEffectCfg = (
    (externalHost && (activePreset as any)?.missionTitleEffect)
      ? String((activePreset as any).missionTitleEffect)
      : (sp.get("missionTitleEffect") || "none")
  ) as "none" | "blink" | "pulse" | "glow" | "sparkle" | "gradient" | "rainbow" | "shadow";
  const missionEffectCfg = (
    (externalHost && (activePreset as any)?.missionEffect)
      ? String((activePreset as any).missionEffect)
      : (sp.get("missionEffect") || "none")
  ) as "none" | "blink" | "pulse" | "glow";
  const missionEffectHotOnlyCfg = (
    (externalHost && (activePreset as any)?.missionEffectHotOnly)
      ? String((activePreset as any).missionEffectHotOnly) === "true"
      : (sp.get("missionEffectHotOnly") === "true")
  );
  const missionDisplayMode = (externalHost && (activePreset as any)?.missionDisplayMode)
    ? String((activePreset as any).missionDisplayMode)
    : ((sp.get("displayMode") || "horizontal") as "horizontal" | "vertical-slot");
  const missionVisibleCount = Math.max(
    1,
    Math.min(
      6,
      parseInt(
        (externalHost && (activePreset as any)?.missionVisibleCount)
          ? String((activePreset as any).missionVisibleCount)
          : (sp.get("visibleCount") || "3"),
        10,
      ),
    ),
  );
  const missionSpeedSec = Math.max(
    1,
    Math.min(
      120,
      parseFloat(
        (externalHost && (activePreset as any)?.missionSpeed)
          ? String((activePreset as any).missionSpeed)
          : (sp.get("missionSpeed") || (missionDisplayMode === "horizontal" ? "25" : "2")),
      ),
    ),
  );
  const missionGapSizePx = Math.max(
    0,
    Math.min(
      48,
      parseInt(
        (externalHost && (activePreset as any)?.missionGapSize)
          ? String((activePreset as any).missionGapSize)
          : (sp.get("gapSize") || "8"),
        10,
      ),
    ),
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const enableAuto = ((isPreviewGuide && !centerFixed && !(tableFree || (tableXParam !== null && tableYParam !== null))) || autoFit !== "none");
    if (!enableAuto) { setViewportScale(1); return; }
    const update = () => {
      const w = useRenderDims ? renderW! : window.innerWidth;
      const h = useRenderDims ? renderH! : window.innerHeight;
      const sx = w / BASE_W;
      const sy = h / BASE_H;
      let s = 1;
      switch (autoFit) {
        case "width": s = sx; break;
        case "height": s = sy; break;
        case "cover": s = Math.max(sx, sy); break;
        case "contain": s = Math.min(sx, sy); break;
        default: s = Math.min(sx, sy); break;
      }
      s = Math.max(0.1, s);
      setViewportScale(s);
      setContainLimitScale(Math.max(0.1, Math.min(sx, sy)));
    };
    update();
    if (!useRenderDims) {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    return () => {};
  }, [isPreviewGuide, centerFixed, tableFree, tableXParam, tableYParam, autoFit, useRenderDims, renderW, renderH, BASE_W, BASE_H]);

  const containerRef = useRef<HTMLDivElement>(null);
  const [contentW, setContentW] = useState<number>(BASE_W);
  const [contentH, setContentH] = useState<number>(BASE_H);
  const lastContentSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      const last = lastContentSizeRef.current;
      if (
        externalHost &&
        last.w > 0 &&
        Math.abs(w - last.w) < 2 &&
        Math.abs(h - last.h) < 2
      ) {
        return;
      }
      lastContentSizeRef.current = { w, h };
      setContentW(w);
      setContentH(h);
    };
    updateSize();
    const ro = new (window as any).ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [externalHost]);
  const [autoMemberSize, setAutoMemberSize] = useState(memberSize);
  const [autoTotalSize, setAutoTotalSize] = useState(totalSize);
  const [autoDonorSize, setAutoDonorSize] = useState(donorsSize);
  const tableBoxRef = useRef<HTMLDivElement | HTMLTableElement | null>(null);
  /** 멤버 표만 너비 기준으로 자동 폰트 축소(티커 등 형제 폭 제외) */
  const memberTableClampRef = useRef<HTMLDivElement | null>(null);
  const [memberTableFitFactor, setMemberTableFitFactor] = useState(1);
  const memberTableFitPrevRef = useRef(1);
  /** OBS 새로고침: fit 측정 전 빈 로스터·폰트 스케일 왕복이 보이지 않게 */
  const memberTableLayoutStableRef = useRef(!externalHost);
  const [memberTableLayoutStable, setMemberTableLayoutStable] = useState(() => !externalHost);
  const markMemberTableLayoutStable = useCallback(() => {
    if (!externalHost || memberTableLayoutStableRef.current) return;
    memberTableLayoutStableRef.current = true;
    setMemberTableLayoutStable(true);
  }, [externalHost]);
  useEffect(() => {
    if (!externalHost || !showMembers || ready || isPreviewGuide || demoMode) return;
    memberTableLayoutStableRef.current = false;
    setMemberTableLayoutStable(false);
  }, [externalHost, showMembers, ready, isPreviewGuide, demoMode]);
  /** Failsafe: 데이터 준비·미리보기 진입 후 320ms 내 레이아웃 안정화 콜백이 안 타더라도 표가 opacity:0에 고착되지 않게 보장 */
  useEffect(() => {
    if (!externalHost || !showMembers) return;
    if (!(ready || isPreviewGuide || demoMode)) return;
    if (memberTableLayoutStableRef.current) return;
    const timer = window.setTimeout(() => {
      markMemberTableLayoutStable();
    }, 320);
    return () => window.clearTimeout(timer);
  }, [externalHost, showMembers, ready, isPreviewGuide, demoMode, markMemberTableLayoutStable]);
  const [donorBoxWidth, setDonorBoxWidth] = useState<number | null>(null);
  const lastDonorBoxWRef = useRef<number | null>(null);
  const contextualTickerWidth = donorBoxWidth ? Math.max(donorBoxWidth, tickerWidth) : tickerWidth;
  useEffect(() => {
    if (!autoFont) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth || fitBase;
      const factor = width / fitBase;
      const m = Math.round(memberSize * factor);
      const t = Math.round(totalSize * factor);
      const d = Math.round(donorsSize * factor);
      setAutoMemberSize(Math.max(fitMinMember, Math.min(fitMaxMember, m)));
      setAutoTotalSize(Math.max(fitMinMember, Math.min(Math.max(fitMaxMember, 40), t)));
      setAutoDonorSize(Math.max(fitMinMember, Math.min(fitMaxMember, d)));
    };
    update();
    const ro = new (window as any).ResizeObserver(update);
    ro.observe(el);
    return () => { try { ro.disconnect(); } catch {} };
  }, [autoFont, memberSize, totalSize, donorsSize, fitBase, fitMinMember, fitMaxMember]);
  const mSize = autoFont ? autoMemberSize : memberSize;
  const tSize = autoFont ? autoTotalSize : totalSize;
  const dSize = autoFont ? autoDonorSize : donorsSize;

  const excludedMemberIdsSet = useMemo(() => {
    const rawUrl = sp.get("excludedMemberIds") || "";
    const rawPreset = (activePreset as OverlayPresetLike | null)?.excludedMemberIds;
    const rawGlobal = (s as AppState | null)?.pongdangExcludedMemberIds;

    const ids: string[] = [];
    if (rawUrl) {
      ids.push(...rawUrl.split(",").map((x) => x.trim()).filter(Boolean));
    }
    if (Array.isArray(rawPreset)) {
      ids.push(...rawPreset.map((x) => String(x || "").trim()).filter(Boolean));
    } else if (typeof rawPreset === "string" && rawPreset.trim()) {
      ids.push(...rawPreset.split(",").map((x) => x.trim()).filter(Boolean));
    }
    if (Array.isArray(rawGlobal) && (isExcelPongdang || day777Calc)) {
      ids.push(...rawGlobal.map((x) => String(x || "").trim()).filter(Boolean));
    }
    return new Set(ids);
  }, [sp, activePreset, s, isExcelPongdang, day777Calc]);

  const contributionExcludedMemberIdsSet = useMemo(() => {
    const rawUrl = sp.get("contributionExcludedMemberIds") || "";
    const rawPreset = (activePreset as OverlayPresetLike | null)?.contributionExcludedMemberIds;
    const rawGlobal = (s as AppState | null)?.contributionExcludedMemberIds;

    // 서버 스냅샷(ready) 로드 후 프리셋에 명시적 제외 목록(빈 배열 포함)이 저장되어 있으면 프리셋 값을 우선 사용
    if (ready && activePreset) {
      if (Array.isArray(rawPreset)) {
        return new Set(rawPreset.map((x) => String(x || "").trim()).filter(Boolean));
      }
      if (typeof rawPreset === "string") {
        return new Set(rawPreset.split(",").map((x) => x.trim()).filter(Boolean));
      }
      if (Array.isArray(rawGlobal)) {
        return new Set(rawGlobal.map((x) => String(x || "").trim()).filter(Boolean));
      }
    }

    const ids: string[] = [];
    if (rawUrl) {
      ids.push(...rawUrl.split(",").map((x) => x.trim()).filter(Boolean));
    }
    if (Array.isArray(rawPreset)) {
      ids.push(...rawPreset.map((x) => String(x || "").trim()).filter(Boolean));
    } else if (typeof rawPreset === "string" && rawPreset.trim()) {
      ids.push(...rawPreset.split(",").map((x) => x.trim()).filter(Boolean));
    }
    if (Array.isArray(rawGlobal)) {
      ids.push(...rawGlobal.map((x) => String(x || "").trim()).filter(Boolean));
    }
    return new Set(ids);
  }, [sp, ready, activePreset, s?.contributionExcludedMemberIds]);

  const isContributionExcluded = useCallback(
    (m: Member | { id?: string; name?: string } | null | undefined) => {
      if (!m) return false;
      // 퐁당퐁당 엑셀표에서는 기여도 제외 멤버라도 기여도를 정상 표시
      if (isPongdangTable && pongdangShowContributionExcluded) return false;
      // 일반 엑셀표에서 '제외 멤버도 기여도 책정' 옵션 활성화 시 정상 표시
      if (!isPongdangTable && normalShowContributionExcluded) return false;
      if (contributionExcludedMemberIdsSet.size === 0) return false;
      const id = String(m.id || "").trim();
      const name = String(m.name || "").trim();
      return (Boolean(id) && contributionExcludedMemberIdsSet.has(id)) || (Boolean(name) && contributionExcludedMemberIdsSet.has(name));
    },
    [contributionExcludedMemberIdsSet, isPongdangTable, pongdangShowContributionExcluded, normalShowContributionExcluded]
  );

  const members = useMemo(() => {
    if (demoMode) {
      return [
        { id: "demo-1", name: "멤버1", account: 320000, toon: 110000, contribution: 45000, goal: 700000, operating: false },
        { id: "demo-2", name: "멤버2", account: 240000, toon: 90000, contribution: 30000, goal: 650000, operating: false },
        { id: "demo-3", name: "멤버3", account: 170000, toon: 70000, contribution: 15000, goal: 500000, operating: false },
      ] as Member[];
    }
    const applyExclusion = (list: Member[]) => {
      if (!list || excludedMemberIdsSet.size === 0) return list;
      return list.filter((m) => {
        const id = String(m?.id || "").trim();
        const name = String(m?.name || "").trim();
        return !excludedMemberIdsSet.has(id) && !excludedMemberIdsSet.has(name);
      });
    };
    /** 미리보기 로딩 중 default 멤버1·2·3 폴백 금지 — 테마 변경 시 가짜 목록에 고착되던 원인 */
    if ((!donationAggregateFromAt && !day777Calc && !isPongdangTable) || !s) {
      return applyExclusion(membersRemote);
    }
    const donorsForAgg =
      isAdminPreview && adminPreviewDonors !== undefined
        ? (adminPreviewDonors as Donor[])
        : ((s.donors || []) as Donor[]);
    return applyExclusion(
      membersWithOverlayDonationAggregate(
        {
          ...(s as AppState),
          members: membersRemote,
          donors: donorsForAgg,
        },
        membersRemote,
        donationAggregateFromAt,
        {
          day777Calc,
          pongdangManualMode,
          pongdangIncludeZubzub,
          /**
           * 퐁당퐁당 엑셀표(day777Calc·excelPongdang)에서는 마이너스 처리한 기여도를
           * 0으로 클램핑하지 않고 음수 그대로 표시한다. (관리창 팝업과 동일 동작)
           */
          isPongdangPopup: isPongdangTable,
        }
      )
    );
  }, [
    demoMode,
    membersRemote,
    donationAggregateFromAt,
    day777Calc,
    pongdangManualMode,
    pongdangIncludeZubzub,
    isExcelPongdang,
    isPongdangTable,
    excludedMemberIdsSet,
    s,
    isAdminPreview,
    adminPreviewDonors,
  ]);
  /** 총합 행: 화면에 그리는 `members` 기준(데모·스냅샷·API 불일치 시 0 방지) */
  const sumAccount = useMemo(
    () => members.reduce((sum, m) => sum + Math.max(0, Number(m.account || 0)), 0),
    [members]
  );
  const sumToon = useMemo(
    () => members.reduce((sum, m) => sum + Math.max(0, Number(m.toon || 0)), 0),
    [members]
  );
  const sumCombined = useMemo(() => sumAccount + sumToon, [sumAccount, sumToon]);
  const rounded = useMemo(() => roundToThousand(sumCombined), [sumCombined]);
  /** 한글 이름: `ch`는 글자 폭과 어긋나 2자만 보이고 말줄임됨 → nameGrow 시 `em`으로 실제 이름 길이 반영 */
  const memberIdsSig = useMemo(() => members.map((m) => m.id).join("\u001f"), [members]);
  const prevMemberIdsSigRef = useRef(memberIdsSig);
  const computedNameColEm = useMemo(() => {
    if (!effectiveNameGrow) return nameCh;
    return Math.max(
      nameCh,
      Math.min(
        nameMaxCh,
        members.reduce((max, m) => {
          const len = String(m.name || "").trim().length;
          /** stroke·패딩 여유 — 짧을 때도 최소 nameCh em */
          return Math.max(max, len > 0 ? len * 1.45 + 3 : nameCh);
        }, nameCh)
      )
    );
  }, [effectiveNameGrow, nameCh, nameMaxCh, members]);
  /** 이름 열은 단조 증가만 — fit 재측정과 너비 왕복(떨림) 방지 */
  const [stableNameColEm, setStableNameColEm] = useState(computedNameColEm);
  useLayoutEffect(() => {
    if (!effectiveNameGrow) {
      setStableNameColEm(nameCh);
      return;
    }
    if (prevMemberIdsSigRef.current !== memberIdsSig) {
      prevMemberIdsSigRef.current = memberIdsSig;
      setStableNameColEm(computedNameColEm);
      return;
    }
    setStableNameColEm((prev) => (computedNameColEm > prev ? computedNameColEm : prev));
  }, [memberIdsSig, computedNameColEm, effectiveNameGrow, nameCh]);
  const nameColGridWidth = effectiveNameGrow ? `${stableNameColEm}em` : `${nameCh}ch`;
  const donors = useMemo(() => {
    if (demoMode) {
      return [
        { id: "d1", name: "후원자A", amount: 120000, memberId: "demo-1", at: Date.now() - 120000, target: "account" },
        { id: "d2", name: "후원자B", amount: 90000, memberId: "demo-2", at: Date.now() - 90000, target: "toon" },
        { id: "d3", name: "후원자C", amount: 70000, memberId: "demo-3", at: Date.now() - 60000, target: "account" },
      ] as Donor[];
    }
    return donorsRemote;
  }, [demoMode, donorsRemote]);
  const personalGoals = useMemo(() => {
    return members
      .filter((m) => (m.goal || 0) > 0)
      .map((m) => {
        const goal = Math.max(0, m.goal || 0);
        const current = Math.max(0, (m.account || 0) + (m.toon || 0));
        const pct = goal > 0 ? (current / goal) * 100 : 0;
        return { id: m.id, name: m.name, current, goal, pct };
      })
      .sort((a, b) => b.pct - a.pct)
      .slice(0, personalGoalLimit);
  }, [members, personalGoalLimit]);
  const personalGoalGridModel = useMemo(() => {
    const baseState = s
      ? ({ ...s, members } as AppState)
      : ({ members, donors: [] } as unknown as AppState);
    return buildPersonalGoalBoardModel(baseState, {
      excludedMemberIds: Array.from(excludedMemberIdsSet),
      configOverride: {
        ...(donationAggregateFromAt != null ? { fromAt: 0 } : {}),
        ...(sp.get("personalGoalLimit") || activePreset?.personalGoalLimit
          ? { limit: personalGoalLimit }
          : {}),
      },
    });
  }, [s, members, excludedMemberIdsSet, donationAggregateFromAt, sp, activePreset?.personalGoalLimit, personalGoalLimit]);
  const liveGoalCurrent = useMemo(
    () => members.reduce((sum, m) => sum + Math.max(0, Number(m.account || 0)) + Math.max(0, Number(m.toon || 0)), 0),
    [members]
  );
  useGoalPresetAutoEscalate({
    enabled:
      !demoMode &&
      !isPreviewGuide &&
      !snap &&
      goal > 0 &&
      Boolean(activePreset?.id),
    userId,
    presetId: activePreset?.id ?? null,
    activePreset,
    goalAmount: goal,
    liveTotal: liveGoalCurrent,
    overlayPresets,
    skipPersist: !ready,
  });
  /**
   * 기여도 숫자: donors contributionPoints + 기록부와 동일하게 계산.
   * donors가 있으면 저장값·계좌+투네 폴백 대신 공식 기반 합산을 우선(OBS pick에 기록부 없음).
   * 기본 공식(100/100)이고 후원·기록부가 없을 때만 계좌+투네 합 레거시 폴백.
   */
  const overlayContributionSource = useMemo(() => {
    if (!s) return { donors: [] as Donor[], contributionLogs: [] as AppState["contributionLogs"] };
    const donorsForSource =
      isAdminPreview && adminPreviewDonors !== undefined
        ? (adminPreviewDonors as Donor[])
        : ((s.donors || []) as Donor[]);
    return resolveOverlayContributionSource(
      {
        ...s,
        donors: donorsForSource,
      } as AppState,
      {
        fromAt: donationAggregateFromAt,
        day777Calc,
        pongdangManualMode,
        pongdangIncludeZubzub,
        isPongdangPopup: isPongdangTable,
      }
    );
  }, [s, donationAggregateFromAt, day777Calc, pongdangManualMode, pongdangIncludeZubzub, isPongdangTable, isAdminPreview, adminPreviewDonors]);
  const cumulativeContributionSource = useMemo(() => {
    if (!s) return { donors: [] as Donor[], contributionLogs: [] as AppState["contributionLogs"] };
    if (donationAggregateFromAt == null) return overlayContributionSource;
    const donorsForSource =
      isAdminPreview && adminPreviewDonors !== undefined
        ? (adminPreviewDonors as Donor[])
        : ((s.donors || []) as Donor[]);
    return resolveOverlayContributionSource(
      {
        ...s,
        donors: donorsForSource,
      } as AppState,
      {
        fromAt: null,
        day777Calc,
        pongdangManualMode,
        pongdangIncludeZubzub,
        isPongdangPopup: isPongdangTable,
      }
    );
  }, [
    s,
    donationAggregateFromAt,
    overlayContributionSource,
    day777Calc,
    pongdangManualMode,
    pongdangIncludeZubzub,
    isPongdangTable,
    isAdminPreview,
    adminPreviewDonors,
  ]);
  const currentSessionContributionLogs = useMemo(
    () => (overlayContributionSource.contributionLogs || []).filter((log) => !isRestoredContributionLog(log)),
    [overlayContributionSource.contributionLogs]
  );
  const getSessionContributionValueForMember = useCallback((m: Member) => {
    const storedContribution = parseOverlayContributionNumber(m.contribution);
    if (isPongdangTable) return storedContribution;
    const memberId = String(m.id || "").trim();
    if (!memberId || !s) return 0;
    return resolveMemberContributionTotal(memberId, {
      donors: overlayContributionSource.donors,
      contributionLogs: currentSessionContributionLogs,
      contributionFormula: s.contributionFormula,
    });
  }, [
    isPongdangTable,
    day777Calc,
    currentSessionContributionLogs,
    overlayContributionSource.donors,
    s?.contributionFormula,
    s,
    isContributionExcluded,
  ]);
  /**
   * 기여도 숫자: donors contributionPoints + 기록부와 동일하게 계산.
   * donors가 있으면 저장값·계좌+투네 폴백 대신 공식 기반 합산을 우선(OBS pick에 기록부 없음).
   * 기본 공식(100/100)이고 후원·기록부가 없을 때만 계좌+투네 합 레거시 폴백.
   */
  const allowContributionTotalFallback =
    isDefaultContributionFormula(s?.contributionFormula) &&
    donationAggregateFromAt == null &&
    Number(s?.pongdangResetAt || 0) <= 0;
  const getContributionValueForMember = useCallback((m: Member) => {
    const storedContribution = parseOverlayContributionNumber(m.contribution);
    if (isPongdangTable) return Math.floor(storedContribution);
    const memberId = String(m.id || "").trim();

    // ⏱️ 후원 집계 기준 시점(특정 시각 이후 / 현재부터 / 책정 OFF) 활성화 시:
    // 해당 시점 이후에 들어온 후원/기여도만 계산하며, 해당 기간 후원이 없는 멤버는 0원이어야 함.
    // (누적 저장 금액 storedContribution 이 과거 시간/초기화 뷰로 누출되는 현상 원천 차단)
    if (donationAggregateFromAt != null) {
      if (donationAggregateFromAt === -1) return 0;
      return getSessionContributionValueForMember(m);
    }

    const donors = overlayContributionSource.donors || [];
    const hasContributionSource =
      memberId &&
      (donors.some((d) => String(d.memberId || "").trim() === memberId) ||
        (overlayContributionSource.contributionLogs || []).some(
          (log) => String(log.memberId || "").trim() === memberId
        ));
    if (memberId && s && (hasContributionSource || hasRestoredStandardContribution)) {
      return getSessionContributionValueForMember(m);
    }
    const total = Math.max(0, Number(m.account || 0) + Number(m.toon || 0));
    const rawStoredContribution = String(m.contribution ?? "")
      .trim()
      .replace(/[,\s，]/g, "")
      .replace(/[−–—]/g, "-");
    if (rawStoredContribution && !Number.isFinite(Number(rawStoredContribution))) {
      return allowContributionTotalFallback ? total : 0;
    }
    if (
      allowContributionTotalFallback &&
      !hasContributionSource &&
      storedContribution === 0 &&
      total > 0 &&
      !s?.contributionFormula
    ) {
      return total;
    }
    return Math.max(0, Math.floor(storedContribution));
  }, [
    allowContributionTotalFallback,
    isPongdangTable,
    hasRestoredStandardContribution,
    getSessionContributionValueForMember,
    overlayContributionSource.donors,
    overlayContributionSource.contributionLogs,
    s?.contributionFormula,
    s,
    donationAggregateFromAt,
  ]);
  const getDisplayedContributionValueForMember = useCallback(
    (m: Member) => getContributionValueForMember(m),
    [getContributionValueForMember]
  );
  const getCumulativeContributionValueForMember = useCallback(
    (m: Member) => {
      const storedContribution = parseOverlayContributionNumber(m.contribution);
      if (isPongdangTable) return Math.floor(storedContribution);
      const memberId = String(m.id || "").trim();
      const donors = cumulativeContributionSource.donors || [];
      const logs = cumulativeContributionSource.contributionLogs || [];
      const hasSource =
        memberId &&
        (donors.some((d) => String(d.memberId || "").trim() === memberId) ||
          logs.some((log) => String(log.memberId || "").trim() === memberId));
      if (memberId && s && (hasSource || hasRestoredStandardContribution)) {
        const cumulativeTotal = resolveMemberContributionTotal(memberId, {
          donors,
          contributionLogs: logs,
          contributionFormula: s.contributionFormula,
        });
        if (restoredContributionMemberIds.has(memberId)) {
          return cumulativeTotal > 0
            ? cumulativeTotal
            : Math.max(0, Math.floor(storedContribution));
        }
        if (hasSource) return cumulativeTotal;
      }
      const total = Math.max(0, Number(m.account || 0) + Number(m.toon || 0));
      if (
        isDefaultContributionFormula(s?.contributionFormula) &&
        !hasSource &&
        storedContribution === 0 &&
        total > 0 &&
        !s?.contributionFormula
      ) {
        return total;
      }
      return Math.max(0, Math.floor(storedContribution));
    },
    [
      isPongdangTable,
      cumulativeContributionSource.donors,
      cumulativeContributionSource.contributionLogs,
      hasRestoredStandardContribution,
      restoredContributionMemberIds,
      s,
    ]
  );
  /** 순위 산정용 기여도 getter — '기여도(세션)'은 세션 기준, 그 외(누적)는 전체 기준 (기여도 제외 대상은 0) */
  const rankingContributionGetter = useCallback(
    (m: Member) => {
      if (isContributionExcluded(m)) return 0;
      return memberRankingMetric === "sessionContribution"
        ? getSessionContributionValueForMember(m)
        : !isPongdangTable
          ? getCumulativeContributionValueForMember(m)
          : getDisplayedContributionValueForMember(m);
    },
    [
      isContributionExcluded,
      memberRankingMetric,
      isPongdangTable,
      getSessionContributionValueForMember,
      getCumulativeContributionValueForMember,
      getDisplayedContributionValueForMember,
    ]
  );
  const resolvedMemberRoles = useMemo<Record<string, string>>(() => {
    if (memberPositionMode !== "rankLinked") return memberPositionsMap;
    const roleMap: Record<string, string> = {};
    const fixedIds = new Set(
      ((s as AppState | null)?.fixedPositionMemberIds || [])
        .map((x) => String(x || "").trim())
        .filter(Boolean)
    );
    const getPos = (m: Member) =>
      (memberPositionsMap[m.id] || (m.name ? memberPositionsMap[m.name] : "") || "").trim();
    const representative = isPongdangTable
      ? null
      : members.find((m) => {
          const pos = getPos(m);
          if (pos === "대표") return true;
          if (pos.includes("부대표")) return false;
          return pos.includes("대표");
        }) || null;

    const nonDynamicIds = new Set<string>();
    if (representative) {
      nonDynamicIds.add(representative.id);
      roleMap[representative.id] = "대표";
      if (representative.name) roleMap[representative.name] = "대표";
    }

    // 대표 외 고정 직급 멤버 반영 (퐁당퐁당 엑셀표에서는 전원 기여도 순위 변동)
    if (!isPongdangTable) {
      for (const m of members) {
        if (nonDynamicIds.has(m.id)) continue;
        const customPos = getPos(m);
        const isFixed =
          fixedIds.has(m.id) ||
          (m.name ? fixedIds.has(m.name) : false) ||
          customPos.includes("실장");
        if (isFixed && customPos) {
          nonDynamicIds.add(m.id);
          roleMap[m.id] = customPos;
          if (m.name) roleMap[m.name] = customPos;
        }
      }
    }

    // ⭐️ 기여도 제외 멤버는 순위 연동 직급(동적 1등~N등 직급) 대상에서 제외하고 기존 직급 유지
    for (const m of members) {
      if (isContributionExcluded(m)) {
        nonDynamicIds.add(m.id);
        const existingRole = getPos(m);
        if (existingRole) {
          roleMap[m.id] = existingRole;
          if (m.name) roleMap[m.name] = existingRole;
        }
      }
    }

    const orderIndex = buildMemberCreationOrderIndex(members);
    const others = members
      .filter((m) => !nonDynamicIds.has(m.id))
      .sort((a, b) =>
        compareMembersByRankingMetric(
          a,
          b,
          memberRankingMetric,
          orderIndex,
          rankingContributionGetter
        )
      );

    const hasLegacyRepInLabels = Boolean(
      representative &&
      rankPositionLabels.length > others.length &&
      (rankPositionLabels[0] === "대표" || rankPositionLabels[0] === "")
    );

    others.forEach((m, idx) => {
      const label = hasLegacyRepInLabels
        ? String(rankPositionLabels[idx + 1] || "").trim()
        : String(rankPositionLabels[idx] || "").trim();
      if (label) {
        roleMap[m.id] = label;
        if (m.name) roleMap[m.name] = label;
      }
    });
    return roleMap;
  }, [
    memberPositionMode,
    memberPositionsMap,
    members,
    rankPositionLabels,
    rankingContributionGetter,
    memberRankingMetric,
    s,
    isContributionExcluded,
    isPongdangTable,
  ]);
  const getMemberRole = useCallback(
    (m: Member) => resolvedMemberRoles[m.id] || (m.name ? resolvedMemberRoles[m.name] : "") || "",
    [resolvedMemberRoles]
  );
  const pinnedFilter = useCallback(
    (m: Member) => Boolean(m.operating) || /운영비/i.test(m.name) || /운영비/i.test(getMemberRole(m)),
    [getMemberRole]
  );
  const getRestroomValueForMember = useCallback((m: Member) => {
    return normalizeRestroomCount((m as Member & { restroom?: unknown }).restroom);
  }, []);
  const fmtRestroom = useCallback((n: number) => formatRestroomDisplay(n), []);
  /** 운영비(핀) 및 기여도 표시 제외 대상 제외 멤버 기여도 합 — 총합 행과 정산 분배 기준에 맞춤 */
  const sumContribution = useMemo(
    () =>
      members
        .filter((m) => !pinnedFilter(m) && !isContributionExcluded(m))
        .reduce((sum, m) => sum + getDisplayedContributionValueForMember(m), 0),
    [members, pinnedFilter, getDisplayedContributionValueForMember, isContributionExcluded]
  );
  const sumCumulativeContribution = useMemo(
    () =>
      members
        .filter((m) => !pinnedFilter(m) && !isContributionExcluded(m))
        .reduce((sum, m) => sum + getCumulativeContributionValueForMember(m), 0),
    [members, pinnedFilter, getCumulativeContributionValueForMember, isContributionExcluded]
  );
  const sumRestroom = useMemo(
    () =>
      members
        .filter((m) => !pinnedFilter(m))
        .reduce((sum, m) => {
          const rv = getRestroomValueForMember(m);
          return isRestroomUnlimited(rv) ? sum : sum + rv;
        }, 0),
    [members, pinnedFilter, getRestroomValueForMember]
  );
  /** 실제 표시 문자열 길이에 맞춰 숫자 열 `ch` 하한을 올림(표 전체 폭은 고정·셀 overflow visible) */
  const amountDisplayMinCh = useMemo(() => {
    if (!showMembers) return 0;
    const amounts: number[] = [];
    for (const m of members) {
      amounts.push(
        Number(m.account || 0),
        Number(m.toon || 0),
        Number(m.account || 0) + Number(m.toon || 0),
        getDisplayedContributionValueForMember(m)
      );
      if (showCumulativeContributionColumn) {
        amounts.push(getCumulativeContributionValueForMember(m));
      }
      if (showRestroomColumn) {
        const rv = getRestroomValueForMember(m);
        amounts.push(isRestroomUnlimited(rv) ? 1 : rv);
      }
    }
    if (ready) {
      amounts.push(sumAccount, sumToon, rounded, sumContribution);
      if (showCumulativeContributionColumn) {
        amounts.push(sumCumulativeContribution);
      }
    }
    const maxLen = maxOverlayAmountDisplayLength(amounts, donorsFormat, currencyLocale);
    /** 아웃라인·백만원대에서 이름 열과 붙지 않게 ch 여유 */
    const outlinePad = (tableTextOutlineWidthPx ?? 0) > 1 ? 2 : 1;
    const millionPad = amounts.some((a) => a >= 1_000_000) ? 2 : 0;
    return maxLen > 0 ? maxLen + 1 + outlinePad + millionPad : 0;
  }, [
    showMembers,
    members,
    donorsFormat,
    currencyLocale,
    ready,
    sumAccount,
    sumToon,
    rounded,
    sumContribution,
    sumCumulativeContribution,
    showCumulativeContributionColumn,
    getDisplayedContributionValueForMember,
    getCumulativeContributionValueForMember,
    getRestroomValueForMember,
    showRestroomColumn,
    tableTextOutlineWidthPx,
  ]);
  const bankCh = Math.max(8, Math.min(24, Math.max(bankChBase, amountDisplayMinCh)));
  const toonCh = Math.max(8, Math.min(24, Math.max(toonChBase, amountDisplayMinCh)));
  const totalCh = Math.max(6, Math.min(22, Math.max(totalChBase, amountDisplayMinCh)));
  const contributionCh = Math.max(11, Math.min(24, Math.max(contributionChBase, amountDisplayMinCh)));
  const cumulativeContributionCh = Math.max(11, Math.min(24, Math.max(contributionChBase, amountDisplayMinCh)));
  const restroomCh = Math.max(5, Math.min(12, Math.max(restroomChBase, showRestroomColumn ? 3 : 0)));
  useEffect(() => {
    const el = tableBoxRef.current;
    if (!el) return;
    const update = () => {
      const raw = Math.round(el.getBoundingClientRect().width);
      const prev = lastDonorBoxWRef.current;
      if (externalHost && prev !== null && Math.abs(raw - prev) < 2) return;
      lastDonorBoxWRef.current = raw;
      setDonorBoxWidth(raw);
    };
    update();
    const ro = new (window as any).ResizeObserver(update);
    ro.observe(el);
    return () => { try { ro.disconnect(); } catch {} };
  }, [showMembers, themeId, mSize, nameColGridWidth, bankCh, toonCh, totalCh, lockWidth, effectiveNameGrow, externalHost]);
  const showPersonalGoal = useMemo(() => {
    const raw = sp.get("showPersonalGoal");
    if (raw === "true") return true;
    if (raw === "false") return false;
    if (timerOnlyMode) return false;
    const presetHas = typeof (activePreset as any)?.showPersonalGoal === "boolean";
    if (presetHas) return Boolean((activePreset as any).showPersonalGoal);
    if (isPreviewGuide || externalHost) return true;
    if (effectiveTableOnly) return false;
    return personalGoals.length > 0;
  }, [sp, timerOnlyMode, effectiveTableOnly, activePreset, personalGoals.length, isPreviewGuide, externalHost]);
  const fallbackShowGoal =
    !showMembers &&
    !showTotal &&
    !showGoal &&
    !showPersonalGoal &&
    !showTimer &&
    !showMission &&
    goal > 0;

  const unpinned = useMemo(() => members.filter((m) => !pinnedFilter(m)), [members, pinnedFilter]);
  const pinned = useMemo(() => members.filter(pinnedFilter), [members, pinnedFilter]);
  /** 운영비 행은 순위·기여도 표시 규칙만 다르게 하고, URL/프리셋 옵션과 무관하게 항상 표에 포함한다. */
  const visiblePinned = pinned;
  const hasRoleColumn = useMemo(
    () =>
      showRoleColumn &&
      (members.some((m) => getMemberRole(m).trim().length > 0) ||
        (memberPositionMode === "rankLinked" &&
          Array.isArray(rankPositionLabels) &&
          rankPositionLabels.some((l) => String(l || "").trim().length > 0))),
    [showRoleColumn, members, getMemberRole, memberPositionMode, rankPositionLabels]
  );
  const ranked = useMemo(
    () =>
      buildOverlayRankedMembers(
        unpinned,
        memberPositionsMap,
        getMemberRole,
        members,
        rankingContributionGetter,
        memberRankingMetric,
        {
          fixedPositionMemberIds: (s as AppState | null)?.fixedPositionMemberIds,
          memberPositionMode,
          contributionExcludedMemberIds: resolveOverlayContributionExcludedMemberIds(
            contributionExcludedMemberIdsSet,
            { isPongdangTable, pongdangShowContributionExcluded, normalShowContributionExcluded }
          ),
          rankAllParticipants: isPongdangTable || normalShowContributionExcluded,
          rankNonRepFixedMembers,
        }
      ),
    [
      unpinned,
      memberPositionsMap,
      getMemberRole,
      members,
      rankingContributionGetter,
      memberRankingMetric,
      (s as AppState | null)?.fixedPositionMemberIds,
      memberPositionMode,
      contributionExcludedMemberIdsSet,
      isPongdangTable,
      rankNonRepFixedMembers,
      pongdangShowContributionExcluded,
      normalShowContributionExcluded,
    ]
  );
  const donorsForRankFx = useMemo(() => {
    if (isAdminPreview && adminPreviewDonors !== undefined) {
      return normalizeDonorsArray(adminPreviewDonors as Donor[]);
    }
    return normalizeDonorsArray(s?.donors);
  }, [isAdminPreview, adminPreviewDonors, s?.donors]);
  const memberRankChangeFxEnabled = useMemo(() => {
    const raw =
      sp.get("memberRankChangeFx") ||
      (activePreset as OverlayPresetLike | null)?.memberRankChangeFx ||
      "";
    return showMembers && !demoMode && isMemberRankChangeFxEnabled(raw);
  }, [sp, activePreset, showMembers, demoMode]);
  const { event: rankChangeFxEvent, clearEvent: clearRankChangeFxEvent } = useMemberRankChangeFx({
    enabled: memberRankChangeFxEnabled,
    ready,
    ranked,
    members,
    donors: donorsForRankFx,
    rankingMetric: memberRankingMetric,
  });
  /**
   * 엑셀표 인원 변동:
   * - 기본값: 6명 이상 시 좌우 2열 분할 표시 (사용자 설정 tableSplit: false 시 단일 1열 유지)
   * - 2열 분할 시 폰트 자동 스케일(autoFit)을 통해 일반 OBS 해상도(1920x1080 등)에서도 2000px 이상 확대 없이 자동 최적화
   * - 관리자 미리보기(previewGuide): 항상 좌우 분할을 끄고 단일 표로 둔다.
   */
  const rawTableSplit = rawSp.get("tableSplit") ?? rawSp.get("excelSplit");
  const tableSplitFromUrl =
    rawTableSplit !== null
      ? rawTableSplit.toLowerCase() === "true" || rawTableSplit === "1"
      : undefined;
  const tableSplitFromPreset =
    effectivePreset?.tableSplit ?? activePreset?.tableSplit;
  const liveTableSplitRaw = resolveLivePresetStyleParam(
    "tableSplit",
    rawSp,
    presetParams,
    { ready }
  );
  const liveTableSplit =
    liveTableSplitRaw !== null
      ? liveTableSplitRaw === "true" || liveTableSplitRaw === "1"
      : undefined;
  const resolvedTableSplit =
    liveTableSplit !== undefined
      ? liveTableSplit
      : typeof tableSplitFromPreset === "boolean"
        ? tableSplitFromPreset
        : (tableSplitFromUrl ?? true);

  const excelSplit = splitOverlayListAtHalf(ranked);
  const excelSplitEnabled = shouldEnableOverlayExcelSplit(excelSplit.split, {
    adminPreview: isAdminPreview,
    previewGuide: isPreviewGuide,
    tableSplit: resolvedTableSplit,
  });
  const excelLeftCount = Math.max(OVERLAY_EXCEL_COLUMN_SLOTS, excelSplit.left.length);
  const excelRightTargetCount = excelLeftCount;

  const excelPlaceholderMember: Member = { id: "__excel_placeholder__", name: "", account: 0, toon: 0, operating: false };
  const excelMakePlaceholderRows = (n: number) =>
    Array.from({ length: Math.max(0, n) }).map((_, idx) => ({
      m: { ...excelPlaceholderMember, id: `${excelPlaceholderMember.id}_${idx}` },
      rank: null as number | null,
      __excelPlaceholder: true,
    }));

  const memberTablePanels = !excelSplitEnabled
    ? [{ key: "single", ranked, includePinned: true, includeTotal: true }]
    : [
        {
          key: "left",
          ranked: [
            ...excelSplit.left,
            ...excelMakePlaceholderRows(Math.max(0, excelLeftCount - excelSplit.left.length)),
          ] as any,
          includePinned: false,
          includeTotal: false,
        },
        {
          key: "right",
          ranked: [
            ...excelSplit.right,
            ...excelMakePlaceholderRows(Math.max(0, excelRightTargetCount - excelSplit.right.length)),
          ] as any,
          includePinned: true,
          includeTotal: true,
        },
      ];

  const memberTableFitSig = useMemo(() => {
    /** 직급 열 너비(`roleColEm`)와 동일 — CJK는 `ch`보다 `em`이 안전 */
    const roleColFit = Math.max(
      5,
      Math.min(
        10,
        members.reduce((max, m) => {
          const len = getMemberRole(m).length;
          return Math.max(max, len > 0 ? len * 1.25 + 2.6 : 5);
        }, 5)
      )
    );
    const customFit = showCustomColumn
      ? Math.max(
          5.6,
          Math.min(
            14,
            members.reduce((max, m) => {
              const len = String(memberCustomCellsMap[m.id] || "").length;
              return Math.max(max, len > 0 ? len * 1.25 + 2.4 : 5.6);
            }, Math.max(5.6, customHeaderLabel.length * 1.25 + 2.4))
          )
        )
      : 0;
    const cols = [
      ...(showRankColumn ? [rankColCh] : []),
      ...(showCustomColumn ? [customFit] : []),
      ...(hasRoleColumn ? [roleColFit] : []),
      nameColGridWidth,
      ...(showAccountColumn ? [bankCh] : []),
      ...(showToonColumn ? [toonCh] : []),
      ...(showCombinedColumn ? [totalCh] : []),
      ...(showContributionColumn ? [contributionCh] : []),
      ...(showCumulativeContributionColumn ? [cumulativeContributionCh] : []),
      ...(showRestroomColumn ? [restroomCh] : []),
    ].join("|");
    const rows = ranked
      .map(({ m, rank }) => {
        const explicitMode =
          (effectivePreset as any)?.customCellMode ||
          (ready && s && (s as AppState).customCellMode) ||
          rawSp.get("customCellMode");
        const isRankMode = explicitMode
          ? explicitMode === "rank"
          : Boolean(
              Boolean((effectivePreset as any)?.day777Calc) ||
              String((effectivePreset as any)?.name || "").includes("퐁당") ||
              (effectivePreset as any)?.theme === "excelPongdang" ||
              (effectivePreset as any)?.membersTheme === "excelPongdang" ||
              (Array.isArray(rankCustomCells) && rankCustomCells.some((c) => String(c || "").trim().length > 0))
            );
        const memberVal = String(memberCustomCellsMap[m.id] || "").trim();
        const rankVal = rank != null && rank >= 1 ? String(rankCustomCells[rank - 1] || "").trim() : "";
        const role = (memberPositionsMap[m.id] || "").trim() || getMemberRole(m).trim();
        const isRep = !role.includes("부대표") && role.includes("대표");
        const repFallback = (!rank && isRep && Array.isArray(rankCustomCells) && rankCustomCells.length > 0) ? String(rankCustomCells[0] || "").trim() : "";
        const customVal = isRankMode ? (rankVal || repFallback) : (memberVal || repFallback);
        const contribVal = isContributionExcluded(m) ? "-" : String(getDisplayedContributionValueForMember(m));
        return `${showCustomColumn ? `${customVal}|` : ""}${m.account}|${m.toon}|${contribVal}${showRestroomColumn ? `|${getRestroomValueForMember(m)}` : ""}`;
      })
      .join(";");
    const pinRows = visiblePinned.map((m) => `${m.account}|${m.toon}|0`).join(";");
    return `${cols}#${rows}~${pinRows}`;
  }, [
    ranked,
    visiblePinned,
    hasRoleColumn,
    showCustomColumn,
    showAccountColumn,
    showToonColumn,
    memberCustomCellsMap,
    rankCustomCells,
    customHeaderLabel,
    nameColGridWidth,
    bankCh,
    toonCh,
    totalCh,
    contributionCh,
    restroomCh,
    showRestroomColumn,
    showRankColumn,
    getRestroomValueForMember,
    rankColCh,
    members,
    getMemberRole,
    getContributionValueForMember,
    isContributionExcluded,
  ]);

  /**
   * 순위·숫자 피드백(row FLIP, 행 플래시, 카운트업):
   * - 기본 ON (2인 이상 unpinned)
   * - OBS에서도 externalSafeMode와 별개 — URL `rowMotion=false`로만 끔
   */
  const rowMotionParamRaw = rawSp.get("rowMotion");
  const rowMotionParam = externalHost ? rowMotionParamRaw : sp.get("rowMotion");
  const rowMotionExplicit =
    rowMotionParam !== null && String(rowMotionParam).trim() !== "";
  const rowMotionRequested =
    !stableMode &&
    (rowMotionExplicit
      ? String(rowMotionParam).toLowerCase() === "true"
      : true);
  const rowMotionEnabled = rowMotionRequested && unpinned.length > 1;

  /** URL에 memberSize/fontSize/mSize/tableFontSize가 있거나 tableFit=off → 관리자가 지정한 px를 OBS에서도 그대로 쓰기 */
  const lockMemberTableFontSize = useMemo(() => {
    const fitRaw = (rawSp.get("tableFit") || "").trim().toLowerCase();
    if (fitRaw === "off" || fitRaw === "false" || fitRaw === "0") return true;
    const ms = (
      rawSp.get("memberSize") ||
      rawSp.get("fontSize") ||
      rawSp.get("memberFontSize") ||
      rawSp.get("tableFontSize") ||
      rawSp.get("mSize") ||
      ""
    ).trim();
    return ms.length > 0 && Number.isFinite(parseInt(ms, 10));
  }, [rawSp]);

  useLayoutEffect(() => {
    if (!showMembers) return;
    if (lockMemberTableFontSize) {
      if (memberTableFitPrevRef.current !== 1) {
        memberTableFitPrevRef.current = 1;
        setMemberTableFitFactor(1);
      }
      markMemberTableLayoutStable();
      return;
    }
    const clampEl = memberTableClampRef.current;
    const table = tableBoxRef.current as HTMLTableElement | null;
    if (!clampEl || !table) return;

    let rafId = 0;
    /** ResizeObserver 초기 발화로 fit 이 두 번 바뀌며 떨리는 것 방지 (OBS 새로고침) */
    let resizeObsActive = !externalHost;
    if (externalHost) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resizeObsActive = true;
        });
      });
    }
    /** 가용 공간 측정: clampEl 자체는 표를 감싸는 자식이므로 자식 너비가 아닌 뷰포트/부모 상한을 측정해 축소 루프 방지 */
    const measureAvail = () => {
      const padStyle = getComputedStyle(clampEl);
      const padX =
        (parseFloat(padStyle.paddingLeft) || 0) + (parseFloat(padStyle.paddingRight) || 0);
      const winW = typeof window !== "undefined" && window.innerWidth > 0 ? window.innerWidth : BASE_W;
      const boundW = Math.min(winW, BASE_W);
      const sideDonorsW =
        showSideDonors && (donorsSide === "left" || donorsSide === "right")
          ? (donorsWidth + 12)
          : 0;
      const parentW = containerRef.current?.parentElement?.clientWidth;
      const effectiveBoundW = parentW && parentW > 100 ? Math.min(parentW, boundW) : boundW;
      if (effectiveNameGrow) {
        const container = containerRef.current;
        if (container) {
          const avail = Math.min(container.clientWidth || effectiveBoundW, boundW) - sideDonorsW - padX;
          return Math.max(100, avail);
        }
      }
      const avail = effectiveBoundW - sideDonorsW - padX;
      return Math.max(100, avail);
    };
    const scheduleRun = (fn: () => void) => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        fn();
      });
    };

    if (externalSafeMode) {
      // OBS/Prism 하드 고정 모드: 프레임 범위 내에 표 전체가 들어오도록 1회(및 리사이즈 시) 고정 비율만 계산
      const updateSafeFit = () => {
        const avail = measureAvail();
        if (avail < 8) {
          markMemberTableLayoutStable();
          return;
        }
        const prevMax = table.style.maxWidth;
        const prevInlineFont = table.style.fontSize;
        try {
          table.style.maxWidth = "none";
          table.style.fontSize = `${mSize}px`;
          void table.offsetWidth;
          const measured = Math.max(table.scrollWidth, table.getBoundingClientRect().width);
          if (!Number.isFinite(measured) || measured <= 0) {
            markMemberTableLayoutStable();
            return;
          }
          const prevFit = memberTableFitPrevRef.current || 1;
          const unscaledWidth = measured / prevFit;
          // 마지막 열 클리핑 방지를 위해 10px 안전 여유를 둔다.
          const raw = (avail - 10) / unscaledWidth;
          const safeFitMin = excelSplitEnabled ? 0.60 : (mobileBroadcast ? 0.58 : 0.70);
          const next = Math.max(safeFitMin, Math.min(1, Math.floor(raw * 100) / 100));
          if (Math.abs(next - memberTableFitPrevRef.current) < 0.012) {
            markMemberTableLayoutStable();
            return;
          }
          memberTableFitPrevRef.current = next;
          setMemberTableFitFactor(next);
          markMemberTableLayoutStable();
        } finally {
          table.style.maxWidth = prevMax;
          if (prevInlineFont) table.style.fontSize = prevInlineFont;
          else table.style.removeProperty("font-size");
        }
      };
      updateSafeFit();
      const ro = new ResizeObserver(() => {
        if (!resizeObsActive) return;
        scheduleRun(updateSafeFit);
      });
      ro.observe(clampEl);
      if (effectiveNameGrow && containerRef.current) ro.observe(containerRef.current);
      return () => {
        ro.disconnect();
        if (rafId) cancelAnimationFrame(rafId);
      };
    }

    const run = () => {
      const avail = measureAvail();
      if (avail < 8) {
        markMemberTableLayoutStable();
        return;
      }
      const prevMax = table.style.maxWidth;
      table.style.maxWidth = "none";
      const widthMarginPx = 24;
      const maxAvail = Math.max(4, avail - widthMarginPx);
      try {
        const measured = Math.max(table.scrollWidth, table.getBoundingClientRect().width);
        if (!Number.isFinite(measured) || measured <= 0) {
          markMemberTableLayoutStable();
          return;
        }
        const prevFit = memberTableFitPrevRef.current || 1;
        const unscaledWidth = measured / prevFit;
        const fitMin = excelSplitEnabled ? 0.60 : (mobileBroadcast ? 0.58 : 0.70);
        const raw = maxAvail / unscaledWidth;
        const best = Math.max(fitMin, Math.min(1, Math.floor(raw * 100) / 100));
        if (Math.abs(best - prevFit) < 0.015) {
          markMemberTableLayoutStable();
          return;
        }
        memberTableFitPrevRef.current = best;
        setMemberTableFitFactor(best);
        markMemberTableLayoutStable();
      } finally {
        table.style.maxWidth = prevMax;
      }
    };

    run();
    const ro = new ResizeObserver(() => {
      if (!resizeObsActive) return;
      scheduleRun(run);
    });
    ro.observe(clampEl);
    if (effectiveNameGrow && containerRef.current) ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      try {
        table.style.removeProperty("font-size");
      } catch {
        /* noop */
      }
    };
  }, [showMembers, mSize, memberTableFitSig, externalSafeMode, lockMemberTableFontSize, mobileBroadcast, effectiveNameGrow, externalHost, excelSplitEnabled, markMemberTableLayoutStable, ready, isPreviewGuide, demoMode]);

  const allOrderKeys = [...ranked.map(({ m }) => m.id), ...visiblePinned.map((m) => `${m.id}-p`)];
  const setRowRef = useFlip(allOrderKeys, 500, rowMotionEnabled);

  const prevTotalsRef = useRef<Map<string, number>>(new Map());
  const [changedIds, setChangedIds] = useState<Set<string>>(new Set());
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (!rowMotionEnabled) {
      prevTotalsRef.current = new Map(
        members.map((m) => [m.id, (m.account || 0) + (m.toon || 0)])
      );
      setChangedIds(new Set());
      isInitialMount.current = false;
      return;
    }
    const next = new Map<string, number>();
    const changed = new Set<string>();
    for (const m of members) {
      const total = (m.account || 0) + (m.toon || 0);
      const prev = prevTotalsRef.current.get(m.id);
      next.set(m.id, total);
      if (!isInitialMount.current && prev !== undefined && prev !== total) {
        changed.add(m.id);
      }
    }
    isInitialMount.current = false;
    prevTotalsRef.current = next;
    if (changed.size > 0) {
      setChangedIds(changed);
      const t = setTimeout(() => setChangedIds(new Set()), 800);
      return () => clearTimeout(t);
    }
  }, [members, rowMotionEnabled]);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.classList.add("overlay-page");
    body.classList.add("overlay-page");
    html.style.background = "transparent";
    body.style.background = "transparent";
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.margin = "0";
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";
    html.style.height = "100%";
    body.style.height = "100%";
    html.style.width = "100%";
    body.style.width = "100%";
    return () => {
      html.classList.remove("overlay-page");
      body.classList.remove("overlay-page");
      html.style.background = "";
      body.style.background = "";
      html.style.overflow = "";
      body.style.overflow = "";
      body.style.margin = "";
      html.style.overscrollBehavior = "";
      body.style.overscrollBehavior = "";
      html.style.height = "";
      body.style.height = "";
      html.style.width = "";
      body.style.width = "";
      body.classList.remove("overlay-vertical");
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (isVertical) document.body.classList.add("overlay-vertical");
    else document.body.classList.remove("overlay-vertical");
    return () => document.body.classList.remove("overlay-vertical");
  }, [isVertical]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (mobileBroadcast) document.body.classList.add("overlay-mobile-broadcast");
    else document.body.classList.remove("overlay-mobile-broadcast");
    return () => document.body.classList.remove("overlay-mobile-broadcast");
  }, [mobileBroadcast]);

  const confettiLastMilestoneRef = useRef<number>(0);
  useEffect(() => {
    if (confettiMilestoneMan <= 0) return;
    const milestoneWon = confettiMilestoneMan * 10000;
    const curr = Math.floor(rounded / milestoneWon);
    const prev = confettiLastMilestoneRef.current;
    if (curr > prev && prev >= 0) {
      confettiLastMilestoneRef.current = curr;
      import("canvas-confetti").then(({ default: confetti }) => {
        const count = 150;
        const defaults = { origin: { y: 0.6 }, zIndex: 9999 };
        function fire(particleRatio: number, opts: Record<string, unknown>) {
          confetti({ ...defaults, ...opts, particleCount: Math.floor(count * particleRatio) });
        }
        fire(0.25, { spread: 26, startVelocity: 55 });
        fire(0.2, { spread: 60 });
        fire(0.35, { spread: 100, decay: 0.91, scalar: 0.8 });
        fire(0.1, { spread: 120, startVelocity: 25, decay: 0.92, scalar: 1.2 });
        fire(0.1, { spread: 120, startVelocity: 45 });
      });
    } else if (curr >= 0) {
      confettiLastMilestoneRef.current = curr;
    }
  }, [rounded, confettiMilestoneMan]);

  const posClass = (a: string) =>
    a === "cc" || a === "center" ? "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" :
    a === "tr" ? "top-4 right-4" :
    a === "bl" ? "bottom-4 left-4" :
    a === "br" ? "bottom-4 right-4" :
    a === "tc" ? "top-4 left-1/2 -translate-x-1/2" :
    a === "bc" ? "bottom-4 left-1/2 -translate-x-1/2" :
    "top-4 left-4";

  const listPosStyle: React.CSSProperties | undefined = hasTableFreePos
    ? { left: `${parsePct(tableXParam, 50)}%`, top: `${parsePct(tableYParam, 50)}%`, transform: "translate(-50%, -50%)" }
    : {
        marginTop: tableMarginTop,
        marginRight: tableMarginRight,
        marginBottom: tableMarginBottom,
        marginLeft: tableMarginLeft,
      };
  const listPosClass =
    centerFixed || previewGuide || hasTableFreePos ? "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" :
    anchor === "cc" || anchor === "center" ? "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" :
    anchor === "tc" ? "top-0 left-1/2 -translate-x-1/2" :
    anchor === "bc" ? "bottom-0 left-1/2 -translate-x-1/2" :
    anchor === "tr" ? "top-0 right-0 items-end text-right" :
    anchor === "bl" ? "bottom-0 left-0" :
    anchor === "br" ? "bottom-0 right-0 items-end text-right" :
    "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2";

  const sumPosStyle: React.CSSProperties | undefined = hasFreePos
    ? { left: `${sumX}%`, top: `${sumY}%`, transform: "translate(-50%, -50%)" }
    : undefined;
  const sumPosClass = hasFreePos ? "" : posClass(sumAnchor);
  const personalGoalPosClass = posClass(personalGoalAnchor);
  const renderPersonalGoal = () => {
    const content =
      personalGoalTheme === "goalGrid" ? (
        <PersonalGoalGridBoard
          model={personalGoalGridModel}
          sharpRender={overlayTextSharpRender}
        />
      ) : (
        <PersonalGoalBoard
          items={personalGoals}
          themeId={personalGoalTheme === "goalNeon" ? "goalNeon" : "goalClassic"}
          fontSize={memberSize}
        />
      );
    if (hasPersonalGoalFreePos) {
      return (
        <div className="absolute inset-0 pointer-events-none z-[9985]">
          <div className="absolute pointer-events-auto" style={{ left: `${personalGoalX}%`, top: `${personalGoalY}%`, transform: "translate(-50%, -50%)" }}>
            {content}
          </div>
        </div>
      );
    }
    return <div className={`absolute ${personalGoalPosClass} z-[9985]`}>{content}</div>;
  };
  const responsiveTickerWidth = fitWidthToViewport(tickerWidth);
  const tickerPosStyle: React.CSSProperties | undefined = hasTickerFreePos
    ? { left: `${tickerX}%`, top: `${tickerY}%`, transform: "translate(-50%, -50%)", width: responsiveTickerWidth }
    : { width: responsiveTickerWidth };
  const tickerPosClass = hasTickerFreePos ? "" : posClass(tickerAnchor);

    /** 직급: `ch`는 한글 글자 폭과 어긋나 「대표」 둘째 글자가 잘려 작아 보일 수 있음 → `em` 사용 */
    const roleColEm = Math.max(
      5,
      Math.min(
        10,
        members.reduce((max, m) => {
          const len = getMemberRole(m).length;
          return Math.max(max, len > 0 ? len * 1.25 + 2.6 : 5);
        }, 5)
      )
    );
    const customColEm = Math.max(
      5.6,
      Math.min(
        14,
        members.reduce((max, m, idx) => {
          const memLen = String(memberCustomCellsMap[m.id] || "").length;
          const rankLen = Array.isArray(rankCustomCells) ? String(rankCustomCells[idx] || "").length : 0;
          const len = Math.max(memLen, rankLen);
          return Math.max(max, len > 0 ? len * 1.25 + 2.4 : 5.6);
        }, Math.max(5.6, customHeaderLabel.length * 1.25 + 2.4))
      )
    );
    const excelGridCols = [
      ...(showRankColumn ? [`${rankColCh}ch`] : []),
      ...(showCustomColumn ? [`${customColEm}em`] : []),
      ...(hasRoleColumn ? [`${roleColEm}em`] : []),
      `${nameColGridWidth}`,
      ...(showAccountColumn ? [`${bankCh}ch`] : []),
      ...(showToonColumn ? [`${toonCh}ch`] : []),
      ...(showCombinedColumn ? [`${totalCh}ch`] : []),
      ...(showContributionColumn ? [`${contributionCh}ch`] : []),
      ...(showCumulativeContributionColumn ? [`${cumulativeContributionCh}ch`] : []),
      ...(showRestroomColumn ? [`${restroomCh}ch`] : []),
    ];
    /** 숫자 자리 증가로 표 전체가 밀려 나가지 않도록 너비 상한 고정 */
    const excelTableWidthCalc = excelGridCols.join(" + ");
    const nameColIndex = (showRankColumn ? 1 : 0) + (showCustomColumn ? 1 : 0) + (hasRoleColumn ? 1 : 0);
    const totalLabelColSpan = (showRankColumn ? 1 : 0) + (showCustomColumn ? 1 : 0) + (hasRoleColumn ? 1 : 0) + 1;
    const isExcelLiveTheme = membersThemeId === "excelLive";
    const rawPillStyle =
      rawSp.get("pillStyle") ??
      rawSp.get("pill") ??
      rawSp.get("tablePill") ??
      rawSp.get("tableDesign");
    const pillStyleFromUrl =
      rawPillStyle !== null
        ? rawPillStyle.toLowerCase() === "true" ||
          rawPillStyle === "1" ||
          rawPillStyle.toLowerCase() === "pill"
        : undefined;
    const pillStyleFromPreset =
      activePreset?.tablePill ??
      activePreset?.pillStyle ??
      (activePreset?.tableDesign === "pill" ? true : undefined);
    const isPillStyleExplicit = pillStyleFromUrl ?? pillStyleFromPreset;

    const isExcelGoldChrome = isExcelGoldTableTheme(membersThemeId);
    const isPillTableChrome =
      isPillStyleExplicit !== undefined ? isPillStyleExplicit : isExcelGoldChrome;
    const tableHeaderLineColor =
      tableLineColorRaw ||
      tablePanelBorderColorRaw ||
      excelMemberAccent?.headerBorder ||
      resolveTableThemePanelBorderCss(membersThemeId) ||
      TABLE_BROADCAST_PANEL_BORDER;
    const tableTotalLineColor =
      tableLineColorRaw ||
      tablePanelBorderColorRaw ||
      excelMemberAccent?.totalRowBorder ||
      resolveTableThemeTotalBorderCss(membersThemeId);
    const tableGridLineWidthPx = overlayTableGridLineWidthPx(Boolean(externalHost));
    const tableGridLineColor = tableLineColorRaw || tableHeaderLineColor;
    const tablePanelShadow = isPillTableChrome
      ? "none"
      : tableGridLines
        ? excelMemberAccent?.panelShadow ?? TABLE_BROADCAST_PANEL_SHADOW
        : "none";
    /**
     * 줄무늬(퐁당 파랑/분홍·골드 알약)는 테마 고유 알파를 유지한다.
     * 표 배경 불투명도 0에 묶이면 줄무늬가 사라지고, 기여도 #1a1a1a 등이 검은 바탕에 묻힌다.
     */
    const rawStripeEvenResolved =
      tableRowEvenBgRaw || resolveTableThemeRowStripeCss(membersThemeId, "even");
    const rawStripeOddResolved =
      tableRowOddBgRaw || resolveTableThemeRowStripeCss(membersThemeId, "odd");

    const rowStripeRawEven =
      isPillTableChrome && (!rawStripeEvenResolved || rawStripeEvenResolved === "transparent")
        ? "rgba(255, 255, 255, 0.08)"
        : rawStripeEvenResolved;
    const rowStripeRawOdd =
      isPillTableChrome && (!rawStripeOddResolved || rawStripeOddResolved === "transparent")
        ? "rgba(255, 255, 255, 0.16)"
        : rawStripeOddResolved;
    const themeDefinesZebraStripes =
      isPillTableChrome ||
      Boolean(
        String(tableRowEvenBgRaw || excelMemberAccent?.rowEvenBg || "").trim() ||
          String(tableRowOddBgRaw || excelMemberAccent?.rowOddBg || "").trim()
      );
    const zebraChromeTintAlpha = excelZebraChromeTintAlpha(
      effectiveTableTintAlpha,
      themeDefinesZebraStripes
    );
    const tableRowEvenBgCss = applyTableTintToCssColor(rowStripeRawEven, isPillTableChrome ? 1 : zebraChromeTintAlpha);
    const tableRowOddBgCss = applyTableTintToCssColor(rowStripeRawOdd, isPillTableChrome ? 1 : zebraChromeTintAlpha);
    const contributionColorCss =
      contributionColorRaw ||
      excelMemberAccent?.contributionColor ||
      resolveTableThemeContributionColorCss(membersThemeId);
    const excelGoldRankChrome =
      isExcelGoldChrome && !isExcelRankTop3TextMode(excelRankTop3Style.mode);
    const themeAutoHeaderBgCss = resolveTableThemeHeaderBgCss(membersThemeId);
    const excelHeaderBgCss = hasTableHeaderBgColorOverride
      ? applyTableTintToCssColor(tableHeaderBgColorRaw, isPillTableChrome ? 1 : zebraChromeTintAlpha)
      : applyTableTintToCssColor(themeAutoHeaderBgCss, isPillTableChrome ? 1 : zebraChromeTintAlpha);
    const tablePanelBorderCss =
      tablePanelBorderColorRaw ||
      excelMemberAccent?.panelBorder ||
      tableGridLineColor ||
      "";
    /** 셀 그리드·패널 inset shadow 로 외곽선을 그릴 때 CSS border 를 겹치지 않게 */
    const tableOuterFrameFromCellGrid = tableGridLines && !showTableFrame;
    const tablePanelFrameWidthPx = isPillTableChrome ? 1 : tableGridLineWidthPx;
    const tablePanelFrameColor = tableOuterFrameFromCellGrid
      ? tableGridLineColor
      : tablePanelBorderCss || (isPillTableChrome ? (excelHeaderBgCss || "#ffc107") : "");
    const effectiveGlowColor =
      tableBorderGlowColorRaw ||
      tablePanelBorderCss ||
      tablePanelFrameColor ||
      (membersThemeId === "excelViolet" ? "#a855f7" : "");
    const effectiveBorderGlow =
      tableBorderGlow !== "none"
        ? tableBorderGlow
        : membersThemeId === "excelViolet"
          ? "neon"
          : "none";
    const tableGlowShadowCss = buildTableBorderGlowBoxShadow(
      effectiveGlowColor,
      effectiveBorderGlow
    );
    const effectiveBorderRadius = showTableFrame
      ? 0
      : tableBorderRadiusCustom !== null
        ? tableBorderRadiusCustom
        : isPillTableChrome
          ? 12
          : 14;
    const tablePanelOuterFrameShadowCss =
      !showTableFrame && !isPillTableChrome && tablePanelFrameColor
        ? overlayTableOuterFrameShadow(
            tablePanelFrameColor,
            tableOuterFrameFromCellGrid ? tableGridLineWidthPx : tablePanelFrameWidthPx
          )
        : undefined;
    const combinedPanelShadowCss = isPillTableChrome
      ? "none"
      : [
          tableGlowShadowCss,
          showTableFrame
            ? ""
            : tablePanelOuterFrameShadowCss || tablePanelShadow || "",
        ]
          .filter(Boolean)
          .join(", ") || "none";
    const hasCustomRowColors = Boolean(tableRowEvenBgRaw) || Boolean(tableRowOddBgRaw);
    const excelZebraEnabled =
      isPillTableChrome ||
      hasCustomRowColors ||
      (Boolean(excelMemberAccent) &&
        Boolean(
          (tableRowOddBgCss && tableRowOddBgCss !== "transparent") ||
            (tableRowEvenBgCss && tableRowEvenBgCss !== "transparent")
        ));
    const excelMemberTableClass = excelMemberAccent || hasCustomRowColors
      ? `${isExcelLiveTheme ? " excel-live-table" : " excel-member-table"}${isPillTableChrome ? " excel-gold-table" : ""}${excelZebraEnabled ? " excel-zebra-table" : ""}`
      : (isPillTableChrome ? " excel-gold-table excel-zebra-table" : (excelZebraEnabled ? " excel-member-table excel-zebra-table" : ""));
    const excelHeaderTextCss =
      tableHeaderTextColorRaw ||
      excelMemberAccent?.headerText ||
      TABLE_BROADCAST_TEXT_AUTO;
    const excelMemberTableStyle: React.CSSProperties | undefined =
      excelMemberAccent || isPillTableChrome || hasCustomRowColors
        ? {
            ["--excel-header-bg" as string]: excelHeaderBgCss,
            ["--excel-header-text" as string]: excelHeaderTextCss,
            ["--excel-header-border" as string]: tableGridLineColor,
            ["--excel-total-border" as string]: tableLineColorRaw || tableTotalLineColor,
            ["--excel-row-even" as string]:
              tableRowEvenBgCss || "rgba(255, 255, 255, 0.08)",
            ["--excel-row-odd" as string]:
              tableRowOddBgCss || "rgba(255, 255, 255, 0.16)",
          }
        : undefined;
    const excelLiveTotalRowBg = tableBgColorRaw
      ? applyTableTintToCssColor(
          `rgb(${tableSheetRgb.map((c) => Math.max(0, Math.min(255, Math.round(c * 0.97)))).join(", ")})`,
          effectiveTableTintAlpha
        )
      : applyTableTintToCssColor("rgb(15, 20, 30)", effectiveTableTintAlpha);
    const excelGoldTotalRowBg = isExcelGoldChrome
      ? (effectiveTableTintAlpha <= 0
          ? "rgba(255, 193, 7, 0.30)"
          : applyTableTintToCssColor("rgba(255, 193, 7, 0.30)", effectiveTableTintAlpha))
      : (excelHeaderBgCss || rowStripeRawOdd || "rgba(255, 255, 255, 0.20)");
    const broadcastTheadBg = hasTableHeaderBgColorOverride
      ? applyTableTintToCssColor(tableHeaderBgColorRaw, effectiveTableTintAlpha)
      : applyTableTintToCssColor(themeAutoHeaderBgCss, effectiveTableTintAlpha);
    const broadcastTheadTextCss = tableHeaderTextColorRaw || TABLE_BROADCAST_TEXT_AUTO;
    let effectiveScale = centerFixed || hasTableFreePos
      ? (scale * (zoomMode === "neutral" ? 1 : (zoomMode === "invert" ? (1 / centerZoomScale) : centerZoomScale)))
      : (externalHost ? scale : (viewportScale * scale));
    if (mobileCanvasFitScale < 0.999) {
      effectiveScale *= mobileCanvasFitScale;
    }
    if (noCrop && !hasExplicitScale) {
      effectiveScale = Math.min(effectiveScale, containLimitScale);
    }
    const justify =
      externalHost ? "center" :
      centerFixed ? "center" :
      fitPin === "tl" || fitPin === "cl" || fitPin === "bl" ? "flex-start" :
      fitPin === "tr" || fitPin === "cr" || fitPin === "br" ? "flex-end" :
      "center";
    const align =
      externalHost ? "center" :
      centerFixed ? "center" :
      fitPin === "tl" || fitPin === "tc" || fitPin === "tr" ? "flex-start" :
      fitPin === "bl" || fitPin === "bc" || fitPin === "br" ? "flex-end" :
      "center";
    const FIT_W = boxMode === "tight" ? Math.max(1, contentW) : BASE_W;
    const FIT_H = boxMode === "tight" ? Math.max(1, contentH) : BASE_H;
    const viewportWrapperStyle: React.CSSProperties = {
      position: "fixed",
      inset: 0,
      overflow: "hidden",
      display: "flex",
      alignItems: align as any,
      justifyContent: justify as any,
      width: "100%",
      height: "100%",
      background: "transparent",
    };
    const viewportInnerStyle: React.CSSProperties = {
      position: "relative",
      width: (centerFixed || externalHost) ? BASE_W : FIT_W,
      height: (centerFixed || externalHost) ? BASE_H : FIT_H,
      flexShrink: 0,
    };
    const origin = centerFixed ? "center center" :
      fitPin === "tl" ? "left top" :
      fitPin === "tr" ? "right top" :
      fitPin === "bl" ? "left bottom" :
      fitPin === "br" ? "right bottom" :
      fitPin === "tc" ? "center top" :
      fitPin === "bc" ? "center bottom" :
      fitPin === "cl" ? "left center" :
      fitPin === "cr" ? "right center" :
      "center center";
    const freezeScaleInExternalHost =
      mobileCanvasFitScale >= 0.999 &&
      Math.abs(effectiveScale - 1) < 0.005;
    const scaleCss = Number.isFinite(effectiveScale)
      ? snapOverlayScaleForCrispLines(Number(effectiveScale))
      : 1;
    const scaleTransform = `scale(${scaleCss})`;
    const scaleStyleTag = freezeScaleInExternalHost
      ? null
      : (
        <style dangerouslySetInnerHTML={{ __html: `
          .overlay-scale-target {
            transform: ${scaleTransform} !important;
            -webkit-transform: ${scaleTransform} !important;
            transform-origin: ${origin} !important;
            -webkit-font-smoothing: antialiased;
            text-rendering: geometricPrecision;
          }
        ` }} />
      );
    const nameWrapCls = "";
    const tfTable = memberTableFitFactor;
    const mobileMinFontPx = mobileBroadcast ? 17 : 16;
    let memberFontPx = Math.max(mobileMinFontPx, Math.round(mSize * tfTable));
    if (mobileBroadcast && mobileCanvasFitScale < 0.999) {
      memberFontPx = ensureCanvasFontPx(memberFontPx, mobileCanvasFitScale, mobileMinFontPx);
    }
    const mobileReadableOutline = mobileBroadcast;
    const tableRowPadY = Math.round(memberFontPx * 0.42);
    const tableRowPadX = Math.round(memberFontPx * 0.48);
    const tableRowMinH = Math.round(memberFontPx * 1.78);
    const tableOutlineDisabled = tableTextOutlineWidthPx === 0;
    const resolvedTableOutlineColor =
      tableTextOutlineColor || DEFAULT_OVERLAY_TEXT_OUTLINE_COLOR;
    const outlineSharp = Boolean(overlayTextSharpRender || externalHost);
    /**
     * OBS CEF에서 -webkit-text-stroke 는 가장/스케일과 겹치면 뭉개져 보임.
     * 선명 모드여도 stroke는 끄고, blur 없는 shadow 링만 사용(관리자 프리뷰와 동일 선명도).
     */
    const obsStrokeDisabled = externalSafeMode;
    const tableBroadcastOutline = buildBroadcastTextOutlineStyle({
      fontSizePx: memberFontPx,
      outlineColor: resolvedTableOutlineColor,
      outlineWidthPx: tableTextOutlineWidthPx,
      sharp: outlineSharp,
    });
    const tableOutlineShadowCss = tableOutlineDisabled
      ? "none"
      : buildBroadcastTextOutlineShadowCss({
          outlineColor: resolvedTableOutlineColor,
          outlineWidthPx: tableTextOutlineWidthPx,
          sharp: outlineSharp,
        }) ||
        String(
          tableBroadcastOutline.textShadow ||
            (tableTextIsLight ? TABLE_TEXT_OUTLINE_LIGHT_ON_DARK : TABLE_TEXT_OUTLINE_DARK_ON_LIGHT)
        );
    const tableHeaderOutlineDisabled = tableHeaderTextOutlineWidthPx === 0;
    const headerTextIsLight = hasTableHeaderTextColorOverride
      ? isLightTextHex(tableHeaderTextColorRaw)
      : true;
    const resolvedTableHeaderOutlineColor =
      tableHeaderTextOutlineColor ||
      (headerTextIsLight ? resolvedTableOutlineColor : "rgba(255, 255, 255, 0.85)");
    const tableHeaderBroadcastOutline = buildBroadcastTextOutlineStyle({
      fontSizePx: memberFontPx,
      outlineColor: resolvedTableHeaderOutlineColor,
      outlineWidthPx: tableHeaderTextOutlineWidthPx,
      sharp: outlineSharp,
    });
    const tableHeaderOutlineShadowCss = tableHeaderOutlineDisabled
      ? "none"
      : buildBroadcastTextOutlineShadowCss({
          outlineColor: resolvedTableHeaderOutlineColor,
          outlineWidthPx: tableHeaderTextOutlineWidthPx,
          sharp: outlineSharp,
        }) ||
        String(
          tableHeaderBroadcastOutline.textShadow ||
            (tableTextIsLight ? TABLE_TEXT_OUTLINE_LIGHT_ON_DARK : TABLE_TEXT_OUTLINE_DARK_ON_LIGHT)
        );
    const tableHeaderStrokeCss = obsStrokeDisabled
      ? "0"
      : String(tableHeaderBroadcastOutline.WebkitTextStroke || "0");
    const excelTheadTextShadow = tableHeaderOutlineShadowCss;
    const excelTheadStroke = tableHeaderOutlineDisabled ? "0" : tableHeaderStrokeCss;
    const tableNumericOutlineShadowCss = tableOutlineShadowCss;
    const tableStrokeCss = obsStrokeDisabled
      ? "0"
      : String(tableBroadcastOutline.WebkitTextStroke || tableBodyTextStroke || "0");
    const tableTextRenderingCss =
      outlineSharp || !externalHost ? "geometricPrecision" : "auto";
    const broadcastTheadCss = useBroadcastTableChrome
      ? `
        .overlay-root .overlay-elegant-table thead td {
          background: ${broadcastTheadBg} !important;
          color: ${broadcastTheadTextCss} !important;
          font-weight: ${tableHeaderFontWeight} !important;
          text-shadow: ${tableHeaderOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableHeaderOutlineDisabled || obsStrokeDisabled ? "0" : tableHeaderStrokeCss} !important;
          paint-order: stroke fill;
          border: none !important;
          box-shadow: ${
            tableGridLines
              ? overlayTableHairlineShadow(tableHeaderLineColor, { bottom: true }, tableGridLineWidthPx)
              : "none"
          } !important;
        }
        .overlay-root .overlay-elegant-table thead td.overlay-col-rank,
        .overlay-root .overlay-elegant-table thead td.overlay-col-custom,
        .overlay-root .overlay-elegant-table thead td.overlay-col-role,
        .overlay-root .overlay-elegant-table thead td.overlay-col-name,
        .overlay-root .overlay-elegant-table thead td.overlay-col-account,
        .overlay-root .overlay-elegant-table thead td.overlay-col-toon,
        .overlay-root .overlay-elegant-table thead td.overlay-col-total,
        .overlay-root .overlay-elegant-table thead td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table thead td.overlay-col-restroom {
          background: ${broadcastTheadBg} !important;
          color: ${broadcastTheadTextCss} !important;
        }
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong {
          color: ${broadcastTheadTextCss} !important;
        }
        .overlay-root .overlay-elegant-table .overlay-total-row td {
          border: none !important;
          box-shadow: ${
            tableGridLines
              ? overlayTableHairlineShadow(tableTotalLineColor, { top: true }, tableGridLineWidthPx)
              : "none"
          } !important;
        }`
      : `
        .overlay-root .overlay-elegant-table.excel-member-table thead td,
        .overlay-root .overlay-elegant-table.excel-live-table thead td {
          background: var(--excel-header-bg) !important;
          color: var(--excel-header-text) !important;
          font-weight: ${tableHeaderFontWeight} !important;
          text-shadow: ${excelTheadTextShadow} !important;
          -webkit-text-stroke: ${excelTheadStroke} !important;
          paint-order: stroke fill;
          border: none !important;
          box-shadow: ${
            tableGridLines
              ? overlayTableHairlineShadow("var(--excel-header-border)", { bottom: true }, tableGridLineWidthPx)
              : "none"
          } !important;
        }
        .overlay-root .overlay-elegant-table.excel-member-table thead td span,
        .overlay-root .overlay-elegant-table.excel-member-table thead td strong,
        .overlay-root .overlay-elegant-table.excel-live-table thead td span,
        .overlay-root .overlay-elegant-table.excel-live-table thead td strong {
          color: var(--excel-header-text) !important;
          text-shadow: ${excelTheadTextShadow} !important;
          -webkit-text-stroke: ${excelTheadStroke} !important;
          paint-order: stroke fill;
        }
        .overlay-root .overlay-elegant-table.excel-member-table .overlay-total-row td,
        .overlay-root .overlay-elegant-table.excel-live-table .overlay-total-row td {
          border: none !important;
          box-shadow: ${
            tableGridLines
              ? overlayTableHairlineShadow("var(--excel-total-border)", { top: true }, tableGridLineWidthPx)
              : "none"
          } !important;
        }`;
    /** OBS·Prism: stroke 생략 — blur 없는 shadow 링만(프리뷰·OBS 동일) */
    const overlayCellOutlineStyle: React.CSSProperties = tableOutlineDisabled
      ? { fontWeight: tableFontWeight, textRendering: tableTextRenderingCss as React.CSSProperties["textRendering"] }
      : {
          textShadow: tableOutlineShadowCss,
          WebkitTextStroke: obsStrokeDisabled ? 0 : tableBroadcastOutline.WebkitTextStroke,
          paintOrder: "stroke fill",
          fontWeight: tableFontWeight,
          textRendering: tableTextRenderingCss as React.CSSProperties["textRendering"],
        };
    const mergeRankTop3TextStyle = (
      base: React.CSSProperties,
      gradientText: boolean | undefined,
      cellStyle?: Record<string, string>
    ): React.CSSProperties => {
      if (gradientText) {
        return {
          fontWeight: base.fontWeight,
          ...(cellStyle as React.CSSProperties),
        };
      }
      return {
        ...base,
        ...(cellStyle as React.CSSProperties),
      };
    };
    const overlayTotalRowCls = `${effectiveRowCls} font-semibold`;
    const centerFixedStyle = centerFixed ? (
      <style dangerouslySetInnerHTML={{ __html: `
        html, body { width: 100%; height: 100%; overflow: hidden; background: transparent; }
        .overlay-center-fixed table.overlay-elegant-table .overlay-row td,
        .overlay-center-fixed table.overlay-elegant-table thead td { font-size: ${memberFontPx}px !important; min-height: ${tableRowMinH}px !important; line-height: 1.35 !important; padding: ${tableRowPadY}px ${tableRowPadX}px !important; }
        .overlay-center-fixed table.overlay-elegant-table .overlay-total-row td { font-size: ${memberFontPx}px !important; min-height: ${tableRowMinH}px !important; padding: ${tableRowPadY}px ${tableRowPadX}px !important; font-weight: ${tableFontWeight} !important; }
        /* 시트 불투명도는 바깥 wrapper(tableBodySheetBgCss)만 담당 — table에 불투명/반투명 깔면 슬라이더가 안 먹음 */
        .overlay-center-fixed table { background: transparent !important; }
        .overlay-center-fixed table.overlay-elegant-table td { container-type: inline-size; white-space: nowrap !important; overflow: visible !important; }
      ` }} />
    ) : null;
    const columnTextColorRule = (colClass: string, color: string, opts?: { skipTop3?: boolean }) => {
      const c = String(color || "").trim();
      if (!c) return "";
      const top3Skip = opts?.skipTop3
        ? ":not(.overlay-rank-top3-text):not(.overlay-excel-rank-1):not(.overlay-excel-rank-2):not(.overlay-excel-rank-3)"
        : "";
      const rowSel = `.overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder)${top3Skip}`;
      return `
        ${rowSel} td.${colClass},
        ${rowSel} td.${colClass} span,
        ${rowSel} td.${colClass} strong,
        ${rowSel} td.${colClass} .overlay-cell-text-inner,
        ${rowSel} td.${colClass} .overlay-num-cell-inner {
          color: ${c} !important;
          -webkit-text-fill-color: ${c} !important;
        }`;
    };
    const columnBgColorRule = (colClass: string, bg: string) => {
      const b = String(bg || "").trim();
      if (!b) return "";
      const rowSel =
        ".overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder)";
      return `
        ${rowSel} td.${colClass} {
          background: ${b} !important;
          background-color: ${b} !important;
          background-image: none !important;
        }`;
    };
    const rowStripeTextRule = (parity: "even" | "odd", color: string) => {
      const c = String(color || "").trim();
      if (!c) return "";
      const top3Skip =
        ":not(.overlay-rank-top3-text):not(.overlay-excel-rank-1):not(.overlay-excel-rank-2):not(.overlay-excel-rank-3)";
      const rowSel = `.overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder)${top3Skip}:nth-child(${parity})`;
      return `
        ${rowSel} td,
        ${rowSel} td span,
        ${rowSel} td strong,
        ${rowSel} td .overlay-cell-text-inner,
        ${rowSel} td .overlay-num-cell-inner {
          color: ${c} !important;
          -webkit-text-fill-color: ${c} !important;
        }`;
    };
    const colorOverrideStyle = (() => {
      const css = [
        rowStripeTextRule("even", tableRowEvenTextColorRaw),
        rowStripeTextRule("odd", tableRowOddTextColorRaw),
        columnTextColorRule("overlay-col-rank", rankColumnColor, { skipTop3: true }),
        columnTextColorRule("overlay-col-custom", customColumnColor),
        columnTextColorRule("overlay-col-role", roleColumnColor),
        columnTextColorRule("overlay-col-name", nameColumnColor, { skipTop3: true }),
        accountColor && columnTextColorRule("overlay-col-account", accountColor),
        accountColor && columnTextColorRule("overlay-account-cell", accountColor),
        toonColor && columnTextColorRule("overlay-col-toon", toonColor),
        toonColor && columnTextColorRule("overlay-toon-cell", toonColor),
        columnTextColorRule("overlay-col-total", combinedColumnColor),
        columnTextColorRule("overlay-col-cumulative-contribution", cumulativeContributionColumnColor),
        columnTextColorRule("overlay-col-restroom", restroomColumnColor),
        columnBgColorRule("overlay-col-rank", rankColumnBg),
        columnBgColorRule("overlay-col-custom", customColumnBg),
        columnBgColorRule("overlay-col-role", roleColumnBg),
        columnBgColorRule("overlay-col-name", nameColumnBg),
        columnBgColorRule("overlay-col-account", accountColumnBg),
        columnBgColorRule("overlay-account-cell", accountColumnBg),
        columnBgColorRule("overlay-col-toon", toonColumnBg),
        columnBgColorRule("overlay-toon-cell", toonColumnBg),
        columnBgColorRule("overlay-col-total", combinedColumnBg),
        columnBgColorRule("overlay-col-contribution", contributionColumnBg),
        columnBgColorRule("overlay-col-cumulative-contribution", cumulativeContributionColumnBg),
        columnBgColorRule("overlay-col-restroom", restroomColumnBg),
      ]
        .filter(Boolean)
        .join("\n");
      if (!css) return null;
      return <style dangerouslySetInnerHTML={{ __html: css }} />;
    })();
    const contributionColorStyle = contributionColorCss ? (
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder) td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder) td.overlay-col-contribution span,
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder) td.overlay-col-contribution strong,
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder) td.overlay-col-contribution .overlay-cell-text-inner,
        .overlay-root .overlay-elegant-table tbody tr:not(.overlay-total-row):not(.overlay-excel-placeholder) td.overlay-col-contribution .overlay-num-cell-inner {
          color: ${contributionColorCss} !important;
          -webkit-text-fill-color: ${contributionColorCss} !important;
          font-weight: 700 !important;
        }
        /* td 배경은 건드리지 않음(줄무늬 유지). 숫자 안쪽만 알약 제거 */
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution .overlay-num-cell-inner,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution .overlay-cell-text-inner,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution span,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution strong {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          border-radius: 0 !important;
          border: none !important;
          outline: none !important;
          padding-left: 0 !important;
          padding-right: 0 !important;
          min-width: 0 !important;
          box-shadow: none !important;
        }`,
        }}
      />
    ) : (
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution .overlay-num-cell-inner,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution .overlay-cell-text-inner {
          background: transparent !important;
          background-color: transparent !important;
          border-radius: 0 !important;
          border: none !important;
          padding-left: 0 !important;
          padding-right: 0 !important;
          min-width: 0 !important;
          box-shadow: none !important;
        }`,
        }}
      />
    );
    /** OBS/Prism: stroke 대신 다층 shadow만 씀(숫자 열에도 동일 적용) */
    const overlayNumericOutlineShadow = tableNumericOutlineShadowCss;
    const numericNoWrapStyle = (
      <style dangerouslySetInnerHTML={{ __html: `
        .overlay-root .overlay-elegant-table .overlay-num-cell-inner${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table .overlay-cell-text-inner${EXCEL_RANK_FX_CSS_NOT} {
          display: inline-block;
          min-width: max-content;
          max-width: 100%;
          overflow: visible;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
          vertical-align: middle;
          text-shadow: ${overlayNumericOutlineShadow} !important;
          -webkit-text-stroke: ${tableOutlineDisabled || obsStrokeDisabled ? "0" : tableStrokeCss} !important;
          paint-order: stroke fill !important;
          -webkit-font-smoothing: antialiased;
          text-rendering: ${tableTextRenderingCss} !important;
        }
        .overlay-root .overlay-elegant-table td.overlay-col-name .overlay-cell-text-inner {
          white-space: nowrap;
          max-width: 100%;
          display: inline-block;
          text-align: center;
        }
        .overlay-root .overlay-account-cell,
        .overlay-root .overlay-toon-cell,
        .overlay-root td.overlay-col-total,
        .overlay-root td.overlay-col-contribution,
        .overlay-root td.overlay-col-restroom {
          white-space: nowrap !important;
          /* stroke·shadow 가 셀 밖으로 살짝도 잘리지 않게 (hidden이면 하단이 잘림) */
          overflow: visible !important;
          vertical-align: middle;
        }
        .overlay-root .overlay-account-cell .overlay-num-cell-inner,
        .overlay-root .overlay-toon-cell .overlay-num-cell-inner,
        .overlay-root td.overlay-col-total .overlay-num-cell-inner,
        .overlay-root td.overlay-col-contribution .overlay-num-cell-inner,
        .overlay-root td.overlay-col-restroom .overlay-num-cell-inner {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          max-width: 100%;
          overflow: visible;
          line-height: 1.4;
          /* 두꺼운 stroke/shadow 하단이 셀 경계에 닿지 않도록 상하 여유 */
          padding-block: 0.18em;
          vertical-align: middle;
          box-decoration-break: clone;
          -webkit-box-decoration-break: clone;
        }
      ` }} />
    );
  const tableVisualStyle = (
      <style dangerouslySetInnerHTML={{ __html: `
        .overlay-root .overlay-elegant-table {
          border-radius: 8px !important;
          overflow: visible;
          border: none !important;
          box-shadow: none;
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
          ${externalHost ? "contain: layout style;" : ""}
        }
        ${
          tableFontFamilyCss
            ? `
        .overlay-root .overlay-elegant-table,
        .overlay-root .overlay-elegant-table thead td,
        .overlay-root .overlay-elegant-table tbody td,
        .overlay-root .overlay-elegant-table td span,
        .overlay-root .overlay-elegant-table td strong,
        .overlay-root .overlay-elegant-table td .overlay-cell-text-inner,
        .overlay-root .overlay-elegant-table td .overlay-num-cell-inner {
          font-family: ${tableFontFamilyCss} !important;
        }`
            : ""
        }
        .overlay-root .overlay-elegant-table {
          background: transparent !important;
          background-color: transparent !important;
        }
        .overlay-root .overlay-elegant-table thead td,
        .overlay-root .overlay-elegant-table tbody td {
          border: none !important;
          border-bottom: none !important;
          border-top: none !important;
          outline: none !important;
          padding: ${tableRowPadY}px ${tableRowPadX}px !important;
          min-height: ${tableRowMinH}px !important;
          line-height: 1.35 !important;
          font-weight: ${tableFontWeight} !important;
          letter-spacing: -0.01em;
        }
        .overlay-root .overlay-elegant-table thead td {
          text-shadow: ${tableHeaderOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableHeaderOutlineDisabled || obsStrokeDisabled ? "0" : tableHeaderStrokeCss} !important;
          paint-order: stroke fill;
        }
        .overlay-root .overlay-elegant-table .overlay-total-row td {
          text-shadow: ${tableOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableStrokeCss} !important;
          paint-order: stroke fill;
        }
        .overlay-root .overlay-elegant-table:not(.excel-zebra-table) tbody tr.overlay-row td {
          background: transparent !important;
          background-image: none !important;
          /* 셀 그리드 선은 overlayTableCellGridCss(box-shadow)로 그림 — 여기서 지우지 않음 */
          text-shadow: ${tableOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableOutlineDisabled || obsStrokeDisabled ? "0" : tableStrokeCss} !important;
          paint-order: stroke fill !important;
        }
        .overlay-root .overlay-elegant-table:not(.excel-zebra-table) tbody td {
          transition: ${externalHost || stableMode ? "none" : "filter 180ms ease, transform 180ms ease, background-size 220ms ease"};
          background: transparent !important;
          -webkit-font-smoothing: antialiased;
          text-rendering: ${tableTextRenderingCss};
        }
        .overlay-root .overlay-elegant-table.excel-zebra-table td {
          transition: ${externalHost || stableMode ? "none" : "filter 180ms ease, transform 180ms ease, background-size 220ms ease"};
          -webkit-font-smoothing: antialiased;
          text-rendering: ${tableTextRenderingCss};
        }
        ${tableForcedTextColorCss}
        ${tableAutoTextColorCss}
        ${excelAutoBodyTextCss}
        ${broadcastTheadCss}
        ${
          useBroadcastTableChrome
            ? `
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong {
          text-shadow: ${tableHeaderOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableHeaderOutlineDisabled || obsStrokeDisabled ? "0" : tableHeaderStrokeCss} !important;
        }`
            : `
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong,
        .overlay-root .overlay-elegant-table thead td .overlay-cell-text-inner {
          text-shadow: ${excelTheadTextShadow} !important;
          -webkit-text-stroke: ${excelTheadStroke} !important;
          paint-order: stroke fill;
        }`
        }
        .overlay-root .overlay-elegant-table tbody td span:not(.overlay-rank-fx-colorShift):not(.overlay-rank-fx-rainbow):not(.overlay-rank-fx-glow):not(.overlay-rank-fx-sparkle),
        .overlay-root .overlay-elegant-table tbody td strong {
          text-shadow: ${tableOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableStrokeCss} !important;
          paint-order: stroke fill;
          font-weight: ${tableFontWeight} !important;
        }
        .overlay-root .overlay-elegant-table:not(.excel-zebra-table) tbody tr:not(.overlay-total-row) td {
          background: transparent !important;
        }
        /* 세로 OBS(mobile-broadcast)에서도 시트 배경만 보이게 — 셸 줄무늬보다 우선 */
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table:not(.excel-zebra-table) tbody tr.overlay-row td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table:not(.excel-zebra-table) tbody tr.overlay-row:nth-child(odd) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table:not(.excel-zebra-table) tbody tr.overlay-row:nth-child(even) td {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
        }
        .overlay-root .overlay-elegant-table.pastel-member-table tbody tr.overlay-row:nth-child(odd) td,
        .overlay-root .overlay-elegant-table.pastel-member-table tbody tr.overlay-row:nth-child(even) td {
          background: transparent !important;
        }
        .overlay-root .overlay-elegant-table:not(.excel-live-table):not(.pastel-member-table):not(.excel-zebra-table) tbody tr.overlay-row td {
          background: transparent !important;
        }
        .overlay-root .overlay-elegant-table.excel-live-table thead td {
          color: var(--excel-header-text) !important;
          border: none !important;
          box-shadow: ${
            tableGridLines
              ? overlayTableHairlineShadow("var(--excel-header-border)", { bottom: true }, tableGridLineWidthPx)
              : "none"
          } !important;
        }
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-rank,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-custom,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-role,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-name,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-account,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-toon,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-total,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table.excel-live-table thead td.overlay-col-restroom {
          background: var(--excel-header-bg) !important;
        }
        .overlay-root .overlay-elegant-table.excel-live-table:not(.excel-zebra-table) tbody tr.overlay-row:nth-child(odd) td,
        .overlay-root .overlay-elegant-table.excel-live-table:not(.excel-zebra-table) tbody tr.overlay-row:nth-child(even) td,
        .overlay-root .overlay-elegant-table.excel-member-table:not(.excel-zebra-table) tbody tr.overlay-row td {
          background: transparent !important;
          border: none !important;
        }
        .overlay-root .overlay-elegant-table.excel-member-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td,
        .overlay-root .overlay-elegant-table.excel-live-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td,
        .overlay-root .overlay-elegant-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td {
          background: var(--excel-row-odd, rgba(255, 255, 255, 0.14)) !important;
          border: none !important;
        }
        .overlay-root .overlay-elegant-table.excel-member-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td,
        .overlay-root .overlay-elegant-table.excel-live-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td,
        .overlay-root .overlay-elegant-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td {
          background: var(--excel-row-even, rgba(255, 255, 255, 0.06)) !important;
          border: none !important;
        }
        .overlay-root .overlay-elegant-table.excel-member-table.excel-zebra-table thead td {
          background: var(--excel-header-bg) !important;
          color: var(--excel-header-text) !important;
        }
        .overlay-root .overlay-elegant-table.excel-live-table .overlay-total-row td {
          border: none !important;
          box-shadow: ${
            tableGridLines
              ? overlayTableHairlineShadow("rgba(26, 82, 118, 0.45)", { top: true }, tableGridLineWidthPx)
              : "none"
          } !important;
          background: ${excelLiveTotalRowBg} !important;
        }
        ${
          tableGridLines && tableLineColorRaw
            ? `
        .overlay-root .overlay-elegant-table.excel-live-table thead td {
          border: none !important;
          box-shadow: ${overlayTableHairlineShadow(tableLineColorRaw, { bottom: true }, tableGridLineWidthPx)} !important;
        }
        .overlay-root .overlay-elegant-table.excel-live-table .overlay-total-row td {
          border: none !important;
          box-shadow: ${overlayTableHairlineShadow(tableLineColorRaw, { top: true }, tableGridLineWidthPx)} !important;
        }
        `
            : ""
        }
        ${
          externalSafeMode
            ? `
        /* OBS 안정 모드: 텍스트 셀 transition·장식 애니만 차단 — 순위 행 FLIP·플래시는 유지 */
        .overlay-root .overlay-elegant-table td,
        .overlay-root .overlay-elegant-table thead td {
          transition: none !important;
        }
        .overlay-root .animate-neonPulse {
          animation: none !important;
        }
        ${
          mobileBroadcast
            ? ""
            : `
        .overlay-root .overlay-elegant-table,
        .overlay-root .overlay-elegant-table tr:not(.overlay-row),
        .overlay-root .overlay-elegant-table td,
        .overlay-root .overlay-elegant-table td .overlay-num-cell-inner {
          transform: none !important;
          -webkit-transform: none !important;
        }
        .overlay-root .overlay-elegant-table tbody tr.overlay-row {
          transition: transform 500ms cubic-bezier(0.2, 0.7, 0.2, 1) !important;
        }
        .overlay-root .overlay-elegant-table tbody tr.overlay-row.animate-row-flash {
          animation: rowFlash 0.8s ease-out forwards !important;
        }`
        }
        .overlay-root .overlay-elegant-table thead td,
        .overlay-root .overlay-elegant-table .overlay-total-row td {
          container-type: normal !important;
          font-size: ${memberFontPx}px !important;
          line-height: 1.35 !important;
          -webkit-text-stroke: 0 !important;
          /* OBS CEF: stroke 대신 blur 없는 shadow 링(프리뷰·OBS 동일 선명도) */
          text-shadow: ${tableHeaderOutlineShadowCss} !important;
          text-rendering: geometricPrecision !important;
        }
        .overlay-root .overlay-elegant-table tbody tr.overlay-row td {
          container-type: normal !important;
          font-size: ${memberFontPx}px !important;
          line-height: 1.35 !important;
          font-weight: ${tableFontWeight} !important;
          -webkit-text-stroke: 0 !important;
          text-shadow: ${tableOutlineShadowCss !== "none" ? tableOutlineShadowCss : tableTextIsLight ? "0 1px 2px rgba(0,0,0,0.85)" : "none"} !important;
          text-rendering: geometricPrecision !important;
        }
        .overlay-root .overlay-elegant-table tbody td span:not(.overlay-rank-fx-colorShift):not(.overlay-rank-fx-rainbow):not(.overlay-rank-fx-glow):not(.overlay-rank-fx-sparkle),
        .overlay-root .overlay-elegant-table tbody td strong,
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong {
          -webkit-text-stroke: 0 !important;
          text-shadow: ${tableOutlineShadowCss} !important;
          text-rendering: geometricPrecision !important;
          -webkit-font-smoothing: antialiased;
        }
        .overlay-root .overlay-elegant-table thead td span,
        .overlay-root .overlay-elegant-table thead td strong {
          text-shadow: ${tableHeaderOutlineShadowCss} !important;
        }
        .overlay-root .overlay-elegant-table .overlay-total-row td {
          font-size: ${memberFontPx}px !important;
          line-height: 1.35 !important;
        }
        .overlay-root table.overlay-split-table thead td,
        .overlay-root table.overlay-split-table tbody tr.overlay-row td,
        .overlay-root table.overlay-split-table tbody tr.overlay-excel-placeholder td,
        .overlay-root table.overlay-split-table tbody tr.overlay-total-row td,
        .overlay-root table.overlay-split-table .overlay-total-row td {
          padding-left: 6px !important;
          padding-right: 6px !important;
          height: ${tableRowMinH}px !important;
          min-height: ${tableRowMinH}px !important;
          box-sizing: border-box !important;
          white-space: nowrap !important;
        }
        `
            : ""
        }
        /* 총합 행: 셀마다 그라데이션 박스 제거 → 본문과 동일한 시트색(excelLive는 위에서 별도 지정)
         * 구분선은 아래 overlayTableCellGridCss 가 최종 적용 */
        .overlay-root .overlay-elegant-table .overlay-total-row td {
          background: transparent !important;
          background-image: none !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          border: none !important;
          border-bottom: none !important;
          padding: ${tableRowPadY}px ${tableRowPadX}px !important;
          font-size: ${memberFontPx}px !important;
          font-weight: ${tableFontWeight} !important;
          vertical-align: middle;
        }
        .overlay-root .overlay-elegant-table.excel-live-table .overlay-total-row td {
          background: ${excelLiveTotalRowBg} !important;
        }
        .overlay-root .overlay-elegant-table:not(.excel-live-table):not(.pastel-member-table):not(.excel-gold-table) tbody tr.overlay-total-row td {
          /* 방송 크롬: 헤더와 같은 분홍 띠 — 선은 흰 헤어라인으로 대비 */
          background: ${useBroadcastTableChrome ? broadcastTheadBg : tableBodySheetBgCss} !important;
        }
        ${
          /**
           * totalLineVisible=false 기본값은 “합계열 강조 선 OFF”용.
           * 셀 그리드 구조선까지 지우면 총합 행·합계열 구분선이 통째로 사라지므로
           * box-shadow 를 여기서 비우지 않는다(아래 overlayTableCellGridCss 가 담당).
           */
          ""
        }
        /* 마지막 열(기여도·화장실): 합성 환경에서 stroke로 인한 우측 1~2px 잘림 방지 */
        .overlay-root .overlay-elegant-table thead td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table thead td.overlay-col-restroom,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-restroom {
          ${externalSafeMode
            ? `-webkit-text-stroke: 0 !important; text-shadow: ${tableNumericOutlineShadowCss} !important;`
            : `-webkit-text-stroke: ${tableTextIsLight ? "0.55px rgba(6, 12, 24, 0.92)" : "0"} !important; text-shadow: ${tableNumericOutlineShadowCss} !important;`}
        }
        .overlay-root .overlay-elegant-table td.overlay-col-contribution .overlay-num-cell-inner,
        .overlay-root .overlay-elegant-table td.overlay-col-restroom .overlay-num-cell-inner {
          transform: ${externalSafeMode ? "translateX(0)" : "translateX(0)"};
        }
        /* 순위·커스텀·기여도·화장실 헤더: 고정 폭 칸에서 스트로크·굵은 글자가 칸 경계에서 잘리지 않도록 */
        .overlay-root .overlay-elegant-table thead td.overlay-col-rank,
        .overlay-root .overlay-elegant-table thead td.overlay-col-custom,
        .overlay-root .overlay-elegant-table thead td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table thead td.overlay-col-restroom {
          overflow: visible !important;
        }
        /* 순위·커스텀 헤더는 바디 셀과 좌우 위치가 일치해야 한다(텍스트가 칸 안에서 동일 위치). */
        .overlay-root .overlay-elegant-table thead td.overlay-col-rank,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-rank,
        .overlay-root .overlay-elegant-table thead td.overlay-col-custom,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-custom {
          text-align: center !important;
        }
        /* 이름: 계좌·투네·합계와 동일하게 가운데 정렬 */
        .overlay-root .overlay-elegant-table thead td.overlay-col-name,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-name {
          text-align: center !important;
        }
        /* 좌측 텍스트 칸들(순위/커스텀/직급/이름)이 너무 붙어 보이지 않도록 헤더·바디 모두 좌우 여유를 둔다.
           기본 셀 패딩(0.25em)으로는 글자가 서로 붙은 것처럼 보임 → 각 칸당 0.55em 확보. */
        .overlay-root .overlay-elegant-table thead td.overlay-col-rank,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-rank,
        .overlay-root .overlay-elegant-table thead td.overlay-col-custom,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-custom,
        .overlay-root .overlay-elegant-table thead td.overlay-col-role,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-role,
        .overlay-root .overlay-elegant-table thead td.overlay-col-name,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-name {
          padding-left: 0.55em !important;
          padding-right: 0.55em !important;
        }
        /* 직급↔이름 사이는 한 칸 더 넓게: 직급 우측 패딩을 추가로 늘려 시각 분리. */
        .overlay-root .overlay-elegant-table thead td.overlay-col-role,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-role {
          padding-right: 0.95em !important;
        }
        .overlay-root .overlay-elegant-table thead td.overlay-col-name,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-name {
          padding-left: 0.75em !important;
          padding-right: 0.75em !important;
        }
        /* 이름 ↔ 계좌/투네: 백만원대·두꺼운 아웃라인에서도 붙지 않게 금액 열 좌측 여백 */
        .overlay-root .overlay-elegant-table thead td.overlay-col-account,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-account,
        .overlay-root .overlay-elegant-table thead td.overlay-col-toon,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-toon {
          padding-left: 0.75em !important;
          padding-right: 0.75em !important;
          text-align: center !important;
        }
        .overlay-root .overlay-elegant-table thead td.overlay-col-total,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-total {
          padding-left: 0.75em !important;
          padding-right: 0.75em !important;
          text-align: center !important;
        }
        /* 마지막 열(기여도·화장실): 너무 오른쪽으로 밀려 보이지 않게 투네/합계 열과 유사한 간격으로 조정 */
        .overlay-root .overlay-elegant-table thead td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table thead td.overlay-col-restroom,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-restroom {
          padding-left: 0.42em !important;
          padding-right: 0.62em !important;
          overflow: visible !important;
        }
        .overlay-root .overlay-elegant-table thead td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table thead td.overlay-col-restroom,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-restroom {
          text-align: center !important;
        }
        /* 직급: ellipsis+hidden 은 스트로크 있는 한글(대표 등) 끝 글자가 잘려 작아 보임 → 가운데 정렬·잘림 없음 */
        .overlay-root .overlay-elegant-table thead td.overlay-col-role,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-role {
          overflow: visible !important;
          text-overflow: clip !important;
          text-align: center !important;
        }
        .overlay-root .overlay-elegant-table tbody td.overlay-col-role,
        .overlay-root .overlay-elegant-table tbody td.overlay-col-role .overlay-role-label {
          -webkit-text-stroke: ${tableOutlineDisabled ? "0" : tableStrokeCss} !important;
          paint-order: stroke fill !important;
          text-shadow: ${overlayNumericOutlineShadow} !important;
        }
        .overlay-root .overlay-elegant-table tbody td.overlay-col-role .overlay-role-label {
          display: inline-block;
          max-width: 100%;
          white-space: nowrap;
          vertical-align: middle;
          letter-spacing: 0.04em;
        }
        /* 순위·직급 공란: 폭 고정 + 가운데 정렬(하이픈 미표시).
           inline-flex 로 span 안의 글자 자체를 가운데 배치해, 셀 내 text-align 과 무관하게 행마다 같은 X 위치에 떨어지게 한다. */
        .overlay-root .overlay-elegant-table tbody td .overlay-rank-mark {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 1.2em;
          height: 1em;
          line-height: 1;
          font-weight: ${tableFontWeight};
          font-feature-settings: "tnum" 1;
          letter-spacing: 0;
          vertical-align: middle;
        }
        .overlay-root .overlay-elegant-table tbody td.overlay-col-rank {
          text-align: center !important;
        }
        ${
          isExcelRankTop3TextMode(excelRankTop3Style.mode)
            ? EXCEL_RANK_TOP3_EFFECTS_CSS
            : ""
        }
        /* 1~3등 커스텀 배경 — 기존 transparent !important 보다 구체적 선택자로 우선순위 확보 */
        .overlay-root .overlay-elegant-table tbody tr.overlay-row.overlay-rank-rowbg td {
          background: var(--excel-rank-row-bg, transparent) !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row.overlay-rank-rowbg td,
        .overlay-root .overlay-elegant-table.excel-zebra-table tbody tr.overlay-row.overlay-rank-rowbg td {
          background: var(--excel-rank-row-bg, transparent) !important;
          background-clip: padding-box !important;
        }
        ${
          stableMode || externalHost
            ? ""
            : `
        .overlay-root .overlay-elegant-table tbody tr:hover td {
          filter: brightness(1.06) saturate(1.03);
          transform: scale(1.009);
        }
        `
        }
        /* table-layout:fixed + col 너비 — nameGrow OFF 일 때 최소 9rem 보장 (멤버명 잘림 방지) */
        ${
          effectiveNameGrow
            ? `
        .overlay-root .overlay-elegant-table col.overlay-col-name-width {
          transition: ${externalHost ? "none" : "width 0.22s ease-out"};
        }
        .overlay-root .overlay-elegant-table td.overlay-col-name {
          max-width: none;
          overflow: visible !important;
          text-overflow: clip !important;
        }
        .overlay-root .overlay-elegant-table td.overlay-col-name .overlay-cell-text-inner {
          max-width: none;
          overflow: visible;
        }`
            : `
        .overlay-root .overlay-elegant-table td.overlay-col-name {
          max-width: none !important;
          min-width: 9rem !important;
          overflow: visible !important;
          text-overflow: clip !important;
        }
        .overlay-root .overlay-elegant-table td.overlay-col-name .overlay-cell-text-inner {
          overflow: visible !important;
          text-overflow: clip !important;
          white-space: nowrap !important;
        }`
        }
        ${
          externalHost
            ? `
        /* OBS/Prism: 호버 시 미세 scale/filter 가 포커스·합성과 겹치며 떨림처럼 보일 수 있음 */
        .overlay-root .overlay-elegant-table tbody tr:hover td {
          filter: none !important;
          transform: none !important;
        }
        .overlay-root .overlay-scale-target {
          -webkit-backface-visibility: hidden;
          backface-visibility: hidden;
          /* 스케일 합성 시 표 선이 흐려지지 않게 */
          -webkit-font-smoothing: antialiased;
          text-rendering: geometricPrecision;
        }
        `
            : ""
        }
        /* 헤더·본문·총합 셀 그리드(가로·세로). OBS 스케일에서도 선이 남도록 마지막에 적용 */
        ${
          isPillTableChrome
            ? ""
            : overlayTableCellGridCss({
                lineColor: tableGridLineColor,
                widthPx: tableGridLineWidthPx,
                headerBottomExtraPx: tableGridLineWidthPx + 1,
                /** 총합 행이 헤더와 같은 분홍 계열일 때 분홍 선이 묻히지 않게 */
                totalRowLineColor: tableLineColorRaw || "rgba(255, 255, 255, 0.72)",
                emphasizeTotalColumn: totalLineVisible,
                gridLines: tableGridLines,
                verticalLines: tableVerticalLines,
                includeOuterFrame: !tableOuterFrameFromCellGrid,
              })
        }
        ${
          !tableGridLines || tableOuterFrameFromCellGrid || isPillTableChrome
            ? ""
            : overlayTableExcelOuterEdgeRestoreCss({
                lineColor: tableGridLineColor,
                widthPx: tableGridLineWidthPx,
                headerBottomExtraPx: tableGridLineWidthPx + 1,
                totalRowLineColor: tableLineColorRaw || "rgba(255, 255, 255, 0.72)",
                gridLines: tableGridLines,
              })
        }
        ${
          isPillTableChrome
            ? `
        .overlay-root .overlay-elegant-table.excel-gold-table {
          border-radius: 0 !important;
          overflow: visible !important;
          border: none !important;
          box-shadow: none !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table thead td,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table thead td {
          background: var(--excel-header-bg, #ffc107) !important;
          /* padding-box 는 좌측 transparent border(10px)에 배경이 안 들어가 순위 헤더만 색이 달라 보임 */
          background-clip: border-box !important;
          border-top: 3px solid transparent !important;
          border-bottom: 3px solid transparent !important;
          box-shadow: none !important;
          text-shadow: ${excelTheadTextShadow} !important;
          -webkit-text-stroke: ${excelTheadStroke} !important;
          paint-order: stroke fill;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table thead td:first-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table thead td:first-child {
          border-left: 10px solid transparent !important;
          border-top-left-radius: 999px !important;
          border-bottom-left-radius: 999px !important;
          border-top-right-radius: 0 !important;
          border-bottom-right-radius: 0 !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table thead td:last-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table thead td:last-child {
          border-right: 10px solid transparent !important;
          border-top-right-radius: 999px !important;
          border-bottom-right-radius: 999px !important;
          border-top-left-radius: 0 !important;
          border-bottom-left-radius: 0 !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody td span:not(.overlay-rank-fx-colorShift):not(.overlay-rank-fx-rainbow):not(.overlay-rank-fx-glow):not(.overlay-rank-fx-sparkle),
        .overlay-root .overlay-elegant-table.excel-gold-table tbody td strong,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody td .overlay-cell-text-inner${EXCEL_RANK_FX_CSS_NOT},
        .overlay-root .overlay-elegant-table.excel-gold-table tbody td .overlay-num-cell-inner {
          text-shadow: ${tableOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableOutlineDisabled || obsStrokeDisabled ? "0" : tableStrokeCss} !important;
          paint-order: stroke fill !important;
        }
        /* 행마다 떨어진 둥근 pill: 투명 테두리로 홈을 내고 background-clip으로 채움만 둥글게 */
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(odd) td,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(even) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(odd) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(even) td {
          border-top: 3px solid transparent !important;
          border-bottom: 3px solid transparent !important;
          box-shadow: none !important;
          outline: none !important;
          background-clip: padding-box !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td:first-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row td:first-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td:first-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td:first-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td:first-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td:first-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td:first-child {
          border-left: 10px solid transparent !important;
          border-top-left-radius: 999px !important;
          border-bottom-left-radius: 999px !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td:last-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row td:last-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td:last-child,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td:last-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td:last-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td:last-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td:last-child {
          border-right: 10px solid transparent !important;
          border-top-right-radius: 999px !important;
          border-bottom-right-radius: 999px !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(odd) td,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(odd) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td {
          background: var(--excel-row-odd, rgba(255, 255, 255, 0.16)) !important;
          background-clip: padding-box !important;
          border-top: 3px solid transparent !important;
          border-bottom: 3px solid transparent !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(even) td,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row:nth-child(even) td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td {
          background: var(--excel-row-even, rgba(255, 255, 255, 0.08)) !important;
          background-clip: padding-box !important;
          border-top: 3px solid transparent !important;
          border-bottom: 3px solid transparent !important;
        }
        /* 기여도: 칸·숫자 알약 배경 제거 — 글자색만 구분 (위 contributionColorStyle) */
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td.overlay-col-contribution,
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td.overlay-col-contribution,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-row td.overlay-col-contribution,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td.overlay-col-contribution,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td.overlay-col-contribution {
          background-image: none !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td.overlay-col-contribution,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(odd) td.overlay-col-contribution {
          background: var(--excel-row-odd, rgba(255, 255, 255, 0.16)) !important;
          background-clip: padding-box !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td.overlay-col-contribution,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table.excel-zebra-table tbody tr.overlay-row:nth-child(even) td.overlay-col-contribution {
          background: var(--excel-row-even, rgba(255, 255, 255, 0.08)) !important;
          background-clip: padding-box !important;
        }
        .overlay-root .overlay-elegant-table tbody td.overlay-col-contribution .overlay-num-cell-inner,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody td.overlay-col-contribution .overlay-num-cell-inner,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr:not(.overlay-total-row) td.overlay-col-contribution .overlay-num-cell-inner {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          border-radius: 0 !important;
          border: none !important;
          outline: none !important;
          padding-left: 0 !important;
          padding-right: 0 !important;
          min-width: 0 !important;
          box-shadow: none !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-excel-placeholder {
          visibility: hidden !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-excel-placeholder td .overlay-cell-text-inner,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-excel-placeholder td .overlay-num-cell-inner {
          color: transparent !important;
          background: transparent !important;
        }
        ${
          excelGoldRankChrome
            ? EXCEL_GOLD_RANK_TEXT_COLORS.map((color, idx) => {
                const n = idx + 1;
                return `
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-excel-rank-${n}:not(.overlay-excel-placeholder) td.overlay-col-rank .overlay-cell-text-inner,
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-excel-rank-${n}:not(.overlay-excel-placeholder) td.overlay-col-name .overlay-cell-text-inner {
          color: ${color} !important;
          -webkit-text-fill-color: ${color} !important;
          text-shadow: ${tableOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableOutlineDisabled || obsStrokeDisabled ? "0" : tableStrokeCss} !important;
          paint-order: stroke fill !important;
        }`;
              }).join("")
            : ""
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-total-row td,
        .overlay-root .overlay-elegant-table.excel-gold-table .overlay-total-row td,
        .overlay-root .overlay-elegant-table.excel-gold-table tr.overlay-total-row td,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-total-row td {
          border-top: 3px solid transparent !important;
          border-bottom: 3px solid transparent !important;
          background: ${excelGoldTotalRowBg} !important;
          background-clip: padding-box !important;
          box-shadow: none !important;
          outline: none !important;
          text-shadow: ${tableOutlineShadowCss} !important;
          -webkit-text-stroke: ${tableOutlineDisabled || obsStrokeDisabled ? "0" : tableStrokeCss} !important;
          paint-order: stroke fill !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-total-row td:first-child,
        .overlay-root .overlay-elegant-table.excel-gold-table .overlay-total-row td:first-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-total-row td:first-child {
          border-left: 10px solid transparent !important;
          border-top-left-radius: 999px !important;
          border-bottom-left-radius: 999px !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-total-row td:last-child,
        .overlay-root .overlay-elegant-table.excel-gold-table .overlay-total-row td:last-child,
        body.overlay-mobile-broadcast .overlay-root .overlay-elegant-table.excel-gold-table tbody tr.overlay-total-row td:last-child {
          border-right: 10px solid transparent !important;
          border-top-right-radius: 999px !important;
          border-bottom-right-radius: 999px !important;
        }
        `
            : ""
        }
        .overlay-root .overlay-elegant-table {
          border-collapse: separate !important;
          border-spacing: 0 !important;
        }
        .overlay-root .overlay-elegant-table.excel-gold-table {
          border-spacing: 0 6px !important;
        }
      ` }} />
    );
    const goalTextColorStyle = (
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .overlay-root .overlay-goal-bar-widget .overlay-goal-bar-text {
          color: ${goalTextColor} !important;
          -webkit-text-fill-color: ${goalTextColor} !important;
          -webkit-font-smoothing: antialiased;
          text-rendering: optimizeLegibility;
          ${overlayTextSharpRender ? `text-rendering: geometricPrecision !important;` : ""}
          ${goalFontFamilyCss ? `font-family: ${goalFontFamilyCss} !important;` : ""}
        }
      `,
        }}
      />
    );
    // Preset id가 있어도 원격 상태 준비 전까지만 잠시 대기한다.
    // 준비 이후에도 preset을 못 찾으면(삭제/누락) 기본 렌더로 폴백해야 화면이 비지 않는다.
    const waitForPreset = Boolean(presetId) && !activePreset && !ready;
    if (waitForPreset) {
      return <div className="overlay-root" style={{ position: "fixed", inset: 0, background: "transparent" }} />;
    }

    return (
      <div style={viewportWrapperStyle} className={`overlay-root ${centerFixed ? "overlay-center-fixed" : ""}`}>
        {scaleStyleTag}
        {centerFixedStyle}
        {colorOverrideStyle}
        {numericNoWrapStyle}
        {tableVisualStyle}
        {contributionColorStyle}
        {goalTextColorStyle}
        {showGuide && (
          <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 9998 }}>
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, background: "rgba(0,255,200,0.4)" }} />
            <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 1, background: "rgba(0,255,200,0.2)" }} />
            <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 1, background: "rgba(0,255,200,0.2)" }} />
            <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 1, background: "rgba(0,255,200,0.2)" }} />
            <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: 1, background: "rgba(0,200,255,0.2)" }} />
            <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 1, background: "rgba(0,200,255,0.2)" }} />
            <div style={{ position: "absolute", top: 8, left: 8, color: "rgba(255,255,255,0.8)", fontSize: 12, fontFamily: "system-ui, sans-serif" }}>
              GUIDE ON — autoFit={autoFit}
            </div>
          </div>
        )}
        <div style={viewportInnerStyle} className="overlay-scale-target">
          <main className="transparent-bg no-select" style={{ ...scaledMainStyle, minHeight: FIT_H, width: FIT_W, background: "transparent" }}>
        {showMembers && (ready || isPreviewGuide || demoMode) && (
          <div className={`absolute ${listPosClass}`} style={{ maxWidth: FIT_W, maxHeight: FIT_H, minWidth: 0, ...listPosStyle }}>
            <div ref={containerRef} className="flex min-w-0 items-start gap-3" style={{ width: "fit-content", maxWidth: FIT_W }}>
              {showSideDonors && donorsSide === "left" && (
                <div style={{ width: donorsWidth }}>
                  <DonorTicker donors={donors} theme={tickerBaseTheme} fontSize={dSize} color={donorsColor} bgColor={donorsBgColor} bgOpacity={donorsBgOpacity} full={donorsFormat ? donorsFormat === "full" : currencyFull} duration={donorsSpeed} gap={donorsGap} limit={donorsLimit} unit={donorsUnit} locale={currencyLocale} />
                </div>
              )}
              <div className={`flex flex-col ${effectiveNameGrow ? "shrink-0" : "min-w-0 flex-1"}`}>
              <div
                ref={memberTableClampRef}
                className="relative overflow-visible"
                style={{
                  borderRadius: 0,
                  opacity: memberTableLayoutStable ? 1 : 0,
                }}
              >
                {showTableBgGif ? (
                  tableBgAnimated.kind === "video" ? (
                    <video
                      src={tableBgAnimated.src}
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      style={{ opacity: tableBgGifOpacity / 100, filter: `brightness(${tableBgGifBrightness}%)` }}
                      autoPlay
                      muted
                      loop
                      playsInline
                      preload="auto"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={tableBgAnimated.src}
                      alt=""
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      style={{ opacity: tableBgGifOpacity / 100, filter: `brightness(${tableBgGifBrightness}%)` }}
                      loading="eager"
                      decoding="async"
                    />
                  )
                ) : null}
                <div className="relative z-[1]">
                <div
                  className="relative"
                  style={showTableFrame ? { padding: tableFrameInsetPx } : undefined}
                >
                  {showTableFrame ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={tableFrameUrl}
                      alt=""
                      className="pointer-events-none absolute inset-0 z-0 h-full w-full object-fill"
                      style={{ opacity: tableFrameOpacity / 100 }}
                      loading="eager"
                      decoding="async"
                    />
                  ) : null}
                <div
                  className={`relative ${showTableFrame || isPillTableChrome ? "overflow-visible" : "overflow-hidden"}`}
                  style={{
                    zIndex: 2,
                    borderRadius: effectiveBorderRadius,
                    border:
                      !showTableFrame &&
                      tablePanelBorderCss &&
                      tablePanelBorderWidthCustom > 0 &&
                      (!isPillTableChrome || Boolean(tablePanelBorderColorRaw))
                        ? `${tablePanelBorderWidthCustom}px solid ${tablePanelBorderCss}`
                        : "none",
                    boxShadow: combinedPanelShadowCss,
                    padding: isPillTableChrome && !showTableFrame ? "6px 0 8px" : 0,
                    /** 알약 모드(골드/pillStyle): 큰 사각 패널 없음. 그 외 테마 또는 수동 배경색 지정 시 시트/글래스 배경 적용 */
                    backgroundColor: isPillTableChrome && !tableBgColorRaw
                      ? "transparent"
                      : effectiveTableTintAlpha <= 0
                        ? "transparent"
                        : tableBodySheetBgCss || TABLE_BROADCAST_PANEL_BG,
                    backdropFilter: showTableFrame || isPillTableChrome ? undefined : "blur(14px)",
                    WebkitBackdropFilter: showTableFrame || isPillTableChrome ? undefined : "blur(14px)",
                    overflow: showTableFrame || isPillTableChrome ? "visible" : "hidden",
                    /** translateZ(0) 는 OBS CEF에서 서브픽셀 블러를 유발 → 외부 호스트에서는 생략 */
                    ...(externalHost
                      ? {}
                      : {
                          transform: "translateZ(0)",
                          WebkitBackfaceVisibility: "hidden" as const,
                          backfaceVisibility: "hidden" as const,
                        }),
                  }}
                >
                    <div
                      ref={tableBoxRef as any}
                      className={`flex flex-row items-stretch ${excelSplitEnabled ? "overlay-split-container" : ""} ${isPillTableChrome && excelSplitEnabled ? "gap-4" : ""}`}
                      style={{
                        width: "max-content",
                        maxWidth: "100%",
                      }}
                    >
                    {memberTablePanels.map((panel, panelIdx) => (
                    <React.Fragment key={panel.key}>
                    {excelSplitEnabled && !isPillTableChrome && panelIdx > 0 && (
                      <div
                        className="overlay-split-divider self-stretch shrink-0"
                        style={{
                          width: "1px",
                          backgroundColor:
                            tablePanelBorderCss ||
                            excelMemberAccent?.panelBorder ||
                            tableGridLineColor,
                        }}
                      />
                    )}
                    <table
                      dir="ltr"
                      className={`${effectiveTableCls} overlay-elegant-table${membersThemeId === "pastel" ? " pastel-member-table" : ""}${excelMemberTableClass}${excelSplitEnabled ? " overlay-split-table" : ""}`}
                      style={{
                        fontSize: memberFontPx,
                        borderSpacing: 0,
                        borderCollapse: "separate",
                        tableLayout: "fixed",
                        overflow: isPillTableChrome ? "visible" : undefined,
                        width: `calc(${excelTableWidthCalc})`,
                        flex: "0 0 auto",
                        direction: "ltr",
                        ...excelMemberTableStyle,
                      }}
                    >
                  <colgroup>
                    {excelGridCols.map((w, idx) => (
                      <col
                        key={`excel-col-${idx}`}
                        className={idx === nameColIndex && effectiveNameGrow ? "overlay-col-name-width" : undefined}
                        style={{ width: w }}
                      />
                    ))}
                  </colgroup>
                  <thead>
                    <tr>
                      {/* 열 순서 고정: 순위 → 커스텀 → 직급 → 이름 → 후원 → 투네 → 합계 → 기여도 → 화장실 */}
                      {showRankColumn && (
                        <td className={`${effectiveHeaderCls} overlay-col-rank overlay-rank-cell text-center`}>순위</td>
                      )}
                      {showCustomColumn && (
                        <td className={`${effectiveHeaderCls} overlay-col-custom text-center`} style={{ whiteSpace: "nowrap" }}>
                          {customHeaderLabel}
                        </td>
                      )}
                      {hasRoleColumn && <td className={`${effectiveHeaderCls} overlay-col-role`} style={{ whiteSpace: "nowrap" }}>직급</td>}
                      <td className={`${effectiveHeaderCls} overlay-col-name text-center`}>이름</td>
                      {showAccountColumn && (
                        <td className={`${effectiveHeaderCls} overlay-col-account text-center`}>{accountHeaderLabel}</td>
                      )}
                      {showToonColumn && (
                        <td className={`${effectiveHeaderCls} overlay-col-toon text-center`}>{toonHeaderLabel}</td>
                      )}
                      {showCombinedColumn && (
                        <td className={`${effectiveHeaderCls} overlay-col-total text-center`}>{totalHeaderLabel}</td>
                      )}
                      {showContributionColumn && (
                        <td
                          className={`${effectiveHeaderCls} overlay-col-contribution text-center`}
                          style={{ whiteSpace: "nowrap" }}
                          title="기여도 기준. 운영비 행은 —, 총합은 운영비 제외."
                        >
                          {contributionHeaderLabel}
                        </td>
                      )}
                      {showCumulativeContributionColumn && (
                        <td
                          className={`${effectiveHeaderCls} overlay-col-cumulative-contribution text-center`}
                          style={{ whiteSpace: "nowrap" }}
                          title="전체 누적 기여도. 운영비 행은 —, 총합은 운영비 제외."
                        >
                          누적기여도
                        </td>
                      )}
                      {showRestroomColumn && (
                        <td className={`${effectiveHeaderCls} overlay-col-restroom text-center`} title="관리자「화장실 기록부」수동 기록. 후원 자동 반영 없음.">
                          {restroomHeaderLabel}
                        </td>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {panel.ranked.map((row: any, rowIdx: number) => {
                      const isPlaceholder = Boolean(row.__excelPlaceholder);
                      const m: Member = row.m;
                      const rank: number | null = row.rank;
                      if (isPlaceholder) {
                        return (
                          <tr
                            key={m.id}
                            className={`overlay-row overlay-excel-placeholder ${rowMotionEnabled ? "transition-transform will-change-transform" : ""}`}
                          >
                            {showRankColumn && (
                              <td className={`${effectiveRowCls} overlay-col-rank text-center overlay-rank-cell`}>
                                <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {showCustomColumn && (
                              <td className={`${effectiveRowCls} overlay-col-custom text-center`}>
                                <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {hasRoleColumn && (
                              <td className={`${effectiveRowCls} overlay-col-role`} style={{ whiteSpace: "nowrap" }}>
                                <span className="overlay-rank-mark">{"\u00A0"}</span>
                              </td>
                            )}
                            <td className={`${effectiveRowCls} overlay-col-name text-center ${effectiveNameCls} ${nameWrapCls}`}>
                              <span className={`overlay-cell-text-inner ${nameWrapCls}`} style={overlayCellOutlineStyle}>
                                {"\u00A0"}
                              </span>
                            </td>
                            {showAccountColumn && (
                              <td className={`${effectiveRowCls} overlay-col-account ${effectiveAccountCls} overlay-account-cell text-center`}>
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {showToonColumn && (
                              <td className={`${effectiveRowCls} overlay-col-toon ${effectiveToonCls} overlay-toon-cell text-center`}>
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {showCombinedColumn && (
                              <td className={`${effectiveRowCls} overlay-col-total text-center font-bold`}>
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {showContributionColumn && (
                              <td className={`${effectiveRowCls} overlay-col-contribution text-center font-semibold`}>
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {showCumulativeContributionColumn && (
                              <td className={`${effectiveRowCls} overlay-col-cumulative-contribution text-center font-semibold`}>
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                            {showRestroomColumn && (
                              <td className={`${effectiveRowCls} overlay-col-restroom text-center font-semibold`}>
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {"\u00A0"}
                                </span>
                              </td>
                            )}
                          </tr>
                        );
                      }

                      const donationTotal = Math.max(
                        0,
                        Math.round(Number(m.account) || 0) + Math.round(Number(m.toon) || 0)
                      );
                      const top3Row = resolveExcelRankTop3RowStyle(rank, excelRankTop3Style, { donationTotal });
                      const excelGoldRankCls =
                        isExcelGoldChrome &&
                        shouldApplyExcelRankTop3Highlight(rank, donationTotal)
                          ? ` overlay-excel-rank-${rank}`
                          : "";
                      const top3TextCls =
                        top3Row.rankCellClass ||
                        top3Row.nameCellClass ||
                        top3Row.rankCellStyle ||
                        top3Row.nameCellStyle ||
                        top3Row.gradientText
                          ? " overlay-rank-top3-text"
                          : "";
                      return (
                        <tr
                          key={m.id}
                          ref={rowMotionEnabled ? setRowRef(m.id) : undefined}
                          className={`overlay-row${excelGoldRankCls}${top3TextCls}${top3Row.rowBg ? " overlay-rank-rowbg" : ""} ${rowMotionEnabled ? "transition-transform will-change-transform" : ""} ${rowMotionEnabled && changedIds.has(m.id) ? "animate-row-flash" : ""}`}
                          style={top3Row.rowBg ? { ["--excel-rank-row-bg" as any]: top3Row.rowBg } as React.CSSProperties : undefined}
                        >
                          {showRankColumn && (
                            <td className={`${effectiveRowCls} overlay-col-rank text-center overlay-rank-cell`}>
                              {(() => {
                                const role =
                                  (memberPositionsMap[m.id] || (m.name ? memberPositionsMap[m.name] : "") || "").trim() ||
                                  getMemberRole(m).trim();
                                const isRep = !role.includes("부대표") && role.includes("대표");
                                const shouldHideRank = rank == null || (!isPongdangTable && isRep);
                                if (shouldHideRank) {
                                  return (
                                    <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                      {" "}
                                    </span>
                                  );
                                }
                                return (
                                  <span
                                    className={`overlay-cell-text-inner ${top3Row.rankCellClass || ""}`}
                                    style={mergeRankTop3TextStyle(
                                      overlayCellOutlineStyle,
                                      top3Row.gradientText,
                                      top3Row.rankCellStyle
                                    )}
                                  >
                                    {top3Row.rankLabel}
                                  </span>
                                );
                              })()}
                            </td>
                          )}
                          {showCustomColumn && (
                            <td className={`${effectiveRowCls} overlay-col-custom text-center`}>
                              {(() => {
                                const explicitMode =
                                  (effectivePreset as any)?.customCellMode ||
                                  (ready && s && (s as AppState).customCellMode) ||
                                  rawSp.get("customCellMode");
                                const isRankMode = explicitMode
                                  ? explicitMode === "rank"
                                  : Boolean(
                                      Boolean((effectivePreset as any)?.day777Calc) ||
                                      String((effectivePreset as any)?.name || "").includes("퐁당") ||
                                      (effectivePreset as any)?.theme === "excelPongdang" ||
                                      (effectivePreset as any)?.membersTheme === "excelPongdang" ||
                                      (Array.isArray(rankCustomCells) && rankCustomCells.some((c) => String(c || "").trim().length > 0))
                                    );

                                const rowRank = rank != null ? rank : null;
                                const effectiveRank =
                                  rowRank != null && rowRank >= 1
                                    ? rowRank
                                    : panelIdx === 1
                                    ? (excelSplit?.left?.length || 0) + rowIdx + 1
                                    : rowIdx + 1;

                                const rankVal = String(rankCustomCells[effectiveRank - 1] || "").trim();
                                const memberVal = String(memberCustomCellsMap[m.id] || "").trim();
                                const role =
                                  (memberPositionsMap[m.id] || (m.name ? memberPositionsMap[m.name] : "") || "").trim() ||
                                  getMemberRole(m).trim();
                                const isRep = !role.includes("부대표") && role.includes("대표");
                                const repFallback =
                                  (!rowRank && isRep && Array.isArray(rankCustomCells) && rankCustomCells.length > 0)
                                    ? String(rankCustomCells[0] || "").trim()
                                    : "";
                                const cellText = isRankMode
                                  ? (rankVal || repFallback)
                                  : (memberVal || repFallback);
                                return cellText ? (
                                  <span className="overlay-cell-text-inner font-semibold" style={overlayCellOutlineStyle}>
                                    {cellText}
                                  </span>
                                ) : (
                                  <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                    {" "}
                                  </span>
                                );
                              })()}
                            </td>
                          )}
                          {hasRoleColumn && (
                            <td
                              className={`${effectiveRowCls} overlay-col-role`}
                              style={{
                                whiteSpace: "nowrap",
                              }}
                            >
                              {getMemberRole(m) ? (
                                <span className="overlay-role-label" style={overlayCellOutlineStyle}>
                                  {getMemberRole(m)}
                                </span>
                              ) : (
                                <span className="overlay-rank-mark">{" "}</span>
                              )}
                            </td>
                          )}
                          <td className={`${effectiveRowCls} overlay-col-name text-center ${effectiveNameCls} ${nameWrapCls}`}>
                            <span
                              className={`overlay-cell-text-inner ${nameWrapCls} ${top3Row.nameCellClass || ""}`}
                              style={mergeRankTop3TextStyle(
                                overlayCellOutlineStyle,
                                top3Row.gradientText,
                                top3Row.nameCellStyle
                              )}
                            >
                              {m.name}
                            </span>
                          </td>
                          {showAccountColumn && (
                            <td className={`${effectiveRowCls} overlay-col-account ${effectiveAccountCls} overlay-account-cell text-center`}>
                              <OverlayTableNumCell
                                value={m.account}
                                format={fmt}
                                animate={rowMotionEnabled}
                                className="overlay-num-cell-inner overlay-cell-text-inner"
                                style={overlayCellOutlineStyle}
                              />
                            </td>
                          )}
                          {showToonColumn && (
                            <td className={`${effectiveRowCls} overlay-col-toon ${effectiveToonCls} overlay-toon-cell text-center`}>
                              <OverlayTableNumCell
                                value={m.toon}
                                format={fmt}
                                animate={rowMotionEnabled}
                                className="overlay-num-cell-inner overlay-cell-text-inner"
                                style={overlayCellOutlineStyle}
                              />
                            </td>
                          )}
                          {showCombinedColumn && (
                            <td className={`${effectiveRowCls} overlay-col-total text-center font-bold`}>
                              <OverlayTableNumCell
                                value={m.account + m.toon}
                                format={fmtTotalCell}
                                animate={rowMotionEnabled}
                                className="overlay-num-cell-inner overlay-cell-text-inner"
                                style={overlayCellOutlineStyle}
                              />
                            </td>
                          )}
                          {showContributionColumn && (
                            <td className={`${effectiveRowCls} overlay-col-contribution text-center font-semibold`}>
                              {isContributionExcluded(m) ? (
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  -
                                </span>
                              ) : (
                                <OverlayTableNumCell
                                  value={getDisplayedContributionValueForMember(m)}
                                  format={fmt}
                                  animate={rowMotionEnabled}
                                  allowNegative={isPongdangTable}
                                  className="overlay-num-cell-inner overlay-cell-text-inner"
                                  style={overlayCellOutlineStyle}
                                />
                              )}
                            </td>
                          )}
                          {showCumulativeContributionColumn && (
                            <td className={`${effectiveRowCls} overlay-col-cumulative-contribution text-center font-semibold`}>
                              {isContributionExcluded(m) ? (
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  -
                                </span>
                              ) : (
                                <OverlayTableNumCell
                                  value={getCumulativeContributionValueForMember(m)}
                                  format={fmt}
                                  animate={rowMotionEnabled}
                                  allowNegative={isPongdangTable}
                                  className="overlay-num-cell-inner overlay-cell-text-inner"
                                  style={overlayCellOutlineStyle}
                                />
                              )}
                            </td>
                          )}
                          {showRestroomColumn && (
                            <td className={`${effectiveRowCls} overlay-col-restroom text-center font-semibold`}>
                              {isRestroomUnlimited(getRestroomValueForMember(m)) ? (
                                <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {fmtRestroom(RESTROOM_UNLIMITED)}
                                </span>
                              ) : (
                                <OverlayTableNumCell
                                  value={getRestroomValueForMember(m)}
                                  format={fmtRestroom}
                                  animate={rowMotionEnabled}
                                  className="overlay-num-cell-inner overlay-cell-text-inner"
                                  style={overlayCellOutlineStyle}
                                />
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {panel.includePinned ? visiblePinned.map((m) => (
                      <tr
                        key={m.id + "-p"}
                        ref={rowMotionEnabled ? setRowRef(m.id + "-p") : undefined}
                        className={`overlay-row ${rowMotionEnabled ? "transition-transform will-change-transform" : ""} ${rowMotionEnabled && changedIds.has(m.id) ? "animate-row-flash" : ""}`}
                      >
                        {showRankColumn && (
                          <td className={`${effectiveRowCls} overlay-col-rank text-center overlay-rank-cell`}>
                            <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                              {" "}
                            </span>
                          </td>
                        )}
                        {showCustomColumn && (
                          <td className={`${effectiveRowCls} overlay-col-custom text-center`}>
                            {(() => {
                              const explicitMode =
                                (effectivePreset as any)?.customCellMode ||
                                (ready && s && (s as AppState).customCellMode) ||
                                rawSp.get("customCellMode");
                              const isRankMode = explicitMode
                                ? explicitMode === "rank"
                                : Boolean(
                                    Boolean((effectivePreset as any)?.day777Calc) ||
                                    String((effectivePreset as any)?.name || "").includes("퐁당") ||
                                    (effectivePreset as any)?.theme === "excelPongdang" ||
                                    (effectivePreset as any)?.membersTheme === "excelPongdang" ||
                                    (Array.isArray(rankCustomCells) && rankCustomCells.some((c) => String(c || "").trim().length > 0))
                                  );
                              const repVal = Array.isArray(rankCustomCells) && rankCustomCells.length > 0 ? String(rankCustomCells[0] || "").trim() : "";
                              const memberVal = String(memberCustomCellsMap[m.id] || "").trim();
                              const val = isRankMode ? (repVal || memberVal) : (memberVal || repVal);
                              return val ? (
                                <span className="overlay-cell-text-inner font-semibold" style={overlayCellOutlineStyle}>
                                  {val}
                                </span>
                              ) : (
                                <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                  {" "}
                                </span>
                              );
                            })()}
                          </td>
                        )}
                        {hasRoleColumn && (
                          <td className={`${effectiveRowCls} overlay-col-role`}>
                            <span className="overlay-rank-mark overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                              {" "}
                            </span>
                          </td>
                        )}
                        <td className={`${effectiveRowCls} overlay-col-name text-center ${effectiveNameCls} ${nameWrapCls}`}>
                          <span className={`overlay-cell-text-inner ${nameWrapCls}`} style={overlayCellOutlineStyle}>
                            {m.name}
                          </span>
                        </td>
                        {showAccountColumn && (
                          <td className={`${effectiveRowCls} overlay-col-account ${effectiveAccountCls} overlay-account-cell text-center`}>
                            <OverlayTableNumCell
                              value={m.account}
                              format={fmt}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showToonColumn && (
                          <td className={`${effectiveRowCls} overlay-col-toon ${effectiveToonCls} overlay-toon-cell text-center`}>
                            <OverlayTableNumCell
                              value={m.toon}
                              format={fmt}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showCombinedColumn && (
                          <td className={`${effectiveRowCls} overlay-col-total text-center font-bold`}>
                            <OverlayTableNumCell
                              value={m.account + m.toon}
                              format={fmtTotalCell}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showContributionColumn && (
                          <td className={`${effectiveRowCls} overlay-col-contribution text-center font-semibold`}>
                            <span className="overlay-num-cell-inner overlay-cell-text-inner overlay-rank-mark" style={overlayCellOutlineStyle}>
                              {" "}
                            </span>
                          </td>
                        )}
                        {showCumulativeContributionColumn && (
                          <td className={`${effectiveRowCls} overlay-col-cumulative-contribution text-center font-semibold`}>
                            <span className="overlay-num-cell-inner overlay-cell-text-inner overlay-rank-mark" style={overlayCellOutlineStyle}>
                              {" "}
                            </span>
                          </td>
                        )}
                        {showRestroomColumn && (
                          <td className={`${effectiveRowCls} overlay-col-restroom text-center font-semibold`}>
                            {isRestroomUnlimited(getRestroomValueForMember(m)) ? (
                              <span className="overlay-num-cell-inner overlay-cell-text-inner" style={overlayCellOutlineStyle}>
                                {fmtRestroom(RESTROOM_UNLIMITED)}
                              </span>
                            ) : (
                              <OverlayTableNumCell
                                value={getRestroomValueForMember(m)}
                                format={fmtRestroom}
                                animate={rowMotionEnabled}
                                className="overlay-num-cell-inner overlay-cell-text-inner"
                                style={overlayCellOutlineStyle}
                              />
                            )}
                          </td>
                        )}
                      </tr>
                    )) : null}
                    {panel.includeTotal && showTableSumRow && ready && (
                      <tr className="overlay-total-row">
                        <td className={`${overlayTotalRowCls} overlay-col-rank`} colSpan={totalLabelColSpan}>
                          총합
                        </td>
                        {showAccountColumn && (
                          <td className={`${overlayTotalRowCls} overlay-col-account overlay-account-cell text-center`}>
                            <OverlayTableNumCell
                              value={sumAccount}
                              format={fmt}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showToonColumn && (
                          <td className={`${overlayTotalRowCls} overlay-col-toon overlay-toon-cell text-center`}>
                            <OverlayTableNumCell
                              value={sumToon}
                              format={fmt}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showCombinedColumn && (
                          <td className={`${overlayTotalRowCls} overlay-col-total text-center`}>
                            <OverlayTableNumCell
                              value={sumCombined}
                              format={fmt}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showContributionColumn && showContributionSum && (
                          <td className={`${overlayTotalRowCls} overlay-col-contribution text-center`}>
                            <OverlayTableNumCell
                              value={sumContribution}
                              format={fmt}
                              animate={rowMotionEnabled}
                              allowNegative={isPongdangTable}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showContributionColumn && !showContributionSum && (
                          <td className={`${overlayTotalRowCls} overlay-col-contribution text-center`} />
                        )}
                        {showCumulativeContributionColumn && showContributionSum && (
                          <td className={`${overlayTotalRowCls} overlay-col-cumulative-contribution text-center`}>
                            <OverlayTableNumCell
                              value={sumCumulativeContribution}
                              format={fmt}
                              animate={rowMotionEnabled}
                              allowNegative={isPongdangTable}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                        {showCumulativeContributionColumn && !showContributionSum && (
                          <td className={`${overlayTotalRowCls} overlay-col-cumulative-contribution text-center`} />
                        )}
                        {showRestroomColumn && (
                          <td className={`${overlayTotalRowCls} overlay-col-restroom text-center font-semibold`}>
                            <OverlayTableNumCell
                              value={sumRestroom}
                              format={fmtRestroom}
                              animate={rowMotionEnabled}
                              className="overlay-num-cell-inner overlay-cell-text-inner"
                              style={overlayCellOutlineStyle}
                            />
                          </td>
                        )}
                      </tr>
                    )}
                  </tbody>
                </table>
                </React.Fragment>
                    ))}
                    </div>
                  </div>
                </div>
                </div>
              </div>
              {(rawSp.get("zubzub") === "1" || (Boolean(s?.zubzubSettings?.embedInMainOverlay) && isZubzubOverlayVisible)) ? (
                <ZubzubOverlayBanner
                  embedded
                  waitingItems={s?.zubzubWaitingItems}
                  claimedEvent={zubzubClaimedEvent}
                  onClearClaimedEvent={clearZubzubClaimedEvent}
                  alwaysShowWaiting={s?.zubzubSettings?.alwaysShowWaiting !== false && rawSp.get("zubzubAlways") !== "0"}
                  multiplier={
                    Math.max(
                      1,
                      Math.min(
                        10,
                        Math.round(
                          Number(s?.zubzubSettings?.multiplier) ||
                            (s?.zubzubSettings?.doubleContribution === false ? 1 : 2)
                        )
                      )
                    )
                  }
                    layoutTheme={
                      (rawSp.get("zubzubTheme") as any) ||
                      s?.zubzubSettings?.layoutTheme ||
                      "pill"
                    }
                    scale={1}
                    maxVisibleItems={Number(s?.zubzubSettings?.maxVisibleItems) || 3}
                  rollIntervalSec={Number(s?.zubzubSettings?.rollIntervalSec) || 2.5}
                  align={s?.zubzubSettings?.align || "center"}
                />
              ) : null}
              </div>
            </div>
          </div>
        )}
        {showTeamBattle && teamBattleBoard && (ready || isPreviewGuide || externalHost) && (
          <div
            className={`absolute ${posClass(teamBattleAnchor)} z-[9000]`}
            style={{ width: "min(92vw, 680px)" }}
          >
            <BattleTeamColumnBoard
              leftScore={teamBattleBoard.aScore}
              rightScore={teamBattleBoard.bScore}
              leftMemberLabel={teamBattleBoard.aNames}
              rightMemberLabel={teamBattleBoard.bNames}
              gapSuffix={teamBattleBoard.useRaw ? "원" : ""}
              timerSlot={
                matchTimerAllowed && matchTimerText ? (
                  <div
                    className={`inline-flex items-center justify-center rounded-md px-2.5 py-0.5 font-black tabular-nums text-white ring-1 ring-white/15 ${
                      matchServerTimer.paused ? "bg-neutral-700/90" : "bg-neutral-950/85"
                    } text-lg sm:text-xl`}
                  >
                    <span suppressHydrationWarning>{matchTimerText}</span>
                  </div>
                ) : null
              }
            />
          </div>
        )}
        {(showGoal || fallbackShowGoal) && (ready || isPreviewGuide || externalHost) && goal > 0 && (
          <div className={`absolute ${posClass(goalAnchor)}`}>
            <GoalBar
              current={liveGoalCurrent}
              goal={goal}
              label={goalLabel}
              width={responsiveGoalWidth}
              opacityPercent={goalOpacity}
              opacityAffectsText={goalOpacityAffectsText}
              textColor={goalTextColor}
              fontSizePx={goalFontSizePx}
              textOutlineColor={goalTextOutlineColor}
              textOutlineWidthPx={goalTextOutlineWidthPx}
              barBgColor={goalBarBgColor}
              barFillColor={goalBarFillColor}
              barGifUrl={showGoalBarGif ? goalBarGifUrl : undefined}
              barGifOpacity={goalBarGifOpacity}
              barGifBrightness={goalBarGifBrightness}
              fontFamilyCss={goalFontFamilyCss}
              animationMode={goalBarAnimationMode}
              fontWeight={goalFontWeight}
              sharpRender={overlayTextSharpRender}
              amountFormat={donorsFormat}
              locale={currencyLocale}
            />
          </div>
        )}
        {showPersonalGoal && (ready || isPreviewGuide || externalHost) && (
          renderPersonalGoal()
        )}
        {showTimer &&
          effectiveTimerAllowed &&
          (isPreviewGuide || Boolean(timerStyleForResolve) || (ready && !externalHost)) &&
          !(showTeamBattle && teamBattleBoard) && (
          <div className={`absolute ${posClass(timerAnchor)} z-[10000]`}>
            {timerDesign === "flip-countdown" ? (
              <FlipCountdownTimer
                remainingSeconds={serverTimer.remainingSeconds}
                showHours={timerShowHours}
                fontSize={timerFontSize}
                fontFamily={timerFontFamily}
                fontColor={timerFontColor}
                bgColor={timerBgColor}
                bgOpacity={timerBgOpacity}
                sharpRender={overlayTextSharpRender}
              />
            ) : timerDesign === "led-matrix" ? (
              <LedMatrixTimer
                remainingSeconds={serverTimer.remainingSeconds}
                showHours={timerShowHours}
                fontSize={timerFontSize}
                fontColor={timerFontColor}
                bgColor={timerBgColor}
                borderColor={timerBorderColor}
                bgOpacity={timerBgOpacity}
              />
            ) : isImageFrameTimerDesign(timerDesign) ? (
              <CircularImageTimer
                remainingSeconds={serverTimer.remainingSeconds}
                showHours={timerShowHours}
                design={timerDesign}
                fontSize={timerFontSize}
                fontFamily={timerFontFamily}
                fontColor={timerFontColor}
              />
            ) : (
              <Timer
                elapsed={timerText}
                fontSize={timerFontSize}
                fontFamily={timerFontFamily}
                fontColor={timerFontColor}
                bgColor={timerBgColor}
                borderColor={timerBorderColor}
                outlineColor={timerOutlineColor}
                outlineWidth={timerOutlineWidth}
                bgOpacity={timerBgOpacity}
              />
            )}
          </div>
        )}
        {showMission && (ready || isPreviewGuide) && missions.length > 0 && (
          <div className={`absolute ${posClass(externalHost ? "cc" : missionAnchor)} z-[9990] pointer-events-none`} style={{ width: fitWidthToViewport(missionWidth) }}>
            <div className="pointer-events-auto">
              {missionDisplayMode === "vertical-slot" ? (
                <MissionBoardSlot
                  missions={missions}
                  fontSize={missionFontSize}
                  themeVariant={missionThemeVariant}
                  titleText={missionTitleTextCfg}
                  visibleCount={missionVisibleCount}
                  speed={missionSpeedSec}
                  gapSize={missionGapSizePx}
                  bgOpacity={missionBgOpacityCfg}
                  bgColor={missionBgColorCfg}
                  itemColor={missionItemColorCfg}
                  titleColor={missionTitleColorCfg}
                  titleEffect={missionTitleEffectCfg}
                />
              ) : (
                <MissionBoard
                  missions={missions}
                  fontSize={missionFontSize}
                  themeVariant={missionThemeVariant}
                  titleText={missionTitleTextCfg}
                  duration={missionSpeedSec}
                  bgOpacity={missionBgOpacityCfg}
                  bgColor={missionBgColorCfg}
                  itemColor={missionItemColorCfg}
                  titleColor={missionTitleColorCfg}
                  titleEffect={missionTitleEffectCfg}
                  effect={missionEffectCfg}
                  effectHotOnly={missionEffectHotOnlyCfg}
                />
              )}
            </div>
          </div>
        )}
        {!hostObs && !rawUserId ? (
          <div className="fixed top-2 left-2 z-[9999] px-2 py-0.5 rounded bg-amber-600/90 text-white text-[11px] font-semibold shadow">
            인증 누락: 기본 계정 사용 중
          </div>
        ) : null}
        {memberRankChangeFxEnabled ? (
          <ExcelMemberRankChangeOverlay
            event={rankChangeFxEvent}
            onDone={clearRankChangeFxEvent}
            style={memberRankChangeStyle}
          />
        ) : null}
        {(rawSp.get("ticker") === "1" || Boolean(s?.tickerSettings?.enabled)) ? (
          <MarqueeTickerOverlay settings={s?.tickerSettings} />
        ) : null}
          </main>
        </div>
        {!(showMembers && (ready || isPreviewGuide || demoMode)) && (rawSp.get("zubzub") === "1" || (Boolean(s?.zubzubSettings?.embedInMainOverlay) && isZubzubOverlayVisible)) ? (
          <ZubzubOverlayBanner
            waitingItems={s?.zubzubWaitingItems}
            claimedEvent={zubzubClaimedEvent}
            onClearClaimedEvent={clearZubzubClaimedEvent}
            alwaysShowWaiting={s?.zubzubSettings?.alwaysShowWaiting !== false && rawSp.get("zubzubAlways") !== "0"}
            multiplier={
              Math.max(
                1,
                Math.min(
                  10,
                  Math.round(
                    Number(s?.zubzubSettings?.multiplier) ||
                      (s?.zubzubSettings?.doubleContribution === false ? 1 : 2)
                  )
                )
              )
            }
            layoutTheme={
              (rawSp.get("zubzubTheme") as any) ||
              s?.zubzubSettings?.layoutTheme ||
              "pill"
            }
            scale={Number(s?.zubzubSettings?.overlayScale) || 1}
            maxVisibleItems={Number(s?.zubzubSettings?.maxVisibleItems) || 3}
            rollIntervalSec={Number(s?.zubzubSettings?.rollIntervalSec) || 2.5}
            align={s?.zubzubSettings?.align || "left"}
          />
        ) : null}
      </div>
    );
  }

class OverlayErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: any) {
    // eslint-disable-next-line no-console
    console.error("[overlay-boundary] caught overlay rendering error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-transparent text-neutral-300 text-xs text-center">
          <p className="font-semibold text-neutral-200">오버레이 화면을 불러오는 중입니다...</p>
          <button
            type="button"
            className="mt-2 px-3 py-1 rounded bg-white/10 hover:bg-white/20 text-xs text-neutral-200"
            onClick={() => this.setState({ hasError: false, error: null })}
          >
            새로고침
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function OverlayPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return <div className="w-full h-full bg-transparent" />;
  }

  return (
    <OverlayErrorBoundary>
      <Suspense fallback={<div className="w-full h-full bg-transparent" />}>
        <OverlayToonationRelayHost />
        <OverlayInner />
      </Suspense>
    </OverlayErrorBoundary>
  );
}
