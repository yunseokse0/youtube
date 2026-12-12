export type TypecastVoiceItem = {
  voiceId: string;
  name: string;
  language: string | null;
  gender: string | null;
  /** Typecast API tags/styles/emotions (used for playful recommendation grouping) */
  tags?: string[];
};

const TYPECAST_API_HOST = "https://api.typecast.ai";
const VOICES_CACHE_TTL_MS = 60 * 60 * 1000;

let voicesCache: { at: number; voices: TypecastVoiceItem[] } = { at: 0, voices: [] };

export function getTypecastApiKey(): string {
  return String(process.env.TYPECAST_API_KEY || "").trim();
}

function collectVoiceTags(r: Record<string, unknown>): string[] {
  const tags: string[] = [];
  const pushVal = (v: unknown) => {
    if (typeof v === "string" && v.trim()) tags.push(v.trim().toLowerCase());
    else if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === "string" && item.trim()) tags.push(item.trim().toLowerCase());
      }
    }
  };
  pushVal(r.emotions);
  pushVal(r.styles);
  pushVal(r.style);
  pushVal(r.tags);
  pushVal(r.use_cases);
  pushVal(r.useCases);
  pushVal(r.category);
  pushVal(r.description);
  pushVal(r.age);
  return tags;
}

function normalizeVoice(raw: unknown): TypecastVoiceItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const voiceId = r.voice_id ?? r.voiceId ?? r.id;
  if (!voiceId) return null;
  const tags = collectVoiceTags(r);
  return {
    voiceId: String(voiceId),
    name: String(r.voice_name ?? r.name ?? r.display_name ?? voiceId),
    language: r.language ? String(r.language) : r.lang ? String(r.lang) : null,
    gender: r.gender ? String(r.gender) : null,
    ...(tags.length > 0 ? { tags } : {}),
  };
}

/** 난사데이용 약간 장난스럽고 텐션 좋은 추천 보이스 점수 계산 */
const PLAYFUL_TAG_KEYWORDS = [
  "playful", "comic", "funny", "fun", "meme", "cartoon", "anime", "game",
  "energetic", "excited", "cheerful", "bright", "happy", "sassy", "cheeky",
  "tease", "witty", "goofy", "cute", "quirky", "lively", "child", "kid", "teen",
  "장난", "코믹", "유쾌", "발랄", "귀여", "명랑", "하이텐션", "예능", "개그", "애니", "게임",
];

const PLAYFUL_NAME_HINTS = [
  "chan-gu", "changu", "찬구", "짱구", "momo", "kiki", "toto", "gomi", "dodo",
  "bomi", "pip", "ari", "serena", "felicity", "yuna", "mina", "sori", "rina",
  "hoon", "jaesung", "seok", "toby", "jinho", "gogo", "nyang", "ppoppi", "ham",
  "lulu", "nana", "mini", "bebe", "chloe", "sunny", "poppy", "fizz", "zip",
];

const SERIOUS_NAME_HINTS = [
  "news", "anchor", "documentary", "narrat", "lecture", "audiobook", "calm",
  "뉴스", "앵커", "다큐", "나레", "차분", "진지", "교양",
];

export function scorePlayfulNansaVoice(voice: TypecastVoiceItem): number {
  const nameLower = `${voice.name} ${voice.voiceId}`.toLowerCase();
  const tagText = (voice.tags || []).join(" ");
  let score = 0;
  for (const kw of PLAYFUL_TAG_KEYWORDS) {
    if (tagText.includes(kw)) score += 3;
    if (nameLower.includes(kw)) score += 4;
  }
  for (const hint of PLAYFUL_NAME_HINTS) {
    if (nameLower.includes(hint)) score += 5;
  }
  for (const bad of SERIOUS_NAME_HINTS) {
    if (nameLower.includes(bad) || tagText.includes(bad)) score -= 4;
  }
  return score;
}

export function pickPlayfulTypecastVoices(
  voices: TypecastVoiceItem[],
  limit = 10
): TypecastVoiceItem[] {
  if (!Array.isArray(voices) || voices.length === 0) return [];
  const scored = voices
    .map((v) => ({ v, s: scorePlayfulNansaVoice(v) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name));
  if (scored.length >= 4) {
    return scored.slice(0, limit).map((x) => x.v);
  }
  // 메타데이터/이름 매칭이 부족하면 상위 후보를 채워 최소 8개 추천 제공
  const pickedIds = new Set(scored.map((x) => x.v.voiceId));
  const fallback = voices.filter((v) => !pickedIds.has(v.voiceId)).slice(0, Math.max(0, 8 - scored.length));
  return [...scored.map((x) => x.v), ...fallback].slice(0, limit);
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
