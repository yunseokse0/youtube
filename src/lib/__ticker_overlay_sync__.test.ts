import { describe, it, expect } from "vitest";
import { projectStateForGetPick, STATE_PICK_OVERLAY, STATE_PICK_OVERLAY_DONORS } from "@/lib/state-api-pick";
import { buildOverlaySyncSignature } from "@/lib/overlay-sync-signature";
import type { AppState, TickerSettings } from "@/types";

describe("Ticker Overlay Sync Verification", () => {
  const sampleTicker: TickerSettings = {
    enabled: true,
    badgeText: "NOTICE",
    badgeBgColor: "#dc2626",
    badgeTextColor: "#ffffff",
    text: "✦ 라방 시그 40,903,500원 ✦ 띠띠뽀뽀 31,000원",
    speedSec: 35,
    fontSizePx: 14,
    textColor: "#ffffff",
    bgColor: "rgba(10, 10, 10, 0.85)",
  };

  const baseState = {
    updatedAt: 1000,
    members: [{ id: "m1", name: "자키", total: 0 }],
    donors: [],
    tickerSettings: sampleTicker,
  } as unknown as AppState;

  it("projectStateForGetPick includes tickerSettings in STATE_PICK_OVERLAY", () => {
    const picked = projectStateForGetPick(baseState, STATE_PICK_OVERLAY) as Record<string, unknown>;
    expect(picked.tickerSettings).toEqual(sampleTicker);
  });

  it("projectStateForGetPick includes tickerSettings in STATE_PICK_OVERLAY_DONORS", () => {
    const picked = projectStateForGetPick(baseState, STATE_PICK_OVERLAY_DONORS) as Record<string, unknown>;
    expect(picked.tickerSettings).toEqual(sampleTicker);
  });

  it("buildOverlaySyncSignature detects changes in tickerSettings", () => {
    const sig1 = buildOverlaySyncSignature(baseState);

    const updatedState = {
      ...baseState,
      tickerSettings: {
        ...sampleTicker,
        text: "✦ 변경된 전광판 문구 ✦",
      },
    } as unknown as AppState;

    const sig2 = buildOverlaySyncSignature(updatedState);

    expect(sig1).not.toBe(sig2);
  });
});
