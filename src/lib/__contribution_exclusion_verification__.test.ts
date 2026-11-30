import { describe, it, expect } from "vitest";
import { normalizeContributionExcludedMemberIds } from "@/domain/state-monolith.all";
import { resolveDonationTableColumnsOptions, normalizeDonationTableColumnsOptions } from "@/lib/donation-table-options";
import { presetToParams } from "@/lib/overlay-params";
import { buildOverlayRankedMembers } from "@/lib/utils";

describe("기여도 표시 제외 대상 설정 및 '-' 대체 표기 검증", () => {
  const mockMembers = [
    { id: "m_rep", name: "자키", role: "대표", account: 10000, toon: 20000, contribution: 30000 },
    { id: "m_sil", name: "제킹", role: "실장", account: 5000, toon: 10000, contribution: 15000 },
    { id: "m_member1", name: "이나", account: 50000, toon: 50000, contribution: 100000 },
  ];

  it("normalizeContributionExcludedMemberIds: 유효한 멤버 ID만 필터링하여 반환", () => {
    const raw = ["m_rep", "invalid_id", "m_sil"];
    const normalized = normalizeContributionExcludedMemberIds(raw, mockMembers as any);
    expect(normalized).toEqual(["m_rep", "m_sil"]);
  });

  it("normalizeContributionExcludedMemberIds: 쉼표 구분 문자열도 정상 파싱", () => {
    const raw = "m_rep, invalid_id, m_member1";
    const normalized = normalizeContributionExcludedMemberIds(raw, mockMembers as any);
    expect(normalized).toEqual(["m_rep", "m_member1"]);
  });

  it("resolveDonationTableColumnsOptions: contributionExcludedMemberIds 정상 해석", () => {
    const opts = resolveDonationTableColumnsOptions({
      contributionExcludedMemberIds: ["m_rep"],
      showContributionColumn: true,
    });
    expect(opts.contributionExcludedMemberIds).toEqual(["m_rep"]);
  });

  it("resolveDonationTableColumnsOptions: 문자열 포맷도 배열로 정규화", () => {
    const opts = resolveDonationTableColumnsOptions({
      contributionExcludedMemberIds: "m_rep, m_sil",
    });
    expect(opts.contributionExcludedMemberIds).toEqual(["m_rep", "m_sil"]);
  });

  it("presetToParams: URL 쿼리 파라미터로 contributionExcludedMemberIds 직렬화", () => {
    const params = presetToParams({
      id: "preset_1",
      name: "테스트 프리셋",
      contributionExcludedMemberIds: ["m_rep", "m_sil"],
    } as any);
    expect(params.get("contributionExcludedMemberIds")).toBe("m_rep,m_sil");
  });

  it("기여도 합계 계산 시 제외 대상 멤버 제외 검증", () => {
    const excludedIds = new Set(["m_rep"]);
    const isExcluded = (m: { id: string; name: string }) => excludedIds.has(m.id) || excludedIds.has(m.name);
    
    const sumContribution = mockMembers
      .filter((m) => !isExcluded(m))
      .reduce((sum, m) => sum + (m.contribution || 0), 0);

    // mockMembers: m_rep(30000, 제외), m_sil(15000), m_member1(100000)
    // 30000 제외 => 15000 + 100000 = 115000
    expect(sumContribution).toBe(115000);
  });

  it("기여도 제외 대상 멤버는 랭킹 순위(rank: null)에서 제외되고 순위 변동 대상이 되지 않음", () => {
    const list = [
      { id: "m_rep", name: "자키", account: 0, toon: 291500, contribution: 291500 },
      { id: "m_surin", name: "수린", account: 150500, toon: 247500, contribution: 468500 },
      { id: "m_jina", name: "진아", account: 0, toon: 169500, contribution: 253000 },
      { id: "m_sil", name: "제킹", account: 0, toon: 50000, contribution: 50000 },
      { id: "m_chohwa", name: "초화", account: 0, toon: 10000, contribution: 10000 },
    ];
    // 자키, 제킹을 기여도 제외 대상으로 설정
    const ranked = buildOverlayRankedMembers(
      list as any,
      {},
      undefined,
      list as any,
      undefined,
      "contribution",
      {
        contributionExcludedMemberIds: ["m_rep", "m_sil"],
      }
    );

    // 기여도 제외 대상(자키, 제킹)은 rank가 null (순위 산정 제외)
    const repRow = ranked.find((r) => r.m.id === "m_rep");
    const silRow = ranked.find((r) => r.m.id === "m_sil");
    expect(repRow?.rank).toBeNull();
    expect(repRow?.isContributionExcluded).toBe(true);
    expect(silRow?.rank).toBeNull();
    expect(silRow?.isContributionExcluded).toBe(true);

    // 경쟁 멤버(수린, 진아, 초화)만 정상적으로 1위, 2위, 3위 순위가 매겨짐
    const surinRow = ranked.find((r) => r.m.id === "m_surin");
    const jinaRow = ranked.find((r) => r.m.id === "m_jina");
    const chohwaRow = ranked.find((r) => r.m.id === "m_chohwa");
    expect(surinRow?.rank).toBe(1);
    expect(jinaRow?.rank).toBe(2);
    expect(chohwaRow?.rank).toBe(3);

    // 자키가 291,500원 후원을 받아도 진아(253,000)를 밀어내고 2위를 차지하지 않음!
    expect(ranked[0].m.name).toBe("자키");
    expect(ranked[1].m.name).toBe("제킹");
    expect(ranked[2].m.name).toBe("수린");
    expect(ranked[3].m.name).toBe("진아");
    expect(ranked[4].m.name).toBe("초화");
  });
});
