export type TypecastVoiceItem = {
  voiceId: string;
  name: string;
  language: string | null;
  gender: string | null;
};

const TYPECAST_API_HOST = "https://api.typecast.ai";
const VOICES_CACHE_TTL_MS = 60 * 60 * 1000;

let voicesCache: { at: number; voices: TypecastVoiceItem[] } = { at: 0, voices: [] };

export function getTypecastApiKey(): string {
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

export function filterTypecastVoices(
  voices: TypecastVoiceItem[],
  search: string,
  language: string
): TypecastVoiceItem[] {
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

export async function fetchAvailableTypecastVoices(language = "kor"): Promise<{
  configured: boolean;
  voices: TypecastVoiceItem[];
}> {
  const key = getTypecastApiKey();

  if (Date.now() - voicesCache.at < VOICES_CACHE_TTL_MS && voicesCache.voices.length > 0) {
    return {
      configured: Boolean(key),
      voices: filterTypecastVoices(voicesCache.voices, "", language),
    };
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
        return {
          configured: true,
          voices: filterTypecastVoices(normalized, "", language),
        };
      }
    } catch {
      /* fallback below */
    }
  }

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
        return {
          configured: Boolean(key),
          voices: filterTypecastVoices(normalized, "", language),
        };
      }
    } catch {
      /* noop */
    }
  }

  return {
    configured: Boolean(key),
    voices: [],
  };
}
