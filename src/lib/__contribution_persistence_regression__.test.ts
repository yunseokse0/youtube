import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const savedEnv = vi.hoisted(() => {
  const keys = [
    "DATABASE_URL",
    "MYSQL_URL",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
  ];
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  return saved;
});

import {
  appStatePayloadForApi,
  defaultState,
  loadState,
  loadStateFromApi,
  normalizeContributionLogsArray,
  normalizeDonorsArray,
} from "@/lib/state";
import {
  mergeDonationApplyBase,
  mergeDonationReplaceForPersist,
  mergeStatePreservingDonorsUntilSettlementReset,
} from "@/domain/merge/apply-6branches.all";
import { mergePartialState } from "@/shell/state/state-save-shared";
import { foldIngestEventsIntoState } from "@/lib/din-ingest-batch-fold";
import { revertDonationFromAppState } from "@/domain/contribution/apply-donation.usecases";
import { saveAppStateForRoulette } from "@/app/api/roulette/edge-state-store";
import {
  clearSessionBroadcastState,
  writeSessionBroadcastState,
} from "@/lib/server-authoritative-broadcast-state";
import type { AppState, ContributionLog, Donor } from "@/types";

function makeBaseState(overrides?: Partial<AppState>): AppState {
  const base = defaultState();
  return {
    ...base,
    members: [
      { id: "m1", name: "자키", account: 0, toon: 77700, contribution: 77700, goal: 1000000, restroom: 0 },
      { id: "m_surin", name: "수린", account: 0, toon: 77700, contribution: 155400, goal: 1000000, restroom: 0 },
      { id: "m_guest5", name: "게스트5", account: 0, toon: 0, contribution: 0, goal: 1000000, restroom: 0 },
    ],
    memberPositions: { m1: "대표", m_surin: "팀원", m_guest5: "팀원" },
    donors: [
      {
        id: "bank:sms:cmx5ir0r7000o5jf2n07p5w9r",
        name: "팬자키",
        donorName: "팬자키",
        memberId: "m1",
        amount: 77700,
        target: "toon",
        contributionPoints: 77700,
        at: 1796179251859,
      },
      {
        id: "bank:sms:cmx5ir81m000x5jf2oy7zjajt",
        name: "팬수린",
        donorName: "팬수린",
        memberId: "m_surin",
        amount: 77700,
        target: "toon",
        contributionPoints: 77700,
        claimedZubzubQueueId: "zb_surin_1",
        claimedDonationId: "bank:sms:cmx5ir81m000x5jf2oy7zjajt",
        zubzubMultiplier: 2,
        at: 1796179261307,
      },
    ],
    contributionLogs: [
      {
        id: "zubzub_bonus_zb_surin_1",
        memberId: "m_surin",
        amount: 77700,
        delta: 1,
        donorName: "대표 시그 줍줍",
        note: "[대표 시그 줍줍] 테스트시그 (+77,700점 [2배 적용])",
        at: 1796179261400,
        isZubzubBonus: true,
        zubzubQueueId: "zb_surin_1",
        claimedDonationId: "bank:sms:cmx5ir81m000x5jf2oy7zjajt",
        baseSigPrice: 77700,
        multiplier: 2,
      },
    ],
    deletedContributionLogIds: ["old_deleted_1", "old_deleted_2"],
    settlementResetAt: 1796178903753,
    updatedAt: 1796179262000,
    ...overrides,
  };
}

