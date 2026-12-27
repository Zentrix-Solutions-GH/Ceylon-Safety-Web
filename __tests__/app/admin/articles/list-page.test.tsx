// L-022: admin articles list page — AC3 (no self-redirect) and AC4 (auth codes)

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AdminArticleListResponse } from "@/types/article";
import { t } from "@/messages/en";
import { fakeSession } from "../../../helpers/access-token";

const mockRedirect = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

// The real requireStaff runs; these describe the session and database it sees.
interface Caller {
  signedIn: boolean;
  totp: boolean;
  role: "super_admin" | "admin" | "editor" | null;
  hasPermission: boolean;
  hoursSinceSignIn: number;
}
const STAFF: Caller = { signedIn: true, totp: true, role: "admin", hasPermission: true, hoursSinceSignIn: 0 };
let caller: Caller = STAFF;

// Chainable query stub: every builder method returns itself, awaiting it
// resolves to mockQueryResult.
let mockQueryResult: { data: unknown; error: unknown; count: number | null };
const mockArticlesFrom = vi.fn();
const mockRpc = vi.fn();
vi.mock("@/lib/supabase/server", () => {
  const query: Record<string, unknown> = {};
  for (const method of ["select", "is", "eq", "not", "gt", "lte", "ilike", "order", "range"]) {
    query[method] = () => query;
  }
  query.then = (resolve: (value: unknown) => unknown) => resolve(mockQueryResult);

  const row = (data: unknown) => {
    const builder = { select: () => builder, eq: () => builder, single: async () => ({ data }) };
    return builder;
  };

  return {
    createSupabaseServiceRoleClient: () => ({
      from: (table: string) => {
        mockArticlesFrom(table);
        return query;
      },
    }),
    createSupabaseServerClient: async () => ({
      auth: {
        getUser: async () =>
          caller.signedIn
            ? {
                data: {
                  user: {
                    id: "user-1",
                    email: "user@example.test",
                    // Signed in on another device just now: must not renew this session.
                    last_sign_in_at: new Date().toISOString(),
                    factors: caller.totp ? [{ factor_type: "totp", status: "verified" }] : [],
                  },
                },
                error: null,
              }
            : { data: { user: null }, error: null },
        getSession: async () => {
          const timestamp = Math.floor(Date.now() / 1000) - caller.hoursSinceSignIn * 3600;
          return fakeSession(caller.signedIn ? { id: "user-1", amr: [{ method: "password", timestamp }] } : null);
        },
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({
            data: { currentLevel: caller.totp ? "aal2" : "aal1" },
          }),
        },
      },
      from: (table: string) =>
        table === "user_roles"
          ? row(caller.role ? { role: caller.role } : null)
          : row({ id: "user-1", status: "active" }),
      rpc: async (name: string, args: unknown) => {
        mockRpc(name, args);
        return { data: caller.hasPermission };
      },
    }),
  };
});

// The real listAdminArticles runs unless a test overrides it with a code.
const mockListOverride = vi.fn<() => AdminArticleListResponse | undefined>();
vi.mock("@/lib/articles/listAdminArticles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/articles/listAdminArticles")>();
  return {
    listAdminArticles: async (input: Parameters<typeof actual.listAdminArticles>[0]) =>
      mockListOverride() ?? actual.listAdminArticles(input),
  };
});

vi.mock("@/lib/articles/listCategories", () => ({
  listCategories: vi.fn(async () => []),
}));

import AdminArticlesPage from "@/app/admin/articles/page";

const ERROR_SENTENCE = "Could not load the articles list.";
const REAUTH_SENTENCE = t("admin.load_error.reauth_required");
const ONE_ARTICLE = {
  data: [
    {
      id: "art-1",
      slug: "first-article",
      title: "First Article",
      status: "draft",
      published_at: null,
      updated_at: "2026-10-01T10:00:00Z",
      categories: { name: "Safety Signs", slug: "safety-signs" },
      authors: { name: "Alice" },
    },
  ],
  error: null,
  count: 1,
};

async function renderPage(params: Record<string, string> = {}) {
  render(await AdminArticlesPage({ searchParams: Promise.resolve(params) }));
}

