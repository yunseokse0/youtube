"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { connectSigRainSync, postSigRainAction } from "@/lib/sig-rain-sync";
import type { SigRainItem, SigRainMultiplier } from "@/types/sig-rain";

const CARD_START_Y = -120;

interface BurstParticle {
  id: number;
  dx: number;
  dy: number;
  color: string;
  size: number;
}

const BURST_PARTICLES: BurstParticle[] = Array.from({ length: 14 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 14;
  const dist = 54 + (i % 3) * 24;
  const colors = ["#fde047", "#34d399", "#f472b6", "#38bdf8", "#ffffff"];
  return {
    id: i,
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist),
    color: colors[i % colors.length]!,
    size: 5 + (i % 3) * 2,
  };
});

function getMultiplierTheme(mult: SigRainMultiplier) {
  switch (mult) {
    case 5:
      return {
        border: "2px solid rgba(251, 191, 36, 0.95)",
        shadow:
          "0 0 28px rgba(245, 158, 11, 0.65), 0 10px 28px rgba(0,0,0,0.7), inset 0 0 16px rgba(254, 240, 138, 0.28)",
        badgeBg: "linear-gradient(135deg, #fef08a 0%, #f59e0b 55%, #b45309 100%)",
        badgeText: "#291200",
        trailColor: "linear-gradient(180deg, rgba(251,191,36,0) 0%, rgba(251,191,36,0.45) 100%)",
        glowClass: "sig-rain-shimmer",
      };
    case 4:
      return {
        border: "2px solid rgba(56, 189, 248, 0.95)",
        shadow:
          "0 0 26px rgba(14, 165, 233, 0.6), 0 9px 26px rgba(0,0,0,0.68), inset 0 0 15px rgba(56, 189, 248, 0.24)",
        badgeBg: "linear-gradient(135deg, #38bdf8 0%, #2563eb 100%)",
        badgeText: "#ffffff",
        trailColor: "linear-gradient(180deg, rgba(56,189,248,0) 0%, rgba(56,189,248,0.4) 100%)",
        glowClass: "animate-pulse",
      };
    case 3:
      return {
        border: "2px solid rgba(232, 121, 249, 0.9)",
        shadow:
          "0 0 24px rgba(192, 38, 211, 0.55), 0 8px 24px rgba(0,0,0,0.65), inset 0 0 14px rgba(244, 114, 182, 0.2)",
        badgeBg: "linear-gradient(135deg, #f472b6 0%, #a855f7 100%)",
        badgeText: "#ffffff",
        trailColor: "linear-gradient(180deg, rgba(217,70,239,0) 0%, rgba(217,70,239,0.35) 100%)",
        glowClass: "animate-pulse",
      };
    case 2:
      return {
        border: "1.5px solid rgba(62, 207, 142, 0.9)",
        shadow:
          "0 0 18px rgba(62, 207, 142, 0.45), 0 8px 20px rgba(0,0,0,0.6), inset 0 0 10px rgba(62, 207, 142, 0.16)",
        badgeBg: "linear-gradient(135deg, #6ee7b7 0%, #10b981 100%)",
        badgeText: "#022c22",
        trailColor: "linear-gradient(180deg, rgba(62,207,142,0) 0%, rgba(62,207,142,0.28) 100%)",
        glowClass: "",
      };
    case 1:
    default:
      return {
        border: "1px solid rgba(226, 232, 240, 0.48)",
        shadow:
          "0 0 10px rgba(255, 255, 255, 0.15), 0 8px 18px rgba(0,0,0,0.58), inset 0 1px 0 rgba(255,255,255,0.22)",
        badgeBg: "linear-gradient(135deg, #f8fafc 0%, #cbd5e1 100%)",
        badgeText: "#0f172a",
        trailColor: "none",
        glowClass: "",
      };
  }
}

