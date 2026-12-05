// @vitest-environment node
// AC3: Audit row tests for saveAdSettings()
// Integration test at the action level using mocked auth and DB.
// Written in RED — will fail until implementation exists.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
  revalidateTag: vi.fn(),
}));

const mockRequireStaff = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireSuperAdmin: vi.fn(),
  requireStaff: mockRequireStaff,
}));

const mockWriteAuditRow = vi.fn();
vi.mock("@/lib/audit", () => ({
  writeAuditRow: mockWriteAuditRow,
}));

// Also mock the settings audit helper
vi.mock("@/lib/settings/audit", () => ({
  writeSettingsAuditRow: mockWriteAuditRow,
}));

const mockUpsert = vi.fn().mockResolvedValue({ error: null });
const mockEqChain = vi.fn().mockResolvedValue({ data: [], error: null });
const mockSelectChain = vi.fn().mockReturnValue({ eq: mockEqChain });
const mockFrom = vi.fn().mockReturnValue({
  select: mockSelectChain,
  upsert: mockUpsert,
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: () => ({ from: mockFrom }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockUpsert.mockResolvedValue({ error: null });
  mockEqChain.mockResolvedValue({ data: [], error: null });
  mockSelectChain.mockReturnValue({ eq: mockEqChain });
  mockFrom.mockReturnValue({
    select: mockSelectChain,
    upsert: mockUpsert,
  });
});

describe("saveAdSettings() — audit row (AC3)", () => {
  it("AC3: Successful save writes exactly one audit row with event 'ads.settings_change'", async () => {
    mockRequireStaff.mockResolvedValue({
      ok: true,
      user: { id: "super-admin-uuid", role: "super_admin" },
    });

    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: false });

    expect(result.ok).toBe(true);
    expect(mockWriteAuditRow).toHaveBeenCalledTimes(1);

    const call = mockWriteAuditRow.mock.calls[0][0] as Record<string, unknown>;
    expect(call.action).toBe("ads.settings_change");
    expect(call.actorId).toBe("super-admin-uuid");
    expect(call).toHaveProperty("before");
    expect(call).toHaveProperty("after");
  });

  it("AC3: Refused save (not_allowed) writes NO audit row", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });

    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    const result = await saveAdSettings({ adsEnabled: false });

    expect(result.ok).toBe(false);
    expect(mockWriteAuditRow).not.toHaveBeenCalled();
  });

  it("AC3: Validation failure writes NO audit row", async () => {
    mockRequireStaff.mockResolvedValue({
      ok: true,
      user: { id: "super-admin-uuid", role: "super_admin" },
    });

    const { saveAdSettings } = await import("@/lib/settings/ads-save");
    // Invalid clientId — validation fails before audit
    const result = await saveAdSettings({ clientId: "INVALID-not-ca-pub" });

    expect(result).toMatchObject({ ok: false, code: "validation_failed" });
    expect(mockWriteAuditRow).not.toHaveBeenCalled();
  });
});
