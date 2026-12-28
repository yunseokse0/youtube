import { NextRequest, NextResponse } from "next/server";
import {
  clearSigRainItems,
  completeSigRainItem,
  expireSigRainItem,
  getSigRainSnapshot,
  normalizeRoomId,
  playSigRainRound,
  setSigRainCatalog,
  spawnSigRainItem,
  updateSigRainConfig,
} from "@/lib/sig-rain-engine";
import { ensureSigRainRoomLoaded, persistSigRainRoom } from "@/lib/sig-rain-persist";
import type { SigItem } from "@/types/sig";
import type { SigRainConfig } from "@/types/sig-rain";

export const dynamic = "force-dynamic";

function resolveRoomId(req: NextRequest, bodyRoomId?: string): string {
  const q = req.nextUrl.searchParams;
  return normalizeRoomId(bodyRoomId || q.get("roomId") || q.get("u") || "default");
}

export async function GET(req: NextRequest) {
  const roomId = resolveRoomId(req);
  await ensureSigRainRoomLoaded(roomId);
  return NextResponse.json({
    type: "sigRain:sync",
    payload: getSigRainSnapshot(roomId),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      type?:
        | "sigRain:play"
        | "sigRain:spawn"
        | "sigRain:complete"
        | "sigRain:expire"
        | "sigRain:config"
        | "sigRain:clear";
      roomId?: string;
      sig?: Pick<SigItem, "id" | "name" | "price" | "imageUrl"> & { sigCode?: string };
      catalog?: SigItem[];
      itemId?: string;
      soldBy?: string;
      presetIndex?: number;
      config?: Partial<SigRainConfig>;
    };

    const roomId = resolveRoomId(req, body.roomId);
    await ensureSigRainRoomLoaded(roomId);

    if (Array.isArray(body.catalog) && body.catalog.length > 0) {
      setSigRainCatalog(roomId, body.catalog);
    }

    switch (body.type) {
      case "sigRain:play": {
        const res = playSigRainRound(roomId, body.catalog, {
          presetIndex: body.presetIndex,
        });
        if (res.ok) {
          await persistSigRainRoom(roomId);
        }
        return NextResponse.json(res, { status: res.ok ? 200 : 400 });
      }

      case "sigRain:spawn": {
        if (!body.sig) {
          return NextResponse.json({ ok: false, error: "sig is required" }, { status: 400 });
        }
        const res = spawnSigRainItem(roomId, body.sig);
        await persistSigRainRoom(roomId);
        return NextResponse.json(res);
      }

      case "sigRain:complete": {
        if (!body.itemId) {
          return NextResponse.json({ ok: false, error: "itemId is required" }, { status: 400 });
        }
        const res = completeSigRainItem(roomId, body.itemId, body.soldBy);
        if (res.ok) {
          await persistSigRainRoom(roomId);
        }
        return NextResponse.json(res, { status: res.ok ? 200 : 409 });
      }

      case "sigRain:expire": {
        if (!body.itemId) {
          return NextResponse.json({ ok: false, error: "itemId is required" }, { status: 400 });
        }
        const res = expireSigRainItem(roomId, body.itemId);
        if (res.ok) {
          await persistSigRainRoom(roomId);
        }
        return NextResponse.json(res);
      }

      case "sigRain:config": {
        const res = updateSigRainConfig(roomId, {
          ...(body.config ?? {}),
          catalog: body.catalog,
        });
        await persistSigRainRoom(roomId);
        return NextResponse.json(res);
      }

      case "sigRain:clear": {
        const res = clearSigRainItems(roomId);
        await persistSigRainRoom(roomId);
        return NextResponse.json(res);
      }

      default:
        return NextResponse.json({
          type: "sigRain:sync",
          payload: getSigRainSnapshot(roomId),
        });
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
}
