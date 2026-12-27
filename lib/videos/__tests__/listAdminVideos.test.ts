// S-053: AC11 — listAdminVideos

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { listAdminVideos } from "@/lib/videos/actions/listAdminVideos";

const STAFF = { ok: true as const, user: { id: "staff-1", claimedRole: "admin" as const } };
const PAST = "2020-01-01T00:00:00Z";
const FUTURE = "2099-01-01T00:00:00Z";

function makeVideoRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "video-1",
    youtube_id: "dQw4w9WgXcQ",
    title: "Test Video",
    description: null,
    category_id: "cat-1",
    thumbnail_key: "thumbnails/test.jpg",
    thumbnail_source: "youtube_copy",
    locale: "en",
    status: "published",
    published_at: PAST,
    updated_at: "2026-01-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
    deleted_at: null,
    ...overrides,
  };
}

type Call = [string, ...unknown[]];
let calls: Call[] = [];

// Records every query-builder call, so the tests do not depend on call order.
function makeSupabase(rows: unknown[], error: unknown = null) {
  calls = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "is", "not", "eq", "gt", "lte", "ilike", "order", "range"]) {
    builder[m] = vi.fn((...args: unknown[]) => {
      calls.push([m, ...args]);
      return builder;
    });
  }
  builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows, error });
  return { from: vi.fn().mockReturnValue(builder) } as unknown as ReturnType<typeof createSupabaseServiceRoleClient>;
}

const callsOf = (method: string) => calls.filter((c) => c[0] === method).map((c) => c.slice(1));

beforeEach(() => {
  vi.mocked(requireStaff).mockResolvedValue(STAFF as never);
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase([makeVideoRow()]));
});

describe("listAdminVideos — AC11", () => {
  it("requires videos.* permission", async () => {
    await listAdminVideos({});
    expect(requireStaff).toHaveBeenCalledWith("videos.*");
  });

  it("returns not_allowed for missing permission", async () => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "not_allowed" } as never);
    const result = await listAdminVideos({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });

  it("returns 25 items per page", async () => {
    const rows = Array.from({ length: 26 }, (_, i) => makeVideoRow({ id: `v-${i}` }));
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase(rows));
    const result = await listAdminVideos({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.videos.length).toBeLessThanOrEqual(25);
  });

  it("sets hasMore = true when 26 rows returned", async () => {
    const rows = Array.from({ length: 26 }, (_, i) => makeVideoRow({ id: `v-${i}` }));
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase(rows));
    const result = await listAdminVideos({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.hasMore).toBe(true);
  });

  it("computes status=scheduled when published and published_at > now()", async () => {
    const rows = [makeVideoRow({ status: "published", published_at: FUTURE })];
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase(rows));
    const result = await listAdminVideos({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.videos[0].computedStatus).toBe("scheduled");
  });

  it("computes status=published when published and published_at <= now()", async () => {
    const result = await listAdminVideos({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.videos[0].computedStatus).toBe("published");
  });

  it("computes status=draft for draft rows", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase([makeVideoRow({ status: "draft", published_at: null })]));
    const result = await listAdminVideos({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.videos[0].computedStatus).toBe("draft");
  });

  it("returns ok:false code:unknown on DB error", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase([], { message: "PGRST" }));
    const result = await listAdminVideos({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("unknown");
  });
});

describe("listAdminVideos — L-011 B3", () => {
  const CAT_ID = "00000000-0000-4000-8000-000000000020";

  it.each([
    ["50%", "%50\\%%"],
    ["a_b", "%a\\_b%"],
    ["c:\\x", "%c:\\\\x%"],
    // PostgREST turns every * into % before SQL, so it cannot be backslash-escaped.
    ["a*b", "%a_b%"],
    ["  fire  ", "%fire%"],
  ])("searches the title for %j literally", async (search, pattern) => {
    const result = await listAdminVideos({ search });
    expect(result.ok).toBe(true);
    expect(callsOf("ilike")).toEqual([["title", pattern]]);
  });

  it("does not filter on a blank search", async () => {
    await listAdminVideos({ search: "   " });
    expect(callsOf("ilike")).toEqual([]);
  });

  it("refuses a search longer than 100 characters", async () => {
    const result = await listAdminVideos({ search: "a".repeat(101) });
    expect(result).toEqual({ ok: false, code: "unknown" });
  });

  it("filters by category", async () => {
    await listAdminVideos({ categoryId: CAT_ID });
    expect(callsOf("eq")).toContainEqual(["category_id", CAT_ID]);
  });

  it("refuses a category id that is not a uuid", async () => {
    const result = await listAdminVideos({ categoryId: "nope" });
    expect(result).toEqual({ ok: false, code: "unknown" });
  });

  it("hides soft-deleted videos by default", async () => {
    await listAdminVideos({});
    expect(callsOf("is")).toContainEqual(["deleted_at", null]);
    expect(callsOf("not")).toEqual([]);
  });

  it("shows only soft-deleted videos in the deleted view", async () => {
    await listAdminVideos({ deleted: true });
    expect(callsOf("not")).toContainEqual(["deleted_at", "is", null]);
    expect(callsOf("is")).not.toContainEqual(["deleted_at", null]);
  });

  it("published filter excludes scheduled videos", async () => {
    await listAdminVideos({ status: "published" });
    expect(callsOf("eq")).toContainEqual(["status", "published"]);
    expect(callsOf("lte")).toContainEqual(["published_at", expect.any(String)]);
  });

  it("orders by last change, then id as a tie-break", async () => {
    await listAdminVideos({});
    expect(callsOf("order")).toEqual([
      ["updated_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
  });

  it("asks for page 2 as rows 25 to 50", async () => {
    await listAdminVideos({ page: 2 });
    expect(callsOf("range")).toEqual([[25, 50]]);
  });

  it("returns the category name and never asks for a count", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      makeSupabase([makeVideoRow({ categories: { name: "Fire Safety" } })])
    );
    const result = await listAdminVideos({});
    expect(result.ok && result.videos[0].categoryName).toBe("Fire Safety");
    const [columns, options] = callsOf("select")[0];
    expect(columns).toContain("categories");
    expect(options).toBeUndefined();
  });

  it("returns categoryName null when the video has no category", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      makeSupabase([makeVideoRow({ category_id: null, categories: null })])
    );
    const result = await listAdminVideos({});
    expect(result.ok && result.videos[0].categoryName).toBeNull();
  });
});

describe("listAdminVideos — L-011: status filters", () => {
  const NOW = "2026-12-26T10:00:00.000Z";

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => vi.useRealTimers());

  it.each(["draft", "hidden"] as const)("%s filters on status only", async (status) => {
    await listAdminVideos({ status });
    expect(callsOf("eq")).toEqual([["status", status]]);
    expect(callsOf("gt")).toEqual([]);
    expect(callsOf("lte")).toEqual([]);
  });

  it("scheduled means published with a publish time after now", async () => {
    await listAdminVideos({ status: "scheduled" });
    expect(callsOf("eq")).toEqual([["status", "published"]]);
    expect(callsOf("gt")).toEqual([["published_at", NOW]]);
    expect(callsOf("lte")).toEqual([]);
  });
});
