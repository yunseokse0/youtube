export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextRequest, NextResponse } from "next/server";

const TYPECAST_API_HOST = "https://api.typecast.ai";
const VOICES_CACHE_TTL_MS = 60 * 60 * 1000;

export type TypecastVoiceItem = {
  voiceId: string;
  name: string;
  language: string | null;
  gender: string | null;
};

let voicesCache: { at: number; voices: TypecastVoiceItem[] } = { at: 0, voices: [] };

function getTypecastApiKey(): string {
  return String(process.env.TYPECAST_API_KEY || "").trim();
}

function normalizeVoice(raw: unknown): TypecastVoiceItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const voiceId = r.voice_id ?? r.voiceId ?? r.id;
  if (!voiceId) return null;
  return {
    voiceId: String(voiceId),
    name: String(r.voice_name ?? r.name ?? r.display_name ?? voiceId),
    language: r.language ? String(r.language) : r.lang ? String(r.lang) : null,
    gender: r.gender ? String(r.gender) : null,
  };
}

function filterVoices(voices: TypecastVoiceItem[], search: string, language: string): TypecastVoiceItem[] {
  let out = voices;
  if (language) {
    const lang = language.toLowerCase();
    out = out.filter((v) => !v.language || v.language.toLowerCase().includes(lang));
  }
  if (search.trim()) {
    const q = search.trim().toLowerCase();
    out = out.filter(
      (v) => v.name.toLowerCase().includes(q) || v.voiceId.toLowerCase().includes(q)
    );
  }
  return out;
}

export async function GET(req: NextRequest) {
  const search = req.nextUrl.searchParams.get("search") || "";
  const language = req.nextUrl.searchParams.get("language") || "kor";
  const key = getTypecastApiKey();

  if (Date.now() - voicesCache.at < VOICES_CACHE_TTL_MS && voicesCache.voices.length > 0) {
    return NextResponse.json({
      ok: true,
      configured: Boolean(key),
      voices: filterVoices(voicesCache.voices, search, language),
    });
  }

  if (key) {
    try {
      const res = await fetch(`${TYPECAST_API_HOST}/v2/voices`, {
        headers: {
          "X-API-KEY": key,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data.voices ?? data.result ?? data.data ?? []);
        const normalized = (Array.isArray(list) ? list : [])
          .map(normalizeVoice)
          .filter((v): v is TypecastVoiceItem => Boolean(v));
        voicesCache = { at: Date.now(), voices: normalized };
        return NextResponse.json({
          ok: true,
          configured: true,
          voices: filterVoices(normalized, search, language),
        });
      }
    } catch {
      /* fallback below */
    }
  }

  // Fallback: query toona public voices list if configured
  const toonaBase = String(
    process.env.TOONA_HUB_BASE_URL || process.env.NEXT_PUBLIC_TOONA_HUB_BASE_URL || ""
  )
    .trim()
    .replace(/\/$/, "");
  if (toonaBase) {
    try {
      const res = await fetch(`${toonaBase}/api/tts/voices?language=${encodeURIComponent(language)}`, {
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const data = await res.json();
        const normalized = (Array.isArray(data?.voices) ? data.voices : [])
          .map(normalizeVoice)
          .filter((v: TypecastVoiceItem | null): v is TypecastVoiceItem => Boolean(v));
        voicesCache = { at: Date.now(), voices: normalized };
        return NextResponse.json({
          ok: true,
          configured: Boolean(key),
          voices: filterVoices(normalized, search, language),
        });
      }
    } catch {
      /* noop */
    }
  }

  return NextResponse.json({
    ok: true,
    configured: Boolean(key),
    voices: [],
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
