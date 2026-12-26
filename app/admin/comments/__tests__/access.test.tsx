// L-010 access check, one result per role. The real layout, page, requireStaff and three
// moderation actions run; only Supabase, the rate limiter and the cache purge are faked.
//
// Middleware is not part of this file; __tests__/middleware-matrix.test.ts covers it.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/ratelimit", () => ({
  checkAdminWriteLimit: vi.fn(async () => ({ ok: true })),
  checkAdminDestructiveLimit: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/cache/purge", () => ({
  purgeArticle: vi.fn(async () => ({ ok: true })),
  purgeVideo: vi.fn(async () => ({ ok: true })),
}));
// Only the layout uses these.
vi.mock("@/app/admin/today-cache", () => ({ getAdminTodayCached: vi.fn(async () => ({ ok: false })) }));
vi.mock("@/app/admin/AdminShell", () => ({ default: () => null }));

import { fakeAccessToken } from "@/__tests__/helpers/access-token";
import AdminLayout from "@/app/admin/layout";
import Page from "@/app/admin/comments/page";
import { PERMISSION_MAP } from "@/lib/auth/permissions";
import { bulkRejectComments } from "@/lib/engagement/actions/bulkRejectComments";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { moderateComment } from "@/lib/engagement/actions/moderateComment";
import { memorySupabase, type Tables } from "@/lib/engagement/__tests__/helpers/memorySupabase";
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { t } from "@/messages/en";

const CALLER = "00000000-0000-4000-8000-000000000001";
const WRITER = "00000000-0000-4000-8000-000000000002";
const FIRST = "00000000-0000-4000-8000-000000000011";
const SECOND = "00000000-0000-4000-8000-000000000012";
const CONTENT = "00000000-0000-4000-8000-000000000020";

interface Caller {
  /** The user_roles row; none for a customer. */
  role?: string;
  /** Defaults to the seeded map for the role. */
  permissions?: readonly string[];
  suspended?: boolean;
  /** false: no verified authenticator, like nearly every customer. */
  authenticator?: boolean;
  aal?: "aal1" | "aal2";
  signedInAt?: Date;
  /** This lookup of requireStaff answers with a database error. */
  failing?: "role" | "permission";
}

let tables: Tables;
const rpc = vi.fn();
const dbError = { data: null, error: { code: "57014", message: "timeout" } };

/** null is a signed-out visitor. */
function signIn(caller: Caller | null) {
  const pending = (id: string) => ({
    id,
    body: `Body ${id.slice(-2)}`,
    status: "pending",
    user_id: WRITER,
    article_id: CONTENT,
    created_at: "2026-10-01T10:00:00.000000+00:00",
    moderated_by: null,
    moderated_at: null,
  });
  tables = {
    profiles: [{ id: CALLER, status: caller?.suspended ? "suspended" : "active" }],
    user_roles: caller?.role ? [{ user_id: CALLER, role: caller.role }] : [],
    article_comments: [pending(FIRST), pending(SECOND)],
    video_comments: [],
    admin_audit_log: [],
  };
  const permissions = caller?.permissions ?? PERMISSION_MAP[caller?.role ?? ""] ?? [];
  rpc.mockImplementation(async (_fn: string, { p_action }: { p_action: string }) => ({
    ...(caller?.failing === "permission" ? dbError : { data: permissions.includes(p_action), error: null }),
  }));

  const signedInAt = caller?.signedInAt ?? new Date();
  const user = caller && {
    id: CALLER,
    email: "caller@example.test",
    last_sign_in_at: new Date().toISOString(),
    factors: caller.authenticator === false ? [] : [{ factor_type: "totp", status: "verified" }],
  };
  const auth = {
    getUser: async () => ({ data: { user }, error: null }),
    // The role claim and this session's sign-in time exist only in the access token.
    getSession: async () => ({
      data: {
        session: user && {
          access_token: fakeAccessToken({
            sub: CALLER,
            ...(caller?.role ? { user_role: caller.role } : {}),
            amr: [{ method: "password", timestamp: Math.floor(signedInAt.getTime() / 1000) }],
          }),
        },
      },
    }),
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: caller?.aal ?? "aal2" } }) },
  };
  const db = memorySupabase(tables);
  const from = (table: string) =>
    caller?.failing === "role" && table === "user_roles"
      ? { select: () => ({ eq: () => ({ single: async () => dbError }) }) }
      : db.from(table);
  vi.mocked(createSupabaseServerClient).mockResolvedValue({ from, rpc, auth } as never);
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(db as never);
}

