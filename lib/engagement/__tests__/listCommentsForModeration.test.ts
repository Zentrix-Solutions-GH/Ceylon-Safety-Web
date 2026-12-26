// S-051 AC1 / L-010: listCommentsForModeration — merged article + video queue.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));
vi.mock("@/lib/admin/today", () => ({ getSuperAdminIdsStrict: vi.fn(), countPendingComments: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { getSuperAdminIdsStrict, countPendingComments } from "@/lib/admin/today";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { fakeSupabase, type Reply } from "./helpers/fakeSupabase";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (time: string) => `2026-10-01T${time}+00:00`;

function row(n: number, createdAt: string, extra: Record<string, unknown> = {}) {
  return {
    id: uuid(n),
    body: `Comment ${n}`,
    status: "pending",
    created_at: createdAt,
    moderated_at: null,
    profiles: { display_name: "Alice", status: "active", deleted_at: null },
    moderated_by: null,
    moderator: null,
    ...extra,
  };
}

const article = (extra: Record<string, unknown> = {}) => ({
  title: "Fire Safety",
  slug: "fire-safety",
  status: "published",
  published_at: at("00:00:00"),
  deleted_at: null,
  ...extra,
});

const artRow = (n: number, createdAt: string, extra: Record<string, unknown> = {}) =>
  row(n, createdAt, {
    article_id: "art-1",
    articles: article(),
    ...extra,
  });

const vidRow = (n: number, createdAt: string, extra: Record<string, unknown> = {}) =>
  row(n, createdAt, { video_id: "vid-1", videos: { title: "Ladders", deleted_at: null }, ...extra });

function setup(article: unknown[] | Reply = [], video: unknown[] | Reply = []) {
  const reply = (r: unknown[] | Reply): Reply => (Array.isArray(r) ? { data: r } : r);
  const fake = fakeSupabase((q) => reply(q.table === "article_comments" ? article : video));
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(fake.client as never);
  return fake;
}

async function list(input: Record<string, unknown> = { state: "pending" }) {
  const result = await listCommentsForModeration(input);
  if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: { id: uuid(99) } } as never);
  vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([]);
  vi.mocked(countPendingComments).mockResolvedValue({ count: 0, failed: false });
});

describe("queries", () => {
  it("asks both tables for real columns only", async () => {
    const fake = setup();
    await list();
    const clean = (s?: string) => s?.replace(/\s+/g, " ").trim();
    expect(fake.queries.map((q) => [q.table, clean(q.select)])).toEqual([
      [
        "article_comments",
        "id, body, status, created_at, moderated_by, moderated_at, article_id, profiles:user_id ( display_name, status, deleted_at ), articles:article_id ( title, slug, status, published_at, deleted_at ), moderator:moderated_by ( display_name )",
      ],
      [
        "video_comments",
        "id, body, status, created_at, moderated_by, moderated_at, video_id, profiles:user_id ( display_name, status, deleted_at ), videos:video_id ( title, deleted_at ), moderator:moderated_by ( display_name )",
      ],
    ]);
  });

  it.each(["pending", "approved", "rejected"])("%s: filters by status, newest first by (created_at, id), fetches 26", async (state) => {
    const fake = setup();
    await list({ state });
    for (const q of fake.queries) {
      expect(q.calls).toEqual([
        ["eq", "status", state],
        ["order", "created_at", { ascending: false }],
        ["order", "id", { ascending: false }],
        ["limit", 26],
      ]);
    }
    expect(fake.queries).toHaveLength(2);
  });

  it("applies the super-admin exclusion to both queries", async () => {
    vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([uuid(1), uuid(2)]);
    const fake = setup();
    await list();
    expect(fake.queries).toHaveLength(2);
    for (const q of fake.queries) {
      expect(q.calls).toContainEqual(["not", "user_id", "in", `(${uuid(1)},${uuid(2)})`]);
    }
  });

  it.each(["pending", "approved", "rejected"])("%s cursor: the same keyset filter on both tables, +00:00 microseconds kept", async (state) => {
    const createdAt = "2026-10-01T10:00:00.123456+00:00";
    const fake = setup();
    await list({ state, cursor: { createdAt, id: uuid(5) } });
    expect(fake.queries).toHaveLength(2);
    for (const q of fake.queries) {
      expect(q.calls).toContainEqual([
        "or",
        `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${uuid(5)})`,
      ]);
      // The OR alone cannot bound the index scan.
      expect(q.calls).toContainEqual(["lte", "created_at", createdAt]);
    }
  });

  it.each([
    ["bad state", { state: "deleted" }],
    ["cursor with a filter injection", { cursor: { createdAt: "x),status.eq.pending", id: uuid(1) } }],
    ["cursor with a bad id", { cursor: { createdAt: at("10:00:00"), id: "1" } }],
  ])("%s is validation_failed", async (_name, input) => {
    const fake = setup();
    expect(await listCommentsForModeration(input)).toEqual({ ok: false, code: "validation_failed" });
    expect(fake.queries).toEqual([]);
  });

  it.each(["article_comments", "video_comments"])("a failing %s query is unknown and logged without data", async (table) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = { data: null, error: { code: "42703", message: "no column" } };
    const ok = [artRow(1, at("10:00:00"))];
    setup(table === "article_comments" ? failed : ok, table === "video_comments" ? failed : []);
    expect(await listCommentsForModeration({})).toEqual({ ok: false, code: "unknown" });
    expect(log).toHaveBeenCalledWith(
      "[listCommentsForModeration]",
      expect.any(String),
      { code: "42703", message: "no column" }
    );
  });

  it("a thrown error is unknown and only its name is logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createSupabaseServiceRoleClient).mockImplementation(() => {
      throw new TypeError("private comment text");
    });
    expect(await listCommentsForModeration({})).toEqual({ ok: false, code: "unknown" });
    expect(log.mock.calls).toEqual([["[listCommentsForModeration]", "failed", { name: "TypeError" }]]);
  });
});

