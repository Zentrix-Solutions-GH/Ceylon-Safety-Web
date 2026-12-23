// L-001: getAdminDashboard unit tests.
// Design 2026-12-23 §5.1 (money rule), §8.1 (data layer), §8.5 (access, one test per role).
// No real DB — mocks Supabase, requireStaff and the today.ts helpers.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

const mockFrom = vi.fn();
const mockServiceRoleFrom = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(() => ({ from: mockFrom })),
  createSupabaseServiceRoleClient: vi.fn(() => ({ from: mockServiceRoleFrom })),
}));

vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));

// The super-admin exclusion and the pending-comment count are reused from today.ts
// so the card, the sidebar badge and the Today list can never disagree (§6 note).
vi.mock("@/lib/admin/today", () => ({
  getSuperAdminIds: vi.fn(async () => ["11111111-1111-1111-1111-111111111111"]),
  countComments: vi.fn(async () => ({ count: 4, oldestAt: "2026-12-01T00:00:00Z" })),
}));

import { getAdminDashboard } from "@/lib/admin/dashboard";
import { requireStaff } from "@/lib/auth/server";
import { countComments, getSuperAdminIds } from "@/lib/admin/today";
import { unstable_noStore } from "next/cache";

const mockRequireStaff = vi.mocked(requireStaff);
const mockCountComments = vi.mocked(countComments);

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function staffUser(role: string) {
  return {
    id: `user-${role}`,
    email: `${role}@test.com`,
    claimedRole: role,
    hasAuthenticatorLevel: true,
    hasTotpEnrolled: true,
    lastFullSignIn: "2026-12-23T08:00:00.000Z",
  };
}

/** Every test runs at this instant, so the suite never depends on today's date. */
const NOW = new Date("2026-12-23T08:00:00.000Z");

/** 12 rolling months ending with the month of `end`, as the view returns them. */
function monthlyRows(end: Date = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (11 - i), 1));
    return {
      month_start: d.toISOString().slice(0, 10),
      gross_cents: (i + 1) * 1000,
      paid_orders: i + 1,
      users_total: 101 + i,
    };
  });
}

/** What the view returns for a brand-new site: 12 months, all zero. */
function zeroMonthlyRows() {
  return monthlyRows().map((r) => ({ ...r, gross_cents: 0, paid_orders: 0, users_total: 0 }));
}

const COUNTER_ROW = {
  published_documents: 28,
  published_articles: 17,
  published_videos: 9,
  downloads_this_month: 318,
};

const ZERO_COUNTER_ROW = {
  published_documents: 0,
  published_articles: 0,
  published_videos: 0,
  downloads_this_month: 0,
};

/**
 * Minimal chainable query-builder stub. Every chain method returns `this`;
 * awaiting it resolves to { data, count, error }. Records the calls so a test
 * can assert which filters were applied (money rule, §5.1).
 */
function qb(result: { data?: unknown; count?: number; error?: unknown }) {
  const calls: Array<[string, unknown[]]> = [];
  const chain: Record<string, unknown> = { calls };
  for (const m of ["select", "eq", "neq", "in", "not", "is", "gte", "lte", "lt", "order", "limit"]) {
    chain[m] = vi.fn((...args: unknown[]) => {
      calls.push([m, args]);
      return chain;
    });
  }
  chain.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: result.data ?? null, count: result.count ?? null, error: result.error ?? null }).then(resolve);
  chain.maybeSingle = vi.fn(() =>
    Promise.resolve({ data: Array.isArray(result.data) ? result.data[0] ?? null : result.data ?? null, error: null })
  );
  return chain;
}

const VIEWS = [
  "admin_dashboard_monthly",
  "admin_dashboard_counters",
  "admin_dashboard_downloads_month_top",
] as const;
const PLAIN_TABLES = ["article_comments", "video_comments", "documents", "articles", "videos"] as const;

type Builder = ReturnType<typeof qb>;

/**
 * Wires the two clients separately: the views exist only on the service-role
 * stub and the plain tables only on the session stub, so a read through the
 * wrong client comes back as an error.
 */
