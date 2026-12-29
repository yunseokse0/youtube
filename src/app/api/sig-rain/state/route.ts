import { NextRequest, NextResponse } from "next/server";
import { getCookieUserIdFromRequest } from "@/app/api/_shared/user-id";
import { applyMultiplierBonusContribution } from "@/lib/bonus-contribution";
import {
  clearSigRainItems,
  completeSigRainItem,
  deleteSigRainSoldLog,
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
        | "sigRain:deleteLog"
        | "sigRain:clear";
      roomId?: string;
      sig?: Pick<SigItem, "id" | "name" | "price" | "imageUrl"> & { sigCode?: string };
      catalog?: SigItem[];
      itemId?: string;
      logId?: string;
      soldBy?: string;
      userId?: string;
      targetMemberId?: string;
      targetMemberName?: string;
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
        const res = completeSigRainItem(
          roomId,
          body.itemId,
          body.soldBy,
          body.targetMemberName
        );
        if (res.ok) {
          await persistSigRainRoom(roomId);
          const effectiveUserId =
            String(body.userId || "").trim() ||
            (roomId !== "default" ? roomId : "") ||
            getCookieUserIdFromRequest(req) ||
            "";
          let contribution:
            | {
                applied: boolean;
                reason?: string;
                bonusAmount: number;
                memberId?: string;
                memberName?: string;
              }
            | undefined;
          if (
            res.item.multiplier > 1 &&
            res.item.price > 0 &&
            (body.targetMemberId || body.targetMemberName) &&
            effectiveUserId
          ) {
            contribution = await applyMultiplierBonusContribution({
              userId: effectiveUserId,
              memberId: body.targetMemberId,
              memberName: body.targetMemberName,
              baseSigPrice: res.item.price,
              multiplier: res.item.multiplier,
              sigName: res.item.name,
              sourceLabel: "시그 산성비",
              donorName: body.soldBy,
              logId: `sigrain_bonus_${res.item.id}`,
              at: res.log.soldAt,
            });
          }
          return NextResponse.json({ ...res, contribution });
        }
        return NextResponse.json(res, { status: 409 });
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

      case "sigRain:deleteLog": {
        const res = deleteSigRainSoldLog(roomId, body.logId);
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
