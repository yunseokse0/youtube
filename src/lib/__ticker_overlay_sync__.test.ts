import { describe, it, expect } from "vitest";
import { projectStateForGetPick, STATE_PICK_OVERLAY, STATE_PICK_OVERLAY_DONORS } from "@/lib/state-api-pick";
import { buildOverlaySyncSignature } from "@/lib/overlay-sync-signature";
import type { AppState, TickerSettings } from "@/types";

import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { MarqueeTickerOverlay } from "@/components/overlay/MarqueeTickerOverlay";
import fs from "node:fs";
import path from "node:path";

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

  it("MarqueeTickerOverlay uses inline positioning in preview mode and fixed positioning in overlay mode with unscoped keyframes", () => {
    const inlineHtml = renderToStaticMarkup(
      React.createElement(MarqueeTickerOverlay, { settings: sampleTicker, inlinePreview: true })
    );
    expect(inlineHtml).toContain("relative w-full h-full");
    expect(inlineHtml).not.toContain("fixed inset-x-0 bottom-0");
    expect(inlineHtml).toContain("@keyframes marquee-ticker-scroll");
    expect(inlineHtml).toContain("animation:marquee-ticker-scroll 35s linear infinite");

    const overlayHtml = renderToStaticMarkup(
      React.createElement(MarqueeTickerOverlay, { settings: sampleTicker })
    );
    expect(overlayHtml).toContain("fixed inset-x-0 bottom-0");
  });

  it("TickerAdminPanel only broadcasts when user clicks Save/Broadcast (no debounce useEffect or onBlur auto-save)", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/admin/TickerAdminPanel.tsx"),
      "utf8"
    );
    expect(src).not.toContain("setTimeout(() => {\n      updateSettings");
    expect(src).not.toContain("onBlur={() => updateSettings");
    expect(src).toContain("inlinePreview");
  });
});
