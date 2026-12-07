import { describe, expect, it } from "vitest";
import {
  mergeDonationTablePresetFields,
  normalizeDonationTableColumnsOptions,
  resolveDonationTableColumnsOptions,
} from "./donation-table-options";

describe("donation-table-options", () => {
  it("defaults all columns on when unset", () => {
    expect(resolveDonationTableColumnsOptions(null)).toEqual({
      showRankColumn: true,
      showRoleColumn: true,
      showAccountColumn: true,
      showToonColumn: true,
      showCombinedColumn: true,
      showContributionColumn: true,
      showCumulativeContributionColumn: false,
      showRestroomColumn: true,
      showTableSumRow: true,
      showContributionSum: true,
      showCustomColumn: true,
      tableSplit: true,
      tablePill: false,
      rankNonRepFixedMembers: false,
    });
  });

  it("respects explicit false values", () => {
    expect(
      resolveDonationTableColumnsOptions({
        showCombinedColumn: false,
        showTableSumRow: false,
        showCustomColumn: false,
        tableSplit: false,
      })
    ).toMatchObject({
      showCombinedColumn: false,
      showTableSumRow: false,
      showContributionColumn: true,
      showCustomColumn: false,
      tableSplit: false,
    });
  });

  it("normalizeDonationTableColumnsOptions stores booleans", () => {
    expect(normalizeDonationTableColumnsOptions({ showContributionSum: false })).toEqual({
      showRankColumn: true,
      showRoleColumn: true,
      showAccountColumn: true,
      showToonColumn: true,
      showCombinedColumn: true,
      showContributionColumn: true,
      showCumulativeContributionColumn: false,
      showRestroomColumn: true,
      showTableSumRow: true,
      showContributionSum: false,
      showCustomColumn: true,
      tableSplit: true,
      tablePill: false,
      rankNonRepFixedMembers: false,
    });
  });

  it("showRankColumn and tablePill can be toggled", () => {
    expect(normalizeDonationTableColumnsOptions({ showRankColumn: false, tablePill: true })).toMatchObject({
      showRankColumn: false,
      tablePill: true,
    });
    expect(resolveDonationTableColumnsOptions({ showRankColumn: false, pillStyle: true })).toMatchObject({
      showRankColumn: false,
      tablePill: true,
    });
  });

  it("showRestroomColumn can be turned off", () => {
    expect(normalizeDonationTableColumnsOptions({ showRestroomColumn: false })).toMatchObject({
      showRestroomColumn: false,
    });
    expect(resolveDonationTableColumnsOptions({ showRestroomColumn: false })).toMatchObject({
      showRestroomColumn: false,
    });
  });

  it("showCumulativeContributionColumn defaults false and can be turned on", () => {
    expect(resolveDonationTableColumnsOptions(null).showCumulativeContributionColumn).toBe(false);
    expect(
      normalizeDonationTableColumnsOptions({ showCumulativeContributionColumn: true })
    ).toMatchObject({
      showCumulativeContributionColumn: true,
    });
    expect(
      resolveDonationTableColumnsOptions({ showCumulativeContributionColumn: true })
    ).toMatchObject({
      showCumulativeContributionColumn: true,
    });
  });

  it("rankNonRepFixedMembers defaults false and can be turned on", () => {
    expect(resolveDonationTableColumnsOptions(null).rankNonRepFixedMembers).toBe(false);
    expect(
      normalizeDonationTableColumnsOptions({ rankNonRepFixedMembers: true })
    ).toMatchObject({
      rankNonRepFixedMembers: true,
    });
  });

  it("mergeDonationTablePresetFields keeps local restroom when remote omits it", () => {
    expect(
      mergeDonationTablePresetFields(
        { id: "p1", showRestroomColumn: undefined },
        { id: "p1", showRestroomColumn: true }
      )
    ).toMatchObject({ showRestroomColumn: true });
    expect(
      mergeDonationTablePresetFields(
        { id: "p1", showRestroomColumn: false },
        { id: "p1", showRestroomColumn: true }
      )
    ).toMatchObject({ showRestroomColumn: false });
  });
});
