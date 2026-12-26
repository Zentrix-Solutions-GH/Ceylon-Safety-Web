// @vitest-environment node
// AC5: Route-access matrix — every route class × every user kind
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { fakeAccessToken } from "./helpers/access-token";

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockGetUser = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue({ error: null });
const mockGetAAL = vi.fn().mockResolvedValue({
  data: { currentLevel: "aal2" },
  error: null,
});

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: mockGetUser,
      // The role and status are claims in the access token, as in production.
      getSession: async () => {
        const { user } = (await mockGetUser()).data;
        return { data: { session: user && { access_token: fakeAccessToken({ sub: user.id, ...user.claims }) } } };
      },
      signOut: mockSignOut,
      mfa: { getAuthenticatorAssuranceLevel: mockGetAAL },
    },
  })),
}));

vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/ratelimit/client-ip", () => ({
  getClientIp: vi.fn().mockReturnValue("1.2.3.4"),
}));

import middleware from "../middleware";
import { createServerClient } from "@supabase/ssr";

// ── User factories ────────────────────────────────────────────────────────────

function noUser() {
  mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
}

function customer() {
  mockGetUser.mockResolvedValue({
    data: {
      user: {
        id: "c1",
        email: "c@example.com",
        claims: { account_status: "active" },
        amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }],
        factors: [],
      },
    },
    error: null,
  });
}

function suspended() {
  mockGetUser.mockResolvedValue({
    data: {
      user: {
        id: "s1",
        email: "s@example.com",
        claims: { account_status: "suspended" },
        amr: [],
        factors: [],
      },
    },
    error: null,
  });
}

function staffUser(
  role: "super_admin" | "admin" | "editor",
  { totpEnrolled = true, totpInSession = true } = {}
) {
  mockGetUser.mockResolvedValue({
    data: {
      user: {
        id: "staff1",
        email: "staff@example.com",
        claims: { user_role: role, account_status: "active" },
        factors: totpEnrolled ? [{ factor_type: "totp", status: "verified" }] : [],
      },
    },
    error: null,
  });
  // AAL2 only when TOTP has been verified in this session
  mockGetAAL.mockResolvedValue({
    data: { currentLevel: totpInSession ? "aal2" : "aal1" },
    error: null,
  });
}

