"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatManLabel, NANSA_RANDOM_TTS_VOICE_ID } from "@/lib/nansa-day";
import { useSSEConnection } from "@/lib/sse-client";
import type { NansaDayShotEvent, NansaDayState } from "@/types";

type PublicShot = Omit<NansaDayShotEvent, "shooterMemberId">;

function speakBrowserKoreanFallback(text: string, randomize = false): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) {
      window.setTimeout(resolve, 3500);
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fallbackTimer = window.setTimeout(finish, 9000);
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = randomize ? 0.96 + Math.random() * 0.18 : 1.05;
      utter.pitch = randomize ? 0.85 + Math.random() * 0.35 : 1.0;
      const voices = window.speechSynthesis.getVoices();
      const koVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("ko"));
      if (koVoices.length > 0) {
        const picked = randomize
          ? koVoices[Math.floor(Math.random() * koVoices.length)]!
          : koVoices[0]!;
        utter.voice = picked;
      }
      utter.onend = () => {
        window.clearTimeout(fallbackTimer);
        window.setTimeout(finish, 600);
      };
      utter.onerror = () => {
        window.clearTimeout(fallbackTimer);
        window.setTimeout(finish, 1500);
      };
      window.speechSynthesis.speak(utter);
    } catch {
      window.clearTimeout(fallbackTimer);
      window.setTimeout(finish, 3000);
    }
  });
}

async function speakTypecastOrFallback(
  text: string,
  voiceId: string,
  volume: number
): Promise<void> {
  if (!text.trim()) {
    await new Promise((r) => window.setTimeout(r, 3500));
    return;
  }
  const isRandomFallback = voiceId === NANSA_RANDOM_TTS_VOICE_ID;
  if (voiceId && !isRandomFallback) {
    try {
      const res = await fetch("/api/nansa-day/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voiceId, volume }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            URL.revokeObjectURL(url);
            resolve();
          };
          const timer = window.setTimeout(finish, 15_000);
          const audio = new Audio(url);
          audio.onended = () => {
            window.clearTimeout(timer);
            window.setTimeout(finish, 500);
          };
          audio.onerror = () => {
            window.clearTimeout(timer);
            finish();
          };
          void audio.play().catch(() => {
            window.clearTimeout(timer);
            finish();
          });
        });
        return;
      }
    } catch {
      /* fallback below */
    }
  }
  await speakBrowserKoreanFallback(text, isRandomFallback);
}

