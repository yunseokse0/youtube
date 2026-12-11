export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextResponse } from "next/server";
import { isValidUserId } from "@/app/api/_shared/user-id";
import { verifyToonaIngestAuth } from "@/app/api/donations/_shared/toona-ingest-auth";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import {
  getNansaDayEligibleMembers,
  grantNansaDayBullets,
  normalizeNansaDayState,
} from "@/lib/nansa-day";
import { runExclusivePerUser } from "@/lib/per-user-mutex";
import { publishSseEvent } from "@/lib/sse-clients-hub";

/**
 * toona(sig.heyob.co.kr) 총알 룰렛 당첨 결과를 youtube 난사데이 총알에 반영
 * POST /api/nansa-day/roulette-bullet
 * Authorization: Bearer {TOONA_INGEST_SECRET}
 */
export async function POST(req: Request) {
  const auth = verifyToonaIngestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const userId = String(body.userId || "").trim();
  if (!userId || !isValidUserId(userId)) {
    return NextResponse.json({ error: "invalid_user_id" }, { status: 400 });
  }

  const count = Math.trunc(Number(body.count ?? body.bullets ?? 0));
  if (count <= 0) {
    return NextResponse.json({ ok: true, skipped: true, reason: "zero_bullets" });
  }

  return runExclusivePerUser(userId, async () => {
    const state = await loadAppStateForUserId(userId);
    if (!state) {
      return NextResponse.json({ error: "state_not_found" }, { status: 404 });
    }

    const nansa = normalizeNansaDayState(state.nansaDay);
    if (!nansa.settings.enabled) {
      return NextResponse.json({ ok: true, skipped: true, reason: "nansa_day_disabled" });
    }

    const eligible = getNansaDayEligibleMembers(state);
    let targetMemberId = String(body.memberId || "").trim();
    if (!targetMemberId && body.memberName) {
      const nameNeedle = String(body.memberName).trim().toLowerCase();
      const found = eligible.find(
        (m) =>
          m.name.trim().toLowerCase() === nameNeedle ||
          (m.realName && m.realName.trim().toLowerCase() === nameNeedle)
      );
      if (found) targetMemberId = found.id;
    }

    if (!targetMemberId) {
      return NextResponse.json({ ok: true, skipped: true, reason: "member_not_matched" });
    }

    const granted = grantNansaDayBullets(state, {
      memberId: targetMemberId,
      count,
      source: "roulette",
      note: typeof body.note === "string" ? body.note : "총알 룰렛 당첨",
      externalId: typeof body.externalId === "string" ? body.externalId : undefined,
    });
    if (!granted.ok) {
      return NextResponse.json({ error: granted.error }, { status: 400 });
    }
    if (granted.granted === 0) {
      return NextResponse.json({ ok: true, duplicate: true, granted: 0 });
    }

    const saved = await saveAppStateForRoulette(userId, granted.state, { donorsMode: "add" });
    if (!saved.ok) {
      return NextResponse.json({ error: "save_failed" }, { status: 500 });
    }

    const updatedNansa = normalizeNansaDayState(saved.state.nansaDay);
    await publishSseEvent({
      type: "nansa_day_updated",
      userId,
      nansaDay: {
        ...updatedNansa,
        logs: updatedNansa.logs.map(({ shooterMemberId: _drop, ...rest }) => rest),
      },
      timestamp: Date.now(),
    });
    await publishSseEvent({
      type: "state_updated",
      updatedAt: saved.state.updatedAt,
    });

    return NextResponse.json({
      ok: true,
      granted: granted.granted,
      memberId: targetMemberId,
    });
  });
}
