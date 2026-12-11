import { describe, expect, it } from "vitest";
import {
  ackNansaDayShotPlayed,
  applyNansaDayDonationAccumulation,
  fireNansaDayBullets,
  grantNansaDayBullets,
  resetNansaDayState,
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
    expect(burst5.shot.ttsText).toBe("익명이 서유하에게 5연발 발사! 벌금 10만원! 정신 차려");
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
  });
});
