"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { TickerSettings } from "@/types";

type Props = {
  settings?: TickerSettings | null;
  className?: string;
  /** 관리자 화면 실시간 미리보기용: viewport fixed 대신 부모 박스 내부에 인라인 렌더링 */
  inlinePreview?: boolean;
};

export function MarqueeTickerOverlay({
  settings,
  className = "",
  inlinePreview = false,
}: Props) {
  const badgeText = settings?.badgeText || "NOTICE";
  const badgeBgColor = settings?.badgeBgColor || "#dc2626"; // red-600
  const badgeTextColor = settings?.badgeTextColor || "#ffffff";
  const rawText = settings?.text || "";
  const speedSec = Math.max(5, Number(settings?.speedSec) || 35);
  const fontSizePx = Math.max(11, Number(settings?.fontSizePx) || 14);
  const textColor = settings?.textColor || "#ffffff";
  const bgColor = settings?.bgColor || "rgba(10, 10, 10, 0.85)";

  const sampleSpanRef = useRef<HTMLSpanElement | null>(null);
  const [segmentWidthPx, setSegmentWidthPx] = useState<number>(0);

  // 훅 호출 순서를 유지하기 위해 early return 전에 계산
  const formattedContent = useMemo(() => {
    const content = rawText.trim();
    if (!content) return "";
    return `${content} \u00A0\u00A0\u00A0✦\u00A0\u00A0\u00A0 `;
  }, [rawText]);

  useEffect(() => {
    const el = sampleSpanRef.current;
    if (!el || !formattedContent) {
      setSegmentWidthPx(0);
      return;
    }
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (Number.isFinite(w) && w > 0) {
        setSegmentWidthPx(w);
      }
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [formattedContent, fontSizePx]);

  // 기준 폭(1920px) 대비 문구가 길어져도 동일한 체감 속도(px/sec)로 스크롤되도록 시간 비례 보정
  const effectiveDurationSec = useMemo(() => {
    if (segmentWidthPx <= 1920) return speedSec;
    const basePxPerSec = 1920 / speedSec;
    return Math.max(speedSec, Math.round((segmentWidthPx / basePxPerSec) * 10) / 10);
  }, [segmentWidthPx, speedSec]);

  if (!settings || !settings.enabled || !formattedContent) return null;

  const positionCls = inlinePreview
    ? "relative w-full h-full"
    : "fixed inset-x-0 bottom-0 z-50 h-11 border-t border-white/10";

  return (
    <div
      className={`${positionCls} flex items-center select-none overflow-hidden ${className}`}
      style={{ backgroundColor: bgColor }}
    >
      {/* 1. 좌측 고정 배지 (NOTICE / 공지 등) */}
      <div className="flex-shrink-0 z-10 pl-3 pr-2 flex items-center">
        <div
          className="rounded-full px-3 py-0.5 text-xs font-black tracking-widest uppercase shadow-md flex items-center gap-1.5"
          style={{ backgroundColor: badgeBgColor, color: badgeTextColor }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
          <span>{badgeText}</span>
        </div>
      </div>

      {/* 2. 우측 횡스크롤 티커 영역 (4복제 w-max 기준 -25% = 정확히 1구간 무한 루프) */}
      <div className="relative flex-1 overflow-hidden h-full flex items-center">
        <div
          className="ticker-track flex w-max whitespace-nowrap will-change-transform"
          style={{
            animation: `marquee-ticker-scroll ${effectiveDurationSec}s linear infinite`,
          }}
        >
          {[0, 1, 2, 3].map((idx) => (
            <span
              key={idx}
              ref={idx === 0 ? sampleSpanRef : undefined}
              className="inline-block shrink-0 font-bold tracking-wide"
              style={{
                fontSize: `${fontSizePx}px`,
                color: textColor,
                textShadow: "0 1px 3px rgba(0,0,0,0.9), 0 0 2px rgba(0,0,0,0.8)",
              }}
            >
              {formattedContent}
            </span>
          ))}
        </div>
      </div>

      <style>{`
        @keyframes marquee-ticker-scroll {
          0% {
            transform: translate3d(0%, 0, 0);
          }
          100% {
            transform: translate3d(-25%, 0, 0);
          }
        }
      `}</style>
    </div>
  );
}
