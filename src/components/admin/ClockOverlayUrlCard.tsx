"use client";

import React, { useMemo, useState } from "react";

type ClockTheme = "dark-glass" | "neon" | "minimal" | "light" | "transparent";

const CLOCK_THEMES: readonly { id: ClockTheme; label: string }[] = [
  { id: "dark-glass", label: "다크 글래스" },
  { id: "neon", label: "네온" },
  { id: "minimal", label: "미니멀 캡슐" },
  { id: "light", label: "라이트" },
  { id: "transparent", label: "배경 투명 (글자만)" },
] as const;

export function ClockOverlayUrlCard() {
  const [theme, setTheme] = useState<ClockTheme>("dark-glass");
  const [format12h, setFormat12h] = useState<boolean>(false);
  const [showSeconds, setShowSeconds] = useState<boolean>(true);
  const [showDate, setShowDate] = useState<boolean>(true);
  const [size, setSize] = useState<number>(36);
  const [color, setColor] = useState<string>("");
  const [outline, setOutline] = useState<number>(2);
  const [label, setLabel] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);

  const path = useMemo(() => {
    const q = new URLSearchParams();
    q.set("host", "obs");
    if (theme !== "dark-glass") q.set("theme", theme);
    if (format12h) q.set("format", "12h");
    if (!showSeconds) q.set("seconds", "0");
    if (!showDate) q.set("date", "0");
    if (size !== 36) q.set("size", String(size));
    if (color) q.set("color", color.replace(/^#/, ""));
    if (outline !== 2) q.set("outline", String(outline));
    if (label.trim()) q.set("label", label.trim());
    return `/overlay/clock?${q.toString()}`;
  }, [theme, format12h, showSeconds, showDate, size, color, outline, label]);

  const copyUrl = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div className="rounded-lg border border-sky-400/25 bg-neutral-950/60 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-sky-300">🕒 현재시간 표기 오버레이 (`/overlay/clock`)</div>
          <div className="text-[11px] text-neutral-400 truncate max-w-[460px]">{path}</div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copyUrl()}
            className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1 text-xs font-semibold text-neutral-100 cursor-pointer"
          >
            {copied ? "복사됨!" : "URL 복사"}
          </button>
          <a
            href={path}
            target="_blank"
            rel="noreferrer"
            className="rounded bg-sky-700 hover:bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white"
          >
            미리보기 ↗
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select
          value={theme}
          onChange={(e) => setTheme(e.target.value as ClockTheme)}
          className="rounded border border-white/15 bg-neutral-900 px-2 py-1 text-xs text-white"
        >
          {CLOCK_THEMES.map((t) => (
            <option key={t.id} value={t.id}>
              테마: {t.label}
            </option>
          ))}
        </select>

        <select
          value={format12h ? "12h" : "24h"}
          onChange={(e) => setFormat12h(e.target.value === "12h")}
          className="rounded border border-white/15 bg-neutral-900 px-2 py-1 text-xs text-white"
        >
          <option value="24h">24시간제 (14:30)</option>
          <option value="12h">12시간제 (오후 02:30)</option>
        </select>

        <label className="inline-flex items-center gap-1 text-neutral-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showSeconds}
            onChange={(e) => setShowSeconds(e.target.checked)}
            className="rounded border-white/20 bg-neutral-900"
          />
          <span>초 표시</span>
        </label>

        <label className="inline-flex items-center gap-1 text-neutral-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showDate}
            onChange={(e) => setShowDate(e.target.checked)}
            className="rounded border-white/20 bg-neutral-900"
          />
          <span>날짜·요일</span>
        </label>

        <label className="inline-flex items-center gap-1.5 text-neutral-300">
          <span>크기</span>
          <input
            type="range"
            min={16}
            max={72}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="w-20 accent-sky-400"
          />
          <span className="font-mono text-[11px] text-sky-300">{size}px</span>
        </label>

        <label className="inline-flex items-center gap-1 text-neutral-300">
          <span>외곽선</span>
          <input
            type="number"
            min={0}
            max={6}
            step={0.5}
            value={outline}
            onChange={(e) => setOutline(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
            className="w-12 rounded border border-white/15 bg-neutral-900 px-1.5 py-0.5 text-center text-xs text-white"
          />
        </label>

        <label className="inline-flex items-center gap-1 text-neutral-300">
          <span>색상</span>
          <input
            type="color"
            value={color || "#ffffff"}
            onChange={(e) => setColor(e.target.value)}
            className="h-6 w-8 rounded border border-white/15 bg-transparent cursor-pointer"
          />
        </label>

        <input
          type="text"
          maxLength={16}
          placeholder="라벨 (예: KST)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="w-28 rounded border border-white/15 bg-neutral-900 px-2 py-1 text-xs text-white placeholder:text-neutral-500"
        />
      </div>
    </div>
  );
}
