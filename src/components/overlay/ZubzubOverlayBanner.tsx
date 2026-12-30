"use client";

import React, { useState, useEffect, useRef } from "react";
import type { ZubzubLayoutTheme, ZubZubQueueItem } from "@/types";

const ZUBZUB_FONT_FAMILY =
  '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

const ZUBZUB_CLAIM_FX_CSS = `
@import url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css");
@keyframes zubzub-claim-pop {
  0% { opacity: 0; transform: scale(0.65) translateY(10px); }
  55% { opacity: 1; transform: scale(1.06) translateY(-2px); }
  78% { transform: scale(0.98) translateY(0); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}
@keyframes zubzub-claim-shimmer {
  0% { transform: translateX(-140%) skewX(-20deg); }
  100% { transform: translateX(260%) skewX(-20deg); }
}
@keyframes zubzub-claim-glow-gold {
  0%, 100% { box-shadow: 0 0 14px rgba(245, 158, 11, 0.55), 0 0 32px rgba(245, 158, 11, 0.25); }
  50% { box-shadow: 0 0 24px rgba(251, 191, 36, 0.9), 0 0 48px rgba(245, 158, 11, 0.45); }
}
@keyframes zubzub-claim-glow-neon {
  0%, 100% { box-shadow: 0 0 14px rgba(34, 211, 238, 0.55), 0 0 32px rgba(217, 70, 239, 0.25); }
  50% { box-shadow: 0 0 26px rgba(34, 211, 238, 0.95), 0 0 50px rgba(217, 70, 239, 0.45); }
}
@keyframes zubzub-particle-burst {
  0% { opacity: 0; transform: translate(0, 0) scale(0.4) rotate(0deg); }
  20% { opacity: 1; transform: translate(calc(var(--tx) * 0.45), calc(var(--ty) * 0.45)) scale(1.15) rotate(25deg); }
  100% { opacity: 0; transform: translate(var(--tx), var(--ty)) scale(0.6) rotate(90deg); }
}
@keyframes zubzub-icon-bounce {
  0%, 100% { transform: scale(1) rotate(-6deg); }
  50% { transform: scale(1.22) rotate(8deg); }
}
.zubzub-claim-card-enter {
  animation: zubzub-claim-pop 0.48s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
.zubzub-claim-glow-gold {
  animation: zubzub-claim-glow-gold 1.2s ease-in-out infinite;
}
.zubzub-claim-glow-neon {
  animation: zubzub-claim-glow-neon 1.2s ease-in-out infinite;
}
.zubzub-claim-shimmer-bar {
  animation: zubzub-claim-shimmer 1.6s ease-in-out infinite;
}
.zubzub-claim-particle {
  animation: zubzub-particle-burst 1.5s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
.zubzub-claim-icon {
  animation: zubzub-icon-bounce 0.7s ease-in-out infinite;
}
`;

const ZUBZUB_PARTICLES = [
  { icon: "✨", tx: "-68px", ty: "-34px", delay: "0ms" },
  { icon: "🎉", tx: "72px", ty: "-36px", delay: "60ms" },
  { icon: "💎", tx: "-86px", ty: "6px", delay: "120ms" },
  { icon: "⭐", tx: "86px", ty: "8px", delay: "90ms" },
  { icon: "🔥", tx: "-44px", ty: "-48px", delay: "150ms" },
  { icon: "✨", tx: "46px", ty: "-46px", delay: "180ms" },
  { icon: "🎊", tx: "-52px", ty: "30px", delay: "110ms" },
  { icon: "💫", tx: "54px", ty: "28px", delay: "140ms" },
];

export const ZUBZUB_LAYOUT_THEME_OPTIONS: Array<{
  id: ZubzubLayoutTheme;
  label: string;
  desc: string;
}> = [
  { id: "pill", label: "기본 뱃지형", desc: "기존 둥근 골드 필 배너" },
  { id: "card-neon", label: "네온 카드형", desc: "줍줍 타이틀 + 시그 썸네일 카드 (추천)" },
  { id: "card-gold", label: "골드 카드형", desc: "골드 엑셀표와 어울리는 프리미엄 카드" },
  { id: "card-minimal", label: "미니멀 카드형", desc: "깔끔한 다크 슬레이트 카드" },
  { id: "banner-bar", label: "슬림 바형", desc: "엑셀표 하단 폭에 맞춘 1줄 바" },
  { id: "high-visibility", label: "고시인성 강렬형", desc: "굵은 골드 테두리 + 큰 글씨 + 고대비 배지 (시인성 강화)" },
];

