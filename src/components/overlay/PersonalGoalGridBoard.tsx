"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { darkenHexColor } from "@/lib/goal-bar-style";
import {
  formatPersonalGoalAmount,
  resolvePersonalGoalColumnCount,
  type PersonalGoalAmountFormat,
  type PersonalGoalAnimationMode,
  type PersonalGoalBoardModel,
  type PersonalGoalRow,
  type PersonalGoalThemeId,
} from "@/lib/personal-goal-board";

function lightenHexColor(hex: string, amount = 0.14): string {
  const m = String(hex || "").trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amount));
  const g = Math.min(255, Math.round(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amount));
  const b = Math.min(255, Math.round((n & 255) + (255 - (n & 255)) * amount));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

type ThemeVisualSpec = {
  shellStyle: CSSProperties;
  cardBg: string;
  cardBorder: string;
  trackBg: string;
  trackBorder: string;
  accentColor: string;
  nameColor: string;
  achievedNameColor: string;
  achievedGlow: string;
  bannerStyle: CSSProperties;
  bannerDotColor: string;
};

const THEME_VISUAL_SPECS: Record<PersonalGoalThemeId, ThemeVisualSpec> = {
  classic: {
    shellStyle: {
      borderColor: "rgba(255, 255, 255, 0.12)",
      background: "linear-gradient(180deg, rgba(20, 23, 32, 0.92) 0%, rgba(12, 14, 20, 0.95) 100%)",
      boxShadow: "0 14px 36px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08)",
    },
    cardBg: "linear-gradient(180deg, rgba(30, 34, 46, 0.78) 0%, rgba(18, 20, 29, 0.92) 100%)",
    cardBorder: "rgba(255, 255, 255, 0.1)",
    trackBg: "rgba(7, 9, 14, 0.88)",
    trackBorder: "rgba(255, 255, 255, 0.08)",
    accentColor: "#94a3b8",
    nameColor: "#f8fafc",
    achievedNameColor: "#4ade80",
    achievedGlow: "0 0 12px rgba(74, 222, 128, 0.48)",
    bannerStyle: {
      borderColor: "rgba(255, 255, 255, 0.14)",
      background: "linear-gradient(180deg, rgba(26, 30, 42, 0.94) 0%, rgba(14, 16, 24, 0.96) 100%)",
      boxShadow: "0 8px 22px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
    },
    bannerDotColor: "#e2e8f0",
  },
  darkSlate: {
    shellStyle: {
      borderColor: "rgba(148, 163, 184, 0.22)",
      background: "linear-gradient(180deg, rgba(15, 23, 42, 0.92) 0%, rgba(8, 13, 26, 0.95) 100%)",
      boxShadow: "0 14px 36px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(148, 163, 184, 0.14)",
    },
    cardBg: "linear-gradient(180deg, rgba(24, 35, 61, 0.76) 0%, rgba(13, 20, 38, 0.92) 100%)",
    cardBorder: "rgba(148, 163, 184, 0.16)",
    trackBg: "rgba(5, 9, 19, 0.9)",
    trackBorder: "rgba(148, 163, 184, 0.12)",
    accentColor: "#38bdf8",
    nameColor: "#f1f5f9",
    achievedNameColor: "#4ade80",
    achievedGlow: "0 0 12px rgba(74, 222, 128, 0.5)",
    bannerStyle: {
      borderColor: "rgba(148, 163, 184, 0.28)",
      background: "linear-gradient(180deg, rgba(20, 30, 54, 0.94) 0%, rgba(10, 16, 32, 0.96) 100%)",
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(148, 163, 184, 0.16)",
    },
    bannerDotColor: "#38bdf8",
  },
  neon: {
    shellStyle: {
      borderColor: "rgba(34, 211, 238, 0.42)",
      background: "linear-gradient(180deg, rgba(8, 14, 28, 0.94) 0%, rgba(4, 7, 16, 0.96) 100%)",
      boxShadow: "0 0 28px rgba(34, 211, 238, 0.18), 0 14px 36px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(34, 211, 238, 0.2)",
    },
    cardBg: "linear-gradient(180deg, rgba(13, 24, 46, 0.82) 0%, rgba(7, 12, 26, 0.94) 100%)",
    cardBorder: "rgba(34, 211, 238, 0.22)",
    trackBg: "rgba(3, 6, 15, 0.92)",
    trackBorder: "rgba(34, 211, 238, 0.18)",
    accentColor: "#22d3ee",
    nameColor: "#e0f2fe",
    achievedNameColor: "#34d399",
    achievedGlow: "0 0 14px rgba(52, 211, 153, 0.68)",
    bannerStyle: {
      borderColor: "rgba(34, 211, 238, 0.45)",
      background: "linear-gradient(180deg, rgba(10, 19, 38, 0.95) 0%, rgba(5, 10, 22, 0.97) 100%)",
      boxShadow: "0 0 18px rgba(34, 211, 238, 0.2), 0 8px 22px rgba(0, 0, 0, 0.65)",
    },
    bannerDotColor: "#22d3ee",
  },
  gold: {
    shellStyle: {
      borderColor: "rgba(245, 158, 11, 0.44)",
      background: "linear-gradient(180deg, rgba(26, 19, 8, 0.94) 0%, rgba(14, 10, 4, 0.96) 100%)",
      boxShadow: "0 0 24px rgba(245, 158, 11, 0.16), 0 14px 36px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(253, 224, 71, 0.18)",
    },
    cardBg: "linear-gradient(180deg, rgba(38, 28, 11, 0.82) 0%, rgba(20, 14, 5, 0.94) 100%)",
    cardBorder: "rgba(245, 158, 11, 0.24)",
    trackBg: "rgba(10, 7, 2, 0.92)",
    trackBorder: "rgba(245, 158, 11, 0.18)",
    accentColor: "#fbbf24",
    nameColor: "#fef3c7",
    achievedNameColor: "#fde047",
    achievedGlow: "0 0 14px rgba(253, 224, 71, 0.62)",
    bannerStyle: {
      borderColor: "rgba(245, 158, 11, 0.48)",
      background: "linear-gradient(180deg, rgba(32, 23, 9, 0.95) 0%, rgba(18, 13, 5, 0.97) 100%)",
      boxShadow: "0 0 16px rgba(245, 158, 11, 0.18), 0 8px 22px rgba(0, 0, 0, 0.65)",
    },
    bannerDotColor: "#fbbf24",
  },
  violet: {
    shellStyle: {
      borderColor: "rgba(192, 132, 252, 0.38)",
      background: "linear-gradient(180deg, rgba(25, 11, 44, 0.94) 0%, rgba(13, 6, 24, 0.96) 100%)",
      boxShadow: "0 0 26px rgba(168, 85, 247, 0.2), 0 14px 36px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(216, 180, 254, 0.16)",
    },
    cardBg: "linear-gradient(180deg, rgba(38, 16, 66, 0.8) 0%, rgba(20, 8, 36, 0.94) 100%)",
    cardBorder: "rgba(192, 132, 252, 0.22)",
    trackBg: "rgba(10, 4, 20, 0.92)",
    trackBorder: "rgba(192, 132, 252, 0.18)",
    accentColor: "#c084fc",
    nameColor: "#f5f3ff",
    achievedNameColor: "#86efac",
    achievedGlow: "0 0 14px rgba(134, 239, 172, 0.6)",
    bannerStyle: {
      borderColor: "rgba(192, 132, 252, 0.44)",
      background: "linear-gradient(180deg, rgba(32, 13, 56, 0.95) 0%, rgba(17, 7, 31, 0.97) 100%)",
      boxShadow: "0 0 18px rgba(168, 85, 247, 0.22), 0 8px 22px rgba(0, 0, 0, 0.65)",
    },
    bannerDotColor: "#c084fc",
  },
  emerald: {
    shellStyle: {
      borderColor: "rgba(52, 211, 153, 0.4)",
      background: "linear-gradient(180deg, rgba(6, 28, 21, 0.94) 0%, rgba(3, 15, 11, 0.96) 100%)",
      boxShadow: "0 0 24px rgba(16, 185, 129, 0.18), 0 14px 36px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(110, 231, 183, 0.16)",
    },
    cardBg: "linear-gradient(180deg, rgba(9, 42, 31, 0.8) 0%, rgba(5, 23, 17, 0.94) 100%)",
    cardBorder: "rgba(52, 211, 153, 0.22)",
    trackBg: "rgba(2, 12, 9, 0.92)",
    trackBorder: "rgba(52, 211, 153, 0.18)",
    accentColor: "#34d399",
    nameColor: "#ecfdf5",
    achievedNameColor: "#fde047",
    achievedGlow: "0 0 14px rgba(253, 224, 71, 0.56)",
    bannerStyle: {
      borderColor: "rgba(52, 211, 153, 0.44)",
      background: "linear-gradient(180deg, rgba(8, 36, 27, 0.95) 0%, rgba(4, 19, 14, 0.97) 100%)",
      boxShadow: "0 0 16px rgba(16, 185, 129, 0.2), 0 8px 22px rgba(0, 0, 0, 0.65)",
    },
    bannerDotColor: "#34d399",
  },
};