describe("mapping", () => {
  it("maps an article and a video comment", async () => {
    setup(
      [artRow(1, at("10:00:00"), { moderator: { display_name: "Bob" }, moderated_at: at("12:00:00") })],
      [vidRow(2, at("09:00:00"))]
    );
    const { comments } = await list();
    expect(comments).toEqual([
      {
        id: uuid(1),
        body: "Comment 1",
        status: "pending",
        contentType: "article",
        contentTitle: "Fire Safety",
        contentSlug: "fire-safety",
        contentId: "art-1",
        writerDisplayName: "Alice",
        writerSuspended: false,
        createdAt: at("10:00:00"),
        moderatorName: "Bob",
        moderatedAt: at("12:00:00"),
      },
      expect.objectContaining({
        contentType: "video",
        contentTitle: "Ladders",
        contentSlug: null,
        contentId: "vid-1",
        moderatorName: null,
        moderatedAt: null,
      }),
    ]);
  });

  it("soft-deleted or missing content has null title and slug", async () => {
    const gone = at("09:00:00");
    setup(
      [
        artRow(1, at("10:00:00"), { articles: article({ title: "Old", slug: "old", deleted_at: gone }) }),
        artRow(2, at("10:00:01"), { articles: null }),
      ],
      [vidRow(3, at("10:00:02"), { videos: { title: "Old", deleted_at: gone } })]
    );
    const { comments } = await list();
    expect(comments.map((c) => [c.contentTitle, c.contentSlug])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it.each([
    ["article", artRow],
    ["video", vidRow],
  ])("flags a suspended %s comment writer", async (type, make) => {
    const rows = [make(1, at("10:00:00"), { profiles: { display_name: "Sam", status: "suspended", deleted_at: null } })];
    setup(type === "article" ? rows : [], type === "video" ? rows : []);
    const { comments } = await list();
    expect(comments[0]).toMatchObject({ writerSuspended: true, writerDisplayName: "Sam" });
  });

  it.each([
    ["missing", null],
    ["deleted", { display_name: "X", status: "active", deleted_at: at("09:00:00") }],
    ["anonymised", { display_name: "X", status: "anonymised", deleted_at: null }],
  ])("a %s writer has no display name", async (_name, profiles) => {
    setup([artRow(1, at("10:00:00"), { profiles })]);
    const { comments } = await list();
    expect(comments[0]).toMatchObject({ writerDisplayName: null, writerSuspended: false });
  });
});

describe("merge and pagination", () => {
  // Same instant in both tables, plus fractions that a plain millisecond compare would tie.
  const early = at("10:00:00");
  const micro1 = at("10:00:00.000001");
  const micro2 = at("10:00:00.000002");

  it.each(["pending", "approved", "rejected"])("%s: newest first, microseconds respected, ties broken by id across tables", async (state) => {
    setup(
      [artRow(3, micro2), artRow(1, early)],
      [vidRow(4, micro1), vidRow(2, early)]
    );
    const { comments, nextCursor } = await list({ state });
    expect(comments.map((c) => c.id)).toEqual([uuid(3), uuid(4), uuid(2), uuid(1)]);
    expect(nextCursor).toBeNull();
  });

  it("returns 25 of the merged rows with the last returned row as cursor", async () => {
    const stamp = (i: number) => at(`10:00:${String(i).padStart(2, "0")}.123456`);
    setup(
      Array.from({ length: 13 }, (_, i) => artRow(2 * i, stamp(2 * i))),
      Array.from({ length: 13 }, (_, i) => vidRow(2 * i + 1, stamp(2 * i + 1)))
    );
    const { comments, nextCursor } = await list();
    expect(comments).toHaveLength(25);
    expect(nextCursor).toEqual({ createdAt: stamp(1), id: uuid(1) });
  });

  it("exactly 25 rows has no next page", async () => {
    setup(Array.from({ length: 25 }, (_, i) => artRow(i, at("10:00:00"))));
    const { comments, nextCursor } = await list();
    expect(comments).toHaveLength(25);
    expect(nextCursor).toBeNull();
  });
});

describe("article link, moderator name and pending count", () => {
  it.each([
    ["draft", { status: "draft", published_at: null }],
    ["unpublished", { status: "unpublished" }],
    ["scheduled", { published_at: "2999-01-01T00:00:00+00:00" }],
    ["without a publish time", { published_at: null }],
  ])("a %s article keeps its title but has no slug", async (_name, extra) => {
    setup([artRow(1, at("10:00:00"), { articles: article(extra) })]);
    const { comments } = await list();
    expect(comments[0]).toMatchObject({ contentTitle: "Fire Safety", contentSlug: null });
  });

  it.each([
    ["article", artRow],
    ["video", vidRow],
  ])("hides a Super Admin moderator's name on a %s comment, not others", async (type, make) => {
    vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([uuid(70)]);
    const rows = [
      make(1, at("10:00:00"), { moderated_by: uuid(70), moderator: { display_name: "Root" } }),
      make(2, at("10:00:01"), { moderated_by: uuid(71), moderator: { display_name: "Bob" } }),
    ];
    setup(type === "article" ? rows : [], type === "video" ? rows : []);
    const { comments } = await list();
    expect(comments.map((c) => c.moderatorName)).toEqual(["Bob", null]);
    expect(JSON.stringify(comments)).not.toContain("Root");
  });

  it("returns the pending count with the same Super Admin exclusion", async () => {
    vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([uuid(1)]);
    vi.mocked(countPendingComments).mockResolvedValue({ count: 7, failed: false });
    const fake = setup();
    expect((await list({ state: "approved" })).pendingCount).toBe(7);
    expect(countPendingComments).toHaveBeenCalledWith(expect.objectContaining({ from: fake.client.from }), [uuid(1)]);
  });

  it("pendingCount is null when the count failed", async () => {
    vi.mocked(countPendingComments).mockResolvedValue({ count: 3, failed: true });
    setup([artRow(1, at("10:00:00"))]);
    const result = await list();
    expect(result.pendingCount).toBeNull();
    expect(result.comments).toHaveLength(1);
  });

  it("no state asks for pending comments", async () => {
    const fake = setup();
    await list({});
    expect(fake.queries).toHaveLength(2);
    for (const q of fake.queries) expect(q.calls).toContainEqual(["eq", "status", "pending"]);
  });

  it("an unreadable Super Admin list is unknown, never an unfiltered list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getSuperAdminIdsStrict).mockRejectedValue(new Error("down"));
    const fake = setup([artRow(1, at("10:00:00"))]);
    expect(await listCommentsForModeration({})).toEqual({ ok: false, code: "unknown" });
    expect(fake.queries).toEqual([]);
  });
});

it.each(["approved", "rejected"])("%s: article and video rows carry that status", async (state) => {
  setup([artRow(1, at("10:00:00"), { status: state })], [vidRow(2, at("11:00:00"), { status: state })]);
  const { comments } = await list({ state });
  expect(comments.map((c) => [c.contentType, c.status]).sort()).toEqual([
    ["article", state],
    ["video", state],
  ]);
});
