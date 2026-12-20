// @vitest-environment jsdom
// Tests AC5/AC6: ScriptGate consent loader and AdsScriptGate fail-closed

import { render, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: vi.fn().mockReturnValue("/articles"),
}));

// Mock next/script — use div to avoid @next/next/no-sync-scripts lint rule in tests
vi.mock("next/script", () => ({
  default: ({ src }: { src: string }) => (
    <div data-testid="adsense-script" data-src={src} />
  ),
}));

// Mock lib/consent
const mockIsAdAllowed = vi.fn();
vi.mock("@/lib/consent", () => ({
  isAdAllowed: mockIsAdAllowed,
  getConsent: vi.fn().mockReturnValue("accepted"),
  setConsent: vi.fn(),
  isAnalyticsAllowed: vi.fn(),
}));

// Mock lib/settings/ads for AdsScriptGate tests
const mockGetAdsSettings = vi.fn();
vi.mock("@/lib/settings/ads", () => ({
  getAdsSettings: mockGetAdsSettings,
  getAdSettings: mockGetAdsSettings,
}));
vi.mock("server-only", () => ({}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ScriptGate — consent gate (AC5/AC6)", () => {
  it("renders nothing when isAdAllowed returns false", async () => {
    mockIsAdAllowed.mockReturnValue(false);

    const { ScriptGate } = await import("@/components/layout/ScriptGate");
    const { container } = render(<ScriptGate clientId="ca-pub-123" />);

    // useEffect runs asynchronously
    await act(async () => {});

    expect(container.querySelector("[data-testid='adsense-script']")).toBeNull();
  });

  it("renders script when isAdAllowed returns true and clientId is provided", async () => {
    mockIsAdAllowed.mockReturnValue(true);

    const { ScriptGate } = await import("@/components/layout/ScriptGate");
    const { container } = render(<ScriptGate clientId="ca-pub-123" />);

    await act(async () => {});

    const script = container.querySelector("[data-testid='adsense-script']");
    expect(script).not.toBeNull();
    expect(script?.getAttribute("data-src")).toContain("ca-pub-123");
  });

  it("one-way gate: script stays loaded after navigating to disallowed path", async () => {
    mockIsAdAllowed.mockReturnValue(true);
    const { usePathname } = await import("next/navigation");
    const { ScriptGate } = await import("@/components/layout/ScriptGate");

    const { container, rerender } = render(<ScriptGate clientId="ca-pub-123" />);
    await act(async () => {});

    // Script is loaded on allowed path
    expect(container.querySelector("[data-testid='adsense-script']")).not.toBeNull();

    // Navigate to disallowed path — isAdAllowed now returns false
    mockIsAdAllowed.mockReturnValue(false);
    vi.mocked(usePathname).mockReturnValue("/admin");
    rerender(<ScriptGate clientId="ca-pub-123" />);
    await act(async () => {});

    // Script stays — shouldLoad is a one-way latch
    expect(container.querySelector("[data-testid='adsense-script']")).not.toBeNull();
  });

  it("renders nothing when clientId is null", async () => {
    mockIsAdAllowed.mockReturnValue(true);

    const { ScriptGate } = await import("@/components/layout/ScriptGate");
    const { container } = render(<ScriptGate clientId={null} />);

    await act(async () => {});

    expect(container.querySelector("[data-testid='adsense-script']")).toBeNull();
  });
});

describe("AdsScriptGate — fail-closed (EC5)", () => {
  it("renders null when getAdsSettings throws", async () => {
    mockGetAdsSettings.mockRejectedValue(new Error("DB error"));

    const { AdsScriptGate } = await import(
      "@/components/layout/AdsScriptGate"
    );
    const ui = await AdsScriptGate();
    const { container } = render(ui as React.ReactElement);
    expect(container.firstChild).toBeNull();
  });

  it("renders ScriptGate with clientId when settings available", async () => {
    mockGetAdsSettings.mockResolvedValue({
      adsEnabled: true,
      clientId: "ca-pub-456",
      slotLeft: null,
      slotRight: null,
      slotInArticle: null,
    });
    // isAdAllowed must return true so ScriptGate loads
    mockIsAdAllowed.mockReturnValue(true);

    const { AdsScriptGate } = await import(
      "@/components/layout/AdsScriptGate"
    );
    const { render: rtlRender, act } = await import("@testing-library/react");
    const ui = await AdsScriptGate();
    expect(ui).not.toBeNull();

    // Render the returned element and confirm the clientId flows to ScriptGate (via script src)
    const { container } = rtlRender(ui as React.ReactElement);
    await act(async () => {});
    const script = container.querySelector("[data-testid='adsense-script']");
    expect(script).not.toBeNull();
    expect(script?.getAttribute("data-src")).toContain("ca-pub-456");
  });
});
