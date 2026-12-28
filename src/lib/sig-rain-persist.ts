import "server-only";

import {
  isPersistentKvConfigured,
  upstashGetJson,
  upstashSetJsonWithSetPath,
} from "@/app/api/_shared/upstash";
import {
  getSigRainSnapshot,
  hydrateSigRainRoom,
  normalizeRoomId,
} from "@/lib/sig-rain-engine";
import type { SigRainRoomSnapshot } from "@/types/sig-rain";

const ROOM_KV_PREFIX = "sig-rain-room-v1:";
const LOADED_KEY = "__sig_rain_loaded_rooms_v1__";

function getLoadedSet(): Set<string> {
  const g = globalThis as unknown as Record<string, Set<string> | undefined>;
  if (!g[LOADED_KEY]) {
    g[LOADED_KEY] = new Set<string>();
  }
  return g[LOADED_KEY]!;
}

export async function ensureSigRainRoomLoaded(roomIdRaw?: string | null): Promise<void> {
  const roomId = normalizeRoomId(roomIdRaw);
  const loaded = getLoadedSet();
  if (loaded.has(roomId) || !isPersistentKvConfigured()) {
    loaded.add(roomId);
    return;
  }

  try {
    const saved = await upstashGetJson<Partial<SigRainRoomSnapshot>>(
      `${ROOM_KV_PREFIX}${roomId}`
    );
    if (saved && (saved.config || Array.isArray(saved.items) || Array.isArray(saved.soldLogs))) {
      hydrateSigRainRoom(roomId, saved);
    }
  } catch {
    // ignore KV load errors
  } finally {
    loaded.add(roomId);
  }
}

export async function persistSigRainRoom(roomIdRaw?: string | null): Promise<void> {
  if (!isPersistentKvConfigured()) return;
  const roomId = normalizeRoomId(roomIdRaw);
  try {
    const snap = getSigRainSnapshot(roomId);
    await upstashSetJsonWithSetPath(`${ROOM_KV_PREFIX}${roomId}`, {
      config: snap.config,
      items: snap.items,
      soldLogs: snap.soldLogs,
    });
  } catch {
    // ignore KV save errors
  }
}
