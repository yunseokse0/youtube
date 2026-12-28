import { NextRequest } from "next/server";
import {
  getSigRainSnapshot,
  normalizeRoomId,
  subscribeSigRainRoom,
} from "@/lib/sig-rain-engine";
import { ensureSigRainRoomLoaded } from "@/lib/sig-rain-persist";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const roomId = normalizeRoomId(q.get("roomId") || q.get("u") || "default");
  await ensureSigRainRoomLoaded(roomId);

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeatId: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          // stream closed
        }
      };

      send({
        type: "sigRain:sync",
        payload: getSigRainSnapshot(roomId),
      });

      unsubscribe = subscribeSigRainRoom(roomId, (event) => {
        send(event);
      });

      heartbeatId = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          // stream closed
        }
      }, 20_000);
    },
    cancel() {
      if (heartbeatId) clearInterval(heartbeatId);
      if (unsubscribe) unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