function expectInlineError() {
  expect(screen.getByRole("heading", { level: 1, name: "Articles" })).toBeInTheDocument();
  expect(screen.getByText(ERROR_SENTENCE)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/admin/articles");
  expect(mockRedirect).not.toHaveBeenCalled();
}

// The way forward is signing in, not reloading the page that just refused.
function expectSignInLink() {
  const link = screen.getByRole("link", { name: t("admin.load_error.go_to_sign_in") });
  expect(link).toHaveAttribute("href", "/sign-in?next=%2Fadmin%2Farticles");
  expect(screen.queryByRole("link", { name: "Try again" })).toBeNull();
}

beforeEach(() => {
  mockRedirect.mockClear();
  mockListOverride.mockReset();
  mockArticlesFrom.mockClear();
  mockRpc.mockClear();
  caller = STAFF;
  mockQueryResult = { data: [], error: null, count: 0 };
});

describe("L-022 AC3 — no self-redirect", () => {
  it("renders the inline error for a 201-character title filter", async () => {
    await renderPage({ title: "a".repeat(201) });
    expectInlineError();
  });

  it("renders the inline error for a database error", async () => {
    mockQueryResult = { data: null, error: { code: "57014" }, count: null };
    await renderPage();
    expectInlineError();
  });
});

describe("L-022 AC4 — auth codes are not collapsed into a denial", () => {
  it.each([
    ["not_allowed", "/admin"],
    ["mfa_required", "/admin/mfa"],
  ] as const)("%s redirects to %s", async (code, target) => {
    mockListOverride.mockReturnValue({ ok: false, code });
    await expect(renderPage()).rejects.toThrow(`NEXT_REDIRECT:${target}`);
    expect(mockRedirect).toHaveBeenCalledTimes(1);
    expect(mockRedirect).toHaveBeenCalledWith(target);
  });

  it("reauth_required shows its own message, not the generic error or a redirect", async () => {
    mockListOverride.mockReturnValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.getByText(REAUTH_SENTENCE)).toBeInTheDocument();
    expect(screen.queryByText(ERROR_SENTENCE)).toBeNull();
    expect(mockRedirect).not.toHaveBeenCalled();
    expectSignInLink();
  });
});

describe("L-022 — page access per role", () => {
  beforeEach(() => {
    mockQueryResult = ONE_ARTICLE;
  });

  function expectNoArticles() {
    expect(mockArticlesFrom).not.toHaveBeenCalled();
    expect(screen.queryByText("First Article")).toBeNull();
  }

  it.each(["super_admin", "admin", "editor"] as const)("%s gets the working list", async (role) => {
    // Super Admin passes without a has_permission row.
    caller = { ...STAFF, role, hasPermission: role !== "super_admin" };
    await renderPage();
    expect(screen.getByText("First Article")).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockRpc.mock.calls).toEqual(
      role === "super_admin" ? [] : [["has_permission", { p_action: "articles.*" }]]
    );
  });

  it.each(["admin", "editor"] as const)("%s without articles.* gets the denial", async (role) => {
    caller = { ...STAFF, role, hasPermission: false };
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT:/admin");
    expect(mockRedirect.mock.calls).toEqual([["/admin"]]);
    expectNoArticles();
  });

  it.each(["super_admin", "admin", "editor"] as const)(
    "%s signed in 13 hours ago is asked to sign in again",
    async (role) => {
      caller = { ...STAFF, role, hoursSinceSignIn: 13 };
      await renderPage();
      expect(screen.getByText(REAUTH_SENTENCE)).toBeInTheDocument();
      expectSignInLink();
      expectNoArticles();
    }
  );

  it("a signed-in customer with an authenticator gets the denial", async () => {
    caller = { ...STAFF, role: null, hasPermission: false };
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT:/admin");
    expect(mockRedirect.mock.calls).toEqual([["/admin"]]);
    expectNoArticles();
  });

  // requireStaff checks the authenticator before the role, so this customer is
  // answered with mfa_required. Middleware returns 404 before the page runs.
  it("a signed-in customer without an authenticator gets no data", async () => {
    caller = { ...STAFF, totp: false, role: null, hasPermission: false };
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT:/admin/mfa");
    expect(mockRedirect).toHaveBeenCalledTimes(1);
    expectNoArticles();
  });

  // Middleware redirects a signed-out visitor before the page runs.
  it("a signed-out visitor is asked to sign in and gets no data", async () => {
    caller = { ...STAFF, signedIn: false };
    await renderPage();
    expect(screen.getByText(REAUTH_SENTENCE)).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
    expectSignInLink();
    expectNoArticles();
  });
});
