import { describe, expect, it } from "vitest";
import {
  ackAllPendingNansaDayShots,
  ackNansaDayShotPlayed,
  adjustNansaDayReward,
  advanceNansaDayRound,
  applyNansaDayDonationAccumulation,
  fireNansaDayBullets,
  grantNansaDayBullets,
  NANSA_RANDOM_TTS_VOICE_ID,
  reconcileNansaDayFromDonorEdits,
  resetNansaDayState,
  resolveRandomNansaTtsVoiceId,
  updateNansaDayShotTts,
} from "@/lib/nansa-day";
import { defaultState } from "@/lib/state";
import type { AppState } from "@/types";

function makeNansaState(): AppState {
  const base = defaultState();
  return {
    ...base,
    members: [
      { id: "m_rep", name: "자키", account: 0, toon: 0, contribution: 0 },
      { id: "m_jina", name: "진아", account: 0, toon: 0, contribution: 0 },
      { id: "m_yuha", name: "서유하", account: 0, toon: 0, contribution: 0 },
      { id: "m_op", name: "운영비", account: 0, toon: 0, contribution: 0, operating: true },
    ],
    memberPositions: {
      m_rep: "대표",
      m_op: "운영비",
    },
    nansaDay: {
      settings: {
        enabled: true,
        accumulateUnitWon: 300_000,
        prizePerBulletWon: 20_000,
        penaltyPerBulletWon: 20_000,
        ttsEnabled: true,
        memberTtsEnabled: { m_yuha: true },
        overlayShowMessage: true,
      },
      memberStats: {},
      logs: [],
    },
  };
}

