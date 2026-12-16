// @vitest-environment node
// Tests for getAdSettings() from lib/settings/ads.ts (after implementation).
// These tests are WRITTEN IN RED — they will fail until the implementation exists.

import { describe, it, expect, vi, beforeEach } from "vitest";

// Capture the options unstable_cache is called with (at module-eval time)
let capturedCacheOpts: { tags?: string[] } | undefined;
vi.mock("next/cache", () => ({
  unstable_cache: (
    fn: (...args: unknown[]) => unknown,
    _key: unknown,
    opts: { tags?: string[] }
  ) => {
    capturedCacheOpts = opts;
    return fn;
  },
  revalidateTag: vi.fn(),
}));

// Mock server-only so it doesn't throw in test env
vi.mock("server-only", () => ({}));

// Mock the supabase client
const mockSelect = vi.fn();
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: () => ({ from: mockFrom }),
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

function makeRows(rows: { key: string; value: unknown }[]) {
  mockSelect.mockReturnValue({
    in: vi.fn().mockResolvedValue({ data: rows, error: null }),
  });
}

function makeError() {
  mockSelect.mockReturnValue({
    in: vi.fn().mockResolvedValue({ data: null, error: new Error("db error") }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getAdSettings()", () => {
  it("AC1: caches under ADS_SETTINGS_TAG so revalidateTag() in saveAdSettings clears it", async () => {
    const { ADS_SETTINGS_TAG } = await import("@/lib/cache/tags");
    // unstable_cache is called at module-eval time; capturedCacheOpts holds its options
    await import("@/lib/settings/ads"); // ensure module is loaded
    expect(capturedCacheOpts?.tags).toContain(ADS_SETTINGS_TAG);
  });

  it("AC6: returns full off-state defaults when no rows in DB", async () => {
    makeRows([]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result).toEqual({
      adsEnabled: false,
      clientId: null,
      slotLeft: null,
      slotRight: null,
      slotInArticle: null,
    });
  });

  it("AC1: returns adsEnabled=true when ads_enabled=true AND clientId matches /^ca-pub-\\d+$/", async () => {
    makeRows([
      { key: "ads_enabled", value: true },
      { key: "adsense_client_id", value: "ca-pub-1234567890" },
    ]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result.adsEnabled).toBe(true);
    expect(result.clientId).toBe("ca-pub-1234567890");
  });

  it("AC1: returns adsEnabled=false when ads_enabled=true but clientId is empty", async () => {
    makeRows([
      { key: "ads_enabled", value: true },
      { key: "adsense_client_id", value: "" },
    ]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result.adsEnabled).toBe(false);
  });

  it("AC1: returns adsEnabled=false when clientId is non-empty but ads_enabled=false", async () => {
    makeRows([
      { key: "ads_enabled", value: false },
      { key: "adsense_client_id", value: "ca-pub-1234567890" },
    ]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result.adsEnabled).toBe(false);
  });

  it("AC1: returns adsEnabled=false when clientId is non-null but doesn't match /^ca-pub-\\d+$/", async () => {
    makeRows([
      { key: "ads_enabled", value: true },
      { key: "adsense_client_id", value: "pub-1234567890" },
    ]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result.adsEnabled).toBe(false);
  });

  it("AC1: does NOT return any private keys — only the 5 public ad keys", async () => {
    makeRows([
      { key: "ads_enabled", value: true },
      { key: "adsense_client_id", value: "ca-pub-999" },
    ]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    const keys = Object.keys(result);
    expect(keys.sort()).toEqual(["adsEnabled", "clientId", "slotInArticle", "slotLeft", "slotRight"].sort());
  });

  it("AC6: with no seeded values returns full null-off structure", async () => {
    makeRows([]);
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result).toEqual({
      adsEnabled: false,
      clientId: null,
      slotLeft: null,
      slotRight: null,
      slotInArticle: null,
    });
  });

  it("EC2: DB error returns fallback (adsEnabled: false, all null)", async () => {
    makeError();
    const { getAdSettings } = await import("@/lib/settings/ads");
    const result = await getAdSettings();
    expect(result).toEqual({
      adsEnabled: false,
      clientId: null,
      slotLeft: null,
      slotRight: null,
      slotInArticle: null,
    });
  });
});