const layout = () => AdminLayout({ children: null });
const renderPage = async () => render(await Page({ searchParams: Promise.resolve({}) }));
const statuses = () => tables.article_comments.map((row) => row.status);

const approve = () =>
  moderateComment({ id: FIRST, contentType: "article", action: "approve", fromStatus: "pending" });
const bulk = () => bulkRejectComments([{ id: SECOND, contentType: "article" }]);
const list = () => listCommentsForModeration({ state: "pending" });

beforeEach(() => vi.clearAllMocks());

describe.each([
  ["Super Admin", "super_admin"],
  ["Admin", "admin"],
  ["Editor", "editor"],
])("%s", (_name, role) => {
  beforeEach(() => signIn({ role }));

  it("gets through the layout and sees the queue with its actions", async () => {
    await expect(layout()).resolves.toBeTruthy();
    await renderPage();
    expect(screen.getByText("Body 11")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Approve comment/ })).toHaveLength(2);
  });

  it("approves and bulk rejects: both are saved and audited in the caller's name", async () => {
    expect(await approve()).toEqual({ ok: true });
    expect(await bulk()).toEqual({ ok: true, rejected: [SECOND], skipped: [] });
    expect(statuses()).toEqual(["approved", "rejected"]);
    expect(tables.admin_audit_log.map((row) => [row.action, row.actor_id])).toEqual([
      ["comment.approve", CALLER],
      ["comment.reject", CALLER],
    ]);
  });

  it(role === "super_admin" ? "needs no permission row" : "is allowed by the comments.moderate permission", async () => {
    await list();
    if (role === "super_admin") expect(rpc).not.toHaveBeenCalled();
    else expect(rpc).toHaveBeenCalledWith("has_permission", { p_action: "comments.moderate" });
  });
});

const HOURS = 60 * 60 * 1000;

describe.each<[string, Caller | null, string, string]>([
  ["staff without the permission", { role: "editor", permissions: [] }, "not_allowed", t("admin.comments.error_not_allowed")],
  // requireStaff asks for the authenticator before it reads the role, so an ordinary
  // customer stops there; one who has an authenticator reaches the denial.
  ["customer", { authenticator: false, aal: "aal1" }, "mfa_required", t("admin.load_error.mfa_required")],
  ["customer with an authenticator", {}, "not_allowed", t("admin.comments.error_not_allowed")],
  ["signed out", null, "reauth_required", t("admin.load_error.reauth_required")],
  ["staff without the authenticator step", { role: "admin", aal: "aal1" }, "mfa_required", t("admin.load_error.mfa_required")],
  [
    "staff with an old sign-in",
    { role: "admin", signedInAt: new Date(Date.now() - 13 * HOURS) },
    "reauth_required",
    t("admin.load_error.reauth_required"),
  ],
  ["suspended staff", { role: "admin", suspended: true }, "account_suspended", t("admin.load_error.account_suspended")],
  // A failed check is neither a denial nor access.
  ["staff whose role cannot be read", { role: "admin", failing: "role" }, "unknown", t("admin.comments.error_generic_load")],
  [
    "staff whose permission cannot be read",
    { role: "admin", failing: "permission" },
    "unknown",
    t("admin.comments.error_generic_load"),
  ],
])("%s", (_name, caller, code, sentence) => {
  beforeEach(() => signIn(caller));

  it(`all three actions answer ${code} and change nothing`, async () => {
    for (const run of [list, approve, bulk]) expect(await run()).toEqual({ ok: false, code });
    expect(statuses()).toEqual(["pending", "pending"]);
    // Only a real denial is audited; the others have access, just not right now.
    expect(tables.admin_audit_log.map((row) => row.action)).toEqual(
      code === "not_allowed" ? Array(3).fill("permission.denied") : [],
    );
  });

  it("the page shows a message and no comment", async () => {
    await renderPage();
    expect(screen.queryByText("Body 11")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: t("admin.comments.page_title") })).toBeInTheDocument();
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });
});

it.each<[string, Caller | null]>([
  ["customer", { authenticator: false, aal: "aal1" }],
  ["customer with an authenticator", {}],
  ["signed out", null],
])("%s is sent to sign-in by the layout", async (_name, caller) => {
  signIn(caller);
  await expect(layout()).rejects.toThrow("redirect:/sign-in");
});
