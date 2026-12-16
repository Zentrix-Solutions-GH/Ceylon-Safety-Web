// @vitest-environment node
// Tests AC2: generateMetadata from public layout includes AdSense verification tag
// and private layouts (auth, customer, admin) do NOT include it.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, cache: (fn: unknown) => fn };
});
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

const mockGetAdsSettings = vi.fn();
vi.mock("@/lib/settings/ads", () => ({
  getAdsSettings: mockGetAdsSettings,
  getAdSettings: mockGetAdsSettings,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("generateMetadata — AdSense verification tag (AC2)", () => {
  it("includes google-adsense-account in metadata.other when clientId is set", async () => {
    mockGetAdsSettings.mockResolvedValue({
      adsEnabled: true,
      clientId: "ca-pub-1234567890",
      slotLeft: null,
      slotRight: null,
      slotInArticle: null,
    });

    const { generateMetadata } = await import("@/app/(public)/layout");
    const metadata = await generateMetadata();

    expect(metadata).toMatchObject({
      other: { "google-adsense-account": "ca-pub-1234567890" },
    });
  });

  it("returns empty metadata when clientId is null", async () => {
    mockGetAdsSettings.mockResolvedValue({
      adsEnabled: false,
      clientId: null,
      slotLeft: null,
      slotRight: null,
      slotInArticle: null,
    });

    const { generateMetadata } = await import("@/app/(public)/layout");
    const metadata = await generateMetadata();

    expect(metadata).toEqual({});
  });

  it("returns empty metadata when getAdsSettings throws", async () => {
    mockGetAdsSettings.mockRejectedValue(new Error("DB error"));

    const { generateMetadata } = await import("@/app/(public)/layout");
    const metadata = await generateMetadata();

    expect(metadata).toEqual({});
  });
});

describe("Private layouts — no AdSense verification tag (AC2 negative)", () => {
  it("(auth) layout metadata does not include google-adsense-account", async () => {
    const { metadata } = await import("@/app/(auth)/layout");
    expect((metadata as Record<string, unknown>).other).toBeUndefined();
  });

  it("(customer) layout metadata does not include google-adsense-account", async () => {
    const { metadata } = await import("@/app/(customer)/layout");
    expect((metadata as Record<string, unknown>).other).toBeUndefined();
  });

  it("admin layout metadata does not include google-adsense-account", async () => {
    const { metadata } = await import("@/app/admin/layout");
    expect((metadata as Record<string, unknown>).other).toBeUndefined();
  });
});
