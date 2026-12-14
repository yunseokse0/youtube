"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  formatManLabel,
  NANSA_RANDOM_TTS_VOICE_ID,
  normalizeNansaDayOverlayTheme,
} from "@/lib/nansa-day";
import { useSSEConnection } from "@/lib/sse-client";
import type { NansaDayOverlayTheme, NansaDayShotEvent, NansaDayState } from "@/types";

type ThemeTokens = {
  containerBg: string;
  borderColor: string;
  leftBarColor: string;
  topLineColor: string;
  badgeBg: string;
  badgeText: string;
  countColor: string;
  penaltyBg: string;
  penaltyText: string;
  targetBoxBg: string;
  targetBoxBorder: string;
  messageBg: string;
  messageBorder: string;
  messageLabelColor: string;
  shadow: string;
  radius: number;
};

const OVERLAY_THEME_TOKENS: Record<NansaDayOverlayTheme, ThemeTokens> = {
  broadcast: {
    containerBg: "rgba(11, 12, 16, 0.94)",
    borderColor: "rgba(255, 255, 255, 0.14)",
    leftBarColor: "#e11d48",
    topLineColor: "transparent",
    badgeBg: "#e11d48",
    badgeText: "#ffffff",
    countColor: "#fbbf24",
    penaltyBg: "#be123c",
    penaltyText: "#ffffff",
    targetBoxBg: "rgba(255, 255, 255, 0.06)",
    targetBoxBorder: "rgba(255, 255, 255, 0.12)",
    messageBg: "rgba(255, 255, 255, 0.05)",
    messageBorder: "rgba(253, 224, 71, 0.35)",
    messageLabelColor: "#d4d4d8",
    shadow: "0 16px 40px rgba(0, 0, 0, 0.55)",
    radius: 10,
  },
  studio: {
    containerBg: "rgba(15, 16, 17, 0.95)",
    borderColor: "#2c2f36",
    leftBarColor: "transparent",
    topLineColor: "#5e6ad2",
    badgeBg: "rgba(94, 106, 210, 0.22)",
    badgeText: "#c7d2fe",
    countColor: "#93c5fd",
    penaltyBg: "rgba(244, 63, 94, 0.18)",
    penaltyText: "#fda4af",
    targetBoxBg: "rgba(255, 255, 255, 0.04)",
    targetBoxBorder: "#2c2f36",
    messageBg: "#141517",
    messageBorder: "#343740",
    messageLabelColor: "#8a8f98",
    shadow: "0 14px 36px rgba(0, 0, 0, 0.5)",
    radius: 12,
  },
  gold: {
    containerBg: "rgba(16, 13, 8, 0.95)",
    borderColor: "rgba(212, 168, 67, 0.65)",
    leftBarColor: "transparent",
    topLineColor: "#d4a843",
    badgeBg: "rgba(212, 168, 67, 0.2)",
    badgeText: "#f6d88b",
    countColor: "#f6d88b",
    penaltyBg: "rgba(185, 28, 28, 0.9)",
    penaltyText: "#fef2f2",
    targetBoxBg: "rgba(212, 168, 67, 0.08)",
    targetBoxBorder: "rgba(212, 168, 67, 0.3)",
    messageBg: "rgba(255, 255, 255, 0.04)",
    messageBorder: "rgba(212, 168, 67, 0.32)",
    messageLabelColor: "#d4a843",
    shadow: "0 16px 40px rgba(0, 0, 0, 0.6)",
    radius: 10,
  },
  violet: {
    containerBg: "rgba(15, 10, 26, 0.94)",
    borderColor: "rgba(139, 92, 246, 0.6)",
    leftBarColor: "#8b5cf6",
    topLineColor: "transparent",
    badgeBg: "rgba(124, 58, 237, 0.32)",
    badgeText: "#ede9fe",
    countColor: "#fde047",
    penaltyBg: "#e11d48",
    penaltyText: "#ffffff",
    targetBoxBg: "rgba(139, 92, 246, 0.12)",
    targetBoxBorder: "rgba(167, 139, 250, 0.32)",
    messageBg: "rgba(255, 255, 255, 0.05)",
    messageBorder: "rgba(167, 139, 250, 0.35)",
    messageLabelColor: "#c4b5fd",
    shadow: "0 16px 40px rgba(0, 0, 0, 0.58)",
    radius: 12,
  },
  neon: {
    containerBg: "rgba(6, 11, 28, 0.94)",
    borderColor: "rgba(34, 211, 238, 0.65)",
    leftBarColor: "#06b6d4",
    topLineColor: "#ec4899",
    badgeBg: "rgba(34, 211, 238, 0.2)",
    badgeText: "#a5f3fc",
    countColor: "#22d3ee",
    penaltyBg: "#db2777",
    penaltyText: "#ffffff",
    targetBoxBg: "rgba(34, 211, 238, 0.08)",
    targetBoxBorder: "rgba(34, 211, 238, 0.35)",
    messageBg: "rgba(236, 72, 153, 0.08)",
    messageBorder: "rgba(244, 114, 182, 0.45)",
    messageLabelColor: "#67e8f9",
    shadow: "0 0 32px rgba(34, 211, 238, 0.28), 0 16px 40px rgba(0, 0, 0, 0.65)",
    radius: 14,
  },
  military: {
    containerBg: "rgba(17, 22, 16, 0.95)",
    borderColor: "rgba(132, 204, 22, 0.45)",
    leftBarColor: "#84cc16",
    topLineColor: "transparent",
    badgeBg: "rgba(132, 204, 22, 0.2)",
    badgeText: "#d9f99d",
    countColor: "#facc15",
    penaltyBg: "#b91c1c",
    penaltyText: "#fef2f2",
    targetBoxBg: "rgba(132, 204, 22, 0.08)",
    targetBoxBorder: "rgba(132, 204, 22, 0.3)",
    messageBg: "rgba(255, 255, 255, 0.04)",
    messageBorder: "rgba(250, 204, 21, 0.38)",
    messageLabelColor: "#bef264",
    shadow: "0 16px 40px rgba(0, 0, 0, 0.68)",
    radius: 6,
  },
  arcade: {
    containerBg: "rgba(16, 12, 42, 0.95)",
    borderColor: "#f43f5e",
    leftBarColor: "transparent",
    topLineColor: "#facc15",
    badgeBg: "#facc15",
    badgeText: "#1e1b4b",
    countColor: "#4ade80",
    penaltyBg: "#f43f5e",
    penaltyText: "#ffffff",
    targetBoxBg: "rgba(250, 204, 21, 0.1)",
    targetBoxBorder: "rgba(250, 204, 21, 0.45)",
    messageBg: "rgba(74, 222, 128, 0.08)",
    messageBorder: "rgba(74, 222, 128, 0.45)",
    messageLabelColor: "#fde047",
    shadow: "0 0 26px rgba(244, 63, 94, 0.35), 0 14px 36px rgba(0, 0, 0, 0.65)",
    radius: 16,
  },
  sakura: {
    containerBg: "rgba(32, 14, 24, 0.93)",
    borderColor: "rgba(244, 114, 182, 0.55)",
    leftBarColor: "#f472b6",
    topLineColor: "transparent",
    badgeBg: "rgba(244, 114, 182, 0.25)",
    badgeText: "#fbcfe8",
    countColor: "#fde047",
    penaltyBg: "#e11d48",
    penaltyText: "#fff1f2",
    targetBoxBg: "rgba(244, 114, 182, 0.12)",
    targetBoxBorder: "rgba(244, 114, 182, 0.35)",
    messageBg: "rgba(255, 255, 255, 0.06)",
    messageBorder: "rgba(251, 207, 232, 0.45)",
    messageLabelColor: "#f9a8d4",
    shadow: "0 0 28px rgba(244, 114, 182, 0.22), 0 16px 38px rgba(0, 0, 0, 0.58)",
    radius: 18,
  },
};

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