describe("contributionLogs & Zubzub bonus persistence regression", () => {
  afterAll(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("normalizeContributionLogsArray and normalizeDonorsArray preserve all Zubzub metadata fields", () => {
    const rawLogs: ContributionLog[] = [
      {
        id: "zubzub_bonus_zb_1",
        memberId: "m_surin",
        amount: 77700,
        delta: 1,
        donorName: "대표 시그 줍줍",
        note: "줍줍 보너스",
        at: 1796179261400,
        isZubzubBonus: true,
        zubzubQueueId: "zb_1",
        claimedDonationId: "bank:sms:orig",
        baseSigPrice: 77700,
        multiplier: 2,
        isManualClaim: true,
        pongdangMinus: false,
      },
    ];
    const normLogs = normalizeContributionLogsArray(rawLogs);
    expect(normLogs).toHaveLength(1);
    expect(normLogs[0]).toMatchObject({
      id: "zubzub_bonus_zb_1",
      memberId: "m_surin",
      amount: 77700,
      isZubzubBonus: true,
      zubzubQueueId: "zb_1",
      claimedDonationId: "bank:sms:orig",
      baseSigPrice: 77700,
      multiplier: 2,
      isManualClaim: true,
      pongdangMinus: false,
    });

    const normDonors = normalizeDonorsArray([
      {
        id: "bank:sms:d1",
        name: "팬",
        amount: 77700,
        memberId: "m_surin",
        target: "toon",
        claimedZubzubQueueId: "zb_1",
        claimedDonationId: "bank:sms:d1",
        zubzubMultiplier: 2,
        at: 1000,
      },
    ]);
    expect(normDonors[0]).toMatchObject({
      claimedZubzubQueueId: "zb_1",
      claimedDonationId: "bank:sms:d1",
      zubzubMultiplier: 2,
    });
  });

  it("loadState and loadStateFromApi preserve isZubzubBonus & zubzubQueueId instead of stripping them", async () => {
    const serverState = makeBaseState();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(serverState), { status: 200 }))
    );

    const apiLoaded = await loadStateFromApi("zakiexcel");
    expect(apiLoaded?.contributionLogs).toHaveLength(1);
    expect(apiLoaded?.contributionLogs?.[0]).toMatchObject({
      id: "zubzub_bonus_zb_surin_1",
      isZubzubBonus: true,
      zubzubQueueId: "zb_surin_1",
      baseSigPrice: 77700,
      multiplier: 2,
    });
    expect(apiLoaded?.members.find((m) => m.id === "m_surin")?.contribution).toBe(155400);

    vi.stubGlobal("window", {});
    writeSessionBroadcastState(serverState, "zakiexcel");
    const lsLoaded = loadState("zakiexcel");
    clearSessionBroadcastState("zakiexcel");
    expect(lsLoaded?.contributionLogs?.[0]).toMatchObject({
      id: "zubzub_bonus_zb_surin_1",
      isZubzubBonus: true,
      zubzubQueueId: "zb_surin_1",
    });
  });

  it("appStatePayloadForApi omits contributionLogs and deletedContributionLogIds when omitDonationFields is true", () => {
    const state = makeBaseState();
    const payload = appStatePayloadForApi(state, "zakiexcel", { omitDonationFields: true });
    expect("contributionLogs" in payload).toBe(false);
    expect("deletedContributionLogIds" in payload).toBe(false);
  });

  it("mergePartialState preserves Zubzub & manual logs even when historical deletedContributionLogIds is non-empty", () => {
    const manualLog: ContributionLog = {
      id: "cl_manual_surin",
      memberId: "m_surin",
      amount: 10000,
      delta: 1,
      note: "수동 가점",
      at: 1796179300000,
    };
    const base = makeBaseState({
      contributionLogs: [...makeBaseState().contributionLogs, manualLog],
      deletedContributionLogIds: ["old_deleted_1", "old_deleted_2"],
    });

    // 1) Even if an old/stale client sends the log WITHOUT isZubzubBonus, server retains isZubzubBonus metadata
    const strippedPatchMerged = mergePartialState(
      base,
      {
        contributionLogs: [
          {
            id: "zubzub_bonus_zb_surin_1",
            memberId: "m_surin",
            amount: 77700,
            delta: 1,
            note: "[대표 시그 줍줍] 테스트시그 (+77,700점 [2배 적용])",
            at: 1796179261400,
          },
        ],
      },
      "zakiexcel"
    );
    expect(strippedPatchMerged.contributionLogs.find((l) => l.id === "zubzub_bonus_zb_surin_1")?.isZubzubBonus).toBe(true);
    expect(strippedPatchMerged.contributionLogs.find((l) => l.id === "zubzub_bonus_zb_surin_1")?.zubzubQueueId).toBe("zb_surin_1");
    expect(strippedPatchMerged.contributionLogs.find((l) => l.id === "cl_manual_surin")).toBeTruthy();

    // 2) Stale client sending empty contributionLogs: [] does NOT wipe Zubzub or manual logs
    const emptyPatchMerged = mergePartialState(
      strippedPatchMerged,
      { contributionLogs: [] },
      "zakiexcel"
    );
    expect(emptyPatchMerged.contributionLogs.map((l) => l.id).sort()).toEqual([
      "cl_manual_surin",
      "zubzub_bonus_zb_surin_1",
    ]);

    // 3) Explicit deletion by user (with ID added to deletedContributionLogIds) removes only that log
    const explicitDelete = mergePartialState(
      emptyPatchMerged,
      {
        contributionLogs: [emptyPatchMerged.contributionLogs[0]!],
        deletedContributionLogIds: ["old_deleted_1", "old_deleted_2", "cl_manual_surin"],
      },
      "zakiexcel"
    );
    expect(explicitDelete.contributionLogs.map((l) => l.id)).toEqual(["zubzub_bonus_zb_surin_1"]);
  });

  it("ingesting 게스트5 77,700 or unrelated shrink / blocked reset never drops 수린 155,400 Zubzub contribution", () => {
    const initial = makeBaseState();

    // Simulate 게스트5 donation arriving right after 수린's Zubzub bonus
    const folded = foldIngestEventsIntoState(initial, [
      {
        id: "bank:sms:cmx5jahh200165jf2vzd9upcy",
        donorName: "닉테",
        memberId: "m_guest5",
        amount: 77700,
        target: "toon",
        at: "2026-12-02T02:55:59.990Z",
        sigPrice: 94000,
        isSigCredit: true,
        actualSigName: "여름이었다",
        matchedSigName: "여름이었다",
        externalId: "test:66eI7JeQ7Iqk7Yq46528Ojc3NzAw",
        provider: "toonation",
        status: "processed",
      },
    ]);
    expect(folded.applied).toHaveLength(1);
    const persisted = mergeStatePreservingDonorsUntilSettlementReset(folded.state, initial);
    expect(persisted.contributionLogs).toHaveLength(1);
    expect(persisted.members.find((m) => m.id === "m_surin")?.contribution).toBe(155400);

    // Simulate another tab shrinking donors (deleting 팬자키) without resetting contributionLogs
    const withoutJaki: AppState = {
      ...persisted,
      donors: persisted.donors.filter((d) => d.memberId !== "m1"),
      donorListVersion: (persisted.donorListVersion || 0) + 1,
      updatedAt: persisted.updatedAt + 1000,
    };
    const shrinkMerged = mergeStatePreservingDonorsUntilSettlementReset(withoutJaki, persisted);
    expect(shrinkMerged.contributionLogs.map((l) => l.id)).toContain("zubzub_bonus_zb_surin_1");
    expect(shrinkMerged.members.find((m) => m.id === "m_surin")?.contribution).toBe(155400);

    // Simulate blocked accidental empty overwrite on mergeDonationReplaceForPersist
    const placeholderEmpty = {
      ...defaultState(),
      donors: [],
      contributionLogs: [],
      settlementResetAt: persisted.settlementResetAt,
      updatedAt: persisted.updatedAt + 5000,
    };
    const blockedEmpty = mergeDonationReplaceForPersist(placeholderEmpty, persisted);
    expect(blockedEmpty.contributionLogs.map((l) => l.id)).toContain("zubzub_bonus_zb_surin_1");
    expect(blockedEmpty.members.find((m) => m.id === "m_surin")?.contribution).toBe(155400);

    // Simulate finalizePersisted blocking empty overwrite on saveAppStateForRoulette
    const emptyBlocked = mergeDonationApplyBase(persisted, initial);
    expect(emptyBlocked?.contributionLogs.map((l) => l.id)).toContain("zubzub_bonus_zb_surin_1");
  });

  it("revertDonationFromAppState for an ordinary donor of identical amount never removes a Zubzub bonus log", () => {
    const state = makeBaseState({
      donors: [
        ...makeBaseState().donors,
        {
          id: "bank:sms:surin_other",
          name: "팬2",
          memberId: "m_surin",
          amount: 77700,
          target: "toon",
          contributionPoints: 77700,
          at: 1796179270000,
        } as Donor,
      ],
    });
    const reverted = revertDonationFromAppState(state, "bank:sms:surin_other");
    expect(reverted?.contributionLogs.map((l) => l.id)).toContain("zubzub_bonus_zb_surin_1");
  });

  it("saveAppStateForRoulette preserves existing contributionLogs if accidental empty overwrite is blocked", async () => {
    const userId = "test_contrib_guard_user";
    const initial = makeBaseState({ updatedAt: Date.now() });
    await saveAppStateForRoulette(userId, initial, { allowEmptyRosterWipe: true });

    const accidentalEmpty = {
      ...defaultState(),
      donors: [],
      contributionLogs: [],
      settlementResetAt: initial.settlementResetAt,
      updatedAt: initial.updatedAt + 1000,
    };
    const res = await saveAppStateForRoulette(userId, accidentalEmpty, { donorsMode: "add" });
    expect(res.ok).toBe(true);
    expect(res.state.contributionLogs.map((l) => l.id)).toContain("zubzub_bonus_zb_surin_1");
    expect(res.state.members.find((m) => m.id === "m_surin")?.contribution).toBe(155400);
  });
});
