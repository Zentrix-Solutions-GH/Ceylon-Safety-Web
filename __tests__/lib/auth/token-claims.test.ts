// L-022: the role and status come from the access token, never from app_metadata
import { describe, it, expect, vi } from "vitest";
import { readTokenClaims } from "@/lib/auth/token-claims";
import { fakeAccessToken } from "../../helpers/access-token";

function clientWith(accessToken: string | null) {
  return {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: accessToken ? { access_token: accessToken } : null },
        error: null,
      })),
    },
  } as never;
}

describe("readTokenClaims", () => {
  it.each(["super_admin", "admin", "editor"])("reads the %s role and the status", async (role) => {
    const token = fakeAccessToken({ sub: "u1", user_role: role, account_status: "active" });
    expect(await readTokenClaims(clientWith(token), "u1")).toEqual({
      user_role: role,
      account_status: "active",
    });
  });

  it("reads the sign-in methods and drops malformed entries", async () => {
    const good = { method: "password", timestamp: 1700000000 };
    const token = fakeAccessToken({ sub: "u1", amr: [good, "password", { method: "otp" }, null] });
    expect(await readTokenClaims(clientWith(token), "u1")).toEqual({ amr: [good] });
  });

  it("returns no role for a customer token", async () => {
    const token = fakeAccessToken({ sub: "u1", account_status: "active" });
    expect(await readTokenClaims(clientWith(token), "u1")).toEqual({ account_status: "active" });
  });

  it("reads a token whose other claims are not ASCII", async () => {
    const token = fakeAccessToken({ sub: "u1", user_role: "editor", user_metadata: { name: "සුරක්ෂා ÿ" } });
    expect((await readTokenClaims(clientWith(token), "u1")).user_role).toBe("editor");
  });

  it("ignores a token that belongs to a different user", async () => {
    const token = fakeAccessToken({ sub: "someone-else", user_role: "super_admin" });
    expect(await readTokenClaims(clientWith(token), "u1")).toEqual({ amr: [] });
  });

  it.each([null, "not-a-token", "a.%%%.c", "a..c"])("returns no role and no known sign-in for the session token %s", async (token) => {
    expect(await readTokenClaims(clientWith(token), "u1")).toEqual({ amr: [] });
  });

  it("returns no role and no known sign-in when the session cannot be read", async () => {
    const client = { auth: { getSession: vi.fn().mockRejectedValue(new Error("network")) } } as never;
    expect(await readTokenClaims(client, "u1")).toEqual({ amr: [] });
  });
});