async function prefetchTypecastAudioUrl(
  text: string,
  voiceId: string,
  volume: number
): Promise<string | null> {
  if (!text.trim() || !voiceId || voiceId === NANSA_RANDOM_TTS_VOICE_ID) {
    return null;
  }
  try {
    const res = await fetch("/api/nansa-day/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voiceId, volume }),
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

async function playTtsWithPrefetch(
  prefetchedUrlPromise: Promise<string | null> | null,
  text: string,
  voiceId: string,
  volume: number
): Promise<void> {
  if (!text.trim()) {
    await new Promise((r) => window.setTimeout(r, 3500));
    return;
  }
  const isRandomFallback = voiceId === NANSA_RANDOM_TTS_VOICE_ID;
  const url = prefetchedUrlPromise
    ? await prefetchedUrlPromise
    : await prefetchTypecastAudioUrl(text, voiceId, volume);
  if (url) {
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
        window.setTimeout(finish, 300);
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
  await speakBrowserKoreanFallback(text, isRandomFallback);
}

let sharedSfxCtx: AudioContext | null = null;

function getSfxAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedSfxCtx || sharedSfxCtx.state === "closed") {
      sharedSfxCtx = new AudioCtx();
    }
    if (sharedSfxCtx.state === "suspended") {
      void sharedSfxCtx.resume().catch(() => {});
    }
    return sharedSfxCtx;
  } catch {
    return null;
  }
}

function triggerSingleGunshot(ctx: AudioContext, startAt: number, gainLevel: number): void {
  // 1) Crisp filtered noise crack
  const noiseDur = 0.14;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * noiseDur));
  const noiseBuf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.22));
  }
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1900, startAt);
  filter.frequency.exponentialRampToValueAtTime(380, startAt + noiseDur);
  filter.Q.value = 0.85;

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, startAt);
  noiseGain.gain.linearRampToValueAtTime(gainLevel * 0.9, startAt + 0.006);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, startAt + noiseDur);

  noiseSrc.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noiseSrc.start(startAt);
  noiseSrc.stop(startAt + noiseDur + 0.02);

  // 2) Punchy low-end body thump
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(190, startAt);
  osc.frequency.exponentialRampToValueAtTime(42, startAt + 0.11);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.0001, startAt);
  oscGain.gain.linearRampToValueAtTime(gainLevel * 0.65, startAt + 0.004);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.12);

  osc.connect(oscGain);
  oscGain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + 0.14);
}