function NansaDayOverlayInner() {
  const sp = useSearchParams();
  const userId = (sp.get("u") || "").trim();

  const [nansaDay, setNansaDay] = useState<NansaDayState | null>(null);
  const [activeShot, setActiveShot] = useState<PublicShot | null>(null);
  const queueRef = useRef<PublicShot[]>([]);
  const playingRef = useRef(false);
  const seenShotIdsRef = useRef<Set<string>>(new Set());
  const baselineReadyRef = useRef(false);
  const settingsRef = useRef<NansaDayState["settings"] | null>(null);

  useEffect(() => {
    if (nansaDay?.settings) settingsRef.current = nansaDay.settings;
  }, [nansaDay?.settings]);

  const pumpQueue = useCallback(async () => {
    if (playingRef.current) return;
    playingRef.current = true;
    try {
      while (queueRef.current.length > 0) {
        if (settingsRef.current?.overlayPaused) {
          queueRef.current = [];
          setActiveShot(null);
          break;
        }
        const next = queueRef.current.shift()!;
        setActiveShot(next);
        if (!next.effectPlayed && userId) {
          void fetch("/api/nansa-day", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "ack_play",
              userId,
              shotId: next.id,
            }),
          }).catch(() => {});
        }
        const masterTts = settingsRef.current ? settingsRef.current.ttsEnabled !== false : true;
        const minDisplayPromise = new Promise<void>((r) => window.setTimeout(r, 4200));
        if (masterTts && next.ttsEnabledForTarget) {
          const voiceId = String(next.ttsVoiceId || settingsRef.current?.ttsVoiceId || "").trim();
          const volume = Number(settingsRef.current?.ttsVolume ?? 80);
          await Promise.all([
            speakTypecastOrFallback(next.ttsText, voiceId, volume),
            minDisplayPromise,
          ]);
        } else {
          await minDisplayPromise;
        }
        setActiveShot(null);
        await new Promise((r) => window.setTimeout(r, 250));
      }
    } finally {
      playingRef.current = false;
    }
  }, [userId]);

  const enqueueShots = useCallback(
    (shots: PublicShot[]) => {
      const paused = Boolean(settingsRef.current?.overlayPaused);
      let added = false;
      for (const s of shots) {
        if (!s?.id || seenShotIdsRef.current.has(s.id)) continue;
        seenShotIdsRef.current.add(s.id);
        if (!paused) {
          queueRef.current.push(s);
          added = true;
        }
      }
      if (paused) {
        queueRef.current = [];
        setActiveShot(null);
        return;
      }
      if (added) void pumpQueue();
    },
    [pumpQueue]
  );

  const syncFromServer = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/nansa-day?u=${encodeURIComponent(userId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.nansaDay) return;
      const nd = data.nansaDay as NansaDayState;
      setNansaDay(nd);
      settingsRef.current = nd.settings;
      if (nd.settings?.overlayPaused) {
        queueRef.current = [];
        setActiveShot(null);
      }
      const logs = (nd.logs || []) as PublicShot[];
      if (!baselineReadyRef.current || !nd.settings?.autoPlayOnFire) {
        for (const l of logs) {
          if (l.id) seenShotIdsRef.current.add(l.id);
        }
        baselineReadyRef.current = true;
        return;
      }
      enqueueShots(logs.slice().reverse());
    } catch {
      /* noop */
    }
  }, [enqueueShots, userId]);

  useEffect(() => {
    void syncFromServer();
    const id = window.setInterval(() => void syncFromServer(), 6000);
    return () => window.clearInterval(id);
  }, [syncFromServer]);

  const onSSE = useCallback(
    (incoming: unknown) => {
      const msg = incoming as {
        type?: string;
        userId?: string;
        shot?: PublicShot;
        nansaDay?: NansaDayState;
      };
      if (!msg || (msg.userId && msg.userId !== userId)) return;
      if (msg.type === "nansa_day_shot" && msg.shot) {
        baselineReadyRef.current = true;
        if (settingsRef.current?.autoPlayOnFire) {
          enqueueShots([msg.shot]);
        } else if (msg.shot.id) {
          seenShotIdsRef.current.add(msg.shot.id);
        }
      } else if (msg.type === "nansa_day_replay" && msg.shot) {
        baselineReadyRef.current = true;
        if (!settingsRef.current?.overlayPaused) {
          queueRef.current.push(msg.shot);
          void pumpQueue();
        }
      } else if (msg.type === "nansa_day_updated" && msg.nansaDay) {
        setNansaDay(msg.nansaDay);
        settingsRef.current = msg.nansaDay.settings;
        if (msg.nansaDay.settings?.overlayPaused) {
          queueRef.current = [];
          setActiveShot(null);
        }
      }
    },
    [enqueueShots, userId]
  );
  useSSEConnection(onSSE);

  const showMessage = nansaDay?.settings?.overlayShowMessage !== false;
  const isPaused = Boolean(nansaDay?.settings?.overlayPaused);
  const [messageVisible, setMessageVisible] = useState(false);

  useEffect(() => {
    setMessageVisible(false);
    if (!activeShot || !showMessage || !activeShot.message) return;
    const timer = window.setTimeout(() => {
      setMessageVisible(true);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [activeShot, showMessage]);

  const bulletPips = activeShot ? Math.min(10, Math.max(1, Number(activeShot.bulletCount) || 1)) : 0;

  return (
    <div className="min-h-screen w-full bg-transparent flex items-start justify-center p-6 pointer-events-none select-none">
      <style>{`
        @keyframes nansaImpactIn {
          0% { opacity: 0; transform: scale(1.16) translateY(-10px); filter: brightness(1.8); }
          45% { opacity: 1; transform: scale(0.97) translateY(2px); filter: brightness(1.15); }
          75% { transform: scale(1.01) translateY(-1px); }
          100% { opacity: 1; transform: scale(1) translateY(0); filter: brightness(1); }
        }
        @keyframes nansaMsgReveal {
          0% { opacity: 0; transform: translateY(10px) scale(0.96); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes nansaPulseGlow {
          0%, 100% { box-shadow: 0 0 28px rgba(244,63,94,0.55), 0 0 60px rgba(245,158,11,0.22); }
          50% { box-shadow: 0 0 42px rgba(244,63,94,0.8), 0 0 80px rgba(245,158,11,0.35); }
        }
      `}</style>

      {!isPaused && activeShot ? (
        <div
          key={activeShot.id}
          style={{
            animation: "nansaImpactIn 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards, nansaPulseGlow 1.8s ease-in-out infinite",
          }}
          className="relative max-w-2xl w-full overflow-hidden rounded-2xl border-2 border-rose-500/90 bg-gradient-to-b from-neutral-950/95 via-rose-950/90 to-neutral-950/95 backdrop-blur-md"
        >
          {/* 상단 난사데이 경고 스트라이프 */}
          <div
            className="h-2 w-full"
            style={{
              backgroundImage:
                "repeating-linear-gradient(-45deg, #f59e0b 0 12px, #171717 12px 24px)",
            }}
          />

          {/* 코너 조준선 장식 */}
          <div className="pointer-events-none absolute top-4 left-3 h-4 w-4 border-t-2 border-l-2 border-amber-400/70" />
          <div className="pointer-events-none absolute top-4 right-3 h-4 w-4 border-t-2 border-r-2 border-amber-400/70" />
          <div className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2 border-rose-400/70" />
          <div className="pointer-events-none absolute bottom-3 right-3 h-4 w-4 border-b-2 border-r-2 border-rose-400/70" />

          <div className="px-7 py-5 space-y-3 text-center">
            {/* 상단 태그 & 탄환 인디케이터 */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/50 bg-rose-600/25 px-3 py-0.5 text-[11px] font-black tracking-wider text-rose-200">
                <span>🔫</span>
                <span>난사데이</span>
              </span>
              <div className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5">
                {Array.from({ length: bulletPips }).map((_, i) => (
                  <span key={i} className="inline-block h-2.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.9)]" />
                ))}
                {activeShot.bulletCount > 10 && (
                  <span className="ml-0.5 text-[10px] font-black text-amber-200">
                    +{activeShot.bulletCount - 10}
                  </span>
                )}
              </div>
            </div>

            {/* 1단계: 익명 총알 00개 발사 완료! */}
            <div className="text-2xl sm:text-3xl font-black tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
              익명 총알{" "}
              <span className="text-amber-300 underline decoration-amber-400/60 decoration-2 underline-offset-4">
                {activeShot.bulletCount}개
              </span>{" "}
              발사 완료!
            </div>

            {/* 2단계: 멤버이름 벌금 얼마! */}
            <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-xl border border-rose-400/40 bg-black/55 px-5 py-2 shadow-inner">
              <span className="text-xl sm:text-2xl font-black text-white">
                🎯 {activeShot.targetMemberName}
              </span>
              <span className="rounded-lg bg-rose-600/90 px-3 py-0.5 text-lg sm:text-xl font-black text-white shadow-[0_0_14px_rgba(244,63,94,0.7)]">
                벌금 {formatManLabel(activeShot.penaltyWon)}!
              </span>
            </div>

            {/* 3단계(순차 등장): 사용자 지정 메시지 */}
            {showMessage && activeShot.message && messageVisible ? (
              <div
                style={{ animation: "nansaMsgReveal 0.35s cubic-bezier(0.22, 1, 0.36, 1) forwards" }}
                className="mx-auto max-w-xl rounded-xl border border-amber-300/40 bg-gradient-to-r from-amber-500/15 via-white/10 to-rose-500/15 px-5 py-3 shadow-lg"
              >
                <div className="text-[10px] font-bold tracking-wider text-amber-300/90 uppercase mb-1">
                  💬 익명 메시지
                </div>
                <div className="text-lg sm:text-xl font-extrabold text-yellow-300 break-words leading-snug drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)]">
                  “{activeShot.message}”
                </div>
              </div>
            ) : null}
          </div>

          {/* 하단 경고 스트라이프 */}
          <div
            className="h-1.5 w-full opacity-80"
            style={{
              backgroundImage:
                "repeating-linear-gradient(-45deg, #f43f5e 0 12px, #171717 12px 24px)",
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

export default function NansaDayOverlayPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-transparent" />}>
      <NansaDayOverlayInner />
    </Suspense>
  );
}
