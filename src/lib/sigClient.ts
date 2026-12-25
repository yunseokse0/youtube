import type { SigItem } from "@/types/sig";

export const MOCK_SIGS: SigItem[] = [
  { id: "sig-dice", sigCode: "SIG_DICE", name: "일반 주사위 굴리기", price: 100, category: "게임", imageUrl: "/images/sigs/from-drive/Ready or Not.gif" },
  { id: "sig-gold", sigCode: "SIG_GOLD", name: "황금 주사위 (4~6)", price: 300, category: "게임", imageUrl: "/images/sigs/from-drive/MONEY.gif" },
  { id: "sig-1004", sigCode: "SIG_1004", name: "1004 천사 방어", price: 1004, category: "방어", imageUrl: "/images/sigs/from-drive/Irisout.gif" },
  { id: "sig-escape", sigCode: "SIG_ESCAPE", name: "무인도 즉시 탈출", price: 200, category: "방어", imageUrl: "/images/sigs/from-drive/fastcars.gif" },
  { id: "sig-zerotwo", sigCode: "SIG_ZEROTWO", name: "제로투 댄스", price: 150, category: "미션", imageUrl: "/images/sigs/from-drive/04클럽춤.gif" },
  { id: "sig-aegyo", sigCode: "SIG_AEGYO", name: "애교 3종 세트", price: 120, category: "미션", imageUrl: "/images/sigs/from-drive/APT.gif" },
  { id: "sig-song", sigCode: "SIG_SONG", name: "노래 한 소절", price: 180, category: "미션", imageUrl: "/images/sigs/from-drive/LALALA.gif" },
  { id: "sig-lemon", sigCode: "SIG_LEMON", name: "레몬 한입 벌칙", price: 250, category: "벌칙", imageUrl: "/images/sigs/from-drive/EDM.gif" },
];

interface SigCacheEntry {
  sigs: SigItem[];
  source: "external" | "mock";
  cachedAt: number;
}

const CACHE_TTL_MS = 60_000;
const GLOBAL_SIG_CACHE_KEY = "__marble_sig_cache_v1__";

function getCache(): SigCacheEntry | null {
  const g = globalThis as unknown as Record<string, SigCacheEntry | undefined>;
  return g[GLOBAL_SIG_CACHE_KEY] ?? null;
}

function setCache(entry: SigCacheEntry) {
  const g = globalThis as unknown as Record<string, SigCacheEntry | undefined>;
  g[GLOBAL_SIG_CACHE_KEY] = entry;
}

function normalizeExternalList(raw: unknown): SigItem[] {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { sigs?: unknown[] }).sigs)
    ? (raw as { sigs: unknown[] }).sigs
    : raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown[] }).data)
    ? (raw as { data: unknown[] }).data
    : [];

  return arr
    .map((item, idx): SigItem | null => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, unknown>;
      const id = String(obj.id ?? obj.sigId ?? `ext-${idx}`).trim();
      const name = String(obj.name ?? obj.title ?? obj.sigName ?? `시그 ${idx + 1}`).trim();
      const sigCode = String(obj.sigCode ?? obj.code ?? obj.id ?? name).trim();
      const price = Math.max(0, Math.round(Number(obj.price ?? obj.amount ?? 0) || 0));
      return {
        id,
        sigCode,
        name,
        price,
        category: obj.category ? String(obj.category) : undefined,
        imageUrl: obj.imageUrl ? String(obj.imageUrl) : undefined,
      };
    })
    .filter((x): x is SigItem => Boolean(x));
}

export async function fetchExternalSigs(options?: {
  refresh?: boolean;
}): Promise<SigCacheEntry> {
  const now = Date.now();
  const cached = getCache();
  if (!options?.refresh && cached && now - cached.cachedAt < CACHE_TTL_MS) {
    return cached;
  }

  const baseUrl = process.env.SIG_API_BASE_URL?.trim();
  if (!baseUrl) {
    const entry: SigCacheEntry = { sigs: MOCK_SIGS, source: "mock", cachedAt: now };
    setCache(entry);
    return entry;
  }

  try {
    const targetUrl = baseUrl.endsWith("/sigs") || baseUrl.endsWith("/signatures")
      ? baseUrl
      : `${baseUrl.replace(/\/+$/, "")}/api/sigs`;
    const headers: Record<string, string> = {};
    if (process.env.SIG_API_KEY) {
      headers["x-api-key"] = process.env.SIG_API_KEY;
    }
    const res = await fetch(targetUrl, { headers, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const normalized = normalizeExternalList(json);
    const entry: SigCacheEntry = {
      sigs: normalized.length > 0 ? normalized : MOCK_SIGS,
      source: normalized.length > 0 ? "external" : "mock",
      cachedAt: now,
    };
    setCache(entry);
    return entry;
  } catch {
    const fallback: SigCacheEntry = cached ?? {
      sigs: MOCK_SIGS,
      source: "mock",
      cachedAt: now,
    };
    setCache(fallback);
    return fallback;
  }
}