const sfxBufferCache = new Map<string, AudioBuffer>();
const sfxLoadInFlight = new Map<string, Promise<AudioBuffer | null>>();
const sfxAudioElCache = new Map<string, HTMLAudioElement>();

function preloadCustomSfxAudioEl(url: string): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  const key = String(url || "").trim();
  if (!key) return null;
  const cached = sfxAudioElCache.get(key);
  if (cached) return cached;
  try {
    const el = new Audio(key);
    el.preload = "auto";
    el.load();
    sfxAudioElCache.set(key, el);
    return el;
  } catch {
    return null;
  }
}

async function loadCustomSfxBuffer(url: string): Promise<AudioBuffer | null> {
  const key = String(url || "").trim();
  if (!key) return null;
  preloadCustomSfxAudioEl(key);
  const cached = sfxBufferCache.get(key);
  if (cached) return cached;
  const existing = sfxLoadInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    const ctx = getSfxAudioContext();
    if (!ctx) return null;
    try {
      const res = await fetch(key, { cache: "force-cache" });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      sfxBufferCache.set(key, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      sfxLoadInFlight.delete(key);
    }
  })();
  sfxLoadInFlight.set(key, task);
  return task;
}

async function ensureAudioContextRunning(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === "closed") return false;
  const wasSuspended = ctx.state === "suspended";
  if (wasSuspended) {
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 800)),
      ]);
    } catch {
      /* noop */
    }
  }
  if (ctx.state === "running" && wasSuspended) {
    // 첫 발 소리 씹힘 방지: 무음 1샘플 웜업 후 오디오 출력 장치 깨움 대기
    try {
      const dummy = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = dummy;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* noop */
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 90));
  }
  return ctx.state === "running";
}