function wireHappyPath(overrides: Record<string, Builder> = {}) {
  const builders: Record<string, Builder> = {
    admin_dashboard_monthly: qb({ data: monthlyRows() }),
    admin_dashboard_counters: qb({ data: [COUNTER_ROW] }),
    admin_dashboard_downloads_month_top: qb({
      data: [{ document_id: "doc-1", title: "Fire Checklist", downloads: 42 }],
    }),
    article_comments: qb({
      data: [
        {
          id: "ac-1",
          body: "A".repeat(100),
          created_at: "2026-12-20T10:00:00Z",
          profiles: { display_name: "Nimal" },
        },
      ],
    }),
    video_comments: qb({ data: [] }),
    documents: qb({ data: [{ id: "doc-1", title: "Fire Checklist", purchase_count: 42 }] }),
    articles: qb({ data: [{ id: "art-1", title: "Scaffolding", view_count: 900 }] }),
    videos: qb({ data: [{ id: "vid-1", title: "PPE Basics" }] }),
    ...overrides,
  };
  const only = (allowed: readonly string[]) => (table: string) =>
    allowed.includes(table)
      ? builders[table]
      : qb({ error: { message: `wrong client for ${table}` } });
  mockFrom.mockImplementation(only(PLAIN_TABLES));
  mockServiceRoleFrom.mockImplementation(only(VIEWS));
  return builders;
}

function callsOf(builder: Builder) {
  return builder.calls as Array<[string, unknown[]]>;
}

async function okDashboard() {
  const res = await getAdminDashboard();
  if (!res.ok) throw new Error(`expected ok, got ${res.code}`);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.mocked(getSuperAdminIds).mockResolvedValue(["11111111-1111-1111-1111-111111111111"]);
  mockCountComments.mockResolvedValue({ count: 4, oldestAt: "2026-12-01T00:00:00Z" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── §8.5 access table — one test per row ─────────────────────────────────────

describe("§8.5 access: the data layer decides, one case per role", () => {
  it("Super Admin gets the full result", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: staffUser("super_admin") } as never);
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.months).toHaveLength(12);
    expect(res.publishedDocuments).toBe(28);
  });

  it("Admin gets the full result", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: staffUser("admin") } as never);
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.months).toHaveLength(12);
    expect(res.publishedArticles).toBe(17);
  });

  it("Editor is refused with not_allowed and runs no query", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" } as never);
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res).toEqual({ ok: false, code: "not_allowed" });
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockServiceRoleFrom).not.toHaveBeenCalled();
  });

  it("another staff role is refused with not_allowed", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" } as never);
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res).toEqual({ ok: false, code: "not_allowed" });
  });

  it("a signed-in customer is refused with not_allowed", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" } as never);
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res).toEqual({ ok: false, code: "not_allowed" });
  });

  it("a signed-out visitor gets the existing unauthenticated code, not a crash", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "unauthenticated" } as never);
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res).toEqual({ ok: false, code: "unauthenticated" });
  });

  it("gates on dashboard.view before anything else", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" } as never);
    wireHappyPath();
    await getAdminDashboard();
    expect(mockRequireStaff).toHaveBeenCalledWith("dashboard.view");
  });

  it("propagates mfa_required as its own code, not as a denial", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "mfa_required" } as never);
    wireHappyPath();
    expect(await getAdminDashboard()).toEqual({ ok: false, code: "mfa_required" });
  });

  it("propagates reauth_required as its own code, not as a denial", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "reauth_required" } as never);
    wireHappyPath();
    expect(await getAdminDashboard()).toEqual({ ok: false, code: "reauth_required" });
  });
});

// ─── §5.1 the money rule ──────────────────────────────────────────────────────

describe("§5.1 money rule", () => {
  beforeEach(() => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: staffUser("admin") } as never);
  });

  it("takes money and order counts from the aggregate view, not from order rows", async () => {
    wireHappyPath();
    await getAdminDashboard();
    expect(mockServiceRoleFrom).toHaveBeenCalledWith("admin_dashboard_monthly");
    // No query may read the orders table directly — that would grow with the table.
    expect(mockFrom).not.toHaveBeenCalledWith("orders");
    expect(mockServiceRoleFrom).not.toHaveBeenCalledWith("orders");
  });

  it("this month's figures are the last point of the rolling window", async () => {
    const rows = monthlyRows();
    wireHappyPath({ admin_dashboard_monthly: qb({ data: rows }) });
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const last = rows[rows.length - 1];
    expect(res.grossCentsThisMonth).toBe(last.gross_cents);
    expect(res.paidOrdersThisMonth).toBe(last.paid_orders);
    expect(res.usersTotal).toBe(last.users_total);
  });
});

// ─── §8.1 shape rules ─────────────────────────────────────────────────────────

