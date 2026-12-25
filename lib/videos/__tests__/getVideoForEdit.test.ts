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

// Answers either way of counting: rows from article_refs, or a count on articles.
function setup(row: typeof ROW | null, refs: Ref[] = [], refsError: unknown = null) {
  const videos = fakeVideoTable(row);
  const live = () => refs.filter((r) => r.refType === "video" && r.refId === VIDEO_ID && !r.articleDeleted);

  function refsQuery(table: string) {
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is"]) builder[m] = () => builder;
    builder.then = (resolve: (v: unknown) => unknown) => {
      if (refsError) return resolve({ data: null, count: null, error: refsError });
      const distinct = new Set(live().map((r) => r.articleId)).size;
      return resolve(
        table === "articles"
          ? { data: null, count: distinct, error: null }
          : { data: live().map((r) => ({ article_id: r.articleId })), count: live().length, error: null }
      );
    };
    return builder;
  }

  const from = vi.fn((table: string) =>
    table === "videos" ? (videos.client.from as (t: string) => unknown)(table) : refsQuery(table)
  );
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({ from } as never);
  return { from };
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

  it("accepts a dev-seed id that is not an RFC 4122 uuid", async () => {
    const id = "02000040-0000-0000-0000-000000000001";
    setup({ ...ROW, id });
    expect((await getVideoForEdit(id)).ok).toBe(true);
  });

  it("counts each live article once", async () => {
    setup(ROW, [ref("a1"), ref("a1"), ref("a2"), ref("a3", { articleDeleted: true })]);
    const result = await getVideoForEdit(VIDEO_ID);
    expect(result.ok && result.articleCount).toBe(2);
  });

  it("returns articleCount null when the count fails", async () => {
    setup(ROW, [], { message: "boom" });
    const result = await getVideoForEdit(VIDEO_ID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.articleCount).toBeNull();
  });
});