/** 발사한 총알 개수만큼 커스텀 업로드 효과음(프리로드 AudioBuffer 우선) 또는 내장 Web Audio 총성을 연발 재생 (최대 20발 캡) */
async function playBulletSfxBurst(
  bulletCount: number,
  volumePct: number,
  customSfxUrl?: string
): Promise<void> {
  const count = Math.max(1, Math.min(20, Math.floor(Number(bulletCount) || 1)));
  const clampedVol = Math.max(0, Math.min(200, Number(volumePct) || 80));
  if (clampedVol <= 0) return;

  const url = String(customSfxUrl || "").trim();
  const ctx = getSfxAudioContext();
  if (ctx) {
    await ensureAudioContextRunning(ctx);
  }

  // 1순위: 프리로드된 AudioBuffer로 정확한 타이밍 연발 재생 (네트워크 지연/누락 없음)
  if (url && ctx) {
    try {
      const buffer = await Promise.race<AudioBuffer | null>([
        loadCustomSfxBuffer(url),
        new Promise<AudioBuffer | null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
      ]);
      if (buffer && ctx.state === "running") {
        const spacingSec = 0.16;
        const gainVal = Math.max(0, Math.min(1.5, clampedVol / 100));
        const now = ctx.currentTime + 0.02;
        for (let i = 0; i < count; i++) {
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          const g = ctx.createGain();
          g.gain.value = i === 0 ? gainVal : gainVal * (0.9 + Math.random() * 0.1);
          src.connect(g);
          g.connect(ctx.destination);
          src.start(now + i * spacingSec);
        }
        const totalMs = Math.min(2200, Math.round((count - 1) * spacingSec * 1000 + Math.min(buffer.duration * 1000, 150)));
        await new Promise<void>((resolve) => window.setTimeout(resolve, totalMs));
        return;
      }
    } catch {
      /* fall back below */
    }
  }

  // 2순위: HTML Audio 폴백 (AudioContext가 suspend된 환경 등)
  if (url) {
    try {
      const spacingMs = 160;
      const audioVol = Math.max(0, Math.min(1, clampedVol / 100));
      let startedAny = false;
      const playWithTimeout = (audio: HTMLAudioElement, ms: number) =>
        Promise.race<boolean>([
          audio
            .play()
            .then(() => true)
            .catch(() => false),
          new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), ms)),
        ]);
      for (let i = 0; i < count; i++) {
        const baseEl = preloadCustomSfxAudioEl(url);
        const audio = baseEl ? (baseEl.cloneNode(true) as HTMLAudioElement) : new Audio(url);
        audio.preload = "auto";
        audio.currentTime = 0;
        audio.volume = audioVol;
        const ok = await playWithTimeout(audio, 1200);
        if (ok) {
          startedAny = true;
        } else if (i === 0 && !startedAny) {
          break;
        }
        if (i < count - 1) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, spacingMs));
        }
      }
      if (startedAny) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 80));
        return;
      }
    } catch {
      /* fall back to built-in gunshot below */
    }
  }

  // 3순위: 내장 Web Audio 총성 합성 폴백
  if (!ctx) return;
  const spacingSec = 0.13;
  const totalMs = Math.min(2200, Math.round((count - 1) * spacingSec * 1000 + 80));
  try {
    const baseGain = Math.min(0.65, (clampedVol / 100) * 0.36);
    const now = ctx.currentTime + 0.02;
    for (let i = 0; i < count; i++) {
      const shotGain = i === 0 ? baseGain : baseGain * (0.85 + Math.random() * 0.15);
      triggerSingleGunshot(ctx, now + i * spacingSec, shotGain);
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, totalMs));
  } catch {
    /* noop */
  }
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
    const sfxUrl = String(nansaDay?.settings?.sfxUrl || "").trim();
    if (sfxUrl && nansaDay?.settings?.sfxEnabled !== false) {
      void loadCustomSfxBuffer(sfxUrl);
    }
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
        const volume = Number(settingsRef.current?.ttsVolume ?? 80);
        const sfxEnabled = settingsRef.current ? settingsRef.current.sfxEnabled !== false : true;
        const sfxVolume = Number(settingsRef.current?.sfxVolume ?? 80);
        const sfxUrl = String(settingsRef.current?.sfxUrl || "").trim();
        const voiceId = String(next.ttsVoiceId || settingsRef.current?.ttsVoiceId || "").trim();
        const shouldSpeak = masterTts && next.ttsEnabledForTarget;
        // 총성 효과음이 재생되는 동안 Typecast TTS 오디오를 병렬로 미리 합성해 갭을 최소화
        const prefetchedTtsPromise = shouldSpeak
          ? prefetchTypecastAudioUrl(next.ttsText, voiceId, volume)
          : null;
        const minDisplayPromise = new Promise<void>((r) => window.setTimeout(r, 4200));
        if (sfxEnabled) {
          await Promise.race([
            playBulletSfxBurst(next.bulletCount, sfxVolume, sfxUrl),
            new Promise<void>((r) => window.setTimeout(r, 2400)),
          ]);
        }
        if (shouldSpeak) {
          await Promise.all([
            playTtsWithPrefetch(prefetchedTtsPromise, next.ttsText, voiceId, volume),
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
    [enqueueShots, pumpQueue, userId]
  );
  useSSEConnection(onSSE);

  const showMessage = nansaDay?.settings?.overlayShowMessage !== false;
  const isPaused = Boolean(nansaDay?.settings?.overlayPaused);
  const urlThemeParam = (sp.get("theme") || "").trim();
  const activeThemeId = normalizeNansaDayOverlayTheme(
    urlThemeParam || nansaDay?.settings?.overlayTheme
  );
  const theme = OVERLAY_THEME_TOKENS[activeThemeId];

  return (
    <div className="min-h-screen w-full bg-transparent flex items-start justify-center p-6 pointer-events-none select-none">
      <style>{`
        @keyframes nansaSlideIn {
          0% { opacity: 0; transform: translateY(-10px) scale(0.985); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes nansaTargetReveal {
          0% { opacity: 0; transform: translateY(5px) scale(0.97); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes nansaMsgReveal {
          0% { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes nansaProgressShrink {
          0% { transform: scaleX(1); }
          100% { transform: scaleX(0); }
        }
        @keyframes nansaTargetPulse {
          0% { transform: scale(0.85); opacity: 0.7; }
          50% { transform: scale(1.06); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>

      {!isPaused && activeShot ? (
        <div
          key={activeShot.id}
          style={{
            animation: "nansaSlideIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards",
            backgroundColor: theme.containerBg,
            border: `1px solid ${theme.borderColor}`,
            borderRadius: theme.radius,
            boxShadow: theme.shadow,
            borderLeftWidth: theme.leftBarColor !== "transparent" ? 5 : 1,
            borderLeftColor: theme.leftBarColor !== "transparent" ? theme.leftBarColor : theme.borderColor,
            borderTopWidth: theme.topLineColor !== "transparent" ? 3 : 1,
            borderTopColor: theme.topLineColor !== "transparent" ? theme.topLineColor : theme.borderColor,
            maxWidth: 600,
          }}
          className="relative w-full overflow-hidden backdrop-blur-md"
        >
          <div className="px-6 py-4 space-y-3 text-center">
            {/* 상단 과녁 이미지 + 총알 수 */}
            <div className="flex items-center justify-center gap-3">
              <div
                className="relative flex h-12 w-12 shrink-0 items-center justify-center"
                style={{ animation: "nansaTargetPulse 0.45s cubic-bezier(0.22, 1, 0.36, 1) forwards" }}
              >
                <svg viewBox="0 0 64 64" className="h-12 w-12 drop-shadow-[0_2px_8px_rgba(244,63,94,0.55)]" aria-hidden="true">
                  <circle cx="32" cy="32" r="28" fill="#ffffff" stroke="#ef4444" strokeWidth="4" />
                  <circle cx="32" cy="32" r="20" fill="#ef4444" />
                  <circle cx="32" cy="32" r="12" fill="#ffffff" />
                  <circle cx="32" cy="32" r="5.5" fill="#dc2626" />
                  <line x1="32" y1="2" x2="32" y2="12" stroke="#111827" strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="32" y1="52" x2="32" y2="62" stroke="#111827" strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="2" y1="32" x2="12" y2="32" stroke="#111827" strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="52" y1="32" x2="62" y2="32" stroke="#111827" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </div>
              <div className="text-left">
                <div
                  className="text-xl sm:text-2xl font-black tracking-tight text-white"
                  style={{ textShadow: "0 1px 3px rgba(0,0,0,0.92), 0 0 1px rgba(0,0,0,0.98)" }}
                >
                  익명 총알{" "}
                  <span className="tabular-nums" style={{ color: theme.countColor }}>
                    {activeShot.bulletCount}개
                  </span>{" "}
                  발사 완료!
                </div>
              </div>
            </div>

            {/* 2단계: 멤버이름 + 크게 강조된 벌금 */}
            <div
              className="inline-flex flex-wrap items-center justify-center gap-3 rounded-xl px-5 py-2.5"
              style={{
                opacity: 0,
                animation: "nansaTargetReveal 0.24s cubic-bezier(0.22, 1, 0.36, 1) 0.12s forwards",
                backgroundColor: theme.targetBoxBg,
                border: `1px solid ${theme.targetBoxBorder}`,
              }}
            >
              <span
                className="text-xl sm:text-2xl font-black text-white"
                style={{ textShadow: "0 1px 3px rgba(0,0,0,0.95)" }}
              >
                {activeShot.targetMemberName}
              </span>
              <span
                className="rounded-lg px-4 py-1 text-2xl sm:text-3xl font-black tabular-nums tracking-tight"
                style={{
                  backgroundColor: theme.penaltyBg,
                  color: theme.penaltyText,
                  textShadow: "0 2px 4px rgba(0,0,0,0.75)",
                }}
              >
                벌금 {formatManLabel(activeShot.penaltyWon)}!
              </span>
            </div>

            {/* 3단계: 사용자 지정 메시지 (오버레이와 동시에 즉시 표시) */}
            {showMessage && activeShot.message ? (
              <div
                style={{
                  backgroundColor: theme.messageBg,
                  border: `1px solid ${theme.messageBorder}`,
                }}
                className="mx-auto max-w-lg rounded-lg px-4 py-2.5"
              >
                <div
                  className="text-[10px] font-semibold tracking-wider mb-0.5"
                  style={{ color: theme.messageLabelColor }}
                >
                  익명 메시지
                </div>
                <div
                  className="text-base sm:text-lg font-extrabold text-yellow-300 break-words leading-snug"
                  style={{ textShadow: "0 1px 3px rgba(0,0,0,0.95), 0 0 1px rgba(0,0,0,0.98)" }}
                >
                  {activeShot.message}
                </div>
              </div>
            ) : null}
          </div>
          {/* 하단 최소 노출 시간 진행 바 */}
          <div className="h-[2px] w-full bg-white/10 overflow-hidden">
            <div
              className="h-full w-full origin-left"
              style={{
                backgroundColor:
                  theme.leftBarColor !== "transparent"
                    ? theme.leftBarColor
                    : theme.topLineColor !== "transparent"
                    ? theme.topLineColor
                    : theme.countColor,
                animation: "nansaProgressShrink 4.2s linear forwards",
              }}
            />
          </div>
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
