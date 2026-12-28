import { getMarbleHubSnapshot, subscribeMarbleHub } from "@/lib/marble-engine";
import { ensureMarbleHubLoaded } from "@/lib/marble-persist";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureMarbleHubLoaded();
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

      // Initial sync
      send(getMarbleHubSnapshot());

      unsubscribe = subscribeMarbleHub((snapshot) => {
        send(snapshot);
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
