import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  appStatePayloadForApi,
  buildUiStateFromServerDonorPull,
  defaultState,
  isDefaultLikeOverlayPresets,
  mergeServerSaveApiBodies,
} from "@/lib/state";
import { mergePartialState } from "@/shell/state/state-save-shared";
import { mergeDonationApplyBase } from "@/domain/merge/apply-6branches.all";
import { pickSettingsPreservedAcrossSettlementReset } from "@/lib/settlement-reset-preserve";
import { applySettlementResetToState } from "@/lib/settlement-reset-apply";
import type { AppState } from "@/types";

describe("excel table settings persistence & reset prevention", () => {
  describe("isDefaultLikeOverlayPresets", () => {
    it("treats empty array or bare default preset as default-like", () => {
      expect(isDefaultLikeOverlayPresets([])).toBe(true);
      expect(isDefaultLikeOverlayPresets([{ id: "ov0", name: "기본", theme: "default" }])).toBe(true);
      expect(
        isDefaultLikeOverlayPresets([
          {
            id: "ov_init",
            name: "전체 통합",
            theme: "default",
            membersTheme: "auto",
            totalTheme: "auto",
            scale: "1.1",
            memberSize: "24",
            showCustomColumn: false,
            rankTop3Mode: "off",
            tableBorderGlow: "none",
            anchor: "cc",
          },
        ])
      ).toBe(true);
    });

    it("detects customized default-theme presets as non-default (custom)", () => {
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default", showAccountColumn: false },
        ])
      ).toBe(false);
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default", showRankColumn: false },
        ])
      ).toBe(false);
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default", tableSplit: false },
        ])
      ).toBe(false);
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default", pillStyle: true },
        ])
      ).toBe(false);
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default", memberSize: "28" },
        ])
      ).toBe(false);
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default", tableFontFamily: "Pretendard" },
        ])
      ).toBe(false);
      expect(
        isDefaultLikeOverlayPresets([
          { id: "ov1", name: "전체 통합", theme: "default" },
          { id: "ov2", name: "퐁당표", theme: "default" },
        ])
      ).toBe(false);
    });
  });

  describe("mergePartialState", () => {
    it("allows saving default-theme preset with customized columns over previous custom theme", () => {
      const base: AppState = {
        ...defaultState(),
        overlayPresets: [
          { id: "ov1", name: "전체 통합", theme: "excelViolet", showAccountColumn: true } as any,
        ],
      };
      const patch = {
        overlayPresets: [
          {
            id: "ov1",
            name: "전체 통합",
            theme: "default",
            membersTheme: "auto",
            totalTheme: "auto",
            showAccountColumn: false,
            tableSplit: false,
          } as any,
        ],
      };
      const merged = mergePartialState(base, patch, "test_user");
      const first = merged.overlayPresets?.[0] as Record<string, unknown>;
      expect(first.theme).toBe("default");
      expect(first.showAccountColumn).toBe(false);
      expect(first.tableSplit).toBe(false);
    });

    it("merges partial donationTableOptions and preserves showRankColumn / memberRankingMetric", () => {
      const base: AppState = {
        ...defaultState(),
        showRankColumn: false,
        showRoleColumn: false,
        memberRankingMetric: "account",
        donationTableOptions: {
          showRankColumn: false,
          showAccountColumn: false,
          showToonColumn: true,
        },
      };
      const merged = mergePartialState(
        base,
        {
          donationTableOptions: { showToonColumn: false },
        },
        "test_user"
      );
      expect(merged.showRankColumn).toBe(false);
      expect(merged.showRoleColumn).toBe(false);
      expect(merged.memberRankingMetric).toBe("account");
      expect(merged.donationTableOptions?.showRankColumn).toBe(false);
      expect(merged.donationTableOptions?.showAccountColumn).toBe(false);
      expect(merged.donationTableOptions?.showToonColumn).toBe(false);
    });
  });

  describe("appStatePayloadForApi", () => {
    it("includes showRankColumn, donationTableOptions, memberRankingMetric, and overlayPresets when omitDonationFields is true", () => {
      const state: AppState = {
        ...defaultState(),
        showRankColumn: false,
        memberRankingMetric: "toon",
        donationTableOptions: { showRankColumn: false, showAccountColumn: false },
        overlayPresets: [{ id: "ov1", name: "내 표", theme: "default", showAccountColumn: false } as any],
      };
      const payload = appStatePayloadForApi(state, "u1", { omitDonationFields: true });
      expect(payload.showRankColumn).toBe(false);
      expect(payload.memberRankingMetric).toBe("toon");
      expect(payload.donationTableOptions?.showAccountColumn).toBe(false);
      expect(payload.overlayPresets).toHaveLength(1);
    });
  });

  describe("settlement reset preservation (init mode)", () => {
    it("preserves donationTableOptions, showRankColumn, memberRankingMetric, zubzubSettings, and overlayPresets on init reset", () => {
      const prev: AppState = {
        ...defaultState(),
        showRankColumn: false,
        showRoleColumn: false,
        memberRankingMetric: "account",
        donationTableOptions: { showRankColumn: false, showAccountColumn: false, tableSplit: false },
        pongdangIncludeZubzub: false,
        zubzubSettings: { enabled: true, minSigPrice: 50000, multiplier: 3 },
        overlayPresets: [{ id: "ov1", name: "커스텀표", theme: "excelLive", showAccountColumn: false } as any],
      };

      const preserved = pickSettingsPreservedAcrossSettlementReset(prev);
      expect(preserved.showRankColumn).toBe(false);
      expect(preserved.memberRankingMetric).toBe("account");
      expect(preserved.donationTableOptions?.showAccountColumn).toBe(false);
      expect(preserved.pongdangIncludeZubzub).toBe(false);
      expect(preserved.zubzubSettings?.enabled).toBe(true);

      const reset = applySettlementResetToState(prev, { mode: "init", memberSlotCount: 4, resetAt: 5000 });
      expect(reset.members).toHaveLength(4);
      expect(reset.showRankColumn).toBe(false);
      expect(reset.showRoleColumn).toBe(false);
      expect(reset.memberRankingMetric).toBe("account");
      expect(reset.donationTableOptions?.tableSplit).toBe(false);
      expect(reset.pongdangIncludeZubzub).toBe(false);
      expect(reset.zubzubSettings?.multiplier).toBe(3);
      expect((reset.overlayPresets?.[0] as Record<string, unknown>)?.showAccountColumn).toBe(false);
    });
  });

  describe("mergeDonationApplyBase", () => {
    it("merges donationTableOptions and preserves showRankColumn / showRoleColumn", () => {
      const fresh: AppState = {
        ...defaultState(),
        showRankColumn: false,
        donationTableOptions: { showRankColumn: false, showToonColumn: false },
      };
      const hint: AppState = {
        ...defaultState(),
        showRoleColumn: false,
        donationTableOptions: { showAccountColumn: false },
      };
      const merged = mergeDonationApplyBase(fresh, hint);
      expect(merged?.showRankColumn).toBe(false);
      expect(merged?.showRoleColumn).toBe(false);
      expect(merged?.donationTableOptions?.showAccountColumn).toBe(false);
      expect(merged?.donationTableOptions?.showToonColumn).toBe(false);
    });
  });

  describe("overlayPresets shrink / stale tab protection", () => {
    it("mergePartialState preserves existing custom Excel presets missing from a stale non-authoritative patch", () => {
      const base: AppState = {
        ...defaultState(),
        overlayPresets: [
          { id: "ov_main", name: "전체 총괄", theme: "excelLive", scale: "1.1" } as any,
          { id: "ov_pong", name: "퐁당퐁당 엑셀", theme: "excelPongdang", day777Calc: true } as any,
        ],
      };
      const stalePatch = {
        overlayPresets: [
          { id: "ov_main", name: "전체 총괄", theme: "excelLive", scale: "1.2" } as any,
        ],
      };
      const merged = mergePartialState(base, stalePatch, "zakiexcel");
      expect(merged.overlayPresets).toHaveLength(2);
      const ids = (merged.overlayPresets as Array<{ id: string }>).map((p) => p.id);
      expect(ids).toEqual(["ov_main", "ov_pong"]);
      expect((merged.overlayPresets?.[0] as { scale?: string })?.scale).toBe("1.2");
    });

    it("mergePartialState allows deleting presets when overlayPresetsAuthoritative is true", () => {
      const base: AppState = {
        ...defaultState(),
        overlayPresets: [
          { id: "ov_main", name: "전체 총괄", theme: "excelLive" } as any,
          { id: "ov_pong", name: "퐁당퐁당 엑셀", theme: "excelPongdang" } as any,
        ],
      };
      const deletePatch = {
        overlayPresets: [{ id: "ov_main", name: "전체 총괄", theme: "excelLive" } as any],
        overlayPresetsAuthoritative: true,
      };
      const merged = mergePartialState(base, deletePatch, "zakiexcel");
      expect(merged.overlayPresets).toHaveLength(1);
      expect((merged.overlayPresets?.[0] as { id?: string })?.id).toBe("ov_main");
    });

    it("mergeServerSaveApiBodies preserves queued custom presets when a follow-up patch omits one", () => {
      const prevJson = JSON.stringify({
        overlayPresets: [
          { id: "ov_main", name: "전체 총괄", theme: "excelLive" },
          { id: "ov_pong", name: "퐁당퐁당 엑셀", theme: "excelPongdang" },
        ],
      });
      const nextJson = JSON.stringify({
        overlayPresets: [{ id: "ov_main", name: "전체 총괄", theme: "excelLive", scale: "1.1" }],
      });
      const merged = JSON.parse(mergeServerSaveApiBodies(prevJson, nextJson)) as {
        overlayPresets: Array<{ id: string }>;
      };
      expect(merged.overlayPresets.map((p) => p.id)).toEqual(["ov_main", "ov_pong"]);
    });

    it("buildUiStateFromServerDonorPull keeps custom local overlayPresets when remote presets are empty", () => {
      const local: AppState = {
        ...defaultState(),
        overlayPresets: [
          { id: "ov_main", name: "전체 총괄", theme: "excelLive" } as any,
          { id: "ov_pong", name: "퐁당퐁당 엑셀", theme: "excelPongdang" } as any,
        ],
      };
      const remote: AppState = {
        ...defaultState(),
        donors: [{ id: "d1", name: "후원자", memberId: "m1", amount: 50000, target: "account", at: Date.now() }],
        overlayPresets: [],
        updatedAt: Date.now(),
      };
      const pulled = buildUiStateFromServerDonorPull(local, remote);
      expect(pulled?.overlayPresets).toHaveLength(2);
    });
  });
});
