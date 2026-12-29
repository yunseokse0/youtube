import type { SigItem } from "@/types/sig";
import type { SigRainConfig, SigRainEvent, SigRainRoomSnapshot } from "@/types/sig-rain";

export function connectSigRainSync(
  roomId: string,
  onEvent: (event: SigRainEvent) => void
): () => void {
  let disposed = false;
  const encodedRoom = encodeURIComponent(roomId || "default");

  void fetch(`/api/sig-rain/state?roomId=${encodedRoom}`, { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok || disposed) return;
      const event = (await res.json()) as { type: "sigRain:sync"; payload: SigRainRoomSnapshot };
      if (event?.type === "sigRain:sync" && event.payload && !disposed) {
        onEvent(event);
      }
    })
    .catch(() => {
      // SSE will provide sync
    });

  let es: EventSource | null = null;
  if (typeof EventSource !== "undefined") {
    es = new EventSource(`/api/sig-rain/stream?roomId=${encodedRoom}`);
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
  }

  return () => {
    disposed = true;
    es?.close();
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
