// @vitest-environment node
// Tests for saveAdSettings() from lib/settings/ads-save.ts (after implementation).
// Written in RED — will fail until implementation exists.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const mockRevalidateTag = vi.fn();
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
  revalidateTag: mockRevalidateTag,
}));

// --- Mock auth ---
const mockRequireStaff = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireSuperAdmin: vi.fn(),
  requireStaff: mockRequireStaff,
}));

// --- Mock supabase ---
const mockEq = vi.fn();
const mockSelect = vi.fn();
const mockFrom = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: () => ({ from: mockFrom }),
}));

// --- Mock audit ---
const mockWriteAudit = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/audit", () => ({
  writeAuditRow: mockWriteAudit,
}));

function setupSuperAdmin() {
  mockRequireStaff.mockResolvedValue({
    ok: true,
    user: { id: "super-admin-uuid", role: "super_admin" },
  });
}

function setupNotAllowed() {
  mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
}

function setupDbUpsertOk(existingRows: { key: string; value: unknown }[] = []) {
  mockEq.mockResolvedValue({ data: existingRows, error: null });
  // Implementation calls: .from("site_settings").select("key, value").eq("setting_group", "ads")
  mockSelect.mockReturnValue({ eq: mockEq });

  const mockUpsertResult = vi.fn().mockResolvedValue({ error: null });
  mockFrom.mockImplementation(() => ({
    select: mockSelect,
    upsert: mockUpsertResult,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("saveAdSettings()", () => {
  it("AC2: Super Admin with valid input returns { ok: true } and clears cache tag (AC3)", async () => {
    setupSuperAdmin();
    setupDbUpsertOk();
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const { ADS_SETTINGS_TAG } = await import("@/lib/cache/tags");
    const result = await saveAdSettings({ adsEnabled: false });
    expect(result).toEqual({ ok: true });
    expect(mockRequireStaff).toHaveBeenCalledWith("ads.settings");
    // AC3: successful save must clear the settings cache tag
    expect(mockRevalidateTag).toHaveBeenCalledWith(ADS_SETTINGS_TAG);
  });

  it("AC2: Anonymous caller returns { ok: false, code: 'not_allowed' }", async () => {
    setupNotAllowed();
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: false });
    expect(result).toEqual({ ok: false, code: "not_allowed" });
    expect(mockRequireStaff).toHaveBeenCalledWith("ads.settings");
  });

  it("AC2: Admin role returns not_allowed", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: false });
    expect(result.ok).toBe(false);
    expect((result as { ok: false; code: string }).code).toBe("not_allowed");
    expect(mockRequireStaff).toHaveBeenCalledWith("ads.settings");
  });

  it("AC2: Maintainer role returns not_allowed", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: false });
    expect(result.ok).toBe(false);
    expect(mockRequireStaff).toHaveBeenCalledWith("ads.settings");
  });

  it("AC2: Customer returns not_allowed", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: false });
    expect(result.ok).toBe(false);
    expect(mockRequireStaff).toHaveBeenCalledWith("ads.settings");
  });

  it("AC2: clientId with spaces ('ca-pub- 12345') returns validation_failed", async () => {
    setupSuperAdmin();
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ clientId: "ca-pub- 12345" });
    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
  });

  it("AC2: clientId wrong prefix ('pub-12345') returns validation_failed", async () => {
    setupSuperAdmin();
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ clientId: "pub-12345" });
    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
  });

  it("EC1: clientId with surrounding spaces returns validation_failed", async () => {
    setupSuperAdmin();
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ clientId: "  ca-pub-12345  " });
    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
  });

  it("EC1: wrong prefix returns validation_failed", async () => {
    setupSuperAdmin();
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ clientId: "google-pub-12345" });
    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
  });

  it("EC4: enabling ads (adsEnabled: true) with no clientId returns validation_failed", async () => {
    setupSuperAdmin();
    // No clientId in DB
    setupDbUpsertOk([]);
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: true });
    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
  });

  it("EC4: clearing clientId (clientId: null) when ads is currently enabled in DB returns validation_failed", async () => {
    setupSuperAdmin();
    // DB has ads enabled and a clientId set
    setupDbUpsertOk([
      { key: "ads_enabled", value: true },
      { key: "adsense_client_id", value: "ca-pub-9999" },
    ]);
    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ clientId: null });
    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
  });
});
