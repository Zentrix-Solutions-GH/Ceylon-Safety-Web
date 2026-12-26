// L-022: a suspended reader is recognised from the token's account_status claim
import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { fakeAccessToken } from "../helpers/access-token";

let user: { id: string; app_metadata: object } | null = null;
let claims: Record<string, unknown> = {};
vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getSession: async () => ({
        data: { session: { access_token: fakeAccessToken({ sub: "u1", ...claims }) } },
        error: null,
      }),
    },
  }),
}));

import { useArticleUserStatus } from "@/hooks/useArticleUserStatus";

describe("useArticleUserStatus", () => {
  it.each([
    ["suspended", { account_status: "suspended" }],
    ["active", { account_status: "active" }],
    ["active", {}],
  ])("is %s for the claims %j", async (expected, tokenClaims) => {
    user = { id: "u1", app_metadata: {} };
    claims = tokenClaims;
    const { result } = renderHook(() => useArticleUserStatus());
    await waitFor(() => expect(result.current).toBe(expected));
  });

  it("is signed-out without a user", async () => {
    user = null;
    const { result } = renderHook(() => useArticleUserStatus());
    await waitFor(() => expect(result.current).toBe("signed-out"));
  });
});