export type ZubzubClaimedEvent = {
  type: "zubzub_claimed";
  queueItem: ZubZubQueueItem;
  memberId: string;
  memberName: string;
  bonusAmount: number;
  timestamp: number;
};

export type ZubzubSimpleWaitingInfo = {
  badgeLabel: string;
  sigName: string;
  bonusText: string;
  extraCount: number;
};

export type ZubzubSimpleClaimedInfo = {
  icon: string;
  memberName: string;
  actionText: string;
  sigName: string;
  bonusText: string;
};

export function limitZubzubWaitingItems(
  items: ZubZubQueueItem[],
  maxVisibleItems: number = 3
): ZubZubQueueItem[] {
  const limit = Math.min(
    10,
    Math.max(1, Math.round(Number(maxVisibleItems) || 3))
  );
  return [...items]
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
    .slice(0, limit);
}

/** 초간결 줍줍 대기 1줄 텍스트 포맷터 */
export function formatZubzubSimpleWaiting(
  item: ZubZubQueueItem,
  totalCount: number = 1,
  multiplierOverride?: number | null
): ZubzubSimpleWaitingInfo {
  const effectiveBonus =
    multiplierOverride != null && Number.isFinite(Number(multiplierOverride))
      ? Math.max(0, Math.round(item.bonusAmount * Math.max(0, Math.round(Number(multiplierOverride)) - 1)))
      : item.bonusAmount;
  return {
    badgeLabel: "대표 줍줍 :",
    sigName: `[${item.sigName}]`,
    bonusText: `+${effectiveBonus.toLocaleString()}`,
    extraCount: totalCount > 1 ? totalCount - 1 : 0,
  };
}

/** 초간결 줍줍 성공 1줄 텍스트 포맷터 */
export function formatZubzubSimpleClaimed(
  event: ZubzubClaimedEvent
): ZubzubSimpleClaimedInfo {
  return {
    icon: "🎉",
    memberName: event.memberName,
    actionText: "줍줍 성공!",
    sigName: `[${event.queueItem.sigName}]`,
    bonusText: `+${event.bonusAmount.toLocaleString()}`,
  };
}

type Props = {
  waitingItems?: ZubZubQueueItem[];
  claimedEvent?: ZubzubClaimedEvent | null;
  onClearClaimedEvent?: () => void;
  position?: "top" | "bottom" | "center";
  align?: "center" | "left" | "right";
  className?: string;
  /** 대기 중인 시그가 없을 때도 '🎁 대표 줍줍 : 대기 없음' 뱃지를 항상 화면에 표시 (기본 true) */
  alwaysShowWaiting?: boolean;
  emptyText?: string;
  /** 배너 크기 배율 (1 = 원본) */
  scale?: number;
  /** 대기 목록에서 한 번에 표시할 최대 항목 수 */
  maxVisibleItems?: number;
  /** 10개 이상 밀렸을 때 롤링 간격/속도 (초 단위, 기본 2.5초) */
  rollIntervalSec?: number;
  /** 레이아웃 테마 */
  layoutTheme?: ZubzubLayoutTheme;
  /** 우측 엑셀표 하단 등에 인라인으로 배치할지 여부 (true면 fixed 대신 인라인 흐름 배치) */
  embedded?: boolean;
  /** 현재 줍줍 기여도 배수 (예: 2, 3, 5) — 배너에 명확히 표시 */
  multiplier?: number;
};

