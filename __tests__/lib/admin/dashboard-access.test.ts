// L-001: design §8.5, one case per role. Unlike dashboard.test.ts this runs the
// real requireStaff, so each role takes its own path: session, user_roles row,
// then has_permission against the seeded PERMISSION_MAP.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeSession } from "../../helpers/access-token";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeDenied: vi.fn() }));
vi.mock("@/lib/auth/ensure-profile", () => ({ ensureProfile: vi.fn() }));
vi.mock("@/lib/admin/today", () => ({
  getSuperAdminIdsStrict: vi.fn(async () => []),
  countComments: vi.fn(async () => ({ count: 0, oldestAt: null, failed: false })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

import { getAdminDashboard } from "@/lib/admin/dashboard";
import { PERMISSION_MAP } from "@/lib/auth/permissions";
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/auth";

const serviceFrom = vi.fn();
const sessionFrom = vi.fn();
const rpc = vi.fn();

function rows(data: unknown) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "is", "lte", "order", "limit"]) chain[m] = () => chain;
  chain.single = () => Promise.resolve({ data, error: null });
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve);
  return chain;
}

const MONTH_ROWS = Array.from({ length: 12 }, (_, i) => ({
  month_start: `2026-${String(i + 1).padStart(2, "0")}-01`,
  gross_cents: 0,
  paid_orders: 0,
  users_total: 0,
}));

/** Signs in as `who`: a staff role, a customer (no user_roles row), or nobody. */
function signInAs(who: UserRole | "customer" | "signed_out") {
  const user =
    who === "signed_out"
      ? null
      : {
          id: `user-${who}`,
          email: `${who}@test.invalid`,
          amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }],
          factors: [{ factor_type: "totp", status: "verified" }],
        };
  const role = who === "customer" || who === "signed_out" ? null : who;

  rpc.mockImplementation(async (_fn: string, args: { p_action: string }) => ({
    data: role ? (PERMISSION_MAP[role]?.includes(args.p_action) ?? false) : false,
    error: null,
  }));
  sessionFrom.mockImplementation((table: string) => {
    if (table === "profiles") return rows({ id: user?.id, status: "active" });
    if (table === "user_roles") return rows(role ? { role } : null);
    return rows([]);
  });
  serviceFrom.mockImplementation((table: string) => {
    if (table === "admin_dashboard_monthly") return rows(MONTH_ROWS);
    if (table === "admin_dashboard_counters") {
      return rows([{ published_documents: 3, published_articles: 2, published_videos: 1, downloads_this_month: 0 }]);
    }
    return rows([]);
  });

  vi.mocked(createSupabaseServerClient).mockResolvedValue({
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getSession: async () => fakeSession(user),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" } }) },
    },
    from: sessionFrom,
    rpc,
  } as never);
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({ from: serviceFrom } as never);
}

beforeEach(() => vi.clearAllMocks());

describe("§8.5 access, one case per role", () => {
  it.each(["super_admin", "admin"] as const)("%s gets the dashboard", async (role) => {
    signInAs(role);
    const res = await getAdminDashboard();
    expect(res).toMatchObject({ ok: true, publishedDocuments: 3 });
  });

  it.each(["editor", "customer"] as const)("%s is refused with not_allowed and reads no figures", async (who) => {
    signInAs(who);
    expect(await getAdminDashboard()).toEqual({ ok: false, code: "not_allowed" });
    expect(serviceFrom).not.toHaveBeenCalled();
  });

  it("asks has_permission for dashboard.view when the role is not super_admin", async () => {
    signInAs("editor");
    await getAdminDashboard();
    expect(rpc).toHaveBeenCalledWith("has_permission", { p_action: "dashboard.view" });
  });

  it("a signed-out visitor gets reauth_required and reads nothing", async () => {
    signInAs("signed_out");
    expect(await getAdminDashboard()).toEqual({ ok: false, code: "reauth_required" });
    expect(sessionFrom).not.toHaveBeenCalled();
    expect(serviceFrom).not.toHaveBeenCalled();
  });
});
