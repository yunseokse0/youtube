import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const savedEnv = vi.hoisted(() => {
  const keys = [
    "DATABASE_URL",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
    "TOONA_INGEST_SECRET",
    "TOONA_INTAKE_MODE",
  ];
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env.TOONA_INGEST_SECRET = "local-burst-secret";
  process.env.TOONA_INTAKE_MODE = "B";
  return saved;
});

import { defaultState, normalizeDonorsArray } from "@/lib/state";
import type { AppState, Member, SigItem } from "@/types";
import { POST as ingestPost } from "@/app/api/donations/ingest/route";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { getDinIngestStore } from "@/lib/din-ingest-pending";
import { resetDinIngestBatchQueueForTests } from "@/lib/din-ingest-batch-queue";
import { collectDay777SigContributionByMember } from "@/lib/overlay-donation-aggregate";
import { getSigMatchRankings } from "@/lib/settlement-utils";

const UID = "burst12_audit";
const realFetch = globalThis.fetch;

const MEMBERS: Member[] = [
  { id: "m1", name: "자키", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m2", name: "제킹", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m3", name: "수린", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m4", name: "지나", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m5", name: "태호", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m6", name: "연비서", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m7", name: "홍쓰", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m8", name: "하린", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m9", name: "유나", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m10", name: "채원", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m11", name: "서아", account: 0, toon: 0, contribution: 0, operating: false },
  { id: "m_ops", name: "운영비", account: 0, toon: 0, contribution: 0, operating: true },
];

const SIG_INVENTORY: SigItem[] = [
  { id: "sig11", name: "미니시그11", price: 11_000, imageUrl: "", soldCount: 0, maxCount: 0, isActive: true, isRolling: false },
  { id: "sig50", name: "미드시그50", price: 50_000, imageUrl: "", soldCount: 0, maxCount: 0, isActive: true, isRolling: false },
  { id: "sig777", name: "777랜덤시그", price: 77_700, imageUrl: "", soldCount: 0, maxCount: 0, isActive: true, isRolling: false, isRandomSig: true },
];

