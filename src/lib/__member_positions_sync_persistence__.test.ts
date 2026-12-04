import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  normalizeMemberPositions,
  normalizeFixedPositionMemberIds,
  normalizeContributionExcludedMemberIds,
  mergeMemberPositions,
} from "@/domain/state-monolith.all";
import { mergePartialState } from "@/shell/state/state-save-shared";
import { buildRankLinkedMemberPositions } from "@/lib/utils";
import type { AppState, Member } from "@/types";

describe("member positions & settings persistence & synchronization", () => {
  const sampleMembers: Member[] = [
    { id: "m_zaki", name: "자키", account: 100000, toon: 50000 },
    { id: "m_jina", name: "진아", account: 80000, toon: 30000 },
    { id: "m_jeking", name: "제킹", account: 50000, toon: 20000 },
    { id: "m_surin", name: "수린", account: 40000, toon: 10000 },
  ];

  describe("normalizeMemberPositions", () => {
    it("preserves raw positions when members array is empty (unhydrated state protection)", () => {
      const raw = { m_zaki: "대표", 진아: "일족", m_jeking: "실장" };
      const normalized = normalizeMemberPositions(raw, []);
      expect(normalized).toEqual({
        m_zaki: "대표",
        진아: "일족",
        m_jeking: "실장",
      });
    });

    it("populates both member id and member name keys when members are provided", () => {
      const raw = { m_zaki: "대표", 진아: "일족" };
      const normalized = normalizeMemberPositions(raw, sampleMembers);
      expect(normalized["m_zaki"]).toBe("대표");
      expect(normalized["자키"]).toBe("대표");
      expect(normalized["m_jina"]).toBe("일족");
      expect(normalized["진아"]).toBe("일족");
    });

    it("populates from legacy member.role when not in raw map", () => {
      const membersWithRole: Member[] = [
        { id: "m_chaeyoung", name: "채영", account: 0, toon: 0, role: "공수" } as Member,
      ];
      const normalized = normalizeMemberPositions({}, membersWithRole);
      expect(normalized["m_chaeyoung"]).toBe("공수");
      expect(normalized["채영"]).toBe("공수");
    });
  });

  describe("mergeMemberPositions", () => {
    it("never lets an empty object {} wipe out existing positions", () => {
      const base = { m_zaki: "대표", 자키: "대표", m_jina: "일족" };
      const emptyPatch = {};

      const merged1 = mergeMemberPositions(emptyPatch, base);
      expect(merged1).toEqual(base);

      const merged2 = mergeMemberPositions(base, emptyPatch);
      expect(merged2).toEqual(base);
    });

    it("merges existing and new positions with primary taking precedence", () => {
      const existing = { m_zaki: "대표", m_jina: "일족" };
      const incoming = { m_jina: "여왕", m_surin: "공수" };

      const merged = mergeMemberPositions(incoming, existing);
      expect(merged).toEqual({
        m_zaki: "대표",
        m_jina: "여왕",
        m_surin: "공수",
      });
    });
  });

  describe("normalizeFixedPositionMemberIds & normalizeContributionExcludedMemberIds", () => {
    it("resolves names to ids and preserves when members list is empty", () => {
      const raw = ["자키", "m_jeking"];
      const resolved = normalizeFixedPositionMemberIds(raw, sampleMembers);
      expect(resolved).toContain("m_zaki");
      expect(resolved).toContain("m_jeking");

      const emptyMembersPreserved = normalizeFixedPositionMemberIds(raw, []);
      expect(emptyMembersPreserved).toEqual(["자키", "m_jeking"]);
    });

    it("normalizes contributionExcludedMemberIds by name or id", () => {
      const raw = ["진아", "m_surin"];
      const resolved = normalizeContributionExcludedMemberIds(raw, sampleMembers);
      expect(resolved).toContain("m_jina");
      expect(resolved).toContain("m_surin");

      const emptyMembersPreserved = normalizeContributionExcludedMemberIds(raw, []);
      expect(emptyMembersPreserved).toEqual(["진아", "m_surin"]);
    });
  });

  describe("mergePartialState (server-side protection)", () => {
    const baseServerState = {
      members: sampleMembers,
      memberPositions: {
        m_zaki: "대표",
        자키: "대표",
        m_jina: "일족",
        진아: "일족",
      },
      memberPositionMode: "fixed" as const,
      fixedPositionMemberIds: ["m_jeking"],
      contributionExcludedMemberIds: ["m_zaki"],
      rankPositionLabels: ["1등", "2등", "3등"],
      rankCustomCells: ["+100만원 / 메모", "+50만원 / 메모"],
      memberCustomCells: { m_zaki: "+100만원" },
    } as unknown as AppState;

    it("blocks empty memberPositions {} from wiping server state on fresh login save", () => {
      const unhydratedPatch = {
        memberPositions: {},
      };
      const merged = mergePartialState(baseServerState, unhydratedPatch, {}, "test_user");
      expect(merged.memberPositions).toEqual(baseServerState.memberPositions);
    });

    it("blocks empty fixedPositionMemberIds, rankPositionLabels, rankCustomCells from wiping server state", () => {
      const unhydratedPatch = {
        fixedPositionMemberIds: [],
        rankPositionLabels: [],
        rankCustomCells: [],
        memberCustomCells: {},
        contributionExcludedMemberIds: [],
      };
      const merged = mergePartialState(baseServerState, unhydratedPatch, {}, "test_user");
      expect(merged.fixedPositionMemberIds).toEqual(["m_jeking"]);
      expect(merged.rankPositionLabels).toEqual(["1등", "2등", "3등"]);
      expect(merged.rankCustomCells).toEqual(["+100만원 / 메모", "+50만원 / 메모"]);
      expect(merged.memberCustomCells).toEqual({ m_zaki: "+100만원" });
      expect(merged.contributionExcludedMemberIds).toEqual(["m_zaki"]);
    });

    it("allows intentional updates when patch has non-empty values", () => {
      const intentionalPatch = {
        memberPositions: { m_surin: "여왕" },
        fixedPositionMemberIds: ["m_surin"],
      };
      const merged = mergePartialState(baseServerState, intentionalPatch, {}, "test_user");
      expect(merged.memberPositions?.["m_surin"]).toBe("여왕");
      expect(merged.memberPositions?.["m_zaki"]).toBe("대표"); // merged, not wiped
      expect(merged.fixedPositionMemberIds).toEqual(["m_surin"]);
    });

    it("allows resetting memberPositions when settlementReset: true", () => {
      const resetPatch = {
        settlementReset: true,
        memberPositions: {},
      };
      const merged = mergePartialState(baseServerState, resetPatch, {}, "test_user");
      expect(merged.memberPositions).toEqual({});
    });

    it("allows clearing contributionExcludedMemberIds when membersAuthoritative: true", () => {
      const clearPatch = {
        membersAuthoritative: true,
        contributionExcludedMemberIds: [],
      };
      const merged = mergePartialState(baseServerState, clearPatch, {}, "test_user");
      expect(merged.contributionExcludedMemberIds).toEqual([]);
    });
  });

  describe("buildRankLinkedMemberPositions with name and id resolution", () => {
    it("finds representative and fixed members whether stored by id or name", () => {
      const positions = {
        자키: "대표",
        m_jina: "일족",
      };
      const labels = ["1등", "2등", "3등", "4등"];
      const result = buildRankLinkedMemberPositions(sampleMembers, positions, labels);
      expect(result["m_zaki"]).toBe("대표");

      const resultWithNames = buildRankLinkedMemberPositions(sampleMembers, positions, labels, {
        includeNames: true,
      });
      expect(resultWithNames["m_zaki"]).toBe("대표");
      expect(resultWithNames["자키"]).toBe("대표");
    });
  });
});
