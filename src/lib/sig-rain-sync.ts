import type { SigItem } from "@/types/sig";
import type { SigRainConfig, SigRainEvent, SigRainRoomSnapshot } from "@/types/sig-rain";

export function connectSigRainSync(
  roomId: string,
  onEvent: (event: SigRainEvent) => void
): () => void {
  let disposed = false;
  const encodedRoom = encodeURIComponent(roomId || "default");
  let es: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
  let retryMs = 1000;

  const fetchSyncOnce = () => {
    if (disposed) return;
    void fetch(`/api/sig-rain/state?roomId=${encodedRoom}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok || disposed) return;
        const event = (await res.json()) as { type: "sigRain:sync"; payload: SigRainRoomSnapshot };
        if (event?.type === "sigRain:sync" && event.payload && !disposed) {
          onEvent(event);
        }
      })
      .catch(() => {
        // ignore transient network/restart errors
      });
  };

  const connectStream = () => {
    if (disposed || typeof EventSource === "undefined") return;
    try {
      es?.close();
    } catch {
      /* ignore */
    }
    es = new EventSource(`/api/sig-rain/stream?roomId=${encodedRoom}`);
    es.onopen = () => {
      retryMs = 1000;
    };
    es.onmessage = (ev) => {
      if (disposed) return;
      try {
        const parsed = JSON.parse(ev.data) as SigRainEvent;
        if (parsed && typeof parsed.type === "string" && parsed.type.startsWith("sigRain:")) {
          onEvent(parsed);
        }
      } catch {
        // ignore parse errors
      }
    };
    es.onerror = () => {
      if (disposed) return;
      if (es && es.readyState === EventSource.CLOSED) {
        try {
          es.close();
        } catch {
          /* ignore */
        }
        es = null;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        const wait = retryMs;
        retryMs = Math.min(5000, Math.round(retryMs * 1.5));
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectStream();
        }, wait);
      }
    };
  };

  fetchSyncOnce();
  connectStream();

  fallbackPollTimer = setInterval(() => {
    if (disposed) return;
    if (!es || es.readyState !== EventSource.OPEN) {
      fetchSyncOnce();
      if (!es) {
        connectStream();
      }
    }
  }, 2500);

  return () => {
    disposed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (fallbackPollTimer) clearInterval(fallbackPollTimer);
    try {
      es?.close();
    } catch {
      /* ignore */
    }
  };
}

export async function postSigRainAction<T = unknown>(
  roomId: string,
  body:
    | {
        type: "sigRain:play";
        catalog?: SigItem[];
        presetIndex?: number;
      }
    | {
        type: "sigRain:spawn";
        sig: Pick<SigItem, "id" | "name" | "price" | "imageUrl"> & { sigCode?: string };
        catalog?: SigItem[];
      }
    | {
        type: "sigRain:complete";
        itemId: string;
        soldBy?: string;
        userId?: string;
        targetMemberId?: string;
        targetMemberName?: string;
      }
    | { type: "sigRain:expire"; itemId: string }
    | { type: "sigRain:config"; config: Partial<SigRainConfig>; catalog?: SigItem[] }
    | { type: "sigRain:deleteLog"; logId?: string }
    | { type: "sigRain:clear" }
): Promise<T | null> {
  try {
    const res = await fetch(`/api/sig-rain/state?roomId=${encodeURIComponent(roomId || "default")}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, roomId: roomId || "default" }),
    });
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
