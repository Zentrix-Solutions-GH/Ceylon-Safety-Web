// L-018: who may read the email log. One test per role, through the REAL requireStaff.
// Only the Supabase client is mocked. has_permission answers from PERMISSION_MAP, which
// permission-map.generated.test.sql keeps equal to the role_permissions table.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { PERMISSION_MAP } from "@/lib/auth/permissions";
import { fakeSession } from "../../../__tests__/helpers/access-token";

const caller = vi.hoisted(() => ({
  signedIn: true,
  role: null as string | null,
  status: "active",
  aal: "aal2",
  hasTotp: true,
}));
const mockFrom = vi.hoisted(() => vi.fn());
const mockRpc = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({ serverConfig: {}, publicConfig: {} }));
vi.mock("@/lib/audit", () => ({ writeAuditRow: vi.fn(), writeDenied: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getUser: async () =>
        caller.signedIn
          ? {
              data: {
                user: {
                  id: "u-1",
                  email: "person@example.com",
                  app_metadata: {},
                  user_metadata: {},
                  factors: caller.hasTotp ? [{ factor_type: "totp", status: "verified" }] : [],
                },
              },
              error: null,
            }
          : { data: { user: null }, error: { message: "no session" } },
      getSession: async () =>
        fakeSession({ id: "u-1", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: caller.aal },
          error: null,
        }),
      },
    },
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

import { listEmailLogs } from "@/lib/admin/email-logs";

const ROW = {
  id: 7,
  to_email: "buyer@example.com",
  template: "receipt",
  related_type: "order",
  related_id: "o-1",
  status: "sent",
  error: null,
  created_at: "2026-12-25T10:00:00Z",
};

/** A query chain that resolves to `data`, awaited directly or through single(). */
function chain(data: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "lt", "order", "limit"]) c[m] = () => c;
  c.single = async () => ({ data, error: null });
  c.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data, error: null }).then(resolve);
  return c;
}

function signInAs(role: string | null, overrides: Partial<typeof caller> = {}) {
  Object.assign(caller, { signedIn: true, status: "active", aal: "aal2", hasTotp: true, role }, overrides);
}

const queriedEmailLogs = () => mockFrom.mock.calls.some(([table]) => table === "email_logs");

beforeEach(() => {
  mockFrom.mockReset().mockImplementation((table: string) => {
    if (table === "profiles") return chain({ id: "u-1", status: caller.status });
    if (table === "user_roles") return chain(caller.role ? { role: caller.role } : null);
    if (table === "email_logs") return chain([ROW]);
    throw new Error(`unexpected table ${table}`);
  });
  mockRpc.mockReset().mockImplementation(async (_fn: string, args: { p_action: string }) => ({
    data: PERMISSION_MAP[caller.role ?? ""]?.includes(args.p_action) ?? false,
    error: null,
  }));
});

describe("listEmailLogs access, per role", () => {
  it.each(["super_admin", "admin"])("%s gets the rows", async (role) => {
    signInAs(role);
    const result = await listEmailLogs({});
    expect(result).toMatchObject({ ok: true, rows: [{ id: 7, toEmail: "buyer@example.com" }] });
  });

  it.each([
    ["editor", "editor"],
    ["customer with an authenticator app", null],
  ])("%s is refused with not_allowed and nothing is queried", async (_name, role) => {
    signInAs(role);
    expect(await listEmailLogs({})).toEqual({ ok: false, code: "not_allowed" });
    expect(queriedEmailLogs()).toBe(false);
  });

  // Most customers have no authenticator app; requireStaff stops them before the role lookup.
  it("ordinary customer is refused and nothing is queried", async () => {
    signInAs(null, { hasTotp: false, aal: "aal1" });
    expect(await listEmailLogs({})).toEqual({ ok: false, code: "mfa_required" });
    expect(queriedEmailLogs()).toBe(false);
  });

  it.each([
    ["signed out", { signedIn: false }, "reauth_required"],
    ["admin without the authenticator step", { aal: "aal1" }, "mfa_required"],
    ["suspended admin", { status: "suspended" }, "account_suspended"],
  ])("%s gets %o -> %s and nothing is queried", async (_name, overrides, code) => {
    signInAs("admin", overrides);
    expect(await listEmailLogs({})).toEqual({ ok: false, code });
    expect(queriedEmailLogs()).toBe(false);
  });
});
