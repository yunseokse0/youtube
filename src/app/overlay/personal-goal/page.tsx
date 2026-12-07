"use client";

import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { AppState, Member } from "@/types";
import { getOverlayUserIdFromSearchParams } from "@/lib/overlay-params";
import { STATE_PICK_OVERLAY_DONORS } from "@/lib/state-api-pick";
import { useOverlayRemoteState } from "@/hooks/useOverlayRemoteState";
import { useOverlayViewportSize } from "@/hooks/useOverlayViewportSize";
import { clampWidthToViewport } from "@/lib/overlay-mobile-fit";
import {
  buildPersonalGoalBoardModel,
  type PersonalGoalAmountFormat,
  type PersonalGoalAnimationMode,
  type PersonalGoalBoardConfig,
  type PersonalGoalLayoutDirection,
  type PersonalGoalLayoutRows,
  type PersonalGoalMetric,
  type PersonalGoalSortMode,
  type PersonalGoalThemeId,
  type PersonalGoalTitlePosition,
  type PersonalGoalTitleSize,
} from "@/lib/personal-goal-board";
import { PersonalGoalGridBoard } from "@/components/overlay/PersonalGoalGridBoard";

const DEMO_MEMBERS: Member[] = [
  { id: "demo-1", name: "시엘", account: 1_709_300, toon: 0, contribution: 1_709_300, goal: 1_500_000 },
  { id: "demo-2", name: "박지유", account: 862_300, toon: 0, contribution: 862_300, goal: 1_500_000 },
  { id: "demo-3", name: "순탄", account: 607_000, toon: 0, contribution: 607_000, goal: 1_500_000 },
  { id: "demo-4", name: "제이", account: 300_000, toon: 0, contribution: 300_000, goal: 1_500_000 },
  { id: "demo-5", name: "리니", account: 200_000, toon: 0, contribution: 200_000, goal: 1_500_000 },
  { id: "demo-6", name: "우찌", account: 110_000, toon: 0, contribution: 110_000, goal: 1_500_000 },
  { id: "demo-7", name: "채영", account: 64_000, toon: 0, contribution: 64_000, goal: 1_500_000 },
  { id: "demo-8", name: "은슬", account: 30_500, toon: 0, contribution: 30_500, goal: 1_500_000 },
  { id: "demo-9", name: "퓨링", account: 30_000, toon: 0, contribution: 30_000, goal: 1_500_000 },
  { id: "demo-10", name: "동동", account: 30_000, toon: 0, contribution: 30_000, goal: 1_500_000 },
  { id: "demo-11", name: "잇피치", account: 30_000, toon: 0, contribution: 30_000, goal: 1_500_000 },
  { id: "demo-12", name: "여울", account: 30_000, toon: 0, contribution: 30_000, goal: 1_500_000 },
];

