"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

type ClockTheme = "dark-glass" | "neon" | "minimal" | "light" | "transparent";

function normalizeClockTheme(raw: string | null): ClockTheme {
  const v = String(raw || "").trim();
  if (v === "neon" || v === "minimal" || v === "light" || v === "transparent") return v;
  return "dark-glass";
}

function normalizeHex(raw: string | null, fallback: string): string {
  const s = String(raw || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(s) || /^[0-9a-fA-F]{3}$/.test(s)) return `#${s}`;
  return fallback;
}

function formatClockParts(now: Date, opts: { tz: string; format12h: boolean; showSeconds: boolean }) {
  const timeFmt = new Intl.DateTimeFormat("ko-KR", {
    timeZone: opts.tz,
    hour12: opts.format12h,
    hour: "2-digit",
    minute: "2-digit",
    ...(opts.showSeconds ? { second: "2-digit" } : {}),
  });
  const dateFmt = new Intl.DateTimeFormat("ko-KR", {
    timeZone: opts.tz,
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });

  const parts = timeFmt.formatToParts(now);
  const dayPeriod = parts.find((p) => p.type === "dayPeriod")?.value || "";
  const timeText = parts
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim();

  const dParts = dateFmt.formatToParts(now);
  const month = dParts.find((p) => p.type === "month")?.value || "";
  const day = dParts.find((p) => p.type === "day")?.value || "";
  const weekday = dParts.find((p) => p.type === "weekday")?.value || "";
  const dateText = `${month}.${day} (${weekday})`;

  return { dayPeriod, timeText, dateText };
}

function ClockOverlayContent() {
  const sp = useSearchParams();
  const theme = normalizeClockTheme(sp.get("theme"));
  const format12h = sp.get("format") === "12h";
  const showSeconds = sp.get("seconds") !== "0";
  const showDate = sp.get("date") !== "0";
  const tz = (sp.get("tz") || "Asia/Seoul").trim() || "Asia/Seoul";
  const label = (sp.get("label") || "").trim();

  const sizeNum = Number(sp.get("size"));
  const fontSize = Number.isFinite(sizeNum) ? Math.max(16, Math.min(96, Math.round(sizeNum))) : 36;
  const scale = fontSize / 36;

  const outlineNum = Number(sp.get("outline"));
  const outlineWidth = Number.isFinite(outlineNum)
    ? Math.max(0, Math.min(6, Math.round(outlineNum * 2) / 2))
    : 2;
  const outlineColor = normalizeHex(sp.get("outlineColor"), "#000000");

  const defaultTextColor =
    theme === "light" ? "#171717" : theme === "neon" ? "#f5d0fe" : "#ffffff";
  const textColor = normalizeHex(sp.get("color"), defaultTextColor);

  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 250);
    return () => window.clearInterval(timer);
  }, []);

  if (!now) return null;

  let formatted: { dayPeriod: string; timeText: string; dateText: string };
  try {
    formatted = formatClockParts(now, { tz, format12h, showSeconds });
  } catch {
    formatted = formatClockParts(now, { tz: "Asia/Seoul", format12h, showSeconds });
  }

  const textOutlineStyle: React.CSSProperties =
    outlineWidth > 0
      ? {
          WebkitTextStroke: `${outlineWidth * 2}px ${outlineColor}`,
          paintOrder: "stroke fill",
        }
      : {};

  const boxClass =
    theme === "transparent"
      ? "inline-flex flex-col items-start"
      : theme === "neon"
        ? "inline-flex flex-col items-start rounded-2xl border-2 border-fuchsia-400/75 bg-[#090414]/92 shadow-[0_0_26px_rgba(217,70,239,0.35)]"
        : theme === "minimal"
          ? "inline-flex flex-col items-start rounded-full border-2 border-white/25 bg-black/80 shadow-xl"
          : theme === "light"
            ? "inline-flex flex-col items-start rounded-2xl border-2 border-neutral-300 bg-white/95 shadow-xl"
            : "inline-flex flex-col items-start rounded-2xl border-2 border-white/20 bg-[#090c15]/92 shadow-2xl backdrop-blur-md";

  const padY = theme === "transparent" ? 4 : Math.round(12 * scale);
  const padX = theme === "transparent" ? 6 : Math.round(20 * scale);

  return (
    <main className="min-h-screen w-full bg-transparent p-3 select-none">
      <div
        className={boxClass}
        style={{
          padding: `${padY}px ${padX}px`,
          gap: `${Math.round(4 * scale)}px`,
        }}
      >
        {(showDate || label) && (
          <div
            className="flex items-center font-extrabold tracking-tight"
            style={{
              fontSize: `${Math.max(11, Math.round(fontSize * 0.42))}px`,
              gap: `${Math.round(8 * scale)}px`,
              color: theme === "light" ? "#525252" : "#cbd5e1",
              ...textOutlineStyle,
            }}
          >
            {label && (
              <span
                className="rounded px-1.5 py-0.5 font-black uppercase"
                style={{
                  backgroundColor:
                    theme === "light" ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.12)",
                  color: theme === "neon" ? "#f0abfc" : theme === "light" ? "#171717" : "#38bdf8",
                }}
              >
                {label}
              </span>
            )}
            {showDate && <span>{formatted.dateText}</span>}
          </div>
        )}
        <div className="flex items-baseline" style={{ gap: `${Math.round(8 * scale)}px` }}>
          {format12h && formatted.dayPeriod && (
            <span
              className="font-extrabold"
              style={{
                fontSize: `${Math.max(12, Math.round(fontSize * 0.5))}px`,
                color: theme === "neon" ? "#e879f9" : textColor,
                ...textOutlineStyle,
              }}
            >
              {formatted.dayPeriod}
            </span>
          )}
          <span
            className="font-black tabular-nums tracking-tight"
            style={{
              fontSize: `${fontSize}px`,
              lineHeight: 1.05,
              color: textColor,
              ...textOutlineStyle,
            }}
          >
            {formatted.timeText}
          </span>
        </div>
      </div>
    </main>
  );
}

export default function ClockOverlayPage() {
  return (
    <Suspense fallback={null}>
      <ClockOverlayContent />
    </Suspense>
  );
}