describe("§8.1 result shape", () => {
  beforeEach(() => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: staffUser("admin") } as never);
  });

  it("never caches", async () => {
    wireHappyPath();
    await getAdminDashboard();
    expect(unstable_noStore).toHaveBeenCalled();
  });

  it("takes the 12 months from the view rows, not from the app-server clock", async () => {
    const rows = monthlyRows();
    // The database answered in December; the app server has already rolled into January.
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    wireHappyPath({ admin_dashboard_monthly: qb({ data: rows }) });
    const res = await okDashboard();
    expect(res.months.map((m) => m.monthStart)).toEqual(rows.map((r) => r.month_start));
    expect(res.grossCentsThisMonth).toBe(12000);
    expect(res.paidOrdersThisMonth).toBe(12);
    expect(res.usersTotal).toBe(112);
  });

  it("labels a window that crosses a year boundary", async () => {
    vi.setSystemTime(new Date("2027-01-15T08:00:00Z"));
    wireHappyPath();
    const res = await okDashboard();
    expect(res.months[0].monthStart).toBe("2026-02-01");
    expect(res.months[0].label).toMatch(/Feb.*26/);
    expect(res.months[11].monthStart).toBe("2027-01-01");
    expect(res.months[11].label).toMatch(/Jan.*27/);
  });

  it("months are in calendar order, oldest first", async () => {
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const starts = res.months.map((m) => m.monthStart);
    expect([...starts].sort()).toEqual(starts);
  });

  it("reuses the Today pending-comment count so the badge cannot disagree", async () => {
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(mockCountComments).toHaveBeenCalled();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.pendingComments).toBe(4);
  });

  it.each(["article_comments", "video_comments"])(
    "previews only pending, non-super-admin rows of %s, newest 5",
    async (table) => {
      const builders = wireHappyPath();
      await getAdminDashboard();
      const calls = callsOf(builders[table]);
      expect(calls).toContainEqual(["eq", ["status", "pending"]]);
      expect(calls).toContainEqual([
        "not",
        ["user_id", "in", "(11111111-1111-1111-1111-111111111111)"],
      ]);
      expect(calls).toContainEqual(["order", ["created_at", { ascending: false }]]);
      expect(calls).toContainEqual(["limit", [5]]);
    }
  );

  it.each([
    ["documents", "purchase_count"],
    ["articles", "view_count"],
    ["videos", "published_at"],
  ])("previews only live published %s, ordered by %s descending", async (table, column) => {
    const builders = wireHappyPath();
    await getAdminDashboard();
    const calls = callsOf(builders[table]);
    expect(calls).toContainEqual(["eq", ["status", "published"]]);
    expect(calls).toContainEqual(["is", ["deleted_at", null]]);
    expect(calls).toContainEqual(["lte", ["published_at", NOW.toISOString()]]);
    expect(calls).toContainEqual(["order", [column, { ascending: false }]]);
    expect(calls).toContainEqual(["limit", [5]]);
  });

  it.each(VIEWS)("reads %s through the service-role client only", async (view) => {
    wireHappyPath();
    await getAdminDashboard();
    expect(mockServiceRoleFrom).toHaveBeenCalledWith(view);
    expect(mockFrom).not.toHaveBeenCalledWith(view);
  });

  it.each(PLAIN_TABLES)("reads %s through the session client, so RLS applies", async (table) => {
    wireHappyPath();
    await getAdminDashboard();
    expect(mockFrom).toHaveBeenCalledWith(table);
    expect(mockServiceRoleFrom).not.toHaveBeenCalledWith(table);
  });

  it("truncates comment bodies to 60 characters with an ellipsis", async () => {
    wireHappyPath();
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const detail = res.commentPreview[0]?.detail ?? "";
    expect(detail.length).toBeLessThanOrEqual(61);
    expect(detail.endsWith("…")).toBe(true);
  });

  it.each([
    ["an emoji sequence", "👨‍👩‍👧"],
    ["a Sinhala letter with vowel sign", "කො"],
    ["a Sinhala joined conjunct", "ක්\u200Dර"],
  ])("never cuts %s in half", async (_name, cluster) => {
    const lead = "a".repeat(59);
    wireHappyPath({
      article_comments: qb({
        data: [{ id: "ac-1", body: `${lead}${cluster}tail`, created_at: "2026-12-20T10:00:00Z", profiles: null }],
      }),
    });
    const res = await okDashboard();
    expect(res.commentPreview[0].detail).toBe(`${lead}${cluster}…`);
  });

  it("keeps short comment bodies whole", async () => {
    wireHappyPath({
      article_comments: qb({
        data: [{ id: "ac-1", body: "Great", created_at: "2026-12-20T10:00:00Z", profiles: { display_name: "Nimal" } }],
      }),
    });
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.commentPreview[0].detail).toBe("Great");
  });

  it("merges article and video comments newest first and caps the preview at 5", async () => {
    const mk = (id: string, at: string) => ({
      id,
      body: "x",
      created_at: at,
      profiles: { display_name: id },
    });
    wireHappyPath({
      article_comments: qb({
        data: [mk("a1", "2026-12-20T10:00:00Z"), mk("a2", "2026-12-18T10:00:00Z"), mk("a3", "2026-12-10T10:00:00Z")],
      }),
      video_comments: qb({
        data: [mk("v1", "2026-12-19T10:00:00Z"), mk("v2", "2026-12-17T10:00:00Z"), mk("v3", "2026-12-11T10:00:00Z")],
      }),
    });
    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.commentPreview).toHaveLength(5);
    // Newest first across both tables; a3 (Dec 10) falls outside the top five.
    expect(res.commentPreview.map((l) => l.label)).toEqual(["a1", "v1", "a2", "v2", "v3"]);
  });
});

