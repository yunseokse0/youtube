import { describe, it, expect } from "vitest";
import type { AppState, Member } from "@/types";
import { defaultState } from "@/lib/state";
import {
  resolvePongdangShowContributionExcluded,
  resolveNormalShowContributionExcluded,
  presetToParams,
  type OverlayPresetLike,
} from "@/lib/overlay-params";
import { buildOverlaySyncSignature } from "@/lib/overlay-sync-signature";
import { projectStateForGetPick, STATE_PICK_OVERLAY_DONORS } from "@/lib/state-api-pick";
import {
  buildOverlayRankedMembers,
  resolveOverlayContributionExcludedMemberIds,
} from "@/lib/utils";

describe("기여도 제외 멤버 퐁당퐁당 전용 표시 검증", () => {
  const mockMembers: Member[] = [
    { id: "m_rep", name: "자키", role: "대표", account: 100000, toon: 50000, contribution: 200000 },
    { id: "m_jina", name: "진아", role: "멤버", account: 80000, toon: 40000, contribution: 150000 },
    { id: "m_surin", name: "수린", role: "멤버", account: 60000, toon: 30000, contribution: 100000 },
  ];

  it("1. 일반 엑셀표(비-퐁당퐁당)에서는 resolvePongdangShowContributionExcluded 가 항상 false", () => {
    const rawSp = new URLSearchParams("theme=excelGold");
    const preset: OverlayPresetLike = { theme: "excelGold", membersTheme: "excelGold" };
    const res = resolvePongdangShowContributionExcluded(rawSp, preset, { ready: true });
    expect(res).toBe(false);
  });

  it("2. 퐁당퐁당 엑셀표(excelPongdang/day777)에서는 기본적으로 true (기여도 표시)", () => {
    const rawSp = new URLSearchParams("theme=excelPongdang");
    const preset: OverlayPresetLike = { theme: "excelPongdang", membersTheme: "excelPongdang" };
    const res = resolvePongdangShowContributionExcluded(rawSp, preset, { ready: true });
    expect(res).toBe(true);
  });

  it("3. 퐁당퐁당 엑셀표라도 URL 또는 프리셋에서 명시적으로 false 설정 시 false", () => {
    // URL 에서 false 지정
    const rawSpFalse = new URLSearchParams("theme=excelPongdang&pongdangShowContributionExcluded=false");
    const presetPd: OverlayPresetLike = { theme: "excelPongdang" };
    expect(resolvePongdangShowContributionExcluded(rawSpFalse, presetPd, { ready: true })).toBe(false);

    // 프리셋에서 false 지정
    const rawSpEmpty = new URLSearchParams("theme=excelPongdang");
    const presetFalse: OverlayPresetLike = { theme: "excelPongdang", pongdangShowContributionExcluded: false };
    expect(resolvePongdangShowContributionExcluded(rawSpEmpty, presetFalse, { ready: true })).toBe(false);

    // 전역 상태에서 false 지정
    const stateFalse = { pongdangShowContributionExcluded: false };
    expect(resolvePongdangShowContributionExcluded(rawSpEmpty, presetPd, { ready: true }, stateFalse)).toBe(false);
  });

  it("4. 퐁당퐁당 vs 일반 엑셀표 기여도 제외 멤버 표출 분기 검증", () => {
    const excludedSet = new Set(["m_rep"]);
    const checkExcluded = (
      m: Member,
      isPongdang: boolean,
      showInPongdang: boolean
    ) => {
      if (!m) return false;
      if (isPongdang && showInPongdang) return false;
      return excludedSet.has(m.id) || excludedSet.has(m.name);
    };

    // 일반 엑셀표: 대표(m_rep)는 기여도 제외 대상이므로 checkExcluded === true ('-' 표기 대상)
    expect(checkExcluded(mockMembers[0], false, false)).toBe(true);
    // 일반 엑셀표: 일반 멤버는 제외되지 않음
    expect(checkExcluded(mockMembers[1], false, false)).toBe(false);

    // 퐁당퐁당 엑셀표: 대표(m_rep)라도 퐁당퐁당에서는 정상 표시 (checkExcluded === false)
    expect(checkExcluded(mockMembers[0], true, true)).toBe(false);
    expect(checkExcluded(mockMembers[1], true, true)).toBe(false);

    // 퐁당퐁당 엑셀표에서 옵션을 끈 경우: 다시 제외됨
    expect(checkExcluded(mockMembers[0], true, false)).toBe(true);
  });

  it("5. 기여도 합계(sumContribution) 계산 시 일반표는 대표 제외, 퐁당퐁당은 대표 포함 검증", () => {
    const excludedSet = new Set(["m_rep"]);
    const isExcluded = (m: Member, isPongdang: boolean, showInPongdang: boolean) => {
      if (isPongdang && showInPongdang) return false;
      return excludedSet.has(m.id);
    };

    // 일반 엑셀표 sumContribution: m_rep(200000 제외) => 150000 + 100000 = 250000
    const sumNormal = mockMembers
      .filter((m) => !isExcluded(m, false, false))
      .reduce((sum, m) => sum + (m.contribution || 0), 0);
    expect(sumNormal).toBe(250000);

    // 퐁당퐁당 엑셀표 sumContribution: m_rep(200000 포함) => 200000 + 150000 + 100000 = 450000
    const sumPongdang = mockMembers
      .filter((m) => !isExcluded(m, true, true))
      .reduce((sum, m) => sum + (m.contribution || 0), 0);
    expect(sumPongdang).toBe(450000);
  });

  it("6. presetToParams 직렬화 검증", () => {
    const presetTrue: OverlayPresetLike = {
      id: "p1",
      name: "퐁당 프리셋",
      theme: "excelPongdang",
      pongdangShowContributionExcluded: true,
    };
    const paramsTrue = presetToParams(presetTrue);
    expect(paramsTrue.get("pongdangShowContributionExcluded")).toBe("true");

    const presetFalse: OverlayPresetLike = {
      id: "p2",
      name: "퐁당 프리셋 2",
      theme: "excelPongdang",
      pongdangShowContributionExcluded: false,
    };
    const paramsFalse = presetToParams(presetFalse);
    expect(paramsFalse.get("pongdangShowContributionExcluded")).toBe("false");
  });

  it("7. pickOverlayState 및 buildOverlaySyncSignature 연동 검증", () => {
    const base: AppState = {
      ...defaultState(),
      members: mockMembers,
      contributionExcludedMemberIds: ["m_rep"],
      pongdangShowContributionExcluded: true,
    };

    const picked = projectStateForGetPick(base, STATE_PICK_OVERLAY_DONORS);
    expect((picked as any).pongdangShowContributionExcluded).toBe(true);

    const sigTrue = buildOverlaySyncSignature(base);
    const sigFalse = buildOverlaySyncSignature({
      ...base,
      pongdangShowContributionExcluded: false,
    });
    expect(sigTrue).not.toEqual(sigFalse);
  });

  it("8. 퐁당퐁당 프리셋(ov_1795421923229_e8qg 유형)에서 contributionExcludedMemberIds에 실장(제킹)이 있어도 기여도 순위(수린 282,000=1등)로 변동된다", () => {
    const preset: OverlayPresetLike = {
      id: "ov_1795421923229_e8qg",
      name: "퐁당퐁당 엑셀 식사",
      theme: "excelViolet",
      membersTheme: "excelViolet",
      day777Calc: true,
      excludedMemberIds: ["m1"],
      contributionExcludedMemberIds: ["m1", "m3"],
      rankingMetric: "contribution",
      memberRankingMetric: "contribution",
    };
    const rawSp = new URLSearchParams("p=ov_1795421923229_e8qg&u=zakiexcel&host=prism");
    const showExcludedInPongdang = resolvePongdangShowContributionExcluded(rawSp, preset, { ready: true });
    expect(showExcludedInPongdang).toBe(true);

    const pongdangMembers: Member[] = [
      { id: "m2", name: "진아", account: 0, toon: 0, contribution: 0 },
      { id: "m3", name: "제킹", account: 0, toon: 0, contribution: 0 },
      { id: "m_surin", name: "수린", account: 0, toon: 0, contribution: 282000 },
      { id: "m_chaeyoung", name: "채영", account: 0, toon: 0, contribution: 0 },
    ];
    const positions: Record<string, string> = {
      m3: "실장",
      m_surin: "여왕",
      m2: "황족",
      m_chaeyoung: "공주",
    };

    const effectiveExcludedIds = resolveOverlayContributionExcludedMemberIds(
      ["m1", "m3"],
      { isPongdangTable: true, pongdangShowContributionExcluded: showExcludedInPongdang }
    );
    expect(effectiveExcludedIds).toEqual([]);

    const ranked = buildOverlayRankedMembers(
      pongdangMembers,
      positions,
      (m) => positions[m.id] || "",
      pongdangMembers,
      undefined,
      "contribution",
      {
        contributionExcludedMemberIds: effectiveExcludedIds,
        rankAllParticipants: true,
      }
    );

    expect(ranked.map((r) => ({ name: r.m.name, rank: r.rank }))).toEqual([
      { name: "수린", rank: 1 },
      { name: "진아", rank: 2 },
      { name: "제킹", rank: 3 },
      { name: "채영", rank: 4 },
    ]);

    // 일반 엑셀표(isPongdangTable=false)에서는 기존과 동일하게 제외 ID를 유지한다
    expect(
      resolveOverlayContributionExcludedMemberIds(["m1", "m3"], {
        isPongdangTable: false,
        pongdangShowContributionExcluded: false,
      })
    ).toEqual(["m1", "m3"]);
  });

  it("9. rankAllParticipants=true이면 contributionExcludedMemberIds가 직접 전달되더라도 제킹(0점)이 1등 위에 고정되지 않는다", () => {
    const pongdangMembers: Member[] = [
      { id: "m2", name: "진아", account: 0, toon: 0, contribution: 0 },
      { id: "m3", name: "제킹", account: 0, toon: 0, contribution: 0 },
      { id: "m_surin", name: "수린", account: 0, toon: 0, contribution: 364000 },
      { id: "m_guest5", name: "게스트5", account: 0, toon: 0, contribution: 185000 },
    ];
    const positions: Record<string, string> = {
      m3: "실장",
      m_surin: "여왕",
      m2: "황족",
      m_guest5: "게스트",
    };

    const ranked = buildOverlayRankedMembers(
      pongdangMembers,
      positions,
      (m) => positions[m.id] || "",
      pongdangMembers,
      undefined,
      "contribution",
      {
        contributionExcludedMemberIds: ["m3"],
        rankAllParticipants: true,
      }
    );

    expect(ranked.map((r) => ({ name: r.m.name, rank: r.rank }))).toEqual([
      { name: "수린", rank: 1 },
      { name: "게스트5", rank: 2 },
      { name: "진아", rank: 3 },
      { name: "제킹", rank: 4 },
    ]);
  });

  it("10. 일반 엑셀표에서 normalShowContributionExcluded=true 설정 시 제외 멤버도 기여도 숫자와 순위에 반영된다", () => {
    const preset: OverlayPresetLike = {
      id: "ov_normal_1",
      name: "일반 방송 엑셀",
      theme: "excelGold",
      membersTheme: "excelGold",
      contributionExcludedMemberIds: ["m1", "m3"],
      normalShowContributionExcluded: true,
    };
    const rawSp = new URLSearchParams("p=ov_normal_1&u=zakiexcel&host=obs");
    expect(resolveNormalShowContributionExcluded(rawSp, preset, { ready: true })).toBe(true);
    expect(presetToParams(preset).get("normalShowContributionExcluded")).toBe("true");

    const effectiveExcluded = resolveOverlayContributionExcludedMemberIds(["m1", "m3"], {
      isPongdangTable: false,
      normalShowContributionExcluded: true,
    });
    expect(effectiveExcluded).toEqual([]);

    const defaultExcluded = resolveOverlayContributionExcludedMemberIds(["m1", "m3"], {
      isPongdangTable: false,
      normalShowContributionExcluded: false,
    });
    expect(defaultExcluded).toEqual(["m1", "m3"]);
  });
});