function req(path: string): NextRequest {
  return new NextRequest(`https://ceylonsafety.com${path}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetAAL.mockResolvedValue({ data: { currentLevel: "aal2" }, error: null });
  process.env["NEXT_PUBLIC_SUPABASE_URL"] = "https://test.supabase.co";
  process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"] = "anon";
  process.env["NEXT_PUBLIC_APP_URL"] = "https://ceylonsafety.com";
});

// ── AC5: Admin routes ─────────────────────────────────────────────────────────

describe("AC5 — /admin/** route matrix", () => {
  it("visitor → redirect to /sign-in", async () => {
    noUser();
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/sign-in");
  });

  it("customer → 404 (not found, do not reveal admin exists)", async () => {
    customer();
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(404);
  });

  // Q63 confirmed 2026-11-03: Editor has full access except User Roles and Settings
  // (REQ-130f; lib/auth/permissions.ts EDITOR_PERMISSIONS). L-022.
  it("editor → 200 (Q63 confirmed: editor reaches the admin panel)", async () => {
    staffUser("editor");
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(200);
  });

  it("editor without TOTP enrolled → redirect to /admin/security", async () => {
    staffUser("editor", { totpEnrolled: false, totpInSession: false });
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/admin/security");
  });

  it("editor with TOTP enrolled but not in session → redirect to /admin/mfa", async () => {
    staffUser("editor", { totpEnrolled: true, totpInSession: false });
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/admin/mfa");
  });

  it("suspended user (no staff claim) → signOut + redirect /suspended", async () => {
    suspended();
    const res = await middleware(req("/admin/dashboard"));
    // Suspended check fires before role check now (P1 fix)
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/suspended");
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("suspended user (editor) → signOut + redirect /suspended (not 404)", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "m1",
          email: "m@example.com",
          claims: { user_role: "editor", account_status: "suspended" },
          factors: [],
        },
      },
      error: null,
    });
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/suspended");
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("suspended staff → sign out and redirect to /suspended", async () => {
    // A staff user whose account_status is suspended in JWT claims
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "staff2",
          email: "staff@example.com",
          claims: { user_role: "admin", account_status: "suspended" },
          factors: [{ factor_type: "totp", status: "verified" }],
        },
      },
      error: null,
    });
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/suspended");
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("admin with TOTP enrolled and in session → 200", async () => {
    staffUser("admin");
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(200);
  });

  it("super_admin with TOTP enrolled and in session → 200", async () => {
    staffUser("super_admin");
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(200);
  });

  it("admin without TOTP enrolled → redirect to /admin/security", async () => {
    staffUser("admin", { totpEnrolled: false, totpInSession: false });
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/admin/security");
  });

  it("admin with TOTP enrolled but not in session → redirect to /admin/mfa", async () => {
    staffUser("admin", { totpEnrolled: true, totpInSession: false });
    const res = await middleware(req("/admin/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/admin/mfa");
  });
});

// ── EC3: /admin with customer claim → 404 not 403 ────────────────────────────

describe("EC3 — customer accessing /admin returns 404 not 403", () => {
  it("customer gets 404 on /admin", async () => {
    customer();
    const res = await middleware(req("/admin"));
    expect(res.status).toBe(404);
    // Must not be 403 (which would reveal the route exists)
    expect(res.status).not.toBe(403);
  });
});

// ── EC4: /admin/security and /admin/mfa no redirect loop ─────────────────────

describe("EC4 — /admin/security and /admin/mfa no redirect loop", () => {
  it("admin without TOTP can reach /admin/security without looping", async () => {
    staffUser("admin", { totpEnrolled: false, totpInSession: false });
    const res = await middleware(req("/admin/security"));
    expect(res.status).toBe(200);
  });

  it("admin without TOTP in session can reach /admin/mfa without looping", async () => {
    staffUser("admin", { totpEnrolled: true, totpInSession: false });
    const res = await middleware(req("/admin/mfa"));
    expect(res.status).toBe(200);
  });

  it("admin without TOTP enrolled can still reach /admin/mfa", async () => {
    staffUser("admin", { totpEnrolled: false, totpInSession: false });
    const res = await middleware(req("/admin/mfa"));
    expect(res.status).toBe(200);
  });
});

// ── /admin/system/** — super_admin only ──────────────────────────────────────

describe("AC5 — /admin/system/** super_admin only", () => {
  it("super_admin can reach /admin/system/settings", async () => {
    staffUser("super_admin");
    const res = await middleware(req("/admin/system/settings"));
    expect(res.status).toBe(200);
  });

  it("admin gets 404 on /admin/system", async () => {
    staffUser("admin");
    const res = await middleware(req("/admin/system"));
    expect(res.status).toBe(404);
  });

  it("admin gets 404 on /admin/system/settings", async () => {
    staffUser("admin");
    const res = await middleware(req("/admin/system/settings"));
    expect(res.status).toBe(404);
  });

  it("visitor gets redirect (not 404) on /admin/system", async () => {
    noUser();
    const res = await middleware(req("/admin/system"));
    expect(res.status).toBe(307);
  });
});

// ── L-022, L-010: one test per role ──────────────────────────────────────────

describe.each(["/admin/articles", "/admin/comments"])("%s per role", (page) => {
  it.each(["super_admin", "admin", "editor"] as const)("%s → passes through", async (role) => {
    staffUser(role);
    const res = await middleware(req(page));
    expect(res.status).toBe(200);
  });

  it("signed-in customer → 404", async () => {
    customer();
    const res = await middleware(req(page));
    expect(res.status).toBe(404);
  });

  // "maintainer" is the pre-rename name of the editor role
  it.each(["customer", "maintainer"])("unrecognised role claim %s → 404", async (role) => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "u1",
          email: "u@example.com",
          claims: { user_role: role, account_status: "active" },
          factors: [{ factor_type: "totp", status: "verified" }],
        },
      },
      error: null,
    });
    const res = await middleware(req(page));
    expect(res.status).toBe(404);
  });

  it("signed out → 307 to /sign-in", async () => {
    noUser();
    const res = await middleware(req(page));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/sign-in");
  });

  it.each(["super_admin", "admin", "editor"] as const)(
    "suspended %s → 307 to /suspended",
    async (role) => {
      mockGetUser.mockResolvedValue({
        data: {
          user: {
            id: "staff3",
            email: "staff@example.com",
            claims: { user_role: role, account_status: "suspended" },
            factors: [{ factor_type: "totp", status: "verified" }],
          },
        },
        error: null,
      });
      const res = await middleware(req(page));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/suspended");
      expect(mockSignOut).toHaveBeenCalled();
    }
  );
});

describe("L-022 — pages below /admin for an editor", () => {
  it.each([
    "/admin/articles/new",
    "/admin/articles/48aaaaaa-0000-4000-8000-000000000001/edit",
    "/admin/articles/48aaaaaa-0000-4000-8000-000000000001/preview",
  ])("editor → passes through %s", async (path) => {
    staffUser("editor");
    const res = await middleware(req(path));
    expect(res.status).toBe(200);
  });

  it.each(["/admin/system", "/admin/system/anything"])("editor → 404 on %s", async (path) => {
    staffUser("editor");
    const res = await middleware(req(path));
    expect(res.status).toBe(404);
  });
});

describe("L-022 — /admin itself, the landing page after sign-in", () => {
  it.each(["super_admin", "admin", "editor"] as const)("%s → 200", async (role) => {
    staffUser(role);
    expect((await middleware(req("/admin"))).status).toBe(200);
  });
});

describe("L-022 — the role is read from the token only", () => {
  it("a role in app_metadata alone → 404", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "u1", app_metadata: { user_role: "super_admin" }, claims: {}, factors: [] } },
      error: null,
    });
    expect((await middleware(req("/admin"))).status).toBe(404);
  });
});

// Staff actions need a full sign-in within 12 hours, so staff outside that
// window must be able to open the sign-in form while still signed in.
describe("L-022 — signing in again", () => {
  function signedInHoursAgo(hours: number, claims: Record<string, unknown>) {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "u1",
          claims,
          factors: [],
          last_sign_in_at: new Date(Date.now() - hours * 3600 * 1000).toISOString(),
        },
      },
      error: null,
    });
  }

  it.each(["super_admin", "admin", "editor"])("%s after 13 hours → sign-in form", async (user_role) => {
    signedInHoursAgo(13, { user_role });
    expect((await middleware(req("/sign-in?next=%2Fadmin"))).status).toBe(200);
  });

  it("staff after 13 hours → forgotten-password page", async () => {
    signedInHoursAgo(13, { user_role: "editor" });
    expect((await middleware(req("/forgot-password"))).status).toBe(200);
  });

  // last_sign_in_at is per person, the window is per session (requireStaff).
  it.each([
    ["old session, newer sign-in on another device → form", 1, 13, 200],
    ["new session → home", 13, 1, 307],
  ])("%s", async (_what, lastSignInHours, sessionHours, status) => {
    const timestamp = Math.floor(Date.now() / 1000) - sessionHours * 3600;
    signedInHoursAgo(lastSignInHours, { user_role: "editor", amr: [{ method: "password", timestamp }] });
    expect((await middleware(req("/sign-in"))).status).toBe(status);
  });

  it.each([
    ["staff after 1 hour", 1, { user_role: "editor" }, "/sign-in"],
    ["staff after 1 hour", 1, { user_role: "editor" }, "/forgot-password"],
    ["a customer after 13 hours", 13, {}, "/sign-in"],
    ["staff after 13 hours", 13, { user_role: "editor" }, "/sign-up"],
  ])("%s → home (%i h)", async (_who, hours, claims, path) => {
    signedInHoursAgo(hours, claims);
    const res = await middleware(req(path));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://ceylonsafety.com/");
  });
});

// ── AC4/AC5: next cookie set on admin redirect ────────────────────────────────

describe("AC5 — next cookie on admin redirect", () => {
  it("sets the next cookie when redirecting an unauthenticated request to /admin/dashboard", async () => {
    noUser();
    const res = await middleware(req("/admin/dashboard?ref=email"));
    expect(res.status).toBe(307);
    const cookie = res.cookies.get("next");
    expect(cookie).toBeDefined();
    expect(cookie?.value).toBe("/admin/dashboard?ref=email");
  });

  // The authenticator pages read this cookie to return staff to their page.
  it.each([
    ["/admin/mfa", true],
    ["/admin/security", false],
  ])("remembers the page when sending staff to %s", async (target, totpEnrolled) => {
    staffUser("editor", { totpEnrolled, totpInSession: false });
    const res = await middleware(req("/admin/authors"));
    expect(res.headers.get("location")).toBe(`https://ceylonsafety.com${target}`);
    expect(res.cookies.get("next")?.value).toBe("/admin/authors");
  });

  it("next cookie is HttpOnly on admin redirect", async () => {
    noUser();
    const res = await middleware(req("/admin/dashboard"));
    const setCookieHeader = res.headers.get("set-cookie") ?? "";
    expect(setCookieHeader.toLowerCase()).toContain("httponly");
  });

  it("next cookie is SameSite=Lax on admin redirect", async () => {
    noUser();
    const res = await middleware(req("/admin/dashboard"));
    const setCookieHeader = res.headers.get("set-cookie") ?? "";
    expect(setCookieHeader.toLowerCase()).toContain("samesite=lax");
  });
});

