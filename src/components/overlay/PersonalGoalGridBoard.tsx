"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { buildOverlayCellOutlineStyle } from "@/lib/text-outline-style";
import { darkenHexColor } from "@/lib/goal-bar-style";
import {
  formatPersonalGoalProgressLabel,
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
  frameStyle: CSSProperties;
  cellBg: string;
  headerBg: string;
  headerBorder: string;
  trackBg: string;
  nameColor: string;
  achievedNameColor: string;
  achievedGlow: string;
  bannerStyle: CSSProperties;
  summaryBadgeClass: string;
};

const THEME_VISUAL_SPECS: Record<PersonalGoalThemeId, ThemeVisualSpec> = {
  classic: {
    frameStyle: {
      borderColor: "#2a2e39",
      background: "#161820",
      boxShadow: "0 8px 24px rgba(0,0,0,0.65)",
    },
    cellBg: "#101218",
    headerBg: "#12141b",
    headerBorder: "#252935",
    trackBg: "#f1f3f6",
    nameColor: "#ffffff",
    achievedNameColor: "#5ce63a",
    achievedGlow: "0 0 8px rgba(92,230,58,0.45), 0 1px 2px rgba(0,0,0,0.9)",
    bannerStyle: {
      borderColor: "#3a3f4b",
      background: "rgba(20, 23, 31, 0.95)",
      boxShadow: "0 6px 18px rgba(0,0,0,0.55)",
    },
    summaryBadgeClass: "border-emerald-400/35 bg-emerald-950/60 text-emerald-200",
  },
  darkSlate: {
    frameStyle: {
      borderColor: "#475569",
      background: "#0b0f19",
      boxShadow: "0 10px 28px rgba(0,0,0,0.72)",
    },
    cellBg: "#0f172a",
    headerBg: "#131c31",
    headerBorder: "#334155",
    trackBg: "#1e293b",
    nameColor: "#f8fafc",
    achievedNameColor: "#4ade80",
    achievedGlow: "0 0 10px rgba(74,222,128,0.55), 0 1px 2px rgba(0,0,0,0.9)",
    bannerStyle: {
      borderColor: "#475569",
      background: "rgba(15, 23, 42, 0.95)",
      boxShadow: "0 6px 20px rgba(0,0,0,0.6)",
    },
    summaryBadgeClass: "border-sky-400/40 bg-sky-950/65 text-sky-200",
  },
  neon: {
    frameStyle: {
      borderColor: "rgba(34, 211, 238, 0.65)",
      background: "#070b14",
      boxShadow: "0 0 22px rgba(34, 211, 238, 0.25), 0 8px 24px rgba(0,0,0,0.75)",
    },
    cellBg: "#0a1020",
    headerBg: "#0d152a",
    headerBorder: "rgba(34, 211, 238, 0.35)",
    trackBg: "#111827",
    nameColor: "#e0f2fe",
    achievedNameColor: "#34d399",
    achievedGlow: "0 0 12px rgba(52,211,153,0.7), 0 0 4px rgba(34,211,238,0.6)",
    bannerStyle: {
      borderColor: "rgba(34, 211, 238, 0.6)",
      background: "rgba(8, 13, 28, 0.95)",
      boxShadow: "0 0 16px rgba(34, 211, 238, 0.22), 0 6px 18px rgba(0,0,0,0.65)",
    },
    summaryBadgeClass: "border-cyan-400/50 bg-cyan-950/70 text-cyan-200",
  },
  gold: {
    frameStyle: {
      borderColor: "rgba(245, 158, 11, 0.72)",
      background: "#171208",
      boxShadow: "0 0 18px rgba(245, 158, 11, 0.22), 0 8px 24px rgba(0,0,0,0.7)",
    },
    cellBg: "#1c160a",
    headerBg: "#21190b",
    headerBorder: "rgba(245, 158, 11, 0.42)",
    trackBg: "#f9f3e3",
    nameColor: "#fef3c7",
    achievedNameColor: "#fde047",
    achievedGlow: "0 0 10px rgba(253,224,71,0.65), 0 1px 2px rgba(0,0,0,0.95)",
    bannerStyle: {
      borderColor: "rgba(245, 158, 11, 0.68)",
      background: "rgba(26, 20, 8, 0.95)",
      boxShadow: "0 0 14px rgba(245, 158, 11, 0.2), 0 6px 18px rgba(0,0,0,0.65)",
    },
    summaryBadgeClass: "border-amber-400/50 bg-amber-950/70 text-amber-200",
  },
  violet: {
    frameStyle: {
      borderColor: "rgba(168, 85, 247, 0.72)",
      background: "#160726",
      boxShadow: "0 0 20px rgba(168, 85, 247, 0.28), 0 8px 24px rgba(0,0,0,0.72)",
    },
    cellBg: "#1b0930",
    headerBg: "#230c3d",
    headerBorder: "rgba(192, 132, 252, 0.35)",
    trackBg: "#f3ecff",
    nameColor: "#f3e8ff",
    achievedNameColor: "#86efac",
    achievedGlow: "0 0 10px rgba(134,239,172,0.65), 0 1px 2px rgba(0,0,0,0.9)",
    bannerStyle: {
      borderColor: "rgba(168, 85, 247, 0.68)",
      background: "rgba(27, 9, 48, 0.95)",
      boxShadow: "0 0 16px rgba(168, 85, 247, 0.25), 0 6px 18px rgba(0,0,0,0.65)",
    },
    summaryBadgeClass: "border-purple-400/50 bg-purple-950/70 text-purple-200",
  },
  emerald: {
    frameStyle: {
      borderColor: "rgba(16, 185, 129, 0.72)",
      background: "#051b15",
      boxShadow: "0 0 18px rgba(16, 185, 129, 0.24), 0 8px 24px rgba(0,0,0,0.7)",
    },
    cellBg: "#062119",
    headerBg: "#082b21",
    headerBorder: "rgba(52, 211, 153, 0.35)",
    trackBg: "#ecfdf5",
    nameColor: "#ecfdf5",
    achievedNameColor: "#fde047",
    achievedGlow: "0 0 10px rgba(253,224,71,0.55), 0 1px 2px rgba(0,0,0,0.9)",
    bannerStyle: {
      borderColor: "rgba(16, 185, 129, 0.68)",
      background: "rgba(6, 33, 25, 0.95)",
      boxShadow: "0 0 14px rgba(16, 185, 129, 0.22), 0 6px 18px rgba(0,0,0,0.65)",
    },
    summaryBadgeClass: "border-emerald-400/50 bg-emerald-950/70 text-emerald-200",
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
  sharpRender,
}: {
  row: PersonalGoalRow;
  themeSpec: ThemeVisualSpec;
  amountFormat: PersonalGoalAmountFormat;
  animationMode: PersonalGoalAnimationMode;
  cellApproxWidth: number;
  nameFontPx: number;
  gaugeHeightPx: number;
  fontScale: number;
  sharpRender: boolean;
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

  const label = formatPersonalGoalProgressLabel(
    displayCurrent,
    row.goal,
    amountFormat
  );
  const charLen = label.length;
  const amountFontPx = (() => {
    const target = cellApproxWidth / Math.max(11, charLen * 0.63);
    return Math.max(10, Math.min(18, Math.round(target * fontScale)));
  })();
  const amountOutline: CSSProperties = buildOverlayCellOutlineStyle({
    fontSizePx: amountFontPx,
    outlineColor: "#0a0c10",
    outlineWidthPx: amountFontPx <= 12 ? 1.8 : 2.1,
    sharp: sharpRender,
  });
  const fillBg = `linear-gradient(180deg, ${lightenHexColor(row.color, 0.16)} 0%, ${row.color} 55%, ${darkenHexColor(row.color, 0.2)} 100%)`;

  return (
    <div
      className="flex min-w-0 flex-col overflow-hidden"
      style={{
        background: themeSpec.cellBg,
        boxShadow: row.achieved
          ? `inset 0 0 0 1.5px ${themeSpec.achievedNameColor}cc`
          : undefined,
      }}
    >
      {/* 상단 멤버 이름 헤더 */}
      <div
        className="flex items-center justify-center gap-1 px-1.5 py-1"
        style={{
          minHeight: Math.max(24, Math.round(nameFontPx * 1.65)),
          background: row.achieved
            ? `linear-gradient(180deg, ${themeSpec.headerBg} 0%, rgba(92,230,58,0.14) 100%)`
            : themeSpec.headerBg,
          borderBottom: `1px solid ${row.achieved ? `${themeSpec.achievedNameColor}66` : themeSpec.headerBorder}`,
        }}
      >
        <span
          className="truncate font-extrabold tracking-tight transition-transform duration-300"
          style={{
            fontSize: nameFontPx,
            lineHeight: 1.15,
            color: row.achieved ? themeSpec.achievedNameColor : themeSpec.nameColor,
            textShadow: row.achieved
              ? themeSpec.achievedGlow
              : "0 1px 2px rgba(0,0,0,0.9)",
            transform: bumped ? "scale(1.06)" : "scale(1)",
          }}
        >
          {row.name}
        </span>
      </div>

      {/* 하단 채워지는 게이지 + 현재/목표(퍼센트%) */}
      <div
        className="relative flex w-full items-center justify-center overflow-hidden"
        style={{ height: gaugeHeightPx, background: themeSpec.trackBg }}
      >
        {/* 좌->우 진행 게이지 바 */}
        <div
          className={`pg-bar-fill absolute inset-y-0 left-0 overflow-hidden transition-all duration-700 ease-out${
            showPulse && row.fillPct > 0 ? " pg-bar-pulse" : ""
          }`}
          style={{
            width: `${row.fillPct}%`,
            background: fillBg,
            boxShadow:
              row.fillPct > 0
                ? `inset 0 1px 0 rgba(255,255,255,0.45), 1px 0 8px ${row.color}88`
                : undefined,
          }}
        >
          {showSweep && row.fillPct > 0 && (
            <div
              aria-hidden
              className="pg-bar-sweep pointer-events-none absolute inset-y-0 left-0 w-[45%]"
              style={{
                background:
                  "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 50%, rgba(255,255,255,0) 100%)",
              }}
            />
          )}
          {row.fillPct > 0 && row.fillPct < 100 && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-0 w-[2px]"
              style={{
                background: "rgba(255,255,255,0.72)",
                boxShadow: "0 0 6px rgba(255,255,255,0.65)",
              }}
            />
          )}
        </div>

        {/* 후원 증가 시 순간 플래시 */}
        {bumped && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[1] bg-white/25 animate-pulse"
          />
        )}

        {/* 금액 텍스트: 현재/목표(퍼센트%) */}
        <span
          className="relative z-[2] whitespace-nowrap px-1 text-center font-black tabular-nums tracking-tighter transition-transform duration-300"
          style={{
            fontSize: amountFontPx,
            lineHeight: 1.1,
            color: "#ffffff",
            WebkitTextFillColor: "#ffffff",
            transform: bumped ? "scale(1.04)" : "scale(1)",
            ...amountOutline,
          }}
        >
          {label}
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
  const { config, rows, totalCurrent, totalGoal } = model;
  const themeSpec = THEME_VISUAL_SPECS[config.theme] || THEME_VISUAL_SPECS.classic;
  const animatedNumbers = config.animationMode !== "off";
  const displayTotalCurrent = useCountUpNumber(totalCurrent, animatedNumbers);

  const cols = Math.max(1, Math.min(12, Math.min(config.columns, Math.max(1, rows.length))));
  const boardWidth = Math.max(320, config.widthPx);
  const cellApproxWidth = boardWidth / cols;
  const nameFontPx = Math.max(
    12,
    Math.min(22, Math.round((cellApproxWidth < 135 ? 13 : 16) * fontScale))
  );
  const gaugeHeightPx = Math.max(30, Math.round(nameFontPx * 2.15));

  const titleLabel = config.titleText.trim();
  const hasTitleText = titleLabel.length > 0;
  const showSummary = config.showTitleSummary && (totalGoal > 0 || totalCurrent > 0);
  const showTitleBanner = config.titlePosition !== "hidden" && (hasTitleText || showSummary);
  const summaryText = formatPersonalGoalProgressLabel(
    displayTotalCurrent,
    totalGoal,
    config.amountFormat
  );

  const renderTitleBanner = (position: "top" | "bottom") => {
    if (!showTitleBanner || config.titlePosition !== position) return null;
    return (
      <div
        className={`flex justify-center ${position === "top" ? "mb-1.5" : "mt-1.5"}`}
      >
        <div
          className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md border px-4 py-1.5"
          style={{
            ...themeSpec.bannerStyle,
            textRendering: sharpRender ? "geometricPrecision" : "optimizeLegibility",
          }}
        >
          {hasTitleText && (
            <span
              className="font-extrabold tracking-tight text-white"
              style={{
                fontSize: Math.max(13, Math.round(nameFontPx * 0.96)),
                lineHeight: 1.25,
                ...buildOverlayCellOutlineStyle({
                  fontSizePx: nameFontPx,
                  outlineColor: "#05070b",
                  outlineWidthPx: 1.5,
                  sharp: sharpRender,
                }),
              }}
            >
              {titleLabel}
            </span>
          )}
          {showSummary && (
            <span
              className={`rounded border px-2.5 py-0.5 font-extrabold tabular-nums ${themeSpec.summaryBadgeClass}`}
              style={{
                fontSize: Math.max(12, Math.round(nameFontPx * 0.88)),
                lineHeight: 1.25,
              }}
            >
              {summaryText}
            </span>
          )}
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
        <div className="rounded-lg border border-[#353945] bg-[#12141b]/95 px-4 py-3 text-center text-sm font-semibold text-neutral-300 shadow-lg">
          표시할 멤버가 없습니다. 백오피스 멤버 관리에서 멤버를 추가하세요.
        </div>
      ) : (
        <div
          className="grid overflow-hidden rounded-[6px] border-2"
          style={{
            ...themeSpec.frameStyle,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gap: 2,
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
              sharpRender={sharpRender}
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
            filter: brightness(1.13);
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
