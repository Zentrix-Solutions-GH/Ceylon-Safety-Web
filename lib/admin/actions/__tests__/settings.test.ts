// S-107: loadSettingsGroups server action — not_allowed, group filtering, super_admin masking, empty group, unknown error

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ ok: true }),
}));

import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { loadSettingsGroups } from "@/lib/admin/actions/settings";

// ─── helpers ────────────────────────────────────────────────────────────────

type Permission =
  | "settings.site"
  | "settings.contact"
  | "settings.business"
  | "settings.analytics";

/** Control which permission checks pass. requireStaff is called once per group check. */
function mockRequireStaffPerPermission(allowed: Permission[]) {
  vi.mocked(requireStaff).mockImplementation(async (permission: string) => {
    if (allowed.includes(permission as Permission)) {
      return { ok: true, user: { id: "user-001", claimedRole: "admin" as const } } as never;
    }
    return { ok: false, code: "not_allowed" } as never;
  });
}

type SettingsRow = {
  setting_group: string;
  key: string;
  value: unknown;
  updated_at: string | null;
  updated_by: string | null;
};

type ProfileRow = { id: string; display_name: string | null };
type UserRoleRow = { user_id: string; role: string };

/** Build a minimal Supabase service-role mock. */
function makeSupabaseMock({
  settingsRows = [] as SettingsRow[],
  settingsError = null as unknown,
  profileRows = [] as ProfileRow[],
  profileError = null as unknown,
  userRoleRows = [] as UserRoleRow[],
  userRoleError = null as unknown,
} = {}) {
  const from = vi.fn().mockImplementation((table: string) => {
    if (table === "site_settings") {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ data: settingsRows, error: settingsError }),
        }),
      };
    }
    if (table === "profiles") {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ data: profileRows, error: profileError }),
        }),
      };
    }
    if (table === "user_roles") {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ data: userRoleRows, error: userRoleError }),
        }),
      };
    }
    return { select: vi.fn().mockReturnValue({ in: vi.fn().mockResolvedValue({ data: [], error: null }) }) };
  });
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({ from } as never);
  return { from };
}

// ─── tests ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadSettingsGroups", () => {
  it("returns unknown when one group is denied and another check fails", async () => {
    vi.mocked(requireStaff).mockImplementation(async (permission: string) =>
      ({ ok: false, code: permission === "settings.analytics" ? "unknown" : "not_allowed" }) as never
    );

    expect(await loadSettingsGroups()).toEqual({ ok: false, code: "unknown" });
  });

  it("returns not_allowed when requireStaff rejects all permission checks", async () => {
    mockRequireStaffPerPermission([]); // no permissions granted
    makeSupabaseMock();

    const result = await loadSettingsGroups();

    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("admin user: returns only the site group when only settings.site is permitted", async () => {
    mockRequireStaffPerPermission(["settings.site"]);

    const updatedAt = "2026-01-10T10:00:00.000Z";
    makeSupabaseMock({
      settingsRows: [
        { setting_group: "site", key: "footer_business_name", value: "CeylonSafety", updated_at: updatedAt, updated_by: "user-editor" },
      ],
      profileRows: [{ id: "user-editor", display_name: "Editor One" }],
      userRoleRows: [], // updater is not super_admin
    });

    const result = await loadSettingsGroups();

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].group).toBe("site");
    expect((result.groups[0] as { values: { footer_business_name?: string } }).values.footer_business_name).toBe("CeylonSafety");
    expect(result.groups[0].updatedAt).toBe(updatedAt);
    expect(result.groups[0].lastChangedBy).toBe("Editor One");
  });

  it("super_admin: returns all 4 groups when all permissions are granted", async () => {
    mockRequireStaffPerPermission([
      "settings.site",
      "settings.contact",
      "settings.business",
      "settings.analytics",
    ]);

    makeSupabaseMock({
      settingsRows: [
        { setting_group: "site", key: "counters_min_visible", value: 10, updated_at: null, updated_by: null },
        { setting_group: "contact", key: "contact_email", value: "hi@example.com", updated_at: null, updated_by: null },
        { setting_group: "business", key: "business_legal_name", value: "Pytech", updated_at: null, updated_by: null },
        { setting_group: "analytics", key: "analytics_measurement_id", value: "G-123", updated_at: null, updated_by: null },
      ],
    });

    const result = await loadSettingsGroups();

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const groups = result.groups.map((g) => g.group);
    expect(groups).toContain("site");
    expect(groups).toContain("contact");
    expect(groups).toContain("business");
    expect(groups).toContain("analytics");
    expect(result.groups).toHaveLength(4);
  });

  it("updater masking: super_admin updater resolves lastChangedBy to 'Support'", async () => {
    mockRequireStaffPerPermission(["settings.site"]);

    const updaterId = "user-super";
    makeSupabaseMock({
      settingsRows: [
        { setting_group: "site", key: "footer_business_name", value: "X", updated_at: "2026-02-01T00:00:00Z", updated_by: updaterId },
      ],
      profileRows: [{ id: updaterId, display_name: "Super Admin" }],
      userRoleRows: [{ user_id: updaterId, role: "super_admin" }], // updater is super_admin
    });

    const result = await loadSettingsGroups();

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.groups[0].lastChangedBy).toBe("Support");
  });

  it("updater masking: non-super_admin updater resolves lastChangedBy to display_name", async () => {
    mockRequireStaffPerPermission(["settings.site"]);

    const updaterId = "user-admin";
    makeSupabaseMock({
      settingsRows: [
        { setting_group: "site", key: "footer_business_name", value: "Y", updated_at: "2026-02-01T00:00:00Z", updated_by: updaterId },
      ],
      profileRows: [{ id: updaterId, display_name: "Admin Person" }],
      userRoleRows: [], // updater is NOT super_admin
    });

    const result = await loadSettingsGroups();

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.groups[0].lastChangedBy).toBe("Admin Person");
  });

  it("empty group: returns permitted group with empty values and null meta when no rows exist", async () => {
    mockRequireStaffPerPermission(["settings.site"]);

    makeSupabaseMock({
      settingsRows: [], // no rows at all
    });

    const result = await loadSettingsGroups();

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].group).toBe("site");
    expect(result.groups[0].updatedAt).toBeNull();
    expect(result.groups[0].lastChangedBy).toBeNull();
    expect(result.groups[0].values).toEqual({});
  });

  it("unknown error: returns { ok: false, code: 'unknown' } when Supabase throws", async () => {
    mockRequireStaffPerPermission(["settings.site"]);

    // Make createSupabaseServiceRoleClient throw
    vi.mocked(createSupabaseServiceRoleClient).mockImplementation(() => {
      throw new Error("DB connection failed");
    });

    const result = await loadSettingsGroups();

    expect(result).toEqual({ ok: false, code: "unknown" });
  });
});