// ─── Edge case: brand-new site ────────────────────────────────────────────────

describe("edge case: a brand-new site with no data", () => {
  beforeEach(() => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: staffUser("admin") } as never);
    mockCountComments.mockResolvedValue({ count: 0, oldestAt: null });
  });

  it("returns zeros and empty previews, not an error", async () => {
    wireHappyPath({
      admin_dashboard_monthly: qb({ data: zeroMonthlyRows() }),
      admin_dashboard_counters: qb({ data: [ZERO_COUNTER_ROW] }),
      admin_dashboard_downloads_month_top: qb({ data: [] }),
      article_comments: qb({ data: [] }),
      documents: qb({ data: [] }),
      articles: qb({ data: [] }),
      videos: qb({ data: [] }),
    });

    const res = await getAdminDashboard();
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.months).toHaveLength(12);
    expect(res.months.every((m) => m.grossCents === 0 && m.paidOrders === 0 && m.usersTotal === 0)).toBe(true);
    expect(res.grossCentsThisMonth).toBe(0);
    expect(res.paidOrdersThisMonth).toBe(0);
    expect(res.usersTotal).toBe(0);
    expect(res.pendingComments).toBe(0);
    expect(res.publishedDocuments).toBe(0);
    expect(res.publishedArticles).toBe(0);
    expect(res.publishedVideos).toBe(0);
    expect(res.downloadsThisMonth).toBe(0);
    expect(res.commentPreview).toEqual([]);
    expect(res.topDocuments).toEqual([]);
    expect(res.topDownloads).toEqual([]);
    expect(res.topArticles).toEqual([]);
    expect(res.recentVideos).toEqual([]);
  });
});

// ─── Failures: never show a made-up figure ────────────────────────────────────

describe("query failures", () => {
  beforeEach(() => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: staffUser("admin") } as never);
  });

  it.each(VIEWS)("fails the page when %s errors, instead of reporting zero", async (view) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    wireHappyPath({ [view]: qb({ error: { message: "boom" } }) });
    expect(await getAdminDashboard()).toEqual({ ok: false, code: "unknown" });
    expect(log).toHaveBeenCalled();
  });

  it.each(["admin_dashboard_monthly", "admin_dashboard_counters"])(
    "fails the page when %s returns no rows, which the view can never do",
    async (view) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      wireHappyPath({ [view]: qb({ data: [] }) });
      expect(await getAdminDashboard()).toEqual({ ok: false, code: "unknown" });
    }
  );

  it.each([
    ["documents", "topDocuments"],
    ["articles", "topArticles"],
    ["videos", "recentVideos"],
    ["article_comments", "commentPreview"],
    ["video_comments", "commentPreview"],
  ] as const)("a failed %s preview is logged and leaves the figures intact", async (table, field) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    wireHappyPath({ [table]: qb({ error: { message: "boom" } }) });
    const res = await okDashboard();
    if (table !== "video_comments") expect(res[field]).toEqual([]);
    expect(res.grossCentsThisMonth).toBe(12000);
    expect(res.publishedDocuments).toBe(28);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(table), { message: "boom" });
  });
});
