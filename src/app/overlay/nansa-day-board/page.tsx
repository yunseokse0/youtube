"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  buildTableBorderGlowBoxShadow,
  isExcelGoldTableTheme,
  resolveExcelMemberTableAccent,
  resolveTableThemeHeaderBgCss,
  resolveTableThemePanelBorderCss,
  resolveTableThemeRowStripeCss,
} from "@/lib/excel-member-table-theme";
import { normalizeNansaDayLedger } from "@/lib/nansa-day";
import { useSSEConnection } from "@/lib/sse-client";
import {
  buildBroadcastTextOutlineShadowCss,
  DEFAULT_OVERLAY_TEXT_OUTLINE_COLOR,
} from "@/lib/text-outline-style";
import type { NansaDayState } from "@/types";

type EligibleMember = { id: string; name: string };

type ExcelPresetTheme = {
  id: string;
  name: string;
  theme: string;
  membersTheme: string;
  tablePill?: boolean;
  pillStyle?: boolean;
  tableDesign?: string;
  tableBgColor?: string;
  tableBgOpacity?: string;
  tableHeaderBgColor?: string;
  tableHeaderTextColor?: string;
  tableTextColor?: string;
  tableLineColor?: string;
  tablePanelBorderColor?: string;
  tableRowEvenBg?: string;
  tableRowOddBg?: string;
  tableBorderGlow?: string;
  tableBorderGlowColor?: string;
  tableBorderRadius?: string;
  tableGridLines?: boolean;
  tableFontWeight?: string;
  tableTextOutlineColor?: string;
  tableTextOutlineWidth?: string;
  tableHeaderTextOutlineColor?: string;
  tableHeaderTextOutlineWidth?: string;
};