function useCountUpNumber(value: number, enabled: boolean, durationMs = 550): number {
  const [display, setDisplay] = useState(value);
  const rafRef = useRef<number | null>(null);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    if (!enabled) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }
    const from = prevRef.current;
    const to = value;
    prevRef.current = to;
    if (Math.abs(to - from) < 1) {
      setDisplay(to);
      return;
    }
    const startAt = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - startAt) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [value, enabled, durationMs]);

  return display;
}

function PersonalGoalGaugeCell({
  row,
  themeSpec,
  amountFormat,
  animationMode,
  cellApproxWidth,
  nameFontPx,
  gaugeHeightPx,
  fontScale,
  compactCard,
}: {
  row: PersonalGoalRow;
  themeSpec: ThemeVisualSpec;
  amountFormat: PersonalGoalAmountFormat;
  animationMode: PersonalGoalAnimationMode;
  cellApproxWidth: number;
  nameFontPx: number;
  gaugeHeightPx: number;
  fontScale: number;
  compactCard: boolean;
}) {
  const animatedNumbers = animationMode !== "off";
  const showSweep = animationMode === "sweep" || animationMode === "both";
  const showPulse = animationMode === "pulse" || animationMode === "both";

  const displayCurrent = useCountUpNumber(row.current, animatedNumbers);
  const prevCurrentRef = useRef(row.current);
  const [bumped, setBumped] = useState(false);

  useEffect(() => {
    if (row.current > prevCurrentRef.current && animatedNumbers) {
      setBumped(true);
      const t = window.setTimeout(() => setBumped(false), 650);
      prevCurrentRef.current = row.current;
      return () => window.clearTimeout(t);
    }
    prevCurrentRef.current = row.current;
  }, [row.current, animatedNumbers]);

  const pctRounded = row.goal > 0 ? Math.max(0, Math.round(row.rawPct)) : 0;
  const amountLabel =
    row.goal > 0
      ? `${formatPersonalGoalAmount(displayCurrent, amountFormat)} / ${formatPersonalGoalAmount(row.goal, amountFormat)}`
      : displayCurrent > 0
        ? formatPersonalGoalAmount(displayCurrent, amountFormat)
        : "목표 미설정";

  const charLen = amountLabel.length;
  const amountFontPx = (() => {
    const innerWidth = Math.max(90, cellApproxWidth - (compactCard ? 16 : 22));
    const target = innerWidth / Math.max(9.5, charLen * 0.56);
    return Math.max(10, Math.min(14, Math.round(target * fontScale)));
  })();

  const fillBg = `linear-gradient(90deg, ${darkenHexColor(row.color, 0.16)} 0%, ${row.color} 55%, ${lightenHexColor(row.color, 0.2)} 100%)`;
  const hasProgress = row.fillPct > 0;

  return (
    <div
      className="relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border transition-all duration-300"
      style={{
        padding: compactCard ? "7px 8px" : "8px 10px",
        gap: compactCard ? 6 : 7,
        background: themeSpec.cardBg,
        borderColor: row.achieved
          ? `${themeSpec.achievedNameColor}b8`
          : bumped
            ? `${row.color}cc`
            : themeSpec.cardBorder,
        boxShadow: row.achieved
          ? `0 0 16px ${themeSpec.achievedNameColor}30, inset 0 1px 0 rgba(255,255,255,0.12)`
          : "inset 0 1px 0 rgba(255,255,255,0.08), 0 4px 12px rgba(0,0,0,0.32)",
      }}
    >
      {/* 상단 포인트 라인 (멤버 컬러) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{
          background: row.achieved
            ? `linear-gradient(90deg, transparent 0%, ${themeSpec.achievedNameColor} 50%, transparent 100%)`
            : `linear-gradient(90deg, transparent 0%, ${row.color}cc 50%, transparent 100%)`,
          opacity: row.achieved || hasProgress ? 0.95 : 0.45,
        }}
      />

      {/* 상단: 멤버 이름 + 달성률(%) 배지 */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              background: row.achieved ? themeSpec.achievedNameColor : row.color,
              boxShadow: row.achieved
                ? `0 0 8px ${themeSpec.achievedNameColor}`
                : `0 0 6px ${row.color}99`,
            }}
          />
          <span
            className="truncate font-bold tracking-tight transition-transform duration-300"
            style={{
              fontSize: nameFontPx,
              lineHeight: 1.2,
              color: row.achieved ? themeSpec.achievedNameColor : themeSpec.nameColor,
              textShadow: row.achieved
                ? themeSpec.achievedGlow
                : "0 1px 2px rgba(0,0,0,0.65)",
              transform: bumped ? "scale(1.04)" : "scale(1)",
            }}
          >
            {row.name}
          </span>
        </div>

        <span
          className="shrink-0 rounded-full border px-2 py-0.5 font-extrabold tabular-nums leading-none"
          style={{
            fontSize: Math.max(10, Math.round(nameFontPx * 0.76)),
            borderColor: row.achieved
              ? `${themeSpec.achievedNameColor}77`
              : hasProgress
                ? `${row.color}66`
                : "rgba(255,255,255,0.1)",
            background: row.achieved
              ? "rgba(34, 197, 94, 0.16)"
              : hasProgress
                ? `${row.color}24`
                : "rgba(255,255,255,0.05)",
            color: row.achieved
              ? themeSpec.achievedNameColor
              : hasProgress
                ? lightenHexColor(row.color, 0.42)
                : "rgba(255,255,255,0.52)",
          }}
        >
          {row.goal > 0 ? (row.achieved ? `✓ ${pctRounded}%` : `${pctRounded}%`) : "-"}
        </span>
      </div>

      {/* 하단: 다크 인셋 게이지 트랙 + 진행 바 + 현재 / 목표 */}
      <div
        className="relative flex w-full items-center justify-center overflow-hidden rounded-lg border"
        style={{
          height: gaugeHeightPx,
          background: themeSpec.trackBg,
          borderColor: themeSpec.trackBorder,
          boxShadow: "inset 0 2px 5px rgba(0, 0, 0, 0.72)",
        }}
      >
        {/* 좌->우 진행 게이지 바 */}
        <div
          className={`pg-bar-fill absolute inset-y-0 left-0 overflow-hidden rounded-[6px] transition-all duration-700 ease-out${
            showPulse && hasProgress ? " pg-bar-pulse" : ""
          }`}
          style={{
            width: `${row.fillPct}%`,
            background: fillBg,
            boxShadow: hasProgress
              ? `inset 0 1px 0 rgba(255,255,255,0.38), 0 0 12px ${row.color}70`
              : undefined,
          }}
        >
          {showSweep && hasProgress && (
            <div
              aria-hidden
              className="pg-bar-sweep pointer-events-none absolute inset-y-0 left-0 w-[45%]"
              style={{
                background:
                  "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.38) 50%, rgba(255,255,255,0) 100%)",
              }}
            />
          )}
          {row.fillPct > 0 && row.fillPct < 100 && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-0 w-[2px]"
              style={{
                background: "rgba(255,255,255,0.82)",
                boxShadow: "0 0 6px rgba(255,255,255,0.7)",
              }}
            />
          )}
        </div>

        {/* 후원 증가 시 순간 플래시 */}
        {bumped && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[1] bg-white/20 animate-pulse"
          />
        )}

        {/* 금액 텍스트: 현재 / 목표 */}
        <span
          className="relative z-[2] whitespace-nowrap px-2 text-center font-bold tabular-nums tracking-tight transition-transform duration-300"
          style={{
            fontSize: amountFontPx,
            lineHeight: 1.1,
            color: row.goal === 0 && displayCurrent === 0 ? "rgba(255,255,255,0.44)" : "#ffffff",
            textShadow:
              row.goal === 0 && displayCurrent === 0
                ? "none"
                : "0 1px 2px rgba(0, 0, 0, 0.95), 0 0 6px rgba(0, 0, 0, 0.72)",
            transform: bumped ? "scale(1.03)" : "scale(1)",
          }}
        >
          {amountLabel}
        </span>
      </div>
    </div>
  );
}

