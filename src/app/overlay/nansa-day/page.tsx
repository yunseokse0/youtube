"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSSEConnection } from "@/lib/sse-client";
import type { NansaDayShotEvent, NansaDayState } from "@/types";

type PublicShot = Omit<NansaDayShotEvent, "shooterMemberId">;

function speakBrowserKoreanFallback(text: string): Promise<void> {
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
      utter.rate = 1.05;
      utter.pitch = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const koVoice = voices.find((v) => v.lang.toLowerCase().startsWith("ko"));
      if (koVoice) utter.voice = koVoice;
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
  if (voiceId) {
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
  await speakBrowserKoreanFallback(text);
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
        if (masterTts && next.ttsEnabledForTarget) {
          const voiceId = String(next.ttsVoiceId || settingsRef.current?.ttsVoiceId || "").trim();
          const volume = Number(settingsRef.current?.ttsVolume ?? 80);
          await speakTypecastOrFallback(next.ttsText, voiceId, volume);
        } else {
          await new Promise((r) => window.setTimeout(r, 4000));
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
      if (!baselineReadyRef.current) {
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
        enqueueShots([msg.shot]);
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

  return (
    <div className="min-h-screen w-full bg-transparent flex items-start justify-center p-6 pointer-events-none select-none">
      {!isPaused && activeShot ? (
        <div className="max-w-xl w-full rounded-2xl border-2 border-rose-500/80 bg-neutral-950/90 px-6 py-4 shadow-[0_0_30px_rgba(244,63,94,0.45)] backdrop-blur-md">
          <div className="flex items-center justify-center gap-2 text-center">
            <span className="text-2xl">🔫</span>
            <span className="text-xl sm:text-2xl font-black text-white tracking-tight">
              익명이 <span className="text-amber-300">{activeShot.targetMemberName}</span>에게{" "}
              {activeShot.bulletCount > 1 ? `${activeShot.bulletCount}연발 ` : ""}발사!{" "}
              <span className="text-rose-400">
                벌금 -{Number(activeShot.penaltyWon || 0).toLocaleString("ko-KR")}원!
              </span>
            </span>
          </div>
          {showMessage && activeShot.message ? (
            <div className="mt-2 rounded-lg bg-white/10 px-4 py-2 text-center text-base font-bold text-amber-100">
              “{activeShot.message}”
            </div>
          ) : null}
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
