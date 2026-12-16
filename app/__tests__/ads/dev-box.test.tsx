// @vitest-environment jsdom
// Tests AC7: dev box only in development builds

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// In vitest, NODE_ENV is "test" which follows the production path (isDev = false)
// So we test: in test env, dev box is hidden when ads are disabled.

describe("SideAdColumn — dev box (AC7)", () => {
  it("does NOT show dev box in test/production mode when ads disabled", async () => {
    vi.mock("@/lib/settings/ads", () => ({
      getAdsSettings: vi.fn().mockResolvedValue({
        adsEnabled: false,
        clientId: null,
        slotLeft: null,
        slotRight: null,
        slotInArticle: null,
      }),
      getAdSettings: vi.fn().mockResolvedValue({
        adsEnabled: false,
        clientId: null,
        slotLeft: null,
        slotRight: null,
        slotInArticle: null,
      }),
    }));
    vi.mock("@/components/ads/AdUnit", () => ({
      AdUnit: () => null,
    }));

    const { SideAdColumn } = await import("@/components/ads/SideAdColumn");
    const ui = await SideAdColumn({ side: "left" });
    const { container } = render(ui as React.ReactElement);
    // In non-dev (test), no ads → returns null
    expect(container.firstChild).toBeNull();
    expect(screen.queryByText("Ad space")).toBeNull();
  });

  it("shows dev box in development mode", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.resetModules();

    vi.mock("@/lib/settings/ads", () => ({
      getAdsSettings: vi.fn().mockResolvedValue({
        adsEnabled: false,
        clientId: null,
        slotLeft: null,
        slotRight: null,
        slotInArticle: null,
      }),
      getAdSettings: vi.fn().mockResolvedValue({
        adsEnabled: false,
        clientId: null,
        slotLeft: null,
        slotRight: null,
        slotInArticle: null,
      }),
    }));
    vi.mock("@/components/ads/AdUnit", () => ({
      AdUnit: () => null,
    }));

    const { SideAdColumn } = await import("@/components/ads/SideAdColumn");
    const ui = await SideAdColumn({ side: "left" });
    render(ui as React.ReactElement);
    expect(screen.getByText("Ad space")).toBeInTheDocument();

    vi.unstubAllEnvs();
    vi.resetModules();
  });
});
