export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextRequest, NextResponse } from "next/server";
import { isValidUserId, resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { runExclusivePerUser } from "@/lib/per-user-mutex";
import { publishSseEvent } from "@/lib/sse-clients-hub";
import {
  applyAdminAdjustCount,
  applyAdminStatusLayout,
  applyAdminStatusMaxCount,
  applyAdminStatusPolicy,
  applyAdminStatusStyle,
  applyAdminStatusTheme,
  applyAdminStatusVisible,
  applyPlayerStatusAdd,
  applyPlayerStatusSub,
  isValidPlayerStatusLayout,
  isValidPlayerStatusTheme,
  isValidStatusKey,
  normalizePlayerStatusState,
  resetAllPlayerStatusCounts,
} from "@/lib/player-status";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";

export async function GET(req: NextRequest) {
  const userIdRaw = (req.nextUrl.searchParams.get("u") || "finalent").trim();
  const userId = isValidUserId(userIdRaw) ? userIdRaw : "finalent";
  const state = await loadAppStateForUserId(userId);
  if (!state) {
    return NextResponse.json({ ok: false, error: "state_not_found" }, { status: 404 });
  }
  const playerStatus = normalizePlayerStatusState(state.playerStatus);
  const members = (state.members || [])
    .filter((m) => !isOperatingSettlementMember(m, state.memberPositions))
    .map((m) => ({
      id: m.id,
      name: m.name,
    }));
  return NextResponse.json(
    {
      ok: true,
      userId,
      playerStatus,
      members,
      updatedAt: Number(state.updatedAt || 0),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    userId?: string;
    playerId?: string;
    key?: string;
    enabled?: boolean;
    visible?: boolean;
    delta?: number;
    value?: number;
    maxCount?: number | null | string;
    theme?: string;
    layout?: string;
    style?: Record<string, unknown>;
  } | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  const action = String(body.action || "").trim();
  const isPlayerAction = action === "player:add" || action === "player:sub";
  const uidRes = resolveWriteUserId(req, {
    allowAnonymousUrlUser: isPlayerAction,
  });
  if (!uidRes.ok) return writeUserIdErrorResponse(uidRes);

  const rawBodyUid = String(body.userId || "").trim();
  const userId =
    isPlayerAction && rawBodyUid && isValidUserId(rawBodyUid)
      ? rawBodyUid
      : uidRes.userId;

  return runExclusivePerUser(userId, async () => {
    const state = await loadAppStateForUserId(userId);
    if (!state) {
      return NextResponse.json({ ok: false, error: "state_not_found" }, { status: 404 });
    }

    let nextState = state;
    let nextPlayerStatus = normalizePlayerStatusState(state.playerStatus);

    if (action === "player:add") {
      if (!isValidStatusKey(body.key)) {
        return NextResponse.json({ ok: false, error: "invalid_status_key" }, { status: 400 });
      }
      const res = applyPlayerStatusAdd(state, String(body.playerId || ""), body.key);
      if (!res.ok) {
        return NextResponse.json(
          {
            ok: false,
            message: res.error,
            error: res.error,
            playerStatus: nextPlayerStatus,
            updatedAt: Number(state.updatedAt || 0),
          },
          { status: 403 }
        );
      }
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "player:sub") {
      if (!isValidStatusKey(body.key)) {
        return NextResponse.json({ ok: false, error: "invalid_status_key" }, { status: 400 });
      }
      const res = applyPlayerStatusSub(state, String(body.playerId || ""), body.key);
      if (!res.ok) {
        return NextResponse.json(
          {
            ok: false,
            message: res.error,
            error: res.error,
            playerStatus: nextPlayerStatus,
            updatedAt: Number(state.updatedAt || 0),
          },
          { status: 403 }
        );
      }
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:setPolicy") {
      if (!isValidStatusKey(body.key)) {
        return NextResponse.json({ ok: false, error: "invalid_status_key" }, { status: 400 });
      }
      const res = applyAdminStatusPolicy(state, body.key, Boolean(body.enabled));
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:setVisible") {
      if (!isValidStatusKey(body.key)) {
        return NextResponse.json({ ok: false, error: "invalid_status_key" }, { status: 400 });
      }
      const res = applyAdminStatusVisible(state, body.key, Boolean(body.visible));
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:adjustCount") {
      if (!isValidStatusKey(body.key)) {
        return NextResponse.json({ ok: false, error: "invalid_status_key" }, { status: 400 });
      }
      const res = applyAdminAdjustCount(state, String(body.playerId || ""), body.key, {
        delta: typeof body.delta === "number" ? body.delta : undefined,
        value: typeof body.value === "number" ? body.value : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:setTheme") {
      if (!isValidPlayerStatusTheme(body.theme)) {
        return NextResponse.json({ ok: false, error: "invalid_theme" }, { status: 400 });
      }
      const res = applyAdminStatusTheme(state, body.theme);
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:setLayout") {
      if (!isValidPlayerStatusLayout(body.layout)) {
        return NextResponse.json({ ok: false, error: "invalid_layout" }, { status: 400 });
      }
      const res = applyAdminStatusLayout(state, body.layout);
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:setStyle") {
      const res = applyAdminStatusStyle(
        state,
        body.style && typeof body.style === "object" ? body.style : {}
      );
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:setMaxCount") {
      if (!isValidStatusKey(body.key)) {
        return NextResponse.json({ ok: false, error: "invalid_status_key" }, { status: 400 });
      }
      const nextMax =
        body.maxCount === null || body.maxCount === undefined || body.maxCount === ""
          ? null
          : Number(body.maxCount);
      const res = applyAdminStatusMaxCount(state, body.key, nextMax);
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else if (action === "admin:resetAll") {
      const res = resetAllPlayerStatusCounts(state);
      nextState = res.state;
      nextPlayerStatus = res.playerStatus;
    } else {
      return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
    }

    const saved = await saveAppStateForRoulette(userId, nextState);
    if (!saved.ok) {
      return NextResponse.json({ ok: false, error: "persist_failed" }, { status: 503 });
    }

    const nowTs = Number(nextState.updatedAt || Date.now());
    await publishSseEvent({
      type: "player_status_updated",
      userId,
      playerStatus: nextPlayerStatus,
      updatedAt: nowTs,
      timestamp: nowTs,
    });
    await publishSseEvent({
      type: "state_updated",
      userId,
      updatedAt: nowTs,
      source: "player_status",
    });

    return NextResponse.json({
      ok: true,
      userId,
      playerStatus: nextPlayerStatus,
      updatedAt: nowTs,
    });
  });
}