export function ZubzubOverlayBanner({
  waitingItems = [],
  claimedEvent,
  onClearClaimedEvent,
  position = "top",
  align = "left",
  className = "",
  alwaysShowWaiting = true,
  emptyText = "대기 없음",
  scale = 1,
  maxVisibleItems = 3,
  rollIntervalSec = 2.5,
  layoutTheme = "pill",
  embedded = false,
  multiplier,
}: Props) {
  const normalizeMult = (val: unknown): number | null =>
    val != null && Number.isFinite(Number(val))
      ? Math.max(1, Math.min(10, Math.round(Number(val))))
      : null;
  const safeMult = normalizeMult(multiplier);
  const renderMultBadge = (m: number | null) =>
    m != null ? (
      <span
        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-black leading-none tracking-tight ${
          m >= 3
            ? "border-rose-400/70 bg-rose-500/25 text-rose-200 shadow-[0_0_8px_rgba(244,63,94,0.45)]"
            : m === 2
              ? "border-amber-400/70 bg-amber-500/25 text-amber-200 shadow-[0_0_8px_rgba(245,158,11,0.35)]"
              : "border-white/25 bg-white/10 text-neutral-200"
        }`}
        data-zubzub-mult-badge="true"
      >
        {m}배
      </span>
    ) : null;
  const multBadge = renderMultBadge(safeMult);
  const [activeClaim, setActiveClaim] = useState<ZubzubClaimedEvent | null>(null);
  const [claimExiting, setClaimExiting] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onClearClaimedEventRef = useRef(onClearClaimedEvent);
  onClearClaimedEventRef.current = onClearClaimedEvent;
  const lastClaimKeyRef = useRef<string>("");

  // 표시 개수(maxVisibleItems)를 초과해 대기 시그가 쌓이면 즉시 무한 롤링
  const effectiveMaxVisible = Math.min(10, Math.max(1, Math.round(Number(maxVisibleItems) || 3)));
  const isRolling = waitingItems.length > effectiveMaxVisible;
  const [scrollIndex, setScrollIndex] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(true);
  const itemRef = useRef<HTMLDivElement | null>(null);
  const [measuredItemHeight, setMeasuredItemHeight] = useState(38);

  const rollIntervalMs = Math.max(
    1000,
    Math.min(10000, Math.round(Number(rollIntervalSec || 2.5) * 1000))
  );

  useEffect(() => {
    if (!claimedEvent) {
      lastClaimKeyRef.current = "";
      return;
    }
    const claimKey = `${claimedEvent.queueItem?.id || ""}:${claimedEvent.timestamp || 0}`;
    if (lastClaimKeyRef.current === claimKey) return;
    lastClaimKeyRef.current = claimKey;

    setActiveClaim(claimedEvent);
    setClaimExiting(false);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (exitTimeoutRef.current) clearTimeout(exitTimeoutRef.current);
    // 3.8초간 축하 연출 후 0.4초 페이드아웃, 총 4.2초 뒤 자동 닫힘
    exitTimeoutRef.current = setTimeout(() => {
      setClaimExiting(true);
    }, 3800);
    timeoutRef.current = setTimeout(() => {
      setActiveClaim(null);
      setClaimExiting(false);
      lastClaimKeyRef.current = "";
      onClearClaimedEventRef.current?.();
    }, 4200);
  }, [claimedEvent]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (exitTimeoutRef.current) clearTimeout(exitTimeoutRef.current);
    };
  }, []);

  // 대기 아이템 정렬 및 인덱스 부여
  const sortedWaitings = React.useMemo(() => {
    return [...waitingItems]
      .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
      .map((item, idx) => ({ ...item, _originalIndex: idx }));
  }, [waitingItems]);

  const visibleCount = React.useMemo(() => {
    return Math.min(sortedWaitings.length, effectiveMaxVisible);
  }, [sortedWaitings.length, effectiveMaxVisible]);

  // 롤링 버퍼 (원형 큐 무한 롤링을 위해 앞부분을 뒤에 이어붙임)
  const displayItems = React.useMemo(() => {
    if (!isRolling) {
      return sortedWaitings.slice(0, effectiveMaxVisible);
    }
    return [...sortedWaitings, ...sortedWaitings.slice(0, visibleCount + 1)];
  }, [isRolling, sortedWaitings, visibleCount, effectiveMaxVisible]);

  // 첫 번째 아이템의 실제 렌더링 높이 측정 (반응형 폰트/패딩 호환)
  useEffect(() => {
    if (itemRef.current) {
      const h = itemRef.current.offsetHeight;
      if (h > 20) setMeasuredItemHeight(h + 6); // 높이 + gap-1.5(6px)
    }
  }, [isRolling, displayItems.length, layoutTheme, embedded]);

  // 롤링 타이머 (2.5초마다 1칸씩 자연스럽게 슬라이드)
  useEffect(() => {
    if (!isRolling || sortedWaitings.length === 0 || activeClaim) {
      setScrollIndex(0);
      return;
    }
    const timer = setInterval(() => {
      setIsTransitioning(true);
      setScrollIndex((prev) => prev + 1);
    }, rollIntervalMs);
    return () => clearInterval(timer);
  }, [isRolling, sortedWaitings.length, rollIntervalMs, activeClaim]);

  // 원형 큐 끝에 도달했을 때 눈속임 0초 리셋 (깜빡임 없이 매끄러운 무한 롤링)
  useEffect(() => {
    if (!isRolling || sortedWaitings.length === 0) return;
    if (scrollIndex >= sortedWaitings.length) {
      const resetTimer = setTimeout(() => {
        setIsTransitioning(false);
        setScrollIndex(0);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setIsTransitioning(true);
          });
        });
      }, 500);
      return () => clearTimeout(resetTimer);
    }
  }, [scrollIndex, isRolling, sortedWaitings.length]);

  const hasWaiting = sortedWaitings.length > 0;

  // 위치 스타일 결정
  const posClass =
    position === "bottom"
      ? "bottom-4"
      : position === "center"
        ? "top-1/2 -translate-y-1/2"
        : "top-3";

  // 정렬 스타일 결정 (기본값: left 좌측 정렬)
  const alignClass =
    align === "center"
      ? "justify-center"
      : align === "right"
        ? "justify-end pr-4 sm:pr-6"
        : "justify-start pl-4 sm:pl-6";

  // 대기 목록(여러 줄) 내부 정렬
  const columnAlignClass =
    align === "center" ? "items-center" : align === "right" ? "items-end" : "items-start";

  // 크기 배율 (1 = 원본). 위치/정렬에 맞춰 변환 기준점을 잡아 화면 밖으로 밀리지 않게 한다.
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const hOrigin = align === "center" ? "center" : align === "right" ? "right" : "left";
  const vOrigin = position === "bottom" ? "bottom" : position === "center" ? "center" : "top";
  const scaleStyle: React.CSSProperties =
    Math.abs(safeScale - 1) > 0.001
      ? {
          transform: `scale(${safeScale})`,
          transformOrigin: `${hOrigin} ${vOrigin}`,
          transition: "transform 200ms ease-out",
        }
      : {};

  // 아무것도 표시할 내용이 없고 alwaysShowWaiting도 꺼져 있으면 렌더링 생략
  if (!activeClaim && !hasWaiting && !alwaysShowWaiting) {
    return null;
  }

  const claimInfo = activeClaim ? formatZubzubSimpleClaimed(activeClaim) : null;
  const theme: ZubzubLayoutTheme = layoutTheme || "pill";
  const isCardTheme =
    theme === "card-neon" ||
    theme === "card-gold" ||
    theme === "card-minimal" ||
    theme === "high-visibility";
  const isFullWidthBar = embedded && (isCardTheme || theme === "banner-bar");

  const renderWaitingRow = (
    item: ZubZubQueueItem,
    idx: number,
    itemNumber: number,
    refProp?: React.Ref<HTMLDivElement>
  ) => {
    const itemMult = normalizeMult(item.multiplier) ?? safeMult;
    const itemMultBadge = renderMultBadge(itemMult);
    const bonusContrib =
      itemMult != null
        ? Math.max(0, Math.round(item.bonusAmount * Math.max(0, itemMult - 1)))
        : item.bonusAmount;
    const waitingInfo = formatZubzubSimpleWaiting(item, 1, itemMult);

    if (theme === "high-visibility") {
      return (
        <div
          key={`${item.id}_${idx}`}
          ref={refProp}
          className={`flex items-center justify-between gap-3 rounded-2xl border-[2.5px] border-amber-300 bg-slate-950/95 px-4 py-2.5 shadow-[0_0_26px_rgba(251,191,36,0.52),0_8px_24px_rgba(0,0,0,0.85)] ${isFullWidthBar ? "w-full" : "min-w-[290px]"}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex shrink-0 flex-col items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 px-3 py-1.5 min-w-[82px] border border-amber-100 shadow-lg">
              <span className="text-[10px] font-black text-slate-950 uppercase leading-none">
                {sortedWaitings.length > 1 ? `#${itemNumber} ` : ""}시그
              </span>
              <span className="text-sm font-black text-slate-950 leading-tight mt-0.5 tabular-nums">
                {item.bonusAmount.toLocaleString()}
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="text-base sm:text-lg font-black text-white truncate leading-tight"
                  style={{ textShadow: "0 2px 6px rgba(0,0,0,0.98)" }}
                >
                  {item.sigName}
                </span>
                {item.multiplier != null && itemMultBadge}
              </div>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span
                  className="text-base sm:text-xl font-black text-amber-300 leading-tight tabular-nums"
                  style={{ textShadow: "0 2px 6px rgba(0,0,0,0.98)" }}
                >
                  +{bonusContrib.toLocaleString()}
                </span>
                <span className="text-xs font-black text-amber-100">기여도</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (theme === "card-neon") {
      return (
        <div
          key={`${item.id}_${idx}`}
          ref={refProp}
          className={`flex items-center gap-3 rounded-xl border border-cyan-400/45 bg-gradient-to-r from-slate-950/95 via-neutral-950/95 to-slate-900/95 px-3 py-2 shadow-[0_4px_22px_rgba(6,182,212,0.28)] backdrop-blur-md ${isFullWidthBar ? "w-full justify-between" : "min-w-[260px]"}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex shrink-0 flex-col items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-600/90 via-rose-500/85 to-amber-500/85 px-2.5 py-1 min-w-[78px] max-w-[104px] border border-white/25 shadow-inner">
              <span className="text-[9px] font-black text-white/95 uppercase truncate max-w-full leading-tight">
                {item.sigName}
              </span>
              <span className="text-[11px] font-black text-amber-200 tabular-nums leading-tight mt-0.5">
                {item.bonusAmount.toLocaleString()}
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5">
                {sortedWaitings.length > 1 && (
                  <span className="rounded bg-cyan-500/20 px-1 py-0.2 text-[9px] font-black text-cyan-300 border border-cyan-400/30">
                    #{itemNumber}
                  </span>
                )}
                <span className="text-xs sm:text-sm font-black text-white truncate leading-tight">
                  {item.sigName}
                </span>
                {item.multiplier != null && itemMultBadge}
              </div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="tabular-nums text-sm sm:text-base font-black text-amber-300 leading-tight">
                  + {bonusContrib.toLocaleString()}
                </span>
                <span className="text-[10px] font-bold text-neutral-300">기여도</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (theme === "card-gold") {
      return (
        <div
          key={`${item.id}_${idx}`}
          ref={refProp}
          className={`flex items-center justify-between gap-3 rounded-xl border border-amber-400/60 bg-gradient-to-r from-neutral-950/95 via-amber-950/35 to-neutral-950/95 px-3 py-2 shadow-[0_4px_20px_rgba(245,158,11,0.3)] backdrop-blur-md ${isFullWidthBar ? "w-full" : "min-w-[250px]"}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex shrink-0 flex-col items-center justify-center rounded-lg bg-gradient-to-br from-amber-500/30 to-yellow-700/35 border border-amber-400/50 px-2.5 py-1 min-w-[74px] max-w-[100px]">
              <span className="text-[9px] font-black text-amber-200 truncate max-w-full leading-tight">
                {sortedWaitings.length > 1 ? `#${itemNumber} ` : ""}🎁
              </span>
              <span className="text-[11px] font-black text-amber-300 tabular-nums leading-tight mt-0.5">
                {item.bonusAmount.toLocaleString()}
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs sm:text-sm font-black text-white truncate leading-tight">
                  {item.sigName}
                </span>
                {item.multiplier != null && itemMultBadge}
              </div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="tabular-nums text-sm font-black text-emerald-400 leading-tight">
                  +{bonusContrib.toLocaleString()}
                </span>
                <span className="text-[10px] font-bold text-amber-200/80">기여도</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (theme === "card-minimal") {
      return (
        <div
          key={`${item.id}_${idx}`}
          ref={refProp}
          className={`flex items-center justify-between gap-3 rounded-lg border border-white/15 bg-neutral-950/90 px-3 py-2 shadow-lg backdrop-blur-md ${isFullWidthBar ? "w-full" : "min-w-[240px]"}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-6 w-1 shrink-0 rounded-full bg-emerald-400" />
            <div className="flex flex-col min-w-0">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold text-neutral-400 leading-tight">
                <span>대표 줍줍 {sortedWaitings.length > 1 ? `#${itemNumber}` : ""}</span>
                {itemMultBadge}
              </span>
              <span className="text-xs font-bold text-white truncate leading-tight">
                {item.sigName}
              </span>
            </div>
          </div>
          <div className="flex items-baseline gap-1 shrink-0">
            <span className="tabular-nums text-xs sm:text-sm font-black text-emerald-400">
              +{bonusContrib.toLocaleString()}
            </span>
            <span className="text-[10px] text-neutral-400">기여도</span>
          </div>
        </div>
      );
    }

    if (theme === "banner-bar") {
      return (
        <div
          key={`${item.id}_${idx}`}
          ref={refProp}
          className={`flex items-center justify-between gap-3 rounded-md border border-white/20 bg-black/85 px-3 py-1.5 shadow-md backdrop-blur-md ${isFullWidthBar ? "w-full" : "min-w-[240px]"}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs">🎁</span>
            <span className="text-[11px] font-bold text-amber-300 shrink-0">
              {sortedWaitings.length > 1 ? `#${itemNumber}` : "대표 줍줍"}
            </span>
            {itemMultBadge}
            <span className="text-xs font-bold text-white truncate">
              [{item.sigName}]
            </span>
          </div>
          <div className="flex items-baseline gap-1 shrink-0">
            <span className="tabular-nums text-xs font-black text-emerald-400">
              +{bonusContrib.toLocaleString()}
            </span>
            <span className="text-[10px] text-neutral-400">기여도</span>
          </div>
        </div>
      );
    }

    // default: "pill"
    return (
      <div
        key={`${item.id}_${idx}`}
        ref={refProp}
        className="inline-flex items-center gap-2 rounded-full border border-amber-400/60 bg-neutral-950/85 px-3.5 py-1.5 shadow-[0_2px_15px_rgba(245,158,11,0.3)] backdrop-blur-md whitespace-nowrap"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/20 text-xs">
          🎁
        </span>
        <span className="text-[11px] font-bold text-amber-300">
          {idx === 0 && !isRolling ? waitingInfo.badgeLabel : `#${itemNumber}`}
        </span>
        {idx === 0 && itemMultBadge}
        <span className="text-xs font-bold text-white">
          {waitingInfo.sigName}
        </span>
        <span className="tabular-nums text-xs font-black text-emerald-400">
          {waitingInfo.bonusText}
        </span>
      </div>
    );
  };

  const renderCardHeader = () => {
    if (theme === "high-visibility") {
      return (
        <div className="flex items-center justify-center gap-2 pb-1.5">
          <span
            className="rounded-full bg-amber-400 px-3 py-0.5 text-xs font-black tracking-wider text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.75)]"
          >
            🎁 대표 줍줍
          </span>
          {multBadge}
          {sortedWaitings.length > 1 && (
            <span className="rounded-full bg-amber-500/30 border border-amber-300 px-2 py-0.5 text-xs font-black text-amber-200">
              {sortedWaitings.length}개 대기
            </span>
          )}
        </div>
      );
    }
    if (theme === "card-neon") {
      return (
        <div className="flex items-center justify-center gap-2 pb-1">
          <span
            className="text-sm font-black tracking-[0.28em] text-cyan-300"
            style={{ textShadow: "0 0 10px rgba(34,211,238,0.85), 0 1px 3px rgba(0,0,0,0.9)" }}
          >
            줍줍
          </span>
          {multBadge}
          {sortedWaitings.length > 1 && (
            <span className="rounded-full bg-cyan-500/20 border border-cyan-400/40 px-1.5 py-0.2 text-[10px] font-bold text-cyan-200">
              {sortedWaitings.length}
            </span>
          )}
        </div>
      );
    }
    if (theme === "card-gold") {
      return (
        <div className="flex items-center justify-center gap-1.5 pb-1">
          <span
            className="text-xs font-black tracking-wider text-amber-300"
            style={{ textShadow: "0 0 8px rgba(245,158,11,0.6), 0 1px 2px rgba(0,0,0,0.9)" }}
          >
            🎁 대표 줍줍
          </span>
          {multBadge}
          {sortedWaitings.length > 1 && (
            <span className="rounded-full bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.2 text-[10px] font-bold text-amber-200">
              {sortedWaitings.length}
            </span>
          )}
        </div>
      );
    }
    return null;
  };

  const renderEmptyState = () => {
    if (theme === "high-visibility") {
      return (
        <div className={`flex flex-col ${isFullWidthBar ? "w-full" : ""}`}>
          {renderCardHeader()}
          <div className={`flex items-center justify-center gap-2.5 rounded-2xl border-2 border-amber-300/80 bg-slate-950/95 px-4 py-2.5 shadow-[0_0_22px_rgba(251,191,36,0.38)] ${isFullWidthBar ? "w-full" : "min-w-[240px]"}`}>
            <span className="text-sm font-black text-amber-300">대표 줍줍 :</span>
            <span className="text-sm font-bold text-white">{emptyText}</span>
          </div>
        </div>
      );
    }
    if (theme === "card-neon") {
      return (
        <div className={`flex flex-col ${isFullWidthBar ? "w-full" : ""}`}>
          {renderCardHeader()}
          <div className={`flex items-center justify-center gap-2 rounded-xl border border-cyan-400/30 bg-slate-950/85 px-3.5 py-2 shadow-[0_2px_14px_rgba(6,182,212,0.18)] backdrop-blur-md ${isFullWidthBar ? "w-full" : "min-w-[220px]"}`}>
            <span className="text-xs font-bold text-cyan-300/90">대표 줍줍 :</span>
            <span className="text-xs font-semibold text-neutral-400">{emptyText}</span>
          </div>
        </div>
      );
    }
    if (theme === "card-gold") {
      return (
        <div className={`flex flex-col ${isFullWidthBar ? "w-full" : ""}`}>
          {renderCardHeader()}
          <div className={`flex items-center justify-center gap-2 rounded-xl border border-amber-400/35 bg-neutral-950/85 px-3.5 py-2 shadow-md backdrop-blur-md ${isFullWidthBar ? "w-full" : "min-w-[220px]"}`}>
            <span className="text-xs font-bold text-amber-300/90">대표 줍줍 :</span>
            <span className="text-xs font-semibold text-neutral-400">{emptyText}</span>
          </div>
        </div>
      );
    }
    if (theme === "card-minimal" || theme === "banner-bar") {
      return (
        <div className={`flex items-center justify-between gap-2 rounded-lg border border-white/15 bg-neutral-950/85 px-3 py-1.5 shadow-md backdrop-blur-md ${isFullWidthBar ? "w-full" : "min-w-[210px]"}`}>
          <span className="flex items-center gap-1.5 text-[11px] font-bold text-neutral-300">
            <span>🎁 대표 줍줍</span>
            {multBadge}
          </span>
          <span className="text-xs font-semibold text-neutral-400">{emptyText}</span>
        </div>
      );
    }
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-neutral-950/80 px-3.5 py-1.5 shadow-[0_2px_15px_rgba(0,0,0,0.5)] backdrop-blur-md">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/15 text-xs">
          🎁
        </span>
        <span className="text-[11px] font-bold text-amber-300/90">대표 줍줍 :</span>
        {multBadge}
        <span className="text-xs font-semibold text-neutral-400">{emptyText}</span>
      </div>
    );
  };

  const outerContainerClass = embedded
    ? `pointer-events-none w-full mt-2 flex flex-col ${
        align === "center" ? "items-center" : align === "right" ? "items-end" : "items-start"
      } select-none transition-all duration-300 ${className}`
    : `pointer-events-none fixed inset-x-0 ${posClass} z-[9999] flex items-center ${alignClass} select-none transition-all duration-300 ${className}`;

  return (
    <div className={outerContainerClass} style={{ fontFamily: ZUBZUB_FONT_FAMILY }}>
      <style>{ZUBZUB_CLAIM_FX_CSS}</style>
      <div className={isFullWidthBar ? "w-full" : "inline-flex"} style={scaleStyle}>
        {/* 1. 줍줍 성공 축하 연출 (파티클 버스트 + 글로우 + 쉬머 카드) */}
        {claimInfo ? (
          <div
            key={`claim_${activeClaim?.timestamp || "now"}`}
            className={`relative zubzub-claim-card-enter transition-opacity duration-400 ${
              claimExiting ? "opacity-0 scale-95" : "opacity-100"
            } ${isFullWidthBar ? "w-full" : ""}`}
          >
            {/* 주변 폭죽/스파클 파티클 */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible">
              {ZUBZUB_PARTICLES.map((p, i) => (
                <span
                  key={i}
                  className="zubzub-claim-particle absolute text-sm sm:text-base drop-shadow-[0_0_6px_rgba(255,255,255,0.8)]"
                  style={
                    {
                      "--tx": p.tx,
                      "--ty": p.ty,
                      animationDelay: p.delay,
                    } as React.CSSProperties
                  }
                >
                  {p.icon}
                </span>
              ))}
            </div>

            {/* 축하 메인 카드 */}
            <div
              className={`relative overflow-hidden border px-4 py-2.5 backdrop-blur-md ${
                theme === "card-neon"
                  ? "rounded-xl border-cyan-300/90 bg-gradient-to-r from-slate-950/95 via-fuchsia-950/65 to-slate-950/95 zubzub-claim-glow-neon"
                  : isCardTheme || theme === "banner-bar"
                    ? "rounded-xl border-amber-300/90 bg-gradient-to-r from-neutral-950/95 via-amber-950/60 to-neutral-950/95 zubzub-claim-glow-gold"
                    : "rounded-2xl border-amber-300/90 bg-gradient-to-r from-neutral-950/95 via-amber-950/55 to-neutral-950/95 zubzub-claim-glow-gold"
              } ${isFullWidthBar ? "w-full" : "min-w-[260px]"}`}
            >
              {/* 대각선 빛 반사 쉬머 효과 */}
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="zubzub-claim-shimmer-bar h-full w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
              </div>

              <div className="relative z-10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="zubzub-claim-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-400/20 border border-amber-300/50 text-base shadow-inner">
                    {claimInfo.icon}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-amber-400/25 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-200 border border-amber-300/40">
                        줍줍 성공!
                      </span>
                      <span className="text-xs font-bold text-neutral-300 truncate">
                        {claimInfo.sigName}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                      <span className="text-sm sm:text-base font-black text-amber-300 drop-shadow-[0_1px_6px_rgba(251,191,36,0.6)] truncate">
                        {claimInfo.memberName}
                      </span>
                      <span className="text-xs font-bold text-white">획득!</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-end shrink-0">
                  <span className="tabular-nums text-base sm:text-lg font-black text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.7)] leading-tight">
                    {claimInfo.bonusText}
                  </span>
                  <span className="text-[10px] font-bold text-amber-200/80">기여도 보너스</span>
                </div>
              </div>
            </div>
          </div>
        ) : hasWaiting ? (
          isRolling ? (
            /* 2-A. 10개 이상 밀렸을 때: 자연스러운 순환 롤링 뷰포트 */
            <div className={`flex flex-col gap-1.5 ${isFullWidthBar ? "w-full" : columnAlignClass}`}>
              {renderCardHeader()}
              <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-amber-400/50 bg-neutral-950/90 px-3 py-1 shadow-md text-[10px] font-bold text-amber-300 backdrop-blur-md animate-pulse">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                <span>🎁 대표 줍줍 대기열 ({sortedWaitings.length}개 밀림 · 순환 롤링 중)</span>
              </div>

              <div
                className={`relative overflow-hidden ${isFullWidthBar ? "w-full" : ""}`}
                style={{
                  height: `${visibleCount * measuredItemHeight - 6}px`,
                }}
              >
                <div
                  className="flex flex-col gap-1.5 will-change-transform"
                  style={{
                    transform: `translateY(-${scrollIndex * measuredItemHeight}px)`,
                    transition: isTransitioning
                      ? "transform 500ms cubic-bezier(0.4, 0, 0.2, 1)"
                      : "none",
                  }}
                >
                  {displayItems.map((item, idx) => {
                    const itemNumber =
                      (item as any)._originalIndex !== undefined
                        ? (item as any)._originalIndex + 1
                        : idx + 1;
                    return renderWaitingRow(item, idx, itemNumber, idx === 0 ? itemRef : undefined);
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* 2-B. 10개 미만 일반 대기 목록 */
            <div className={`flex flex-col gap-1.5 ${isFullWidthBar ? "w-full" : columnAlignClass}`}>
              {renderCardHeader()}
              {displayItems.map((item, idx) =>
                renderWaitingRow(item, idx, idx + 1, idx === 0 ? itemRef : undefined)
              )}
            </div>
          )
        ) : alwaysShowWaiting ? (
          /* 3. 대기 중인 시그가 없을 때 */
          renderEmptyState()
        ) : null}
      </div>
    </div>
  );
}