function PersonalGoalOverlayInner() {
  const sp = useSearchParams();
  const userId = getOverlayUserIdFromSearchParams(sp);
  const demoMode =
    sp.get("demo") === "1" || sp.get("demo") === "true" || sp.get("test") === "1";

  const { state, ready } = useOverlayRemoteState(userId, {
    enabled: !demoMode,
    statePick: STATE_PICK_OVERLAY_DONORS,
    storageDebounceMs: 0,
  });

  const viewportSize = useOverlayViewportSize();

  const configOverride = useMemo<Partial<PersonalGoalBoardConfig>>(() => {
    const out: Partial<PersonalGoalBoardConfig> = {};
    const title = sp.get("title");
    if (title !== null) out.titleText = title;

    const titlePos = (sp.get("titlePosition") || "").trim();
    if (titlePos === "top" || titlePos === "bottom" || titlePos === "hidden") {
      out.titlePosition = titlePos as PersonalGoalTitlePosition;
    }

    const titleSizeRaw = (sp.get("titleSize") || "").trim();
    if (
      titleSizeRaw === "sm" ||
      titleSizeRaw === "md" ||
      titleSizeRaw === "lg" ||
      titleSizeRaw === "xl" ||
      titleSizeRaw === "2xl"
    ) {
      out.titleSize = titleSizeRaw as PersonalGoalTitleSize;
    }

    const showSummaryRaw = (sp.get("showTitleSummary") || "").trim().toLowerCase();
    if (showSummaryRaw === "true") out.showTitleSummary = true;
    else if (showSummaryRaw === "false") out.showTitleSummary = false;

    const defaultGoalRaw = sp.get("defaultGoal");
    if (defaultGoalRaw !== null && defaultGoalRaw.trim() !== "") {
      const n = Number(defaultGoalRaw);
      if (Number.isFinite(n) && n >= 0) out.defaultGoalAmount = Math.floor(n);
    }

    const columnsRaw = sp.get("columns");
    if (columnsRaw !== null && columnsRaw.trim() !== "") {
      const n = Number(columnsRaw);
      if (Number.isFinite(n) && n >= 1) out.columns = Math.floor(n);
    }

    const rowsRaw = sp.get("rows") ?? sp.get("layoutRows");
    if (rowsRaw !== null && rowsRaw.trim() !== "") {
      const n = Math.floor(Number(rowsRaw));
      if (n === 0 || n === 1 || n === 2 || n === 3) {
        out.layoutRows = n as PersonalGoalLayoutRows;
      }
    }

    const dirRaw = (sp.get("direction") ?? sp.get("layoutDirection") ?? "").trim().toLowerCase();
    if (dirRaw === "vertical" || dirRaw === "horizontal") {
      out.layoutDirection = dirRaw as PersonalGoalLayoutDirection;
    }

    const metric = (sp.get("metric") || "").trim();
    if (
      metric === "total" ||
      metric === "account" ||
      metric === "toon" ||
      metric === "contribution"
    ) {
      out.metric = metric as PersonalGoalMetric;
    }

    const sortMode = (sp.get("sortMode") || "").trim();
    if (
      sortMode === "metric_desc" ||
      sortMode === "pct_desc" ||
      sortMode === "goal_desc" ||
      sortMode === "roster"
    ) {
      out.sortMode = sortMode as PersonalGoalSortMode;
    }

    const amountFormat = (sp.get("amountFormat") || "").trim();
    if (amountFormat === "full" || amountFormat === "short") {
      out.amountFormat = amountFormat as PersonalGoalAmountFormat;
    }

    const widthRaw = sp.get("width");
    if (widthRaw !== null && widthRaw.trim() !== "") {
      const n = Number(widthRaw);
      if (Number.isFinite(n) && n >= 320) out.widthPx = Math.floor(n);
    }

    const fromAtRaw = sp.get("fromAt");
    if (fromAtRaw !== null && fromAtRaw.trim() !== "") {
      const n = Number(fromAtRaw);
      if (Number.isFinite(n) && (n >= 0 || n === -1)) out.fromAt = Math.floor(n);
    }

    const limitRaw = sp.get("limit");
    if (limitRaw !== null && limitRaw.trim() !== "") {
      const n = Number(limitRaw);
      if (Number.isFinite(n) && n >= 0) out.limit = Math.floor(n);
    }

    const excludeOpRaw = (sp.get("excludeOperating") || "").trim().toLowerCase();
    if (excludeOpRaw === "true") out.excludeOperating = true;
    else if (excludeOpRaw === "false") out.excludeOperating = false;

    const themeParam = (sp.get("theme") || "").trim();
    if (
      themeParam === "classic" ||
      themeParam === "darkSlate" ||
      themeParam === "neon" ||
      themeParam === "gold" ||
      themeParam === "violet" ||
      themeParam === "emerald"
    ) {
      out.theme = themeParam as PersonalGoalThemeId;
    }

    const animParam = (sp.get("animation") || "").trim();
    if (
      animParam === "both" ||
      animParam === "sweep" ||
      animParam === "pulse" ||
      animParam === "off"
    ) {
      out.animationMode = animParam as PersonalGoalAnimationMode;
    }

    return out;
  }, [sp]);

  const effectiveState = useMemo<AppState | null>(() => {
    if (demoMode) {
      return {
        members: DEMO_MEMBERS,
        donors: [],
        overlaySettings: {
          personalGoalBoardV1: {
            titleText: "1등 : 식사대전 순서결정 & 추가 기여도 +3000",
            titlePosition: "bottom",
            showTitleSummary: false,
            defaultGoalAmount: 1_500_000,
            columns: 6,
            metric: "total",
            sortMode: "roster",
            amountFormat: "full",
          },
        },
      } as unknown as AppState;
    }
    return state;
  }, [demoMode, state]);

  const model = useMemo(() => {
    const built = buildPersonalGoalBoardModel(effectiveState, {
      configOverride,
    });
    const fittedWidth = clampWidthToViewport(built.config.widthPx, viewportSize.w);
    return {
      ...built,
      config: {
        ...built.config,
        widthPx: fittedWidth,
      },
    };
  }, [effectiveState, configOverride, viewportSize.w]);

  if (!demoMode && !ready) return null;

  return (
    <main className="overlay-root min-h-screen w-full bg-transparent p-3">
      <div className="mx-auto flex w-full max-w-full justify-center">
        <PersonalGoalGridBoard model={model} sharpRender />
      </div>
    </main>
  );
}

export default function PersonalGoalOverlayPage() {
  return (
    <Suspense fallback={<div className="min-h-screen w-full bg-transparent" />}>
      <PersonalGoalOverlayInner />
    </Suspense>
  );
}
