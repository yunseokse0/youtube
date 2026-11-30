export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isValidUserId, resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { publishSseEvent } from "@/lib/sse-clients-hub";
import type { TickerSettings } from "@/types";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = searchParams.get("u")?.trim() || "";
  if (!userId || !isValidUserId(userId)) {
    return NextResponse.json({ error: "Invalid userId" }, { status: 400 });
  }

  try {
    const state = await loadAppStateForUserId(userId);
    return NextResponse.json({
      ok: true,
      settings: state?.tickerSettings || null,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }

    const rawUserId = String(body.userId || "").trim();
    const resolved = await resolveWriteUserId(rawUserId, req);
    if (!resolved.ok) {
      return writeUserIdErrorResponse(resolved);
    }
    const userId = resolved.userId;

    const incomingSettings = body.settings as Partial<TickerSettings> | undefined;
    if (!incomingSettings || typeof incomingSettings !== "object") {
      return NextResponse.json({ error: "Missing settings" }, { status: 400 });
    }

    const state = await loadAppStateForUserId(userId);
    const prevSettings = state?.tickerSettings;

    const nextSettings: TickerSettings = {
      enabled: incomingSettings.enabled !== undefined ? Boolean(incomingSettings.enabled) : prevSettings?.enabled !== false,
      badgeText: typeof incomingSettings.badgeText === "string" ? incomingSettings.badgeText : prevSettings?.badgeText || "NOTICE",
      badgeBgColor: typeof incomingSettings.badgeBgColor === "string" ? incomingSettings.badgeBgColor : prevSettings?.badgeBgColor || "#dc2626",
      badgeTextColor: typeof incomingSettings.badgeTextColor === "string" ? incomingSettings.badgeTextColor : prevSettings?.badgeTextColor || "#ffffff",
      text: typeof incomingSettings.text === "string" ? incomingSettings.text : prevSettings?.text || "",
      speedSec: Number.isFinite(Number(incomingSettings.speedSec)) ? Math.max(5, Math.min(180, Number(incomingSettings.speedSec))) : prevSettings?.speedSec || 35,
      fontSizePx: Number.isFinite(Number(incomingSettings.fontSizePx)) ? Math.max(10, Math.min(36, Number(incomingSettings.fontSizePx))) : prevSettings?.fontSizePx || 14,
      textColor: typeof incomingSettings.textColor === "string" ? incomingSettings.textColor : prevSettings?.textColor || "#ffffff",
      bgColor: typeof incomingSettings.bgColor === "string" ? incomingSettings.bgColor : prevSettings?.bgColor || "rgba(10, 10, 10, 0.85)",
    };

    const nextState = {
      ...(state || {}),
      tickerSettings: nextSettings,
      updatedAt: Date.now(),
    };

    await saveAppStateForRoulette(userId, nextState);
    await publishSseEvent({
      type: "ticker_updated",
      userId,
      settings: nextSettings,
      timestamp: Date.now(),
    });

    return NextResponse.json({ ok: true, settings: nextSettings });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
