import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/settings/ads", () => ({
  getAdsSettings: vi.fn(),
}));

const nowS = Math.floor(Date.now() / 1000);
// Default: consent accepted with valid timestamp
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    get: vi.fn((name: string) => {
      if (name === "hs_consent") return { value: "accepted" };
      if (name === "hs_consent_ts") return { value: String(nowS) };
      return undefined;
    }),
  }),
}));

// Stub AdUnit so tests don't need a real AdSense environment
vi.mock("@/components/ads/AdUnit", () => ({
  AdUnit: ({ slot }: { slot: string }) => <div data-testid="ad-unit" data-slot={slot} />,
}));

import { SideAdColumn } from "../SideAdColumn";
import { getAdsSettings } from "@/lib/settings/ads";

const mockGetAdsSettings = vi.mocked(getAdsSettings);

const noAds = { adsEnabled: false, clientId: null, slotLeft: null, slotRight: null, slotInArticle: null };
const withAds = { adsEnabled: true, clientId: "ca-pub-1", slotLeft: "s-left", slotRight: "s-right", slotInArticle: null };

// NODE_ENV is "test" in vitest — isDev is false, so the production branches run.
describe("SideAdColumn — production branches (NODE_ENV=test)", () => {
  it("returns null when ads disabled", async () => {
    mockGetAdsSettings.mockResolvedValue(noAds);
    const ui = await SideAdColumn({ side: "left" });
    const { container } = render(ui as React.ReactElement);
    expect(container.firstChild).toBeNull();
  });

  it("returns null when adsEnabled=false even with valid clientId and slot", async () => {
    mockGetAdsSettings.mockResolvedValue({ ...withAds, adsEnabled: false });
    const ui = await SideAdColumn({ side: "left" });
    const { container } = render(ui as React.ReactElement);
    expect(container.firstChild).toBeNull();
  });

  it("returns null when clientId is missing", async () => {
    mockGetAdsSettings.mockResolvedValue({ ...withAds, clientId: null });
    const ui = await SideAdColumn({ side: "left" });
    const { container } = render(ui as React.ReactElement);
    expect(container.firstChild).toBeNull();
  });

  it("returns null when left slot is empty", async () => {
    mockGetAdsSettings.mockResolvedValue({ ...withAds, slotLeft: null });
    const ui = await SideAdColumn({ side: "left" });
    const { container } = render(ui as React.ReactElement);
    expect(container.firstChild).toBeNull();
  });

  it("returns null when right slot is empty", async () => {
    mockGetAdsSettings.mockResolvedValue({ ...withAds, slotRight: null });
    const ui = await SideAdColumn({ side: "right" });
    const { container } = render(ui as React.ReactElement);
    expect(container.firstChild).toBeNull();
  });

  it("renders AdUnit with the left slot", async () => {
    mockGetAdsSettings.mockResolvedValue(withAds);
    const ui = await SideAdColumn({ side: "left" });
    render(ui as React.ReactElement);
    expect(screen.getByTestId("ad-unit")).toHaveAttribute("data-slot", "s-left");
  });

  it("renders AdUnit with the right slot", async () => {
    mockGetAdsSettings.mockResolvedValue(withAds);
    const ui = await SideAdColumn({ side: "right" });
    render(ui as React.ReactElement);
    expect(screen.getByTestId("ad-unit")).toHaveAttribute("data-slot", "s-right");
  });

  it("returns null when hs_consent_ts cookie is absent (stale consent)", async () => {
    const { cookies } = await import("next/headers");
    vi.mocked(cookies).mockResolvedValueOnce({
      get: vi.fn((name: string) => {
        if (name === "hs_consent") return { value: "accepted" };
        return undefined; // ts cookie missing
      }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);
    mockGetAdsSettings.mockResolvedValue(withAds);
    const ui = await SideAdColumn({ side: "left" });
    expect(ui).toBeNull();
  });

  it("returns null when hs_consent_ts is older than 180 days", async () => {
    const { cookies } = await import("next/headers");
    const expiredTs = Math.floor(Date.now() / 1000) - 181 * 24 * 60 * 60;
    vi.mocked(cookies).mockResolvedValueOnce({
      get: vi.fn((name: string) => {
        if (name === "hs_consent") return { value: "accepted" };
        if (name === "hs_consent_ts") return { value: String(expiredTs) };
        return undefined;
      }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);
    mockGetAdsSettings.mockResolvedValue(withAds);
    const ui = await SideAdColumn({ side: "left" });
    expect(ui).toBeNull();
  });
});
