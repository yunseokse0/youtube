import { io, type Socket } from "socket.io-client";
import type { MarbleHubSnapshot } from "@/lib/marble-engine";
import { createBroadcastSyncAdapter } from "@/lib/marble-sync";
import type { GameState } from "@/types/game";
import type { QueuedRoll, SigRule } from "@/types/webhook";

let socket: Socket | null = null;

export type SyncSnapshotPatch = Partial<MarbleHubSnapshot> & { gameState: GameState };

export function connectSync(handlers: {
  onStateSync: (data: SyncSnapshotPatch) => void;
  onQueueUpdate?: (queue: QueuedRoll[]) => void;
}) {
  const broadcast = createBroadcastSyncAdapter();
  const unsubBroadcast = broadcast.subscribe((gameState) => {
    handlers.onStateSync({
      gameState,
    });
  });

  // Optional external Socket.io server if NEXT_PUBLIC_SOCKET_URL is set
  const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (socketUrl) {
    if (!socket) {
      socket = io(socketUrl, {
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
      });
    }
    socket.on("state:sync", handlers.onStateSync);
    if (handlers.onQueueUpdate) {
      socket.on("queue:update", handlers.onQueueUpdate);
    }
    return () => {
      unsubBroadcast();
      socket?.off("state:sync", handlers.onStateSync);
      if (handlers.onQueueUpdate) {
        socket?.off("queue:update", handlers.onQueueUpdate);
      }
    };
  }

  // Default: Next.js SSE stream (/api/marble/stream) for <100ms cross-browser/OBS push
  let es: EventSource | null = null;
  if (typeof EventSource !== "undefined") {
    es = new EventSource("/api/marble/stream");
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as MarbleHubSnapshot;
        if (parsed && parsed.gameState) {
          handlers.onStateSync(parsed);
        }
      } catch {
        // ignore parse errors
      }
    };
  }

  return () => {
    unsubBroadcast();
    es?.close();
  };
}

let pushInFlight: Promise<void> | null = null;
let pendingPushState: GameState | null = null;

async function flushPushQueue(): Promise<void> {
  while (pendingPushState) {
    const nextState = pendingPushState;
    pendingPushState = null;
    try {
      await fetch("/api/marble/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "SET_STATE", gameState: nextState }),
      });
    } catch {
      // fallback to local BroadcastChannel already published
    }
  }
}

export async function pushGameState(gameState: GameState): Promise<void> {
  createBroadcastSyncAdapter().publish(gameState);
  pendingPushState = gameState;
  if (!pushInFlight) {
    pushInFlight = flushPushQueue().finally(() => {
      pushInFlight = null;
    });
  }
  return pushInFlight;
}

export async function updateMarbleSettings(patch: {
  autoTriggerEnabled?: boolean;
  sigRules?: SigRule[];
}): Promise<MarbleHubSnapshot | null> {
  try {
    const res = await fetch("/api/marble/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "SET_SETTINGS", ...patch }),
    });
    if (!res.ok) return null;
    return (await res.json()) as MarbleHubSnapshot;
  } catch {
    return null;
  }
}

export async function consumeMarbleQueue(donationId: string): Promise<MarbleHubSnapshot | null> {
  try {
    const res = await fetch("/api/marble/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "CONSUME_QUEUE", donationId }),
    });
    if (!res.ok) return null;
    return (await res.json()) as MarbleHubSnapshot;
  } catch {
    return null;
  }
}

export async function removeMarbleQueue(donationId: string): Promise<MarbleHubSnapshot | null> {
  try {
    const res = await fetch("/api/marble/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "REMOVE_QUEUE", donationId }),
    });
    if (!res.ok) return null;
    return (await res.json()) as MarbleHubSnapshot;
  } catch {
    return null;
  }
}