export function PersonalGoalGridBoard({
  model,
  sharpRender = true,
  fontScale = 1,
}: {
  model: PersonalGoalBoardModel;
  sharpRender?: boolean;
  fontScale?: number;
}) {
  const { config, rows } = model;
  const themeSpec = THEME_VISUAL_SPECS[config.theme] || THEME_VISUAL_SPECS.classic;

  const cols = resolvePersonalGoalColumnCount(rows.length, config);
  const isVertical = config.layoutDirection === "vertical";
  const verticalRowCount = isVertical ? Math.max(1, Math.ceil(rows.length / cols)) : 0;
  const boardWidth = Math.max(320, config.widthPx);
  const compactCard = cols >= 8 || boardWidth / cols < 145;
  const gridGapPx = compactCard ? 6 : 8;
  const shellPadPx = compactCard ? 7 : 9;
  const cellApproxWidth =
    (boardWidth - shellPadPx * 2 - gridGapPx * Math.max(0, cols - 1)) / cols;
  const nameFontPx = Math.max(
    12,
    Math.min(17, Math.round((cellApproxWidth < 140 ? 12.5 : 14) * fontScale))
  );
  const gaugeHeightPx = Math.max(24, Math.min(30, Math.round(nameFontPx * 1.85)));

  const titleLabel = config.titleText.trim();
  const showTitleBanner = config.titlePosition !== "hidden" && titleLabel.length > 0;
  const titleSizeSpec = (() => {
    switch (config.titleSize) {
      case "md":
        return {
          fontSize: Math.max(15, Math.round(18 * fontScale)),
          pillPadClass: "px-5 py-1.5 gap-2.5",
          dotClass: "h-2.5 w-2.5",
        };
      case "lg":
        return {
          fontSize: Math.max(18, Math.round(24 * fontScale)),
          pillPadClass: "px-6 py-2 gap-3",
          dotClass: "h-3 w-3",
        };
      case "xl":
        return {
          fontSize: Math.max(22, Math.round(30 * fontScale)),
          pillPadClass: "px-7 py-2.5 gap-3.5",
          dotClass: "h-3.5 w-3.5",
        };
      case "2xl":
        return {
          fontSize: Math.max(26, Math.round(36 * fontScale)),
          pillPadClass: "px-8 py-3 gap-4",
          dotClass: "h-4 w-4",
        };
      default:
        return {
          fontSize: Math.max(12, Math.round(nameFontPx * 0.94)),
          pillPadClass: "px-4 py-1 gap-2",
          dotClass: "h-2 w-2",
        };
    }
  })();

  const renderTitleBanner = (position: "top" | "bottom") => {
    if (!showTitleBanner || config.titlePosition !== position) return null;
    return (
      <div
        className={`flex justify-center ${position === "top" ? "mb-2" : "mt-2"}`}
      >
        <div
          className={`inline-flex max-w-full items-center rounded-full border backdrop-blur-md ${titleSizeSpec.pillPadClass}`}
          style={{
            ...themeSpec.bannerStyle,
            textRendering: sharpRender ? "geometricPrecision" : "optimizeLegibility",
          }}
        >
          <span
            aria-hidden
            className={`${titleSizeSpec.dotClass} shrink-0 rounded-full`}
            style={{
              background: themeSpec.bannerDotColor,
              boxShadow: `0 0 8px ${themeSpec.bannerDotColor}`,
            }}
          />
          <span
            className="truncate font-bold tracking-tight text-white/95"
            style={{
              fontSize: titleSizeSpec.fontSize,
              lineHeight: 1.25,
              textShadow: "0 1px 3px rgba(0, 0, 0, 0.85)",
            }}
          >
            {titleLabel}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      className="personal-goal-grid-board select-none"
      style={{ width: boardWidth, maxWidth: "100%" }}
    >
      {renderTitleBanner("top")}

      {rows.length === 0 ? (
        <div
          className="rounded-2xl border px-4 py-3 text-center text-sm font-semibold text-neutral-300 backdrop-blur-md"
          style={themeSpec.shellStyle}
        >
          표시할 항목이 없습니다. 멤버 참여를 켜거나 자유 항목을 추가하세요.
        </div>
      ) : (
        <div
          className="grid rounded-2xl border backdrop-blur-md"
          style={{
            ...themeSpec.shellStyle,
            padding: shellPadPx,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            ...(isVertical && cols > 1
              ? {
                  gridAutoFlow: "column",
                  gridTemplateRows: `repeat(${verticalRowCount}, minmax(0, 1fr))`,
                }
              : {}),
            gap: gridGapPx,
          }}
        >
          {rows.map((row) => (
            <PersonalGoalGaugeCell
              key={row.id}
              row={row}
              themeSpec={themeSpec}
              amountFormat={config.amountFormat}
              animationMode={config.animationMode}
              cellApproxWidth={cellApproxWidth}
              nameFontPx={nameFontPx}
              gaugeHeightPx={gaugeHeightPx}
              fontScale={fontScale}
              compactCard={compactCard}
            />
          ))}
        </div>
      )}

      {renderTitleBanner("bottom")}

      <style jsx global>{`
        @keyframes pg-sweep-move {
          0% {
            transform: translateX(-120%);
          }
          100% {
            transform: translateX(340%);
          }
        }
        @keyframes pg-pulse-glow {
          0%,
          100% {
            filter: brightness(1);
          }
          50% {
            filter: brightness(1.12);
          }
        }
        .pg-bar-sweep {
          animation: pg-sweep-move 3.4s linear infinite;
        }
        .pg-bar-pulse {
          animation: pg-pulse-glow 2.8s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .pg-bar-sweep,
          .pg-bar-pulse {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}
