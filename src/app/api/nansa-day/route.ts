export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextRequest, NextResponse } from "next/server";
import { isValidUserId, resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import {
  ackAllPendingNansaDayShots,
  ackNansaDayShotPlayed,
  adjustNansaDayReward,
  advanceNansaDayRound,
  fireNansaDayBullets,
  getNansaDayEligibleMembers,
  grantNansaDayBullets,
  NANSA_RANDOM_TTS_VOICE_ID,
  normalizeNansaDaySettings,
  normalizeNansaDayState,
  resetNansaDayState,
  updateNansaDayShotTts,
} from "@/lib/nansa-day";
import { fetchAvailableTypecastVoices } from "@/lib/nansa-day-tts";
import { runExclusivePerUser } from "@/lib/per-user-mutex";
import { publishSseEvent } from "@/lib/sse-clients-hub";
import type { AppState, NansaDayShotEvent } from "@/types";

function pickActiveExcelPresetTheme(state: AppState, requestedPresetId?: string) {
  const presets = Array.isArray(state.overlayPresets)
    ? (state.overlayPresets as Array<Record<string, unknown>>)
    : [];
  if (presets.length === 0) return null;
  const preferredId =
    (requestedPresetId || "").trim() ||
    String((state.overlaySettings as { currentPresetId?: string } | undefined)?.currentPresetId || "").trim();
  const matched =
    (preferredId ? presets.find((p) => String(p?.id || "") === preferredId) : null) ||
    presets.find((p) => p?.showMembers !== false) ||
    presets[0];
  if (!matched) return null;
  return {
    id: String(matched.id || ""),
    name: String(matched.name || ""),
    theme: typeof matched.theme === "string" ? matched.theme : "default",
    membersTheme: typeof matched.membersTheme === "string" ? matched.membersTheme : "auto",
    tablePill: typeof matched.tablePill === "boolean" ? matched.tablePill : undefined,
    pillStyle: typeof matched.pillStyle === "boolean" ? matched.pillStyle : undefined,
    tableDesign: typeof matched.tableDesign === "string" ? matched.tableDesign : undefined,
    tableBgColor: typeof matched.tableBgColor === "string" ? matched.tableBgColor : "",
    tableBgOpacity: typeof matched.tableBgOpacity === "string" ? matched.tableBgOpacity : "",
    tableHeaderBgColor: typeof matched.tableHeaderBgColor === "string" ? matched.tableHeaderBgColor : "",
    tableHeaderTextColor: typeof matched.tableHeaderTextColor === "string" ? matched.tableHeaderTextColor : "",
    tableTextColor: typeof matched.tableTextColor === "string" ? matched.tableTextColor : "",
    tableLineColor: typeof matched.tableLineColor === "string" ? matched.tableLineColor : "",
    tablePanelBorderColor: typeof matched.tablePanelBorderColor === "string" ? matched.tablePanelBorderColor : "",
    tableRowEvenBg: typeof matched.tableRowEvenBg === "string" ? matched.tableRowEvenBg : "",
    tableRowOddBg: typeof matched.tableRowOddBg === "string" ? matched.tableRowOddBg : "",
    tableBorderGlow: typeof matched.tableBorderGlow === "string" ? matched.tableBorderGlow : "none",
    tableBorderGlowColor: typeof matched.tableBorderGlowColor === "string" ? matched.tableBorderGlowColor : "",
    tableBorderRadius: typeof matched.tableBorderRadius === "string" ? matched.tableBorderRadius : "",
    tableGridLines: typeof matched.tableGridLines === "boolean" ? matched.tableGridLines : true,
    tableFontWeight: typeof matched.tableFontWeight === "string" ? matched.tableFontWeight : "",
    tableTextOutlineColor:
      typeof matched.tableTextOutlineColor === "string" ? matched.tableTextOutlineColor : "",
    tableTextOutlineWidth:
      typeof matched.tableTextOutlineWidth === "string" ? matched.tableTextOutlineWidth : "",
    tableHeaderTextOutlineColor:
      typeof matched.tableHeaderTextOutlineColor === "string" ? matched.tableHeaderTextOutlineColor : "",
    tableHeaderTextOutlineWidth:
      typeof matched.tableHeaderTextOutlineWidth === "string" ? matched.tableHeaderTextOutlineWidth : "",
  };
}

function sanitizeShotForPublic(shot: NansaDayShotEvent): Omit<NansaDayShotEvent, "shooterMemberId"> {
  const { shooterMemberId: _drop, ...rest } = shot;
  return rest;
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("u")?.trim() || "";
  if (!userId || !isValidUserId(userId)) {
    return NextResponse.json({ error: "Invalid userId" }, { status: 400 });
  }
  const state = await loadAppStateForUserId(userId);
  if (!state) {
    return NextResponse.json({ error: "state_not_found" }, { status: 404 });
  }
  const includeShooter =
    req.nextUrl.searchParams.get("admin") === "1" &&
    resolveWriteUserId(req).ok;
  const nansa = normalizeNansaDayState(state.nansaDay);
  const eligibleMembers = getNansaDayEligibleMembers(state).map((m) => ({
    id: m.id,
    name: m.name,
  }));

  const presetId = req.nextUrl.searchParams.get("p")?.trim() || "";
  const excelPreset = pickActiveExcelPresetTheme(state, presetId);

  return NextResponse.json(
    {
      ok: true,
      userId,
      nansaDay: {
        ...nansa,
        logs: includeShooter ? nansa.logs : nansa.logs.map(sanitizeShotForPublic),
      },
      eligibleMembers,
      excelPreset,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const action = String(body.action || "").trim();
  const rawUserId = String(body.userId || "").trim();
  if (!rawUserId || !isValidUserId(rawUserId)) {
    return NextResponse.json({ error: "invalid_user_id" }, { status: 400 });
  }

  // 멤버 개인 발사 링크에서는 관리자 세션 없이 익명 발사 가능
  if (action === "fire") {
    return runExclusivePerUser(rawUserId, async () => {
      const state = await loadAppStateForUserId(rawUserId);
      if (!state) {
        return NextResponse.json({ error: "state_not_found" }, { status: 404 });
      }
      const nansaPre = normalizeNansaDayState(state.nansaDay);
      const requestedVoice =
        String(body.ttsVoiceId || "").trim() ||
        String(nansaPre.settings.memberTtsVoices?.[String(body.targetMemberId || "").trim()] || "").trim() ||
        String(nansaPre.settings.ttsVoiceId || "").trim();
      let availableTtsVoiceIds: string[] = [];
      if (requestedVoice === NANSA_RANDOM_TTS_VOICE_ID) {
        const voiceResult = await fetchAvailableTypecastVoices("kor").catch(() => ({
          configured: false,
          voices: [],
        }));
        availableTtsVoiceIds = voiceResult.voices.map((v) => v.voiceId);
      }
      const fired = fireNansaDayBullets(state, {
        shooterMemberId: String(body.shooterMemberId || ""),
        targetMemberId: String(body.targetMemberId || ""),
        count: Number(body.count ?? 1),
        message: typeof body.message === "string" ? body.message : "",
        ttsVoiceId: typeof body.ttsVoiceId === "string" ? body.ttsVoiceId : "",
        availableTtsVoiceIds,
      });
      if (!fired.ok) {
        return NextResponse.json({ error: fired.error }, { status: 400 });
      }
      const saved = await saveAppStateForRoulette(rawUserId, fired.state, { donorsMode: "add" });
      if (!saved.ok) {
        return NextResponse.json({ error: "save_failed" }, { status: 500 });
      }
      const publicShot = sanitizeShotForPublic(fired.shot);
      const nansa = normalizeNansaDayState(saved.state.nansaDay);
      if (nansa.settings.autoPlayOnFire) {
        await publishSseEvent({
          type: "nansa_day_shot",
          userId: rawUserId,
          shot: publicShot,
          timestamp: Date.now(),
        });
      }
      await publishSseEvent({
        type: "nansa_day_updated",
        userId: rawUserId,
        nansaDay: {
          ...nansa,
          logs: nansa.logs.map(sanitizeShotForPublic),
        },
        timestamp: Date.now(),
      });
      await publishSseEvent({
        type: "state_updated",
        updatedAt: saved.state.updatedAt,
      });
      return NextResponse.json({
        ok: true,
        shot: publicShot,
        nansaDay: {
          ...nansa,
          logs: nansa.logs.map(sanitizeShotForPublic),
        },
      });
    });
  }

  // 오버레이 연출 실제 재생 시 상벌금 반영 (idempotent)
  if (action === "ack_play") {
    return runExclusivePerUser(rawUserId, async () => {
      const state = await loadAppStateForUserId(rawUserId);
      if (!state) {
        return NextResponse.json({ error: "state_not_found" }, { status: 404 });
      }
      const acked = ackNansaDayShotPlayed(state, String(body.shotId || ""));
      if (!acked.applied) {
        const nansa = normalizeNansaDayState(state.nansaDay);
        return NextResponse.json({
          ok: true,
          applied: false,
          nansaDay: { ...nansa, logs: nansa.logs.map(sanitizeShotForPublic) },
        });
      }
      const saved = await saveAppStateForRoulette(rawUserId, acked.state, { donorsMode: "add" });
      if (!saved.ok) {
        return NextResponse.json({ error: "save_failed" }, { status: 500 });
      }
      const nansa = normalizeNansaDayState(saved.state.nansaDay);
      const publicNansa = { ...nansa, logs: nansa.logs.map(sanitizeShotForPublic) };
      await publishSseEvent({
        type: "nansa_day_updated",
        userId: rawUserId,
        nansaDay: publicNansa,
        timestamp: Date.now(),
      });
      await publishSseEvent({
        type: "state_updated",
        updatedAt: saved.state.updatedAt,
      });
      return NextResponse.json({
        ok: true,
        applied: true,
        nansaDay: publicNansa,
      });
    });
  }

  // 나머지 관리 액션은 관리자 인증 필수
  const resolved = resolveWriteUserId(req);
  if (!resolved.ok) {
    return writeUserIdErrorResponse(resolved);
  }
  const userId = resolved.userId;

  return runExclusivePerUser(userId, async () => {
    const state = await loadAppStateForUserId(userId);
    if (!state) {
      return NextResponse.json({ error: "state_not_found" }, { status: 404 });
    }

    let nextState = state;
    if (action === "update_settings") {
      const prevNansa = normalizeNansaDayState(state.nansaDay);
      const incomingSettings = body.settings && typeof body.settings === "object" ? body.settings : {};
      const turnedOnNow = !prevNansa.settings.enabled && incomingSettings.enabled === true;
      const nextSettings = normalizeNansaDaySettings({
        ...prevNansa.settings,
        ...incomingSettings,
        ...(turnedOnNow ? { enabledAt: Date.now() } : {}),
        memberTtsEnabled: {
          ...(prevNansa.settings.memberTtsEnabled || {}),
          ...(body.settings?.memberTtsEnabled && typeof body.settings.memberTtsEnabled === "object"
            ? body.settings.memberTtsEnabled
            : {}),
        },
        memberTtsVoices: {
          ...(prevNansa.settings.memberTtsVoices || {}),
          ...(body.settings?.memberTtsVoices && typeof body.settings.memberTtsVoices === "object"
            ? body.settings.memberTtsVoices
            : {}),
        },
      });
      nextState = {
        ...state,
        nansaDay: {
          ...prevNansa,
          settings: nextSettings,
          updatedAt: Date.now(),
        },
        updatedAt: Date.now(),
      };
    } else if (action === "manual_grant") {
      const granted = grantNansaDayBullets(state, {
        memberId: String(body.memberId || ""),
        count: Number(body.count ?? 0),
        source: "manual",
        note: typeof body.note === "string" ? body.note : "관리자 수동 조정",
      });
      if (!granted.ok) {
        return NextResponse.json({ error: granted.error }, { status: 400 });
      }
      nextState = granted.state;
    } else if (action === "manual_reward") {
      const adjusted = adjustNansaDayReward(state, {
        memberId: String(body.memberId || ""),
        prizeDeltaWon: Number(body.prizeDeltaWon ?? 0),
        penaltyDeltaWon: Number(body.penaltyDeltaWon ?? 0),
      });
      if (!adjusted.ok) {
        return NextResponse.json({ error: adjusted.error }, { status: 400 });
      }
      nextState = adjusted.state;
    } else if (action === "ack_all_pending") {
      nextState = ackAllPendingNansaDayShots(state).state;
    } else if (action === "update_shot_tts") {
      const requested = String(body.ttsVoiceId || "").trim();
      let availableTtsVoiceIds: string[] = [];
      if (requested === NANSA_RANDOM_TTS_VOICE_ID) {
        const voiceResult = await fetchAvailableTypecastVoices("kor").catch(() => ({
          configured: false,
          voices: [],
        }));
        availableTtsVoiceIds = voiceResult.voices.map((v) => v.voiceId);
      }
      const updated = updateNansaDayShotTts(state, {
        shotId: String(body.shotId || ""),
        ttsVoiceId: requested,
        availableTtsVoiceIds,
      });
      if (!updated.ok) {
        return NextResponse.json({ error: updated.error }, { status: 400 });
      }
      nextState = updated.state;
    } else if (action === "replay_shot") {
      const nansa = normalizeNansaDayState(state.nansaDay);
      const shotId = String(body.shotId || "").trim();
      const targetShot = nansa.logs.find((l) => l.id === shotId);
      if (!targetShot) {
        return NextResponse.json({ error: "대상 발사 내역을 찾을 수 없습니다." }, { status: 404 });
      }
      await publishSseEvent({
        type: "nansa_day_replay",
        userId,
        shot: sanitizeShotForPublic(targetShot),
        timestamp: Date.now(),
      });
      return NextResponse.json({
        ok: true,
        shot: sanitizeShotForPublic(targetShot),
        nansaDay: state.nansaDay,
      });
    } else if (action === "next_round") {
      nextState = advanceNansaDayRound(state);
    } else if (action === "reset") {
      nextState = resetNansaDayState(state);
    } else {
      return NextResponse.json({ error: "unknown_action" }, { status: 400 });
    }

    const saved = await saveAppStateForRoulette(userId, nextState, { donorsMode: "add" });
    if (!saved.ok) {
      return NextResponse.json({ error: "save_failed" }, { status: 500 });
    }
    const nansa = normalizeNansaDayState(saved.state.nansaDay);
    await publishSseEvent({
      type: "nansa_day_updated",
      userId,
      nansaDay: {
        ...nansa,
        logs: nansa.logs.map(sanitizeShotForPublic),
      },
      timestamp: Date.now(),
    });
    await publishSseEvent({
      type: "state_updated",
      updatedAt: saved.state.updatedAt,
    });
    return NextResponse.json({
      ok: true,
      nansaDay: saved.state.nansaDay,
    });
  });
}