// A refreshed session replaces the old refresh token. If the browser never gets
// the new cookies, the next request can sign the person out.
describe("cookies refreshed in this request reach the browser", () => {
  it.each([
    ["a visitor with a dead session sent from /cart to sign in", noUser, "/cart", 307],
    ["a visitor with a dead session sent from /admin to sign in", noUser, "/admin", 307],
    ["a customer sent home from /sign-in", customer, "/sign-in", 307],
    ["a customer refused at /admin", customer, "/admin", 404],
    ["an Admin refused at /admin/system", () => staffUser("admin"), "/admin/system", 404],
    ["staff sent to set up the authenticator", () => staffUser("editor", { totpEnrolled: false }), "/admin", 307],
    ["staff sent to enter the code", () => staffUser("editor", { totpInSession: false }), "/admin", 307],
  ] as const)("%s", async (_name, signIn, path, status) => {
    signIn();
    const makeClient = vi.mocked(createServerClient).getMockImplementation()!;
    vi.mocked(createServerClient).mockImplementationOnce(((...args: Parameters<typeof makeClient>) => {
      args[2].cookies.setAll!([{ name: "sb-session", value: "fresh", options: { path: "/", httpOnly: true } }], {});
      return makeClient(...args);
    }) as never);

    const res = await middleware(req(path));
    expect(res.status).toBe(status);
    expect(res.cookies.get("sb-session")).toMatchObject({ value: "fresh", path: "/", httpOnly: true });
  });
});

// ── EC5: /api/payhere/notify repeated retries never rate limited ──────────────

describe("EC5 — /api/payhere/notify never rate limited", () => {
  it("does not call checkRateLimit for /api/payhere/notify", async () => {
    const { checkRateLimit } = await import("@/lib/ratelimit");
    const spy = vi.mocked(checkRateLimit);
    spy.mockResolvedValue({ ok: false, reason: "rate_limited" as const }); // would rate-limit if called
    const res = await middleware(req("/api/payhere/notify"));
    expect(spy).not.toHaveBeenCalled();
    expect(res.status).not.toBe(429);
  });
});
