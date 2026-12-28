import "server-only";

import {
  isPersistentKvConfigured,
  upstashGetJson,
  upstashSetJsonWithSetPath,
} from "@/app/api/_shared/upstash";
import {
  getMarbleHubSnapshot,
  setMarbleGameState,
  setMarbleSettings,
  subscribeMarbleHub,
} from "@/lib/marble-engine";
import { BOARD_SIZE } from "@/lib/marble-sync";
import type { GameState } from "@/types/game";
import type { SigRule } from "@/types/webhook";

export const MARBLE_HUB_KV_KEY = "marble-hub-snapshot-v1";

interface PersistedMarbleHub {
  gameState: GameState;
  autoTriggerEnabled?: boolean;
  sigRules?: SigRule[];
}

interface PersistRuntime {
  loaded: boolean;
  loadPromise: Promise<void> | null;
  subscribed: boolean;
  saveTimer: ReturnType<typeof setTimeout> | null;
}

const RUNTIME_KEY = "__marble_hub_persist_runtime_v1__";

function getRuntime(): PersistRuntime {
  const g = globalThis as unknown as Record<string, PersistRuntime | undefined>;
  if (!g[RUNTIME_KEY]) {
    g[RUNTIME_KEY] = {
      loaded: false,
      loadPromise: null,
      subscribed: false,
      saveTimer: null,
    };
  }
  return g[RUNTIME_KEY]!;
}

export async function persistMarbleHubSnapshot(): Promise<void> {
  if (!isPersistentKvConfigured()) return;
  try {
    const snap = getMarbleHubSnapshot();
    const payload: PersistedMarbleHub = {
      gameState: snap.gameState,
      autoTriggerEnabled: snap.autoTriggerEnabled,
      sigRules: snap.sigRules,
    };
    await upstashSetJsonWithSetPath(MARBLE_HUB_KV_KEY, payload);
  } catch {
    // ignore KV persistence errors
  }
}

function ensurePersistSubscription(rt: PersistRuntime) {
  if (rt.subscribed) return;
  rt.subscribed = true;
  subscribeMarbleHub(() => {
    if (!isPersistentKvConfigured()) return;
    if (rt.saveTimer) clearTimeout(rt.saveTimer);
    rt.saveTimer = setTimeout(() => {
      rt.saveTimer = null;
      void persistMarbleHubSnapshot();
    }, 250);
  });
}

export async function ensureMarbleHubLoaded(): Promise<void> {
  const rt = getRuntime();
  ensurePersistSubscription(rt);

  if (rt.loaded || !isPersistentKvConfigured()) {
    rt.loaded = true;
    return;
  }

  if (rt.loadPromise) {
    return rt.loadPromise;
  }

  rt.loadPromise = (async () => {
    try {
      const saved = await upstashGetJson<PersistedMarbleHub>(MARBLE_HUB_KV_KEY);
      if (
        saved?.gameState &&
        Array.isArray(saved.gameState.board) &&
        saved.gameState.board.length === BOARD_SIZE
      ) {
        const current = getMarbleHubSnapshot();
        if (saved.gameState.revision >= current.gameState.revision) {
          setMarbleGameState(saved.gameState);
        }
        if (
          typeof saved.autoTriggerEnabled === "boolean" ||
          (Array.isArray(saved.sigRules) && saved.sigRules.length > 0)
        ) {
          setMarbleSettings({
            autoTriggerEnabled: saved.autoTriggerEnabled,
            sigRules: saved.sigRules,
          });
        }
      }
    } catch {
      // ignore KV load errors
    } finally {
      rt.loaded = true;
      rt.loadPromise = null;
    }
  })();

  return rt.loadPromise;
}