function sendIngest(body: Record<string, unknown>): Promise<Response> {
  return ingestPost(
    new Request(`http://localhost/api/donations/ingest?u=${UID}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer local-burst-secret",
      },
      body: JSON.stringify(body),
    })
  );
}

async function waitDrained(timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const store = getDinIngestStore();
  while (Date.now() < deadline) {
    const rows = store.byUser.get(UID) || [];
    const ids = store.idsByUser.get(UID);
    if (rows.length === 0 && !store.draining.has(UID) && (!ids || ids.size === 0)) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("drain timed out");
}

describe("12-member burst donation audit (unintended values check)", () => {
  beforeAll(async () => {
    resetDinIngestBatchQueueForTests();
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;

    const base = defaultState();
    const startAt = Date.now() - 10_000;
    const init: AppState = {
      ...base,
      members: MEMBERS.map((m) => ({ ...m })),
      memberPositions: { m1: "대표", m2: "실장", m3: "공주", m4: "공주", m_ops: "운영비" },
      sigInventory: SIG_INVENTORY,
      donationAutoAssignMemberId: "m11",
      donationSyncMode: "mealBattle",
      mealBattle: {
        ...base.mealBattle,
        scoreUsesRawDonationAmount: true,
        scoreMetric: "amount",
        includeZubzub: false,
        includeDay777: true,
        participants: MEMBERS.filter((m) => !m.operating).map((m) => ({
          memberId: m.id,
          name: m.name,
          score: 0,
          goal: 1_000_000,
          color: "#ec4899",
          donationLinkActive: true,
          donationLinkStartedAt: startAt,
        })),
      },
      sigMatchSettings: {
        ...base.sigMatchSettings,
        isActive: true,
        scoringMode: "amount",
        includeZubzub: false,
        includeDay777: true,
        countAllDonations: true,
        donationCountFromAt: startAt,
        participantFilterActive: false,
        participantMemberIds: MEMBERS.filter((m) => !m.operating).map((m) => m.id),
      },
      zubzubSettings: { enabled: true, doubleContribution: true, multiplier: 2, minSigPrice: 0 },
      donors: [],
      contributionLogs: [],
      updatedAt: Date.now(),
    };
    const res = await saveAppStateForRoulette(UID, init, { allowEmptyRosterWipe: true });
    expect(res.ok).toBe(true);
  });

  afterAll(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("handles 110 concurrent mixed donations across 12 members with exact totals & zero unintended auto-splits/misroutes/10k-zubzub/battle-zeroing", async () => {
    const events: Array<Record<string, unknown>> = [];
    const baseAt = Date.now();
    const expectedByMember = new Map<string, { account: number; toon: number }>();
    for (const m of MEMBERS) expectedByMember.set(m.id, { account: 0, toon: 0 });
    let expectedTotalCash = 0;

    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < MEMBERS.length; i++) {
        const m = MEMBERS[i]!;
        const isAccount = (round + i) % 2 === 0;
        const amount = 10_000 * (round + 1) + (i === 0 ? 0 : 1_000);
        const idx = events.length + 1;
        events.push({
          id: `${isAccount ? "bank" : "toonation"}:din:b_explicit_${idx}`,
          externalId: `b_explicit_${idx}`,
          provider: isAccount ? "bank" : "toonation",
          target: isAccount ? "account" : "toon",
          donorName: `팬_${idx}`,
          amount,
          message: `${m.name} 응원`,
          at: new Date(baseAt + idx * 10).toISOString(),
        });
        const bucket = expectedByMember.get(m.id)!;
        if (isAccount) bucket.account += amount;
        else bucket.toon += amount;
        expectedTotalCash += amount;
      }
    }

    const cheers = ["오늘도 화이팅", "아자아자 화이팅", "오늘도 좋은 방송 감사합니다", "채팅창 재밌다", "후원 감사합니다"];
    for (let i = 0; i < 20; i++) {
      const idx = events.length + 1;
      const amount = 10_000;
      events.push({
        id: `toonation:din:b_cheer_${idx}`,
        externalId: `b_cheer_${idx}`,
        provider: "toonation",
        target: "toon",
        donorName: `일반팬_${idx}`,
        amount,
        message: cheers[i % cheers.length],
        at: new Date(baseAt + idx * 10).toISOString(),
      });
      expectedByMember.get("m11")!.toon += amount;
      expectedTotalCash += amount;
    }

    for (let i = 0; i < 10; i++) {
      const idx = events.length + 1;
      const amount = 30_000;
      events.push({
        id: `toonation:din:b_nosplit_${idx}`,
        externalId: `b_nosplit_${idx}`,
        provider: "toonation",
        target: "toon",
        donorName: `직급팬_${idx}`,
        amount,
        message: i % 2 === 0 ? "공주 화이팅" : "단체 응원",
        at: new Date(baseAt + idx * 10).toISOString(),
      });
      expectedByMember.get("m11")!.toon += amount;
      expectedTotalCash += amount;
    }

    for (let i = 0; i < 10; i++) {
      const idx = events.length + 1;
      const amount = 15_000;
      events.push({
        id: `toonation:din:b_typo_${idx}`,
        externalId: `b_typo_${idx}`,
        provider: "toonation",
        target: "toon",
        donorName: `오타팬_${idx}`,
        amount,
        message: "응원홍스화이팅",
        at: new Date(baseAt + idx * 10).toISOString(),
      });
      expectedByMember.get("m7")!.toon += amount;
      expectedTotalCash += amount;
    }

    for (let i = 0; i < 10; i++) {
      const idx = events.length + 1;
      const isRep = i % 2 === 0;
      const targetMember = isRep ? "m1" : "m3";
      const targetName = isRep ? "자키" : "수린";
      events.push({
        id: `toonation:din:b_sig_${idx}`,
        externalId: `b_sig_${idx}`,
        provider: "toonation",
        target: "toon",
        donorName: `시그팬_${idx}`,
        amount: 77_700,
        sigPrice: 50_000,
        isSigCredit: true,
        isRandomSig: true,
        actualSigName: "미드시그50",
        message: `${targetName} 777랜덤시그`,
        at: new Date(baseAt + idx * 10).toISOString(),
      });
      expectedByMember.get(targetMember)!.toon += 77_700;
      expectedTotalCash += 77_700;
    }

    const burstWithDuplicates = [...events, ...events.slice(0, 20)];
    const responses = await Promise.all(burstWithDuplicates.map((b) => sendIngest(b)));
    for (const r of responses) {
      expect(r.status).toBe(200);
    }

    await waitDrained();

    const finalState = (await loadAppStateForUserId(UID))!;
    const donors = normalizeDonorsArray(finalState.donors);

    expect(donors).toHaveLength(110);
    expect(donors.filter((d) => d.groupSplit || d.groupSplitSource || d.id.includes(":split:"))).toHaveLength(0);

    let actualTotalCash = 0;
    for (const m of finalState.members) {
      const exp = expectedByMember.get(m.id)!;
      expect(m.account).toBe(exp.account);
      expect(m.toon).toBe(exp.toon);
      expect(Number.isFinite(m.account)).toBe(true);
      expect(Number.isFinite(m.toon)).toBe(true);
      expect(Number.isFinite(m.contribution)).toBe(true);
      actualTotalCash += m.account + m.toon;
    }
    expect(actualTotalCash).toBe(expectedTotalCash);

    const m11AutoRows = donors.filter((d) => d.memberId === "m11" && d.memberAutoAssigned === true);
    expect(m11AutoRows).toHaveLength(30);

    const pongdangNoZub = collectDay777SigContributionByMember(finalState, null, { pongdangIncludeZubzub: false });
    expect(pongdangNoZub.get("m1")).toBe(300_000);
    expect(pongdangNoZub.get("m3")).toBe(261_000);
    expect(pongdangNoZub.get("m11")).toBe(11_000);

    const pongdangWithZub = collectDay777SigContributionByMember(finalState);
    expect(pongdangWithZub.get("m3")).toBe(261_000 + 5 * 77_700);

    const sigMatchRanks = getSigMatchRankings(
      donors,
      finalState.members,
      finalState.sigMatchSettings!,
      finalState.sigMatch,
      finalState.memberPositions,
      { contributionLogs: finalState.contributionLogs, contributionFormula: finalState.contributionFormula }
    );
    const mealM1 = finalState.mealBattle?.participants?.find((p) => p.memberId === "m1")?.score;
    const sigM1 = sigMatchRanks.find((r) => r.memberId === "m1")?.score;
    expect(mealM1).toBe(400_000);
    expect(sigM1).toBe(400_000);

    const mealM3 = finalState.mealBattle?.participants?.find((p) => p.memberId === "m3")?.score;
    const sigM3 = sigMatchRanks.find((r) => r.memberId === "m3")?.score;
    expect(mealM3).toBe(405_000);
    expect(sigM3).toBe(405_000);

    const zubzubFrom10k = (finalState.contributionLogs || []).filter(
      (l) => l.isZubzubBonus && Number(l.baseSigPrice) === 10_000
    );
    expect(zubzubFrom10k).toHaveLength(0);
  }, 30_000);
});
