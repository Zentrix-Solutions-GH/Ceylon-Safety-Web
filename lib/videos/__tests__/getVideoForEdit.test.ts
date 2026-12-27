// L-011 B4 — getVideoForEdit

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { getVideoForEdit } from "@/lib/videos/actions/getVideoForEdit";
import { fakeVideoTable } from "./fakeVideoTable";

const VIDEO_ID = "00000000-0000-4000-8000-000000000030";
const DB_TIMESTAMP = "2026-12-25T13:13:43.567446+00:00";

const ROW = {
  id: VIDEO_ID,
  youtube_id: "dQw4w9WgXcQ",
  title: "Test Video",
  description: null,
  category_id: "00000000-0000-4000-8000-000000000020",
  thumbnail_key: "thumbnails/test.jpg",
  thumbnail_source: "youtube_copy",
  locale: "en",
  status: "published",
  published_at: "2099-01-01T00:00:00+00:00",
  updated_at: DB_TIMESTAMP,
  created_at: DB_TIMESTAMP,
  deleted_at: null as string | null,
};

type Ref = { articleId: string; refType: string; refId: string; articleDeleted: boolean };

const ref = (articleId: string, over: Partial<Ref> = {}): Ref => ({
  articleId,
  refType: "video",
  refId: VIDEO_ID,
  articleDeleted: false,
  ...over,
});

// The count query is answered from `refs`, applying only the filters it was given,
// so a missing filter changes the count.
function setup(row: typeof ROW | (typeof ROW)[] | null, refs: Ref[] = [], refsError: unknown = null) {
  const videos = fakeVideoTable(row);
  const columns: Record<string, (r: Ref) => unknown> = {
    "article_refs.ref_type": (r) => r.refType,
    "article_refs.ref_id": (r) => r.refId,
    deleted_at: (r) => (r.articleDeleted ? DB_TIMESTAMP : null),
  };
  const selects: unknown[][] = [];

  function articlesQuery() {
    const filters: ((r: Ref) => boolean)[] = [];
    const filter = (column: string, value: unknown) => {
      const read = columns[column];
      if (!read) throw new Error(`unexpected filter: ${column}`);
      filters.push((r) => read(r) === value);
      return builder;
    };
    const builder = {
      select: (...args: unknown[]) => {
        selects.push(args);
        return builder;
      },
      eq: filter,
      is: filter,
      then: (resolve: (v: unknown) => unknown) => {
        if (refsError) return resolve({ data: null, count: null, error: refsError });
        const matched = refs.filter((r) => filters.every((f) => f(r)));
        return resolve({ data: null, count: new Set(matched.map((r) => r.articleId)).size, error: null });
      },
    };
    return builder;
  }

  const from = vi.fn((table: string) => {
    if (table === "videos") return (videos.client.from as (t: string) => unknown)(table);
    if (table === "articles") return articlesQuery();
    throw new Error(`unexpected table: ${table}`);
  });
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({ from } as never);
  return { from, selects };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: { id: "staff-1" } } as never);
});

describe("getVideoForEdit — L-011 B4", () => {
  it("requires videos.*", async () => {
    setup(ROW);
    await getVideoForEdit(VIDEO_ID);
    expect(requireStaff).toHaveBeenCalledWith("videos.*");
  });

  it("returns not_found for a bad uuid without querying", async () => {
    const { from } = setup(ROW);
    expect(await getVideoForEdit("not-a-uuid")).toEqual({ ok: false, code: "not_found" });
    expect(from).not.toHaveBeenCalled();
  });

  it("returns not_found for a missing video", async () => {
    setup(null);
    expect(await getVideoForEdit(VIDEO_ID)).toEqual({ ok: false, code: "not_found" });
  });

  it("returns not_found for a soft-deleted video", async () => {
    setup({ ...ROW, deleted_at: DB_TIMESTAMP });
    expect(await getVideoForEdit(VIDEO_ID)).toEqual({ ok: false, code: "not_found" });
  });

  it("returns the video with its computed status and exact updatedAt", async () => {
    setup(ROW);
    const result = await getVideoForEdit(VIDEO_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.video.id).toBe(VIDEO_ID);
    expect(result.video.computedStatus).toBe("scheduled");
    expect(result.video.updatedAt).toBe(DB_TIMESTAMP);
    expect(result.articleCount).toBe(0);
  });

  it("returns the requested video when others exist", async () => {
    const other = { ...ROW, id: "00000000-0000-4000-8000-000000000031", title: "Other video" };
    setup([other, ROW]);
    expect(await getVideoForEdit(VIDEO_ID)).toMatchObject({ ok: true, video: { id: VIDEO_ID, title: "Test Video" } });
    setup([other]);
    expect(await getVideoForEdit(VIDEO_ID)).toEqual({ ok: false, code: "not_found" });
  });

  it("accepts a dev-seed id that is not an RFC 4122 uuid", async () => {
    const id = "02000040-0000-0000-0000-000000000001";
    setup({ ...ROW, id });
    expect((await getVideoForEdit(id)).ok).toBe(true);
  });

  it("counts each live article using this video once", async () => {
    const { selects } = setup(ROW, [
      ref("a1"),
      ref("a1"),
      ref("a2"),
      ref("deleted-article", { articleDeleted: true }),
      ref("other-video", { refId: "00000000-0000-4000-8000-000000000099" }),
      ref("document-with-same-id", { refType: "document" }),
    ]);
    const result = await getVideoForEdit(VIDEO_ID);
    expect(result.ok && result.articleCount).toBe(2);
    // !inner makes the ref filters restrict the counted articles
    expect(selects).toEqual([["id, article_refs!inner(ref_id)", { count: "exact", head: true }]]);
  });

  it("returns articleCount null when the count fails", async () => {
    setup(ROW, [], { message: "boom" });
    const result = await getVideoForEdit(VIDEO_ID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.articleCount).toBeNull();
  });
});
