"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import confetti from "canvas-confetti";
import { audioManager } from "@/lib/audioManager";
import { connectSigRainSync, postSigRainAction } from "@/lib/sig-rain-sync";
import type { SigRainItem, SigRainMultiplier, SigRainSfxItem } from "@/types/sig-rain";

const CARD_START_Y = -120;

interface BurstParticle {
  id: number;
  dx: number;
  dy: number;
  color: string;
  size: number;
}

const BURST_PARTICLES: BurstParticle[] = Array.from({ length: 28 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 28;
  const dist = 90 + (i % 4) * 38;
  const colors = ["#fde047", "#34d399", "#f472b6", "#38bdf8", "#fb923c", "#ffffff"];
  return {
    id: i,
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist),
    color: colors[i % colors.length]!,
    size: 7 + (i % 4) * 3,
  };
});

const EXPLODE_PARTICLES: BurstParticle[] = Array.from({ length: 24 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 24;
  const dist = 80 + (i % 3) * 44;
  const colors = ["#ef4444", "#f97316", "#facc15", "#fb7185", "#ffffff"];
  return {
    id: i,
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist),
    color: colors[i % colors.length]!,
    size: 8 + (i % 4) * 3,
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
        soldBg: "linear-gradient(145deg, rgba(120, 53, 15, 0.94), rgba(15, 23, 42, 0.96))",
        soldBorder: "2.5px solid #fbbf24",
        soldShadow: "0 0 46px rgba(251, 191, 36, 0.85), 0 12px 30px rgba(0,0,0,0.85)",
        soldAccent: "#fde047",
        confettiColors: ["#fde047", "#fbbf24", "#f59e0b", "#ffffff"],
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
        soldBg: "linear-gradient(145deg, rgba(12, 74, 110, 0.94), rgba(15, 23, 42, 0.96))",
        soldBorder: "2.5px solid #38bdf8",
        soldShadow: "0 0 42px rgba(56, 189, 248, 0.82), 0 12px 30px rgba(0,0,0,0.85)",
        soldAccent: "#7dd3fc",
        confettiColors: ["#38bdf8", "#60a5fa", "#2563eb", "#ffffff"],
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
        soldBg: "linear-gradient(145deg, rgba(88, 28, 135, 0.94), rgba(15, 23, 42, 0.96))",
        soldBorder: "2.5px solid #e879f9",
        soldShadow: "0 0 42px rgba(232, 121, 249, 0.82), 0 12px 30px rgba(0,0,0,0.85)",
        soldAccent: "#f5d0fe",
        confettiColors: ["#f472b6", "#e879f9", "#a855f7", "#ffffff"],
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
        soldBg: "linear-gradient(145deg, rgba(6, 78, 59, 0.94), rgba(15, 23, 42, 0.96))",
        soldBorder: "2.5px solid #34d399",
        soldShadow: "0 0 38px rgba(52, 211, 153, 0.78), 0 12px 28px rgba(0,0,0,0.8)",
        soldAccent: "#6ee7b7",
        confettiColors: ["#34d399", "#6ee7b7", "#10b981", "#ffffff"],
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
        soldBg: "linear-gradient(145deg, rgba(51, 65, 85, 0.94), rgba(15, 23, 42, 0.96))",
        soldBorder: "2px solid #e2e8f0",
        soldShadow: "0 0 32px rgba(226, 232, 240, 0.65), 0 12px 28px rgba(0,0,0,0.8)",
        soldAccent: "#f1f5f9",
        confettiColors: ["#f8fafc", "#cbd5e1", "#94a3b8", "#ffffff"],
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
  const [cardScalePct, setCardScalePct] = useState<number>(100);
  const [celebrationBanner, setCelebrationBanner] = useState<{
    id: string;
    memberName: string;
    sigName: string;
    multiplier: SigRainMultiplier;
    contribution: number;
    soldBy?: string;
    expiresAt: number;
  } | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [renderNowMs, setRenderNowMs] = useState<number>(() => Date.now());

  const serverOffsetRef = useRef<number>(0);
  const expiredSentRef = useRef<Set<string>>(new Set());
  const soldSfxEnabledRef = useRef<boolean>(true);
  const soldSfxVolumeRef = useRef<number>(0.8);
  const soldSfxUrlRef = useRef<string>("");
  const expireSfxEnabledRef = useRef<boolean>(true);
  const expireSfxVolumeRef = useRef<number>(0.8);
  const expireSfxFilesRef = useRef<SigRainSfxItem[]>([]);
  const playedExpireSfxRef = useRef<Set<string>>(new Set());

  const playRandomExpireSfx = (itemId: string) => {
    if (!expireSfxEnabledRef.current) return;
    if (playedExpireSfxRef.current.has(itemId)) return;
    playedExpireSfxRef.current.add(itemId);
    const vol = Math.max(0, Math.min(1, expireSfxVolumeRef.current));
    const list = expireSfxFilesRef.current;
    const chosen = list.length > 0 ? list[Math.floor(Math.random() * list.length)] : undefined;
    if (chosen?.url) {
      const audio = new Audio(chosen.url);
      audio.volume = vol;
      void audio.play().catch(() => {
        audioManager.setMuted(false);
        audioManager.setVolume(vol);
        audioManager.play("FAIL");
      });
      return;
    }
    audioManager.setMuted(false);
    audioManager.setVolume(vol);
    audioManager.play("FAIL");
  };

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

    void audioManager.preloadAll();
    const unlock = () => {
      void audioManager.preloadAll();
    };
    window.addEventListener("pointerdown", unlock, { once: true });

    const updateSize = () => {
      setViewport({ w: window.innerWidth || 1920, h: window.innerHeight || 1080 });
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("resize", updateSize);
      document.body.style.cursor = "";
    };
  }, []);

  useEffect(() => {
    const unsub = connectSigRainSync(roomId, (event) => {
      if (event.type === "sigRain:sync") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems(event.payload.items || []);
        if (typeof event.payload.config?.cardScalePct === "number") {
          setCardScalePct(event.payload.config.cardScalePct);
        }
        if (typeof event.payload.config?.soldSfxEnabled === "boolean") {
          soldSfxEnabledRef.current = event.payload.config.soldSfxEnabled;
        }
        if (typeof event.payload.config?.soldSfxVolume === "number") {
          soldSfxVolumeRef.current = event.payload.config.soldSfxVolume;
        }
        soldSfxUrlRef.current = event.payload.config?.soldSfxUrl || "";
        if (typeof event.payload.config?.expireSfxEnabled === "boolean") {
          expireSfxEnabledRef.current = event.payload.config.expireSfxEnabled;
        }
        if (typeof event.payload.config?.expireSfxVolume === "number") {
          expireSfxVolumeRef.current = event.payload.config.expireSfxVolume;
        }
        expireSfxFilesRef.current = Array.isArray(event.payload.config?.expireSfxFiles)
          ? event.payload.config.expireSfxFiles
          : [];
        return;
      }
      if (event.type === "sigRain:config") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        if (typeof event.payload.config?.cardScalePct === "number") {
          setCardScalePct(event.payload.config.cardScalePct);
        }
        if (typeof event.payload.config?.soldSfxEnabled === "boolean") {
          soldSfxEnabledRef.current = event.payload.config.soldSfxEnabled;
        }
        if (typeof event.payload.config?.soldSfxVolume === "number") {
          soldSfxVolumeRef.current = event.payload.config.soldSfxVolume;
        }
        soldSfxUrlRef.current = event.payload.config?.soldSfxUrl || "";
        if (typeof event.payload.config?.expireSfxEnabled === "boolean") {
          expireSfxEnabledRef.current = event.payload.config.expireSfxEnabled;
        }
        if (typeof event.payload.config?.expireSfxVolume === "number") {
          expireSfxVolumeRef.current = event.payload.config.expireSfxVolume;
        }
        expireSfxFilesRef.current = Array.isArray(event.payload.config?.expireSfxFiles)
          ? event.payload.config.expireSfxFiles
          : [];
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
        setCelebrationBanner({
          id: soldItem.id,
          memberName: soldItem.soldMemberName || "판매 완료",
          sigName: soldItem.name,
          multiplier: soldItem.multiplier,
          contribution: soldItem.price * soldItem.multiplier,
          soldBy: soldItem.soldBy,
          expiresAt: Date.now() + 2200,
        });
        if (soldSfxEnabledRef.current) {
          const vol = Math.max(0, Math.min(1, soldSfxVolumeRef.current));
          if (soldSfxUrlRef.current) {
            const audio = new Audio(soldSfxUrlRef.current);
            audio.volume = vol;
            void audio.play().catch(() => {
              audioManager.setMuted(false);
              audioManager.setVolume(vol);
              audioManager.play("CLEAR");
            });
          } else {
            audioManager.setMuted(false);
            audioManager.setVolume(vol);
            audioManager.play("CLEAR");
          }
        }
        try {
          const soldTheme = getMultiplierTheme(soldItem.multiplier);
          void confetti({
            particleCount: 110,
            spread: 115,
            startVelocity: 48,
            origin: { x: 0.5, y: 0.55 },
            colors: soldTheme.confettiColors,
            disableForReducedMotion: true,
          });
          window.setTimeout(() => {
            void confetti({
              particleCount: 70,
              spread: 95,
              startVelocity: 38,
              origin: { x: 0.3, y: 0.5 },
              colors: soldTheme.confettiColors,
              disableForReducedMotion: true,
            });
            void confetti({
              particleCount: 70,
              spread: 95,
              startVelocity: 38,
              origin: { x: 0.7, y: 0.5 },
              colors: soldTheme.confettiColors,
              disableForReducedMotion: true,
            });
          }, 160);
        } catch {
          /* ignore confetti errors */
        }
        return;
      }
      if (event.type === "sigRain:expire") {
        const { itemId, serverNow } = event.payload;
        serverOffsetRef.current = serverNow - Date.now();
        playRandomExpireSfx(itemId);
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
        setCelebrationBanner(null);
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
            if (y >= stageH - 180) {
              if (!expiredSentRef.current.has(it.id)) {
                expiredSentRef.current.add(it.id);
                playRandomExpireSfx(it.id);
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
            if (serverNow - (it.expiredAt ?? serverNow) > 1050) {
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

  const scaleFactor = Math.max(0.5, Math.min(2, (cardScalePct || 100) / 100));
  const safeSidePad = Math.max(20, Math.round(stageW * 0.03));
  const maxLaneCardW = Math.max(180, Math.floor((stageW - safeSidePad * 2 - 48) / 4));
  const baseCardW = Math.min(isVertical ? 250 : 320, maxLaneCardW);
  const cardW = baseCardW;
  const effectiveCardW = Math.round(baseCardW * scaleFactor);
  const usableW = Math.max(0, stageW - safeSidePad * 2 - effectiveCardW);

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
        @keyframes sigRainShockwave {
          0% { transform: translate(-50%, -50%) scale(0.3); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(2.4); opacity: 0; }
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
          const y = Math.round(Math.min(stageH - 180, CARD_START_Y + elapsedSec * effectiveSpeed));
          const x = Math.round(safeSidePad + Math.max(0, Math.min(1, item.laneX)) * usableW);
          const theme = getMultiplierTheme(item.multiplier);

          const isSold = item.status === "SOLD";
          const isExpired = item.status === "EXPIRED";
          const soldAgeMs = isSold ? Math.max(0, renderNowMs - (item.soldAt ?? renderNowMs)) : 0;
          const expiredAgeMs = isExpired ? Math.max(0, renderNowMs - (item.expiredAt ?? renderNowMs)) : 0;
          const opacity = isSold
            ? soldAgeMs > 1400
              ? Math.max(0, 1 - (soldAgeMs - 1400) / 500)
              : 1
            : isExpired
            ? expiredAgeMs > 650
              ? Math.max(0, 1 - (expiredAgeMs - 650) / 400)
              : 1
            : 1;

          return (
            <div
              key={item.id}
              className="absolute"
              style={{
                left: x,
                top: y,
                width: effectiveCardW,
                opacity,
                transform: isSold ? "scale(1.08)" : isExpired ? "scale(1.12)" : undefined,
                transition: isSold || isExpired ? "transform 160ms ease-out" : undefined,
              }}
            >
              <div style={{ width: cardW, zoom: scaleFactor }}>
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
                    ? theme.soldBg
                    : isExpired
                    ? "linear-gradient(145deg, rgba(127, 29, 29, 0.95), rgba(15, 23, 42, 0.96))"
                    : "rgba(10, 15, 28, 0.88)",
                  border: isSold
                    ? theme.soldBorder
                    : isExpired
                    ? "2px solid #f97316"
                    : theme.border,
                  boxShadow: isSold
                    ? theme.soldShadow
                    : isExpired
                    ? "0 0 42px rgba(249, 115, 22, 0.85), 0 0 24px rgba(239, 68, 68, 0.8)"
                    : theme.shadow,
                }}
              >
                {/* 시그 롤링 스타일 가로 프레임 (이미지 축소, 배수·금액 강조) */}
                {item.imageUrl ? (
                  <div className="relative w-[78%] mx-auto aspect-[16/9] rounded-xl overflow-hidden bg-black/45 border border-white/15 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-contain object-center select-none"
                    />
                  </div>
                ) : (
                  <div className="w-full py-2.5 rounded-xl bg-slate-900/90 border border-white/15 flex items-center justify-center px-2 text-center">
                    <span className="text-base font-black text-white truncate">{item.name}</span>
                  </div>
                )}

                <div className="mt-2 flex flex-col items-center gap-1 px-0.5">
                  <span
                    className="inline-flex items-center px-3.5 py-1 rounded-full text-[20px] font-black tracking-tight whitespace-nowrap shrink-0 shadow-lg leading-none"
                    style={{ background: theme.badgeBg, color: theme.badgeText }}
                  >
                    기여도 x{item.multiplier}
                  </span>
                  <span
                    className="text-[26px] font-black text-amber-300 tabular-nums whitespace-nowrap shrink-0 leading-tight"
                    style={{
                      textShadow: "0 2px 4px rgba(0,0,0,0.98)",
                    }}
                  >
                    {item.price.toLocaleString()}
                  </span>
                </div>

                {/* 해당 카드 위에 직접 크게 판매 완료 오버레이 표시 */}
                {isSold ? (
                  <div
                    className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 rounded-2xl px-2 text-center"
                    style={{
                      background: theme.soldBg,
                      border: theme.soldBorder,
                      boxShadow: theme.soldShadow,
                    }}
                  >
                    <span
                      className="px-3.5 py-1 rounded-full text-lg font-black tracking-wider shadow-lg -rotate-3"
                      style={{
                        background: theme.badgeBg,
                        color: theme.badgeText,
                        boxShadow: "0 4px 14px rgba(0,0,0,0.55)",
                      }}
                    >
                      판매 완료!
                    </span>
                    {item.soldMemberName ? (
                      <div
                        className="mt-0.5 text-2xl font-black text-white tracking-tight leading-none truncate max-w-full"
                        style={{ textShadow: "0 2px 6px rgba(0,0,0,0.98)" }}
                      >
                        {item.soldMemberName}
                      </div>
                    ) : null}
                    <div
                      className="text-lg font-black tabular-nums leading-none"
                      style={{
                        color: theme.soldAccent,
                        textShadow: "0 2px 5px rgba(0,0,0,0.98)",
                      }}
                    >
                      +{(item.price * item.multiplier).toLocaleString()}
                    </div>
                    {item.soldBy ? (
                      <div className="text-[11px] font-bold text-white/90 truncate max-w-full">
                        구매: {item.soldBy}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* 파티클 버스트 (판매 완료 — 카드 배수 컬러 연동) */}
              {isSold && soldAgeMs < 1400 ? (
                <div className="pointer-events-none absolute left-1/2 top-1/2">
                  {BURST_PARTICLES.map((p, pIdx) => {
                    const pColor =
                      theme.confettiColors[pIdx % theme.confettiColors.length] ?? p.color;
                    return (
                      <span
                        key={p.id}
                        className="absolute rounded-full"
                        style={
                          {
                            width: p.size,
                            height: p.size,
                            background: pColor,
                            boxShadow: `0 0 12px ${pColor}`,
                            "--dx": `${p.dx}px`,
                            "--dy": `${p.dy}px`,
                            animation: "sigRainBurst 950ms ease-out forwards",
                          } as React.CSSProperties
                        }
                      />
                    );
                  })}
                </div>
              ) : null}

              {/* 타임오버 폭파 이펙트 */}
              {isExpired && expiredAgeMs < 1000 ? (
                <div className="pointer-events-none absolute left-1/2 top-1/2 z-20">
                  <div
                    className="absolute w-32 h-32 rounded-full border-4 border-orange-400/90"
                    style={{
                      boxShadow: "0 0 28px rgba(249,115,22,0.9)",
                      animation: "sigRainShockwave 700ms ease-out forwards",
                    }}
                  />
                  <div
                    className="absolute -translate-x-1/2 -translate-y-1/2 text-5xl drop-shadow-[0_0_16px_rgba(249,115,22,0.95)]"
                  >
                    💥
                  </div>
                  {EXPLODE_PARTICLES.map((p) => (
                    <span
                      key={p.id}
                      className="absolute rounded-full"
                      style={
                        {
                          width: p.size,
                          height: p.size,
                          background: p.color,
                          boxShadow: `0 0 14px ${p.color}`,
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
            </div>
          );
        })}

        {/* 화면 중앙 대형 판매 완료 멤버 표시 (카드 배수 컬러 연동) */}
        {celebrationBanner && Date.now() < celebrationBanner.expiresAt ? (
          (() => {
            const bTheme = getMultiplierTheme(celebrationBanner.multiplier);
            return (
              <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center">
                <div
                  key={celebrationBanner.id}
                  className="rounded-3xl px-10 py-6 text-center"
                  style={{
                    background: bTheme.soldBg,
                    border: bTheme.soldBorder,
                    boxShadow: bTheme.soldShadow,
                  }}
                >
                  <div
                    className="inline-block px-4 py-1 rounded-full text-xs font-black tracking-widest mb-2"
                    style={{ background: bTheme.badgeBg, color: bTheme.badgeText }}
                  >
                    🎉 판매 완료 · 기여도 x{celebrationBanner.multiplier}
                  </div>
                  <div
                    className="text-5xl font-black text-white tracking-tight"
                    style={{ textShadow: "0 4px 16px rgba(0,0,0,0.98)" }}
                  >
                    {celebrationBanner.memberName}
                  </div>
                  <div
                    className="mt-2 text-lg font-extrabold tabular-nums"
                    style={{ color: bTheme.soldAccent }}
                  >
                    {celebrationBanner.sigName} · +{celebrationBanner.contribution.toLocaleString()}
                  </div>
                  {celebrationBanner.soldBy ? (
                    <div className="mt-1 text-sm font-bold text-white/90">
                      구매: {celebrationBanner.soldBy}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })()
        ) : null}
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
