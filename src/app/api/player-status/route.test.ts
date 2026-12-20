import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
import type { AppState } from "@/types";
import { STATE_PICK_OVERLAY, projectStateForGetPick } from "@/lib/state-api-pick";
import { mergePartialState } from "@/shell/state/state-save-shared";

let memoryState: AppState;
const publishedEvents: Array<Record<string, unknown>> = [];

vi.mock("@/lib/app-state-server-load", () => ({
  loadAppStateForUserId: vi.fn(async () => memoryState),
}));

vi.mock("@/app/api/roulette/edge-state-store", () => ({
  saveAppStateForRoulette: vi.fn(async (_userId: string, nextState: AppState) => {
    // Simulate async DB/Redis write delay to verify per-user mutex serialization
    await new Promise((r) => setTimeout(r, 5));
    memoryState = nextState;
    return { ok: true };
  }),
}));

vi.mock("@/lib/sse-clients-hub", () => ({
  publishSseEvent: vi.fn(async (ev: Record<string, unknown>) => {
    publishedEvents.push(ev);
  }),
}));

vi.mock("@/app/api/_shared/user-id", () => ({
  isValidUserId: (v: string) => /^[a-zA-Z0-9_-]{1,64}$/.test(v),
  resolveWriteUserId: () => ({ ok: true as const, userId: "zakiexcel" }),
  writeUserIdErrorResponse: () => new Response(JSON.stringify({ ok: false }), { status: 401 }),
}));

import { GET, POST } from "./route";

function makeInitialState(): AppState {
  return {
    version: 1,
    updatedAt: 1000,
    members: [
      { id: "m1", name: "진아", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "수린", account: 0, toon: 0, contribution: 0 },
      { id: "m3", name: "초화", account: 0, toon: 0, contribution: 0 },
      { id: "m4", name: "서유하", account: 0, toon: 0, contribution: 0 },
      { id: "m_op", name: "운영비", account: 0, toon: 0, contribution: 0, operating: true },
    ],
    memberPositions: { m_op: "운영비" },
    donors: [],
  } as unknown as AppState;
}

function makePostReq(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/player-status?u=zakiexcel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/player-status sync & concurrency", () => {
  beforeEach(() => {
    memoryState = makeInitialState();
    publishedEvents.length = 0;
  });

  it("syncs player:add, admin:setPolicy, admin:setTheme, admin:adjustCount, and admin:resetAll via state + SSE", async () => {
    // 1. Initial GET excludes operating member
    const getRes = await GET(new NextRequest("http://localhost:3000/api/player-status?u=zakiexcel"));
    const getData = await getRes.json();
    expect(getData.ok).toBe(true);
    expect(getData.members.map((m: { id: string }) => m.id)).toEqual(["m1", "m2", "m3", "m4"]);

    // 2. Player increments restroom +1 -> SSE events emitted
    const addRes = await POST(
      makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })
    );
    const addData = await addRes.json();
    expect(addData.ok).toBe(true);
    expect(addData.playerStatus.counts.m1.restroom).toBe(1);
    expect(publishedEvents.some((e) => e.type === "player_status_updated")).toBe(true);
    expect(publishedEvents.some((e) => e.type === "state_updated" && e.source === "player_status")).toBe(true);

    // 3. Admin locks restroom -> player:add rejected with 403
    const lockRes = await POST(
      makePostReq({ action: "admin:setPolicy", key: "restroom", enabled: false })
    );
    expect((await lockRes.json()).playerStatus.policy.restroom).toBe(false);

    const blockedRes = await POST(
      makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })
    );
    expect(blockedRes.status).toBe(403);
    expect(memoryState.playerStatus?.counts.m1.restroom).toBe(1);

    // 4. Admin switches overlay theme & visibility -> persisted and broadcast in SSE
    const themeRes = await POST(
      makePostReq({ action: "admin:setTheme", theme: "neon-arcade" })
    );
    const themeData = await themeRes.json();
    expect(themeData.playerStatus.theme).toBe("neon-arcade");

    const visRes = await POST(
      makePostReq({ action: "admin:setVisible", key: "smoke", visible: false })
    );
    expect((await visRes.json()).playerStatus.visible.smoke).toBe(false);

    const hiddenAddRes = await POST(
      makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "smoke" })
    );
    expect(hiddenAddRes.status).toBe(403);

    // 4b. Player decrements count with player:sub (clamped at 0)
    const subRes = await POST(
      makePostReq({ action: "player:sub", userId: "zakiexcel", playerId: "m1", key: "eat" })
    );
    expect((await subRes.json()).playerStatus.counts.m1.eat).toBe(0);

    // 5. Admin adjusts count directly and with delta
    const adjRes = await POST(
      makePostReq({ action: "admin:adjustCount", playerId: "m2", key: "eat", value: 3 })
    );
    expect((await adjRes.json()).playerStatus.counts.m2.eat).toBe(3);

    // 6. Overlay state pick includes playerStatus
    const picked = projectStateForGetPick(memoryState, STATE_PICK_OVERLAY) as {
      playerStatus?: { theme?: string };
    };
    expect(picked.playerStatus?.theme).toBe("neon-arcade");

    // 7. Unrelated POST /api/state save preserves playerStatus when omitted
    const preserved = mergePartialState(
      memoryState,
      { updatedAt: Date.now() } as Partial<AppState>,
      "zakiexcel"
    );
    expect(preserved.playerStatus?.counts.m2.eat).toBe(3);
    expect(preserved.playerStatus?.theme).toBe("neon-arcade");

    // 8. Admin resetAll clears counts while preserving policy & theme
    const resetRes = await POST(makePostReq({ action: "admin:resetAll" }));
    const resetData = await resetRes.json();
    expect(resetData.playerStatus.counts).toEqual({});
    expect(resetData.playerStatus.policy.restroom).toBe(false);
    expect(resetData.playerStatus.theme).toBe("neon-arcade");
  });

  it("serializes concurrent multi-player player:add calls with zero lost increments", async () => {
    const requests = [
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m2", key: "eat" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m3", key: "noEat" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m4", key: "smoke" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "eat" })),
    ];

    const responses = await Promise.all(requests);
    for (const r of responses) {
      expect(r.status).toBe(200);
    }

    expect(memoryState.playerStatus?.counts.m1).toEqual({
      restroom: 1,
      eat: 1,
      noEat: 0,
      smoke: 0,
      noSmoke: 0,
    });
    expect(memoryState.playerStatus?.counts.m2.eat).toBe(1);
    expect(memoryState.playerStatus?.counts.m3.noEat).toBe(1);
    expect(memoryState.playerStatus?.counts.m4.smoke).toBe(1);

    const sseStatusEvents = publishedEvents.filter((e) => e.type === "player_status_updated");
    expect(sseStatusEvents.length).toBe(5);
  });

  it("enforces maxCounts under concurrent player:add burst without exceeding cap", async () => {
    const maxRes = await POST(
      makePostReq({ action: "admin:setMaxCount", key: "restroom", maxCount: 2 })
    );
    expect(maxRes.status).toBe(200);

    const burst = await Promise.all([
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })),
      POST(makePostReq({ action: "player:add", userId: "zakiexcel", playerId: "m1", key: "restroom" })),
    ]);

    const okCount = burst.filter((r) => r.status === 200).length;
    const blockedCount = burst.filter((r) => r.status === 403).length;
    expect(okCount).toBe(2);
    expect(blockedCount).toBe(3);
    expect(memoryState.playerStatus?.counts.m1.restroom).toBe(2);
  });
});