function NansaDayBoardInner() {
  const sp = useSearchParams();
  const userId = (sp.get("u") || "").trim();
  const presetIdParam = (sp.get("p") || "").trim();
  const urlThemeParam = (sp.get("membersTheme") || sp.get("theme") || "").trim();
  const urlPillParam = sp.get("pillStyle") ?? sp.get("tablePill") ?? sp.get("pill");
  const rawMaxWidth = Number.parseInt(sp.get("maxWidth") || sp.get("w") || "", 10);
  const boardMaxWidth = Number.isFinite(rawMaxWidth)
    ? Math.max(280, Math.min(960, rawMaxWidth))
    : 480;

  const [nansaDay, setNansaDay] = useState<NansaDayState | null>(null);
  const [members, setMembers] = useState<EligibleMember[]>([]);
  const [excelPreset, setExcelPreset] = useState<ExcelPresetTheme | null>(null);

  const loadData = useCallback(async () => {
    if (!userId) return;
    try {
      const q = new URLSearchParams({ u: userId });
      if (presetIdParam) q.set("p", presetIdParam);
      const res = await fetch(`/api/nansa-day?${q.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) return;
      if (data.nansaDay) setNansaDay(data.nansaDay);
      if (Array.isArray(data.eligibleMembers)) setMembers(data.eligibleMembers);
      if ("excelPreset" in data) setExcelPreset(data.excelPreset || null);
    } catch {
      /* noop */
    }
  }, [userId, presetIdParam]);

  useEffect(() => {
    void loadData();
    const id = window.setInterval(() => void loadData(), 8000);
    return () => window.clearInterval(id);
  }, [loadData]);

  const onSSE = useCallback(
    (incoming: unknown) => {
      const msg = incoming as { type?: string; userId?: string; nansaDay?: NansaDayState };
      if (!msg) return;
      if (msg.type === "state_updated") {
        void loadData();
        return;
      }
      if (msg.userId && msg.userId !== userId) return;
      if (msg.type === "nansa_day_updated" && msg.nansaDay) {
        setNansaDay(msg.nansaDay);
      }
    },
    [userId, loadData]
  );
  useSSEConnection(onSSE);

  const rows = useMemo(() => {
    const stats = nansaDay?.memberStats || {};
    return members.map((m) => {
      const l = normalizeNansaDayLedger(stats[m.id]);
      return {
        id: m.id,
        name: m.name,
        bullets: l.bullets,
        prizeWon: l.prizeWon,
        penaltyWon: l.penaltyWon,
      };
    });
  }, [members, nansaDay?.memberStats]);

  const themeStyle = useMemo(() => {
    const presetMembersTheme =
      excelPreset?.membersTheme && excelPreset.membersTheme !== "auto"
        ? excelPreset.membersTheme
        : "";
    const themeId =
      urlThemeParam || presetMembersTheme || excelPreset?.theme || "default";
    const accent = resolveExcelMemberTableAccent(themeId);
    const isGold = isExcelGoldTableTheme(themeId);

    const pillFromUrl =
      urlPillParam !== null
        ? urlPillParam.toLowerCase() === "true" ||
          urlPillParam === "1" ||
          urlPillParam.toLowerCase() === "pill"
        : undefined;
    const pillFromPreset =
      excelPreset?.tablePill ??
      excelPreset?.pillStyle ??
      (excelPreset?.tableDesign === "pill" ? true : undefined);
    const isPill = pillFromUrl !== undefined ? pillFromUrl : pillFromPreset !== undefined ? pillFromPreset : isGold;

    const headerBg =
      (excelPreset?.tableHeaderBgColor || "").trim() ||
      resolveTableThemeHeaderBgCss(themeId);
    const headerText =
      (excelPreset?.tableHeaderTextColor || "").trim() ||
      accent?.headerText ||
      "#ffffff";
    const panelBorder =
      (excelPreset?.tablePanelBorderColor || "").trim() ||
      (excelPreset?.tableLineColor || "").trim() ||
      accent?.panelBorder ||
      resolveTableThemePanelBorderCss(themeId) ||
      "rgba(255,255,255,0.14)";
    const lineColor =
      (excelPreset?.tableLineColor || "").trim() ||
      (excelPreset?.tablePanelBorderColor || "").trim() ||
      accent?.headerBorder ||
      "rgba(255,255,255,0.10)";

    const rawEven =
      (excelPreset?.tableRowEvenBg || "").trim() ||
      resolveTableThemeRowStripeCss(themeId, "even");
    const rawOdd =
      (excelPreset?.tableRowOddBg || "").trim() ||
      resolveTableThemeRowStripeCss(themeId, "odd");
    const rowEvenBg =
      isPill && (!rawEven || rawEven === "transparent")
        ? "rgba(255, 255, 255, 0.08)"
        : !rawEven || rawEven === "transparent"
        ? "rgba(255, 255, 255, 0.03)"
        : rawEven;
    const rowOddBg =
      isPill && (!rawOdd || rawOdd === "transparent")
        ? "rgba(255, 255, 255, 0.16)"
        : !rawOdd || rawOdd === "transparent"
        ? "rgba(0, 0, 0, 0.18)"
        : rawOdd;

    const glowMode =
      excelPreset?.tableBorderGlow && excelPreset.tableBorderGlow !== "none"
        ? excelPreset.tableBorderGlow
        : themeId === "excelViolet"
        ? "neon"
        : "none";
    const glowColor =
      (excelPreset?.tableBorderGlowColor || "").trim() ||
      panelBorder ||
      (themeId === "excelViolet" ? "#a855f7" : "");
    const glowShadow = buildTableBorderGlowBoxShadow(
      glowColor,
      glowMode as "none" | "soft" | "neon" | "double"
    );

    const parsedRadius = Number.parseInt(excelPreset?.tableBorderRadius || "", 10);
    const borderRadius = Number.isFinite(parsedRadius)
      ? Math.max(0, Math.min(32, parsedRadius))
      : isPill
      ? 12
      : 14;

    const panelBg =
      (excelPreset?.tableBgColor || "").trim() ||
      (isPill ? "transparent" : "rgba(12, 14, 24, 0.86)");
    const textColor = (excelPreset?.tableTextColor || "").trim() || "#ffffff";
    const fontWeight = Number.parseInt(excelPreset?.tableFontWeight || "", 10) || 700;
    const bulletColor = "#ffffff";

    const rawBodyOutlineWidth = Number.parseFloat((excelPreset?.tableTextOutlineWidth || "").trim());
    const bodyOutlineWidthPx = Number.isFinite(rawBodyOutlineWidth)
      ? Math.max(0, Math.min(6, rawBodyOutlineWidth))
      : 1.5;
    const bodyOutlineColor =
      (excelPreset?.tableTextOutlineColor || "").trim() || DEFAULT_OVERLAY_TEXT_OUTLINE_COLOR;
    const bodyTextShadow =
      bodyOutlineWidthPx === 0
        ? "none"
        : buildBroadcastTextOutlineShadowCss({
            outlineColor: bodyOutlineColor,
            outlineWidthPx: bodyOutlineWidthPx,
            sharp: true,
          }) || "0 1px 2px rgba(0,0,0,0.9)";

    const rawHeaderOutlineWidth = Number.parseFloat(
      (excelPreset?.tableHeaderTextOutlineWidth || "").trim()
    );
    const headerOutlineWidthPx = Number.isFinite(rawHeaderOutlineWidth)
      ? Math.max(0, Math.min(6, rawHeaderOutlineWidth))
      : bodyOutlineWidthPx;
    const headerOutlineColor =
      (excelPreset?.tableHeaderTextOutlineColor || "").trim() || bodyOutlineColor;
    const headerTextShadow =
      headerOutlineWidthPx === 0
        ? "none"
        : buildBroadcastTextOutlineShadowCss({
            outlineColor: headerOutlineColor,
            outlineWidthPx: headerOutlineWidthPx,
            sharp: true,
          }) || bodyTextShadow;

    return {
      themeId,
      isPill,
      headerBg,
      headerText,
      panelBorder,
      lineColor,
      rowEvenBg,
      rowOddBg,
      glowShadow,
      borderRadius,
      panelBg,
      textColor,
      fontWeight,
      bulletColor,
      bodyTextShadow,
      headerTextShadow,
      gridLines: excelPreset?.tableGridLines !== false,
      panelShadow: accent?.panelShadow || "0 8px 32px rgba(0,0,0,0.37)",
    };
  }, [excelPreset, urlThemeParam, urlPillParam]);

  const hasLargeWon = useMemo(
    () => rows.some((r) => r.prizeWon >= 10_000_000 || r.penaltyWon >= 10_000_000),
    [rows]
  );

  if (!userId) return null;

  return (
    <div className="min-h-screen w-full bg-transparent p-4 select-none">
      <div
        className="mx-auto w-full"
        style={
          themeStyle.isPill && !excelPreset?.tableBgColor
            ? { backgroundColor: "transparent", padding: "6px 0 8px", maxWidth: boardMaxWidth }
            : {
                maxWidth: boardMaxWidth,
                backgroundColor: themeStyle.panelBg,
                borderRadius: themeStyle.borderRadius,
                border: `1px solid ${themeStyle.panelBorder}`,
                boxShadow: themeStyle.glowShadow || themeStyle.panelShadow,
                backdropFilter: "blur(14px)",
                WebkitBackdropFilter: "blur(14px)",
                overflow: "hidden",
              }
        }
      >
        {themeStyle.isPill ? (
          <div className="space-y-1.5">
            {/* 알약 스타일 헤더 */}
            <div
              className="grid grid-cols-[0.8fr_0.65fr_1.275fr_1.275fr] gap-1.5 items-center px-3 py-2 text-xs font-extrabold tracking-tight"
              style={{
                backgroundColor: themeStyle.headerBg,
                color: themeStyle.headerText,
                borderRadius: 9999,
                border: `1px solid ${themeStyle.lineColor}`,
                textShadow: themeStyle.headerTextShadow,
              }}
            >
              <div className="text-left">이름</div>
              <div className="text-center whitespace-nowrap">총알갯수</div>
              <div className="text-center whitespace-nowrap">상금</div>
              <div className="text-center whitespace-nowrap">벌금</div>
            </div>
            {/* 알약 스타일 멤버 행 */}
            {rows.map((r, idx) => (
              <div
                key={r.id}
                className={`grid grid-cols-[0.8fr_0.65fr_1.275fr_1.275fr] gap-1.5 items-center px-3 py-2 ${hasLargeWon ? "text-xs" : "text-sm"}`}
                style={{
                  backgroundColor: idx % 2 === 0 ? themeStyle.rowEvenBg : themeStyle.rowOddBg,
                  color: themeStyle.textColor,
                  fontWeight: themeStyle.fontWeight,
                  borderRadius: 9999,
                  border: `1px solid ${themeStyle.lineColor}`,
                  textShadow: themeStyle.bodyTextShadow,
                }}
              >
                <div className="text-left truncate">{r.name}</div>
                <div className="text-center font-black tabular-nums whitespace-nowrap" style={{ color: themeStyle.bulletColor }}>
                  {r.bullets}발
                </div>
                <div className="text-center font-bold text-emerald-300 tabular-nums whitespace-nowrap">
                  {r.prizeWon > 0 ? `+${r.prizeWon.toLocaleString("ko-KR")}원` : "0원"}
                </div>
                <div className="text-center font-bold text-rose-400 tabular-nums whitespace-nowrap">
                  {r.penaltyWon > 0 ? `-${r.penaltyWon.toLocaleString("ko-KR")}원` : "0원"}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <table className={`w-full table-fixed border-collapse ${hasLargeWon ? "text-xs" : "text-sm"}`} style={{ color: themeStyle.textColor }}>
            <colgroup>
              <col style={{ width: "20%" }} />
              <col style={{ width: "16%" }} />
              <col style={{ width: "32%" }} />
              <col style={{ width: "32%" }} />
            </colgroup>
            <thead>
              <tr
                className="text-xs font-extrabold"
                style={{
                  backgroundColor: themeStyle.headerBg,
                  color: themeStyle.headerText,
                  borderBottom: `1px solid ${themeStyle.lineColor}`,
                  textShadow: themeStyle.headerTextShadow,
                }}
              >
                <th className="py-2 pl-3.5 pr-1.5 text-left">이름</th>
                <th className="py-2 px-1.5 text-center whitespace-nowrap">총알갯수</th>
                <th className="py-2 px-2 text-center whitespace-nowrap">상금</th>
                <th className="py-2 pl-2 pr-3.5 text-center whitespace-nowrap">벌금</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr
                  key={r.id}
                  style={{
                    backgroundColor: idx % 2 === 0 ? themeStyle.rowEvenBg : themeStyle.rowOddBg,
                    fontWeight: themeStyle.fontWeight,
                    borderBottom: themeStyle.gridLines ? `1px solid ${themeStyle.lineColor}` : "none",
                    textShadow: themeStyle.bodyTextShadow,
                  }}
                >
                  <td className="py-2 pl-3.5 pr-1.5 truncate">{r.name}</td>
                  <td className="py-2 px-1.5 text-center font-black tabular-nums whitespace-nowrap" style={{ color: themeStyle.bulletColor }}>
                    {r.bullets}발
                  </td>
                  <td className="py-2 px-2 text-center font-bold text-emerald-300 tabular-nums whitespace-nowrap">
                    {r.prizeWon > 0 ? `+${r.prizeWon.toLocaleString("ko-KR")}원` : "0원"}
                  </td>
                  <td className="py-2 pl-2 pr-3.5 text-center font-bold text-rose-400 tabular-nums whitespace-nowrap">
                    {r.penaltyWon > 0 ? `-${r.penaltyWon.toLocaleString("ko-KR")}원` : "0원"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default function NansaDayBoardOverlayPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-transparent" />}>
      <NansaDayBoardInner />
    </Suspense>
  );
}
