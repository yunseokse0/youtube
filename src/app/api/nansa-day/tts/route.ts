export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextRequest, NextResponse } from "next/server";
import {
  fetchAvailableTypecastVoices,
  filterTypecastVoices,
  getTypecastApiKey,
  type TypecastVoiceItem,
} from "@/lib/nansa-day-tts";

export type { TypecastVoiceItem };

const TYPECAST_API_HOST = "https://api.typecast.ai";

export async function GET(req: NextRequest) {
  const search = req.nextUrl.searchParams.get("search") || "";
  const language = req.nextUrl.searchParams.get("language") || "kor";
  const result = await fetchAvailableTypecastVoices(language);
  return NextResponse.json({
    ok: true,
    configured: result.configured,
    voices: filterTypecastVoices(result.voices, search, language),
  });
}

export async function POST(req: NextRequest) {
  const key = getTypecastApiKey();
  if (!key) {
    return NextResponse.json({ error: "TYPECAST_API_KEY_NOT_CONFIGURED" }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const text = String(body?.text || "").trim();
  const voiceId = String(body?.voiceId || "").trim();
  const volumeRaw = Number(body?.volume);
  const volume = Number.isFinite(volumeRaw) ? Math.min(200, Math.max(0, Math.round(volumeRaw))) : 80;

  if (!text) {
    return NextResponse.json({ error: "text_required" }, { status: 400 });
  }
  if (!voiceId) {
    return NextResponse.json({ error: "voiceId_required" }, { status: 400 });
  }

  try {
    const res = await fetch(`${TYPECAST_API_HOST}/v1/text-to-speech`, {
      method: "POST",
      headers: {
        "X-API-KEY": key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        voice_id: voiceId,
        text: text.slice(0, 300),
        model: "ssfm-v30",
        language: "kor",
        output: {
          volume,
          audio_pitch: 0,
          audio_tempo: 1,
          audio_format: "mp3",
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return NextResponse.json(
        { error: err?.detail || `typecast_failed_${res.status}` },
        { status: res.status === 401 ? 401 : 502 }
      );
    }

    const buffer = await res.arrayBuffer();
    const contentType = res.headers.get("content-type") || "audio/mpeg";
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
