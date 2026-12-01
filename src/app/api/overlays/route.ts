export const revalidate = 0;

import { defaultState } from "@/lib/state";
import { ensureMysqlKvBackend, isRedisConfigured } from "@/app/api/_shared/upstash";
import { coalesceAppStateRedisAndMemory, loadAppStateForUserId } from "@/lib/app-state-server-load";
import { pickFresherAppState } from "@/lib/app-state-freshness";
import { getServerMemoryAppState } from "@/lib/server-memory-app-state";

function getUserId(req: Request): string | null {
  const url = new URL(req.url);
  const fromUrl = url.searchParams.get("user");
  if (fromUrl && fromUrl.trim()) return fromUrl.trim();
  return null;
}

export async function GET(req: Request) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return new Response(JSON.stringify({ overlayPresets: [] }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        status: 200,
      });
    }
    if (!isRedisConfigured()) {
      await ensureMysqlKvBackend();
    }
    const persisted = await loadAppStateForUserId(userId);
    const memState = getServerMemoryAppState(userId);
    const state =
      coalesceAppStateRedisAndMemory(persisted, memState) ||
      pickFresherAppState(persisted, memState) ||
      persisted ||
      memState;
    const effective = state && typeof state === "object" ? state : defaultState();
    const rawOverlayPresets = Array.isArray(effective.overlayPresets) ? effective.overlayPresets : [];
    const legacyOverlayPresets =
      effective.overlaySettings &&
      typeof effective.overlaySettings === "object" &&
      Array.isArray((effective.overlaySettings as { presets?: unknown }).presets)
        ? (effective.overlaySettings as { presets: unknown[] }).presets
        : [];
    const list = rawOverlayPresets.length > 0 ? rawOverlayPresets : legacyOverlayPresets;
    return new Response(JSON.stringify({ overlayPresets: list }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      status: 200,
    });
  } catch {
    return new Response(JSON.stringify({ overlayPresets: [] }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      status: 200,
    });
  }
}