describe("nansa-day engine", () => {
  it("loads 1 bullet per 300,000 KRW accumulated and excludes representative/operating", () => {
    let state = makeNansaState();
    const res1 = applyNansaDayDonationAccumulation(state, [
      { id: "d1", memberId: "m_jina", amount: 200_000 },
      { id: "d2", memberId: "m_rep", amount: 600_000 },
      { id: "d3", memberId: "m_op", amount: 600_000 },
    ]);
    expect(res1.grantedCount).toBe(0);
    state = res1.state;
    expect(state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(200_000);
    expect(state.nansaDay?.memberStats.m_rep).toBeUndefined();
    expect(state.nansaDay?.memberStats.m_op).toBeUndefined();

    // +150,000 -> total 350,000 => +1 bullet, carry 50,000
    const res2 = applyNansaDayDonationAccumulation(state, [
      { id: "d4", memberId: "m_jina", amount: 150_000 },
      { id: "d4", memberId: "m_jina", amount: 150_000 }, // duplicate ignored
    ]);
    expect(res2.grantedCount).toBe(1);
    expect(res2.state.nansaDay?.memberStats.m_jina?.bullets).toBe(1);
    expect(res2.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(50_000);
  });

  it("supports roulette and manual bullet grants with idempotency", () => {
    let state = makeNansaState();
    const r1 = grantNansaDayBullets(state, {
      memberId: "m_jina",
      count: 3,
      source: "roulette",
      externalId: "rou_1",
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    state = r1.state;

    // Duplicate roulette externalId does not double-grant
    const rDup = grantNansaDayBullets(state, {
      memberId: "m_jina",
      count: 3,
      source: "roulette",
      externalId: "rou_1",
    });
    expect(rDup.ok).toBe(true);
    if (rDup.ok) expect(rDup.granted).toBe(0);

    // Manual +2 -> total 5 bullets
    const m1 = grantNansaDayBullets(state, {
      memberId: "m_jina",
      count: 2,
      source: "manual",
    });
    expect(m1.ok).toBe(true);
    if (m1.ok) {
      expect(m1.state.nansaDay?.memberStats.m_jina?.bullets).toBe(5);
    }
  });

  it("enforces 5-multiple burst firing, blocks representative targets, and computes prize/penalty + TTS", () => {
    let state = makeNansaState();
    const g3 = grantNansaDayBullets(state, { memberId: "m_jina", count: 3, source: "manual" });
    if (!g3.ok) throw new Error(g3.error);
    state = g3.state;

    // 3 bullets (not multiple of 5): burst 2 is rejected
    const badBurst = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 2,
    });
    expect(badBurst.ok).toBe(false);

    // Representative cannot be targeted
    const hitRep = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_rep",
      count: 1,
    });
    expect(hitRep.ok).toBe(false);

    // Add 2 more -> 5 bullets (multiple of 5): 5-round burst allowed!
    const g2 = grantNansaDayBullets(state, { memberId: "m_jina", count: 2, source: "manual" });
    if (!g2.ok) throw new Error(g2.error);
    state = g2.state;

    const burst5 = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 5,
      message: "정신 차려",
    });
    expect(burst5.ok).toBe(true);
    if (!burst5.ok) return;
    expect(burst5.shot.prizeWon).toBe(100_000);
    expect(burst5.shot.penaltyWon).toBe(100_000);
    expect(burst5.shot.ttsText).toBe("익명 총알 5개 발사 완료! 서유하 벌금 10만원! 정신 차려");
    expect(burst5.shot.effectPlayed).toBe(false);
    expect(burst5.state.nansaDay?.memberStats.m_jina?.bullets).toBe(0);
    // 연출 플레이 전까지는 상벌금 0원
    expect(burst5.state.nansaDay?.memberStats.m_jina?.prizeWon ?? 0).toBe(0);
    expect(burst5.state.nansaDay?.memberStats.m_yuha?.penaltyWon ?? 0).toBe(0);

    // 오버레이 연출 플레이 확인 시 1회만 상벌금 반영
    const ack1 = ackNansaDayShotPlayed(burst5.state, burst5.shot.id);
    expect(ack1.applied).toBe(true);
    expect(ack1.state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(100_000);
    expect(ack1.state.nansaDay?.memberStats.m_yuha?.penaltyWon).toBe(100_000);

    // 중복 ack 무시
    const ack2 = ackNansaDayShotPlayed(ack1.state, burst5.shot.id);
    expect(ack2.applied).toBe(false);
    expect(ack2.state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(100_000);

    const reset = resetNansaDayState(ack2.state);
    expect(reset.nansaDay?.logs).toHaveLength(0);
    expect(reset.nansaDay?.memberStats).toEqual({});
    expect(reset.nansaDay?.settings.enabled).toBe(true);
    expect(reset.nansaDay?.currentRound).toBe(1);
    expect(reset.nansaDay?.roundLogs).toHaveLength(0);
  });

  it("blocks member firing when memberInputEnabled is false, tracks per-member 1-play check, and records round completion", () => {
    let state = makeNansaState();
    const g1 = grantNansaDayBullets(state, { memberId: "m_jina", count: 2, source: "manual" });
    if (!g1.ok) throw new Error(g1.error);
    state = g1.state;
    const g2 = grantNansaDayBullets(state, { memberId: "m_yuha", count: 2, source: "manual" });
    if (!g2.ok) throw new Error(g2.error);
    state = g2.state;

    // Input locked by admin
    const lockedState: AppState = {
      ...state,
      nansaDay: {
        ...state.nansaDay!,
        settings: {
          ...state.nansaDay!.settings,
          memberInputEnabled: false,
        },
      },
    };
    const blocked = fireNansaDayBullets(lockedState, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
    });
    expect(blocked.ok).toBe(false);

    // Unlock and let all eligible members (m_jina, m_yuha; excluding m_rep and m_op) play once
    const f1 = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
    });
    expect(f1.ok).toBe(true);
    if (!f1.ok) return;
    state = f1.state;
    expect(state.nansaDay?.memberStats.m_jina?.roundFiredCount).toBe(1);
    expect(state.nansaDay?.roundLogs).toHaveLength(0);

    const f2 = fireNansaDayBullets(state, {
      shooterMemberId: "m_yuha",
      targetMemberId: "m_jina",
      count: 1,
    });
    expect(f2.ok).toBe(true);
    if (!f2.ok) return;
    state = f2.state;

    // Round 1 automatically recorded once all eligible members played once
    expect(state.nansaDay?.memberStats.m_yuha?.roundFiredCount).toBe(1);
    expect(state.nansaDay?.roundLogs).toHaveLength(1);
    expect(state.nansaDay?.roundLogs?.[0]?.roundNumber).toBe(1);
    expect(state.nansaDay?.roundLogs?.[0]?.memberIds).toEqual(["m_jina", "m_yuha"]);
    expect(state.nansaDay?.roundLogs?.[0]?.totalShots).toBe(2);
    expect(state.nansaDay?.roundLogs?.[0]?.totalBullets).toBe(2);

    // Advance to Round 2 preserves remaining bullets while resetting roundFiredCount
    const nextRound = advanceNansaDayRound(state);
    expect(nextRound.nansaDay?.currentRound).toBe(2);
    expect(nextRound.nansaDay?.memberStats.m_jina?.roundFiredCount).toBe(0);
    expect(nextRound.nansaDay?.memberStats.m_jina?.bullets).toBe(1);
    expect(nextRound.nansaDay?.roundLogs).toHaveLength(1);

    // Apply all pending shots' prize/penalty in bulk (zero-sum 20,000 per bullet)
    const acked = ackAllPendingNansaDayShots(nextRound);
    expect(acked.appliedCount).toBe(2);
    expect(acked.state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(20_000);
    expect(acked.state.nansaDay?.memberStats.m_jina?.penaltyWon).toBe(20_000);
    expect(acked.state.nansaDay?.memberStats.m_yuha?.prizeWon).toBe(20_000);
    expect(acked.state.nansaDay?.memberStats.m_yuha?.penaltyWon).toBe(20_000);
  });

  it("supports instantRewardOnFire option without double-crediting on ack_play", () => {
    let state = makeNansaState();
    state = {
      ...state,
      nansaDay: {
        ...state.nansaDay!,
        settings: {
          ...state.nansaDay!.settings,
          instantRewardOnFire: true,
        },
      },
    };
    const g = grantNansaDayBullets(state, { memberId: "m_jina", count: 1, source: "manual" });
    if (!g.ok) throw new Error(g.error);
    state = g.state;

    // Fire immediately credits +20,000 prize to shooter and 20,000 penalty + 1 hit to target
    const fired = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
    });
    expect(fired.ok).toBe(true);
    if (!fired.ok) return;
    expect(fired.shot.rewardApplied).toBe(true);
    expect(fired.shot.effectPlayed).toBe(false);
    expect(fired.state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(20_000);
    expect(fired.state.nansaDay?.memberStats.m_yuha?.penaltyWon).toBe(20_000);
    expect(fired.state.nansaDay?.memberStats.m_yuha?.hitBullets).toBe(1);

    // Subsequent ack_play marks effectPlayed=true without double-crediting
    const acked = ackNansaDayShotPlayed(fired.state, fired.shot.id);
    expect(acked.applied).toBe(true);
    expect(acked.state.nansaDay?.logs[0]?.effectPlayed).toBe(true);
    expect(acked.state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(20_000);
    expect(acked.state.nansaDay?.memberStats.m_yuha?.penaltyWon).toBe(20_000);
    expect(acked.state.nansaDay?.memberStats.m_yuha?.hitBullets).toBe(1);
  });

  it("resolves random TTS voice from available Typecast voices or keeps random fallback token", () => {
    expect(resolveRandomNansaTtsVoiceId("v_fixed", ["v1", "v2"])).toBe("v_fixed");
    expect(resolveRandomNansaTtsVoiceId(NANSA_RANDOM_TTS_VOICE_ID, ["v1", "v2"], () => 0.75)).toBe("v2");
    expect(resolveRandomNansaTtsVoiceId(NANSA_RANDOM_TTS_VOICE_ID, [])).toBe(NANSA_RANDOM_TTS_VOICE_ID);

    let state = makeNansaState();
    const g = grantNansaDayBullets(state, { memberId: "m_jina", count: 1, source: "manual" });
    if (!g.ok) throw new Error(g.error);
    state = g.state;

    const fired = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
      ttsVoiceId: NANSA_RANDOM_TTS_VOICE_ID,
      availableTtsVoiceIds: ["voice_a", "voice_b"],
    });
    expect(fired.ok).toBe(true);
    if (!fired.ok) return;
    expect(["voice_a", "voice_b"]).toContain(fired.shot.ttsVoiceId);

    // Admin updates TTS per individual shot/message
    const updated = updateNansaDayShotTts(fired.state, {
      shotId: fired.shot.id,
      ttsVoiceId: "voice_custom",
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.shot.ttsVoiceId).toBe("voice_custom");
    expect(updated.state.nansaDay?.logs[0]?.ttsVoiceId).toBe("voice_custom");

    // Admin clears shot TTS back to default
    const cleared = updateNansaDayShotTts(updated.state, {
      shotId: fired.shot.id,
      ttsVoiceId: "",
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.shot.ttsVoiceId).toBeUndefined();
    }
  });

  it("charges bullets accurately across exact, multi-bullet, split carry-over, custom unit, and disabled states", () => {
    // 1. Disabled -> no accumulation
    let disabledState = makeNansaState();
    disabledState = {
      ...disabledState,
      nansaDay: {
        ...disabledState.nansaDay!,
        settings: { ...disabledState.nansaDay!.settings, enabled: false },
      },
    };
    const offRes = applyNansaDayDonationAccumulation(disabledState, [
      { id: "off_1", memberId: "m_jina", amount: 600_000 },
    ]);
    expect(offRes.grantedCount).toBe(0);
    expect(offRes.state.nansaDay?.memberStats.m_jina).toBeUndefined();

    // 2. Exact 300,000 -> +1, carry 0; 650,000 -> +2, carry 50,000
    let state = makeNansaState();
    const rExact = applyNansaDayDonationAccumulation(state, [
      { id: "e1", memberId: "m_jina", amount: 300_000 },
      { id: "e2", memberId: "m_yuha", amount: 650_000 },
    ]);
    expect(rExact.grantedCount).toBe(3);
    state = rExact.state;
    expect(state.nansaDay?.memberStats.m_jina?.bullets).toBe(1);
    expect(state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(0);
    expect(state.nansaDay?.memberStats.m_yuha?.bullets).toBe(2);
    expect(state.nansaDay?.memberStats.m_yuha?.accumulatedCarryWon).toBe(50_000);

    // 3. Split donations with carry-over: 100k + 150k + 100k => +1, carry 50k
    const rSplit1 = applyNansaDayDonationAccumulation(state, [
      { id: "s1", memberId: "m_jina", amount: 100_000 },
    ]);
    expect(rSplit1.grantedCount).toBe(0);
    expect(rSplit1.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(100_000);

    const rSplit2 = applyNansaDayDonationAccumulation(rSplit1.state, [
      { id: "s2", memberId: "m_jina", amount: 150_000 },
    ]);
    expect(rSplit2.grantedCount).toBe(0);
    expect(rSplit2.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(250_000);

    const rSplit3 = applyNansaDayDonationAccumulation(rSplit2.state, [
      { id: "s3", memberId: "m_jina", amount: 100_000 },
      { id: "s1", memberId: "m_jina", amount: 100_000 }, // duplicate across batches ignored
    ]);
    expect(rSplit3.grantedCount).toBe(1);
    expect(rSplit3.state.nansaDay?.memberStats.m_jina?.bullets).toBe(2);
    expect(rSplit3.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(50_000);
    expect(rSplit3.state.nansaDay?.memberStats.m_jina?.totalEarnedBullets).toBe(2);

    // 4. Custom unit (100,000 KRW per bullet): 350,000 => +3, carry 50,000
    let customUnitState = makeNansaState();
    customUnitState = {
      ...customUnitState,
      nansaDay: {
        ...customUnitState.nansaDay!,
        settings: { ...customUnitState.nansaDay!.settings, accumulateUnitWon: 100_000 },
      },
    };
    const rCustom = applyNansaDayDonationAccumulation(customUnitState, [
      { id: "c1", memberId: "m_jina", amount: 350_000 },
    ]);
    expect(rCustom.grantedCount).toBe(3);
    expect(rCustom.state.nansaDay?.memberStats.m_jina?.bullets).toBe(3);
    expect(rCustom.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(50_000);

    // 5. Boundary: 299,999 => 0 bullets, carry 299,999; +1 => +1 bullet, carry 0
    const rBound1 = applyNansaDayDonationAccumulation(makeNansaState(), [
      { id: "b1", memberId: "m_jina", amount: 299_999 },
    ]);
    expect(rBound1.grantedCount).toBe(0);
    expect(rBound1.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(299_999);
    const rBound2 = applyNansaDayDonationAccumulation(rBound1.state, [
      { id: "b2", memberId: "m_jina", amount: 1 },
    ]);
    expect(rBound2.grantedCount).toBe(1);
    expect(rBound2.state.nansaDay?.memberStats.m_jina?.bullets).toBe(1);
    expect(rBound2.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(0);
  });

  it("handles manual and firing bullet deductions cleanly without going negative or skewing totals", () => {
    let state = makeNansaState();

    // 1. Grant 2 bullets manually, verify initial state
    const g2 = grantNansaDayBullets(state, { memberId: "m_jina", count: 2, source: "manual" });
    expect(g2.ok).toBe(true);
    if (!g2.ok) return;
    state = g2.state;
    expect(state.nansaDay?.memberStats.m_jina?.bullets).toBe(2);
    expect(state.nansaDay?.memberStats.m_jina?.totalEarnedBullets).toBe(2);
    expect(state.nansaDay?.memberStats.m_jina?.manualBullets).toBe(2);

    // 2. Manual deduct -1 -> 1 bullet left, totalEarnedBullets stays 2
    const d1 = grantNansaDayBullets(state, { memberId: "m_jina", count: -1, source: "manual" });
    expect(d1.ok).toBe(true);
    if (!d1.ok) return;
    expect(d1.granted).toBe(-1);
    state = d1.state;
    expect(state.nansaDay?.memberStats.m_jina?.bullets).toBe(1);
    expect(state.nansaDay?.memberStats.m_jina?.totalEarnedBullets).toBe(2);
    expect(state.nansaDay?.memberStats.m_jina?.manualBullets).toBe(1);

    // 3. Manual over-deduct -5 when holding 1 -> clamps at 0, actualDelta is -1
    const dOver = grantNansaDayBullets(state, { memberId: "m_jina", count: -5, source: "manual" });
    expect(dOver.ok).toBe(true);
    if (!dOver.ok) return;
    expect(dOver.granted).toBe(-1);
    state = dOver.state;
    expect(state.nansaDay?.memberStats.m_jina?.bullets).toBe(0);
    expect(state.nansaDay?.memberStats.m_jina?.totalEarnedBullets).toBe(2);
    expect(state.nansaDay?.memberStats.m_jina?.manualBullets).toBe(0);

    // 4. Rejects 0 delta and negative roulette grant
    expect(grantNansaDayBullets(state, { memberId: "m_jina", count: 0, source: "manual" }).ok).toBe(false);
    expect(grantNansaDayBullets(state, { memberId: "m_jina", count: -1, source: "roulette" }).ok).toBe(false);

    // 5. Grant 27 bullets -> only 1 or multiples of 5 (5, 10, 15, 20, 25) are allowed; 27 or 3 are rejected
    const g27 = grantNansaDayBullets(state, { memberId: "m_jina", count: 27, source: "manual" });
    if (!g27.ok) throw new Error(g27.error);
    state = g27.state;

    // Non-multiple-of-5 (3, 27) are rejected
    expect(
      fireNansaDayBullets(state, {
        shooterMemberId: "m_jina",
        targetMemberId: "m_yuha",
        count: 3,
      }).ok
    ).toBe(false);
    expect(
      fireNansaDayBullets(state, {
        shooterMemberId: "m_jina",
        targetMemberId: "m_yuha",
        count: 27,
      }).ok
    ).toBe(false);

    // Firing 25 (multiple of 5) succeeds and leaves 2
    const f25 = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 25,
    });
    expect(f25.ok).toBe(true);
    if (!f25.ok) return;
    state = f25.state;
    expect(state.nansaDay?.memberStats.m_jina?.bullets).toBe(2);
    expect(state.nansaDay?.memberStats.m_jina?.firedBullets).toBe(25);

    // Cannot self-shot
    expect(
      fireNansaDayBullets(state, {
        shooterMemberId: "m_jina",
        targetMemberId: "m_jina",
        count: 1,
      }).ok
    ).toBe(false);

    // Single shots consume remaining 2 -> 1 -> 0, then next shot rejected
    const f1a = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
    });
    expect(f1a.ok).toBe(true);
    if (!f1a.ok) return;
    expect(f1a.state.nansaDay?.memberStats.m_jina?.bullets).toBe(1);

    const f1b = fireNansaDayBullets(f1a.state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
    });
    expect(f1b.ok).toBe(true);
    if (!f1b.ok) return;
    expect(f1b.state.nansaDay?.memberStats.m_jina?.bullets).toBe(0);
    expect(f1b.state.nansaDay?.memberStats.m_jina?.firedBullets).toBe(27);

    expect(
      fireNansaDayBullets(f1b.state, {
        shooterMemberId: "m_jina",
        targetMemberId: "m_yuha",
        count: 1,
      }).ok
    ).toBe(false);
  });

  it("serializes concurrent multi-player firing, records round completion once, and blocks double-spend + double-ack", async () => {
    const { runExclusivePerUser } = await import("@/lib/per-user-mutex");
    let sharedState = makeNansaState();
    const g1 = grantNansaDayBullets(sharedState, { memberId: "m_jina", count: 1, source: "manual" });
    if (!g1.ok) throw new Error(g1.error);
    sharedState = g1.state;
    const g2 = grantNansaDayBullets(sharedState, { memberId: "m_yuha", count: 2, source: "manual" });
    if (!g2.ok) throw new Error(g2.error);
    sharedState = g2.state;

    // 3 simultaneous requests: m_jina fires twice with only 1 bullet, m_yuha fires once
    const results = await Promise.all([
      runExclusivePerUser("nansa_conc_test", async () => {
        const res = fireNansaDayBullets(sharedState, {
          shooterMemberId: "m_jina",
          targetMemberId: "m_yuha",
          count: 1,
          message: "동시발사1",
        });
        if (res.ok) sharedState = res.state;
        return res;
      }),
      runExclusivePerUser("nansa_conc_test", async () => {
        const res = fireNansaDayBullets(sharedState, {
          shooterMemberId: "m_jina",
          targetMemberId: "m_yuha",
          count: 1,
          message: "동시발사-중복시도",
        });
        if (res.ok) sharedState = res.state;
        return res;
      }),
      runExclusivePerUser("nansa_conc_test", async () => {
        const res = fireNansaDayBullets(sharedState, {
          shooterMemberId: "m_yuha",
          targetMemberId: "m_jina",
          count: 1,
          message: "동시발사2",
        });
        if (res.ok) sharedState = res.state;
        return res;
      }),
    ]);

    const okResults = results.filter((r) => r.ok);
    const failResults = results.filter((r) => !r.ok);
    expect(okResults).toHaveLength(2);
    expect(failResults).toHaveLength(1);
    expect(sharedState.nansaDay?.memberStats.m_jina?.bullets).toBe(0);
    expect(sharedState.nansaDay?.memberStats.m_yuha?.bullets).toBe(1);
    expect(sharedState.nansaDay?.logs).toHaveLength(2);
    expect(sharedState.nansaDay?.roundLogs).toHaveLength(1);

    // Concurrent ack_play calls for the same shot IDs must apply prize/penalty strictly once
    const shotIds = (sharedState.nansaDay?.logs || []).map((l) => l.id);
    const ackResults = await Promise.all(
      [...shotIds, ...shotIds].map((shotId) =>
        runExclusivePerUser("nansa_conc_test", async () => {
          const ack = ackNansaDayShotPlayed(sharedState, shotId);
          if (ack.applied) sharedState = ack.state;
          return ack.applied;
        })
      )
    );
    expect(ackResults.filter(Boolean)).toHaveLength(2);
    expect(sharedState.nansaDay?.memberStats.m_jina?.prizeWon).toBe(20_000);
    expect(sharedState.nansaDay?.memberStats.m_jina?.penaltyWon).toBe(20_000);
    expect(sharedState.nansaDay?.memberStats.m_yuha?.prizeWon).toBe(20_000);
    expect(sharedState.nansaDay?.memberStats.m_yuha?.penaltyWon).toBe(20_000);
  });

  it("handles all 6 eligible members firing at the exact same instant with zero lost logs and exact settlement", async () => {
    const { runExclusivePerUser } = await import("@/lib/per-user-mutex");
    const ids = ["m_jina", "m_jeking", "m_surin", "m_chaeyoung", "m_chohwa", "m_yuha"];
    const names = ["진아", "제킹", "수린", "채영", "초화", "서유하"];
    let state: AppState = {
      ...defaultState(),
      members: [
        { id: "m_rep", name: "자키", account: 0, toon: 0, contribution: 0 },
        ...ids.map((id, i) => ({ id, name: names[i]!, account: 0, toon: 0, contribution: 0 })),
      ],
      memberPositions: { m_rep: "대표" },
      nansaDay: {
        settings: {
          enabled: true,
          accumulateUnitWon: 300_000,
          prizePerBulletWon: 20_000,
          penaltyPerBulletWon: 20_000,
          memberInputEnabled: true,
          ttsEnabled: true,
          overlayShowMessage: true,
        },
        memberStats: {},
        logs: [],
      },
    };
    for (const id of ids) {
      const g = grantNansaDayBullets(state, { memberId: id, count: 1, source: "manual" });
      if (!g.ok) throw new Error(g.error);
      state = g.state;
    }

    // All 6 members fire simultaneously in a ring: i -> (i+1) % 6
    const fireResults = await Promise.all(
      ids.map((shooterId, i) => {
        const targetId = ids[(i + 1) % ids.length]!;
        return runExclusivePerUser("nansa_all6_test", async () => {
          const res = fireNansaDayBullets(state, {
            shooterMemberId: shooterId,
            targetMemberId: targetId,
            count: 1,
            message: `${names[i]} 동시 발사`,
          });
          if (res.ok) state = res.state;
          return res;
        });
      })
    );

    expect(fireResults.every((r) => r.ok)).toBe(true);
    expect(state.nansaDay?.logs).toHaveLength(6);
    expect(state.nansaDay?.roundLogs).toHaveLength(1);
    expect(state.nansaDay?.roundLogs?.[0]?.memberIds).toHaveLength(6);
    expect(state.nansaDay?.roundLogs?.[0]?.totalBullets).toBe(6);

    for (const id of ids) {
      expect(state.nansaDay?.memberStats[id]?.bullets).toBe(0);
      expect(state.nansaDay?.memberStats[id]?.firedBullets).toBe(1);
      expect(state.nansaDay?.memberStats[id]?.roundFiredCount).toBe(1);
    }

    // Simulate 12 simultaneous ack_play requests (each shot acked twice)
    const shotIds = (state.nansaDay?.logs || []).map((l) => l.id);
    const acks = await Promise.all(
      [...shotIds, ...shotIds].map((shotId) =>
        runExclusivePerUser("nansa_all6_test", async () => {
          const ack = ackNansaDayShotPlayed(state, shotId);
          if (ack.applied) state = ack.state;
          return ack.applied;
        })
      )
    );
    expect(acks.filter(Boolean)).toHaveLength(6);

    for (const id of ids) {
      expect(state.nansaDay?.memberStats[id]?.prizeWon).toBe(20_000);
      expect(state.nansaDay?.memberStats[id]?.penaltyWon).toBe(20_000);
      expect(state.nansaDay?.memberStats[id]?.hitBullets).toBe(1);
    }
  });

  it("preserves uploaded custom SFX settings across NansaDay reset and settlement reset", async () => {
    const { pickSettingsPreservedAcrossSettlementReset } = await import("@/lib/settlement-reset-preserve");
    const base = makeNansaState();
    const withSfx: AppState = {
      ...base,
      nansaDay: {
        ...base.nansaDay!,
        settings: {
          ...base.nansaDay!.settings,
          sfxEnabled: true,
          sfxUrl: "/api/uploads-nansa-sfx/zakiexcel/sfx-custom.mp3",
          sfxName: "pang.mp3",
          sfxVolume: 120,
        },
      },
    };

    const afterNansaReset = resetNansaDayState(withSfx);
    expect(afterNansaReset.nansaDay?.settings.sfxUrl).toBe(
      "/api/uploads-nansa-sfx/zakiexcel/sfx-custom.mp3"
    );
    expect(afterNansaReset.nansaDay?.settings.sfxName).toBe("pang.mp3");
    expect(afterNansaReset.nansaDay?.settings.sfxVolume).toBe(120);
    expect(afterNansaReset.nansaDay?.settings.sfxEnabled).toBe(true);

    const preserved = pickSettingsPreservedAcrossSettlementReset(withSfx);
    expect(preserved.nansaDay?.settings.sfxUrl).toBe(
      "/api/uploads-nansa-sfx/zakiexcel/sfx-custom.mp3"
    );
    expect(preserved.nansaDay?.settings.sfxName).toBe("pang.mp3");
  });

  it("records a round log when manually advancing to the next round even if not every member fired", () => {
    let state = makeNansaState();
    const g = grantNansaDayBullets(state, { memberId: "m_jina", count: 1, source: "manual" });
    if (!g.ok) throw new Error(g.error);
    state = g.state;

    // Only m_jina fires (m_yuha has not fired yet)
    const f = fireNansaDayBullets(state, {
      shooterMemberId: "m_jina",
      targetMemberId: "m_yuha",
      count: 1,
    });
    if (!f.ok) throw new Error(f.error);
    state = f.state;
    expect(state.nansaDay?.roundLogs || []).toHaveLength(0);

    // Admin advances round -> Round 1 summary is automatically recorded
    const next = advanceNansaDayRound(state);
    expect(next.nansaDay?.currentRound).toBe(2);
    expect(next.nansaDay?.roundLogs).toHaveLength(1);
    expect(next.nansaDay?.roundLogs?.[0]?.roundNumber).toBe(1);
    expect(next.nansaDay?.roundLogs?.[0]?.memberIds).toEqual(["m_jina"]);
    expect(next.nansaDay?.roundLogs?.[0]?.totalBullets).toBe(1);
    expect(next.nansaDay?.memberStats.m_jina?.roundFiredCount).toBe(0);
  });

  it("allows manual prize/penalty adjustments clamped at zero and rejects excluded members", () => {
    let state = makeNansaState();
    const r1 = adjustNansaDayReward(state, { memberId: "m_jina", prizeDeltaWon: 20_000, penaltyDeltaWon: 40_000 });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    state = r1.state;
    expect(state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(20_000);
    expect(state.nansaDay?.memberStats.m_jina?.penaltyWon).toBe(40_000);

    const r2 = adjustNansaDayReward(state, { memberId: "m_jina", prizeDeltaWon: -50_000, penaltyDeltaWon: -20_000 });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.nansaDay?.memberStats.m_jina?.prizeWon).toBe(0);
    expect(r2.state.nansaDay?.memberStats.m_jina?.penaltyWon).toBe(20_000);

    const repRes = adjustNansaDayReward(state, { memberId: "m_rep", prizeDeltaWon: 20_000 });
    expect(repRes.ok).toBe(false);
  });

  it("reconciles NansaDay bullets and carry when donor list is reassigned, split, or deleted", () => {
    const baseAt = 1_700_000_000_000;
    let prev = makeNansaState();
    prev = {
      ...prev,
      nansaDay: {
        ...prev.nansaDay!,
        settings: {
          ...prev.nansaDay!.settings,
          enabledAt: baseAt,
        },
      },
      donors: [
        {
          id: "don_rep_1",
          name: "팬A",
          amount: 300_000,
          memberId: "m_rep",
          target: "toon",
          createdAt: baseAt + 10_000,
        },
        {
          id: "don_jina_1",
          name: "팬B",
          amount: 400_000,
          memberId: "m_jina",
          target: "toon",
          createdAt: baseAt + 20_000,
        },
      ],
    };
    prev = applyNansaDayDonationAccumulation(prev, [
      { id: "don_rep_1", memberId: "m_rep", amount: 300_000 },
      { id: "don_jina_1", memberId: "m_jina", amount: 400_000 },
    ]).state;
    expect(prev.nansaDay?.memberStats.m_jina?.bullets).toBe(1);
    expect(prev.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(100_000);
    expect(prev.nansaDay?.memberStats.m_yuha?.bullets ?? 0).toBe(0);

    const next: AppState = {
      ...prev,
      donors: [
        {
          id: "don_rep_1",
          name: "팬A",
          amount: 300_000,
          memberId: "m_yuha",
          target: "toon",
          createdAt: baseAt + 10_000,
        },
        {
          id: "don_jina_1",
          name: "팬B",
          amount: 400_000,
          memberId: "m_jina",
          target: "toon",
          createdAt: baseAt + 20_000,
          donationExcluded: true,
        },
        {
          id: "don_jina_1:split:0",
          name: "팬B",
          amount: 200_000,
          memberId: "m_jina",
          target: "toon",
          createdAt: baseAt + 20_000,
        },
        {
          id: "don_jina_1:split:1",
          name: "팬B",
          amount: 200_000,
          memberId: "m_yuha",
          target: "toon",
          createdAt: baseAt + 20_000,
        },
      ],
    };

    const res = reconcileNansaDayFromDonorEdits(next, prev);
    expect(res.changed).toBe(true);
    expect(res.state.nansaDay?.memberStats.m_jina?.bullets).toBe(0);
    expect(res.state.nansaDay?.memberStats.m_jina?.accumulatedCarryWon).toBe(200_000);
    expect(res.state.nansaDay?.memberStats.m_yuha?.bullets).toBe(1);
    expect(res.state.nansaDay?.memberStats.m_yuha?.accumulatedCarryWon).toBe(200_000);
  });
});
