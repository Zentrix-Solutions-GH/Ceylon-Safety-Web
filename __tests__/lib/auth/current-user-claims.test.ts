// L-022: getCurrentUser feeds the admin layout; its role must come from the token
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeAccessToken } from "../../helpers/access-token";

vi.mock("server-only", () => ({}));

let appMetadata: Record<string, unknown> = {};
let claims: Record<string, unknown> = {};
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "u1", email: "u@example.test", app_metadata: appMetadata } },
        error: null,
      }),
      getSession: async () => ({
        data: { session: { access_token: fakeAccessToken({ sub: "u1", ...claims }) } },
        error: null,
      }),
    },
  }),
}));

import { getCurrentUser } from "@/lib/auth/server";

beforeEach(() => {
  appMetadata = {};
  claims = {};
});

describe("getCurrentUser", () => {
  it.each(["super_admin", "admin", "editor"])("returns the %s role from the token", async (role) => {
    claims = { user_role: role, account_status: "active" };
    expect(await getCurrentUser()).toMatchObject({ claimedRole: role, claimedStatus: "active" });
  });

  it("returns no role for a customer", async () => {
    claims = { account_status: "active" };
    expect((await getCurrentUser())?.claimedRole).toBeUndefined();
  });

  it("does not take a role from app_metadata", async () => {
    appMetadata = { user_role: "super_admin" };
    expect((await getCurrentUser())?.claimedRole).toBeUndefined();
  });
});
