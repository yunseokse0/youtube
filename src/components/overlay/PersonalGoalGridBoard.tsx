"use client";

import type { CSSProperties } from "react";
import { buildOverlayCellOutlineStyle } from "@/lib/text-outline-style";
import { darkenHexColor } from "@/lib/goal-bar-style";
import {
  formatPersonalGoalProgressLabel,
  type PersonalGoalBoardModel,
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
    totalCurrent,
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
          className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md border border-[#3a3f4b] bg-[#14171f]/95 px-4 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.55)]"
          style={{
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
              className="rounded border border-emerald-400/35 bg-emerald-950/60 px-2.5 py-0.5 font-extrabold tabular-nums text-emerald-200"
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
          className="grid overflow-hidden rounded-[6px] border-2 border-[#2a2e39] bg-[#161820] shadow-[0_8px_24px_rgba(0,0,0,0.65)]"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gap: 2,
          }}
        >
          {rows.map((row) => {
            const label = formatPersonalGoalProgressLabel(
              row.current,
              row.goal,
              config.amountFormat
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
                key={row.id}
                className="flex min-w-0 flex-col overflow-hidden bg-[#101218]"
              >
                {/* 상단 멤버 이름 헤더 */}
                <div
                  className="flex items-center justify-center border-b border-[#252935] bg-[#12141b] px-1.5 py-1"
                  style={{ minHeight: Math.max(24, Math.round(nameFontPx * 1.65)) }}
                >
                  <span
                    className="truncate font-extrabold tracking-tight"
                    style={{
                      fontSize: nameFontPx,
                      lineHeight: 1.15,
                      color: row.achieved ? "#5ce63a" : "#ffffff",
                      textShadow: row.achieved
                        ? "0 0 8px rgba(92,230,58,0.45), 0 1px 2px rgba(0,0,0,0.9)"
                        : "0 1px 2px rgba(0,0,0,0.9)",
                    }}
                  >
                    {row.name}
                  </span>
                </div>

                {/* 하단 채워지는 게이지 + 현재/목표(퍼센트%) */}
                <div
                  className="relative flex w-full items-center justify-center overflow-hidden bg-[#f1f3f6]"
                  style={{ height: gaugeHeightPx }}
                >
                  {/* 좌->우 진행 게이지 바 */}
                  <div
                    className="absolute inset-y-0 left-0 transition-all duration-700 ease-out"
                    style={{
                      width: `${row.fillPct}%`,
                      background: fillBg,
                      boxShadow:
                        row.fillPct > 0
                          ? "inset 0 1px 0 rgba(255,255,255,0.42), 1px 0 6px rgba(0,0,0,0.28)"
                          : undefined,
                    }}
                  />

                  {/* 금액 텍스트: 현재/목표(퍼센트%) */}
                  <span
                    className="relative z-[2] whitespace-nowrap px-1 text-center font-black tabular-nums tracking-tighter"
                    style={{
                      fontSize: amountFontPx,
                      lineHeight: 1.1,
                      color: "#ffffff",
                      WebkitTextFillColor: "#ffffff",
                      ...amountOutline,
                    }}
                  >
                    {label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {renderTitleBanner("bottom")}
    </div>
  );
}