function SigRainOverlayInner() {
  const searchParams = useSearchParams();
  const roomId = useMemo(
    () => searchParams.get("roomId") || searchParams.get("u") || "default",
    [searchParams]
  );
  const orientationQuery = searchParams.get("orientation")?.toLowerCase();

  const [items, setItems] = useState<SigRainItem[]>([]);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [renderNowMs, setRenderNowMs] = useState<number>(() => Date.now());

  const serverOffsetRef = useRef<number>(0);
  const expiredSentRef = useRef<Set<string>>(new Set());

  const isVertical =
    orientationQuery === "vertical" ||
    (orientationQuery !== "horizontal" && viewport.h > viewport.w);

  const stageW = viewport.w || (isVertical ? 1080 : 1920);
  const stageH = viewport.h || (isVertical ? 1920 : 1080);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    document.body.style.cursor = "none";

    const updateSize = () => {
      setViewport({ w: window.innerWidth || 1920, h: window.innerHeight || 1080 });
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => {
      window.removeEventListener("resize", updateSize);
      document.body.style.cursor = "";
    };
  }, []);

  useEffect(() => {
    const unsub = connectSigRainSync(roomId, (event) => {
      if (event.type === "sigRain:sync") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems(event.payload.items || []);
        return;
      }
      if (event.type === "sigRain:spawn") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        const spawned = event.payload.item;
        setItems((prev) =>
          prev.some((it) => it.id === spawned.id) ? prev : [...prev, spawned]
        );
        return;
      }
      if (event.type === "sigRain:sold") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        const soldItem = event.payload.item;
        setItems((prev) =>
          prev.map((it) => (it.id === soldItem.id ? soldItem : it))
        );
        return;
      }
      if (event.type === "sigRain:expire") {
        const { itemId, serverNow } = event.payload;
        serverOffsetRef.current = serverNow - Date.now();
        setItems((prev) =>
          prev.map((it) =>
            it.id === itemId ? { ...it, status: "EXPIRED", expiredAt: serverNow } : it
          )
        );
        return;
      }
      if (event.type === "sigRain:clear") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems([]);
      }
    });
    return unsub;
  }, [roomId]);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      setRenderNowMs(serverNow);

      setItems((prev) => {
        let changed = false;
        const next: SigRainItem[] = [];
        for (const it of prev) {
          if (it.status === "FALLING") {
            if (serverNow < it.startedAt) {
              next.push(it);
              continue;
            }
            const elapsedSec = (serverNow - it.startedAt) / 1000;
            const effectiveSpeed = it.speedPxPerSec * (stageH / 1080);
            const y = CARD_START_Y + elapsedSec * effectiveSpeed;
            if (y >= stageH - 30) {
              if (!expiredSentRef.current.has(it.id)) {
                expiredSentRef.current.add(it.id);
                void postSigRainAction(roomId, { type: "sigRain:expire", itemId: it.id });
              }
              changed = true;
              next.push({ ...it, status: "EXPIRED", expiredAt: serverNow });
              continue;
            }
          } else if (it.status === "SOLD") {
            if (serverNow - (it.soldAt ?? serverNow) > 1950) {
              changed = true;
              continue;
            }
          } else if (it.status === "EXPIRED") {
            if (serverNow - (it.expiredAt ?? serverNow) > 650) {
              changed = true;
              continue;
            }
          }
          next.push(it);
        }
        return changed ? next : prev;
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [roomId, stageH]);

  const safeSidePad = Math.max(20, Math.round(stageW * 0.03));
  const maxLaneCardW = Math.max(180, Math.floor((stageW - safeSidePad * 2 - 48) / 4));
  const cardW = Math.min(isVertical ? 250 : 320, maxLaneCardW);
  const usableW = Math.max(0, stageW - safeSidePad * 2 - cardW);

  return (
    <div className="fixed inset-0 overflow-hidden bg-transparent select-none pointer-events-none">
      <style>{`
        @keyframes sigRainShimmer {
          0% { transform: translateX(-140%) skewX(-18deg); }
          100% { transform: translateX(240%) skewX(-18deg); }
        }
        .sig-rain-shimmer::after {
          content: "";
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent);
          animation: sigRainShimmer 1.8s infinite;
          pointer-events: none;
        }
        @keyframes sigRainBurst {
          0% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
          100% { transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(0.2); opacity: 0; }
        }
      `}</style>
      <div
        className="relative w-full h-full overflow-hidden"
        style={{
          width: stageW,
          height: stageH,
        }}
      >
        {items.map((item) => {
          if (item.status === "FALLING" && renderNowMs < item.startedAt) {
            return null;
          }
          const freezeAt =
            item.status === "SOLD"
              ? item.soldAt ?? renderNowMs
              : item.status === "EXPIRED"
              ? item.expiredAt ?? renderNowMs
              : renderNowMs;
          const elapsedSec = Math.max(0, (freezeAt - item.startedAt) / 1000);
          const effectiveSpeed = item.speedPxPerSec * (stageH / 1080);
          const y = Math.round(Math.min(stageH - 20, CARD_START_Y + elapsedSec * effectiveSpeed));
          const x = Math.round(safeSidePad + Math.max(0, Math.min(1, item.laneX)) * usableW);
          const theme = getMultiplierTheme(item.multiplier);

          const isSold = item.status === "SOLD";
          const isExpired = item.status === "EXPIRED";
          const soldAgeMs = isSold ? Math.max(0, renderNowMs - (item.soldAt ?? renderNowMs)) : 0;
          const opacity = isSold
            ? soldAgeMs > 1400
              ? Math.max(0, 1 - (soldAgeMs - 1400) / 500)
              : 1
            : isExpired
            ? Math.max(0, 1 - (renderNowMs - (item.expiredAt ?? renderNowMs)) / 550)
            : 1;

          return (
            <div
              key={item.id}
              className="absolute"
              style={{
                left: x,
                top: y,
                width: cardW,
                opacity,
                transform: isSold ? "scale(1.06)" : undefined,
                transition: isSold ? "transform 180ms ease-out" : undefined,
              }}
            >
              {/* 낙하 트레일 (x2 이상) */}
              {!isSold && !isExpired && theme.trailColor !== "none" ? (
                <div
                  className="mx-auto w-28 h-12 -mb-2 rounded-t-full blur-[4px]"
                  style={{ background: theme.trailColor }}
                />
              ) : null}

              <div
                className={`relative overflow-hidden rounded-2xl p-2 ${
                  !isSold ? theme.glowClass : ""
                }`}
                style={{
                  background: isSold
                    ? "linear-gradient(145deg, rgba(6, 78, 59, 0.96), rgba(15, 23, 42, 0.98))"
                    : "rgba(10, 15, 28, 0.88)",
                  border: isSold ? "2px solid #34d399" : theme.border,
                  boxShadow: isSold
                    ? "0 0 36px rgba(52, 211, 153, 0.75), 0 12px 28px rgba(0,0,0,0.8)"
                    : theme.shadow,
                }}
              >
                {/* 시그 롤링 스타일 가로 프레임 (이미지 자체에 이름이 있으므로 텍스트 이름 숨김) */}
                {item.imageUrl ? (
                  <div className="relative w-full aspect-[5/3] rounded-xl overflow-hidden bg-black/45 border border-white/15 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-contain object-center select-none"
                    />
                  </div>
                ) : (
                  <div className="w-full py-4 rounded-xl bg-slate-900/90 border border-white/15 flex items-center justify-center px-2 text-center">
                    <span className="text-lg font-black text-white truncate">{item.name}</span>
                  </div>
                )}

                <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
                  <span
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[13px] font-black tracking-tight whitespace-nowrap shrink-0 shadow-md"
                    style={{ background: theme.badgeBg, color: theme.badgeText }}
                  >
                    기여도 x{item.multiplier}
                  </span>
                  <span
                    className="text-[15px] font-black text-amber-300 tabular-nums whitespace-nowrap shrink-0"
                    style={{
                      textShadow: "0 1px 3px rgba(0,0,0,0.98)",
                    }}
                  >
                    {item.price.toLocaleString()}
                  </span>
                </div>

                {/* 판매 완료 오버레이 연출 */}
                {isSold ? (
                  <div className="mt-2 pt-2 border-t border-emerald-400/35 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 text-[11px] font-black tracking-wider">
                        SOLD OUT · 판매 완료
                      </span>
                      <span className="text-sm font-black text-emerald-300 tabular-nums">
                        +{(item.price * item.multiplier).toLocaleString()}
                      </span>
                    </div>
                    {item.soldMemberName ? (
                      <div className="text-sm font-black text-white drop-shadow">
                        👤 {item.soldMemberName}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {isSold && item.soldBy ? (
                  <div className="mt-0.5 text-[11px] font-bold text-emerald-100/90 truncate">
                    구매: {item.soldBy}
                  </div>
                ) : null}
              </div>

              {/* 파티클 버스트 */}
              {isSold && soldAgeMs < 1100 ? (
                <div className="pointer-events-none absolute left-1/2 top-1/2">
                  {BURST_PARTICLES.map((p) => (
                    <span
                      key={p.id}
                      className="absolute rounded-full"
                      style={
                        {
                          width: p.size,
                          height: p.size,
                          background: p.color,
                          boxShadow: `0 0 8px ${p.color}`,
                          "--dx": `${p.dx}px`,
                          "--dy": `${p.dy}px`,
                          animation: "sigRainBurst 750ms ease-out forwards",
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function SigRainOverlayPage() {
  return (
    <Suspense fallback={null}>
      <SigRainOverlayInner />
    </Suspense>
  );
}
