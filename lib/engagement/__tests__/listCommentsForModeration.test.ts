// S-051: listCommentsForModeration — AC1

import { describe, it, expect, vi, beforeEach } from "vitest";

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
vi.mock("next/cache", () => ({
  unstable_noStore: vi.fn(),
}));
vi.mock("@/lib/audit/index", () => ({
  writeAuditRow: vi.fn(),
}));
vi.mock("@/lib/admin/super-admin", () => ({
  getSuperAdminIds: vi.fn(),
}));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { writeAuditRow } from "@/lib/audit/index";
import { getSuperAdminIds } from "@/lib/admin/super-admin";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";

const STAFF_USER = { id: "staff-1", claimedRole: "admin" as const };

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cmt-1",
    body: "Great article",
    status: "pending",
    created_at: "2026-10-01T10:00:00Z",
    article_id: "art-uuid-1",
    profiles: { display_name: "Alice", deleted_at: null },
    writer_suspended: false,
    articles: { title: "Fire Safety", slug: "fire-safety" },
    moderator: null,
    moderated_at: null,
    ...overrides,
  };
}

/**
 * makeChain sets up the service-role client mock for the 2-query pattern:
 *   call 1: article_comments → articleRows
 *   call 2: video_comments → empty
 * getSuperAdminIds is mocked separately (returns [] by default in beforeEach).
 */
function makeChain(articleRows: unknown[]) {
  const chain: Record<string, unknown> = {};
  const methods = ["from", "select", "eq", "order", "lt", "or", "gt", "lte", "gte", "is", "neq", "not", "in"];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnThis();
  }
  let callCount = 0;
  chain.range = vi.fn().mockImplementation(() => {
    callCount++;
    if (callCount === 1) return Promise.resolve({ data: articleRows, error: null }); // article_comments
    return Promise.resolve({ data: [], error: null }); // video_comments
  });
  (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(chain);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
  (writeAuditRow as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (getSuperAdminIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);
});

describe("listCommentsForModeration", () => {
  it("AC1: requires comments.moderate permission and writes audit row", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: false, code: "not_allowed" });
    makeChain([]);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
    expect(writeAuditRow).toHaveBeenCalledWith(
      expect.objectContaining({ action: "permission.denied" })
    );
  });

  it("AC1: returns validation_failed for invalid state", async () => {
    makeChain([]);
    const result = await listCommentsForModeration({ state: "bogus" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
  });

  it("AC1: returns pending comments oldest first by default", async () => {
    const rows = [makeRow(), makeRow({ id: "cmt-2", created_at: "2026-10-02T10:00:00Z" })];
    makeChain(rows);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(2);
      expect(result.comments[0].id).toBe("cmt-1");
    }
  });

  it("AC1: maps writerSuspended flag", async () => {
    makeChain([makeRow({ writer_suspended: true })]);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.comments[0].writerSuspended).toBe(true);
  });

  it("AC1: includes moderator name and time for decided comments", async () => {
    const row = makeRow({
      status: "approved",
      moderator: { display_name: "Bob" },
      moderated_at: "2026-10-01T12:00:00Z",
    });
    makeChain([row]);
    const result = await listCommentsForModeration({ state: "approved" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments[0].moderatorName).toBe("Bob");
      expect(result.comments[0].moderatedAt).toBe("2026-10-01T12:00:00Z");
    }
  });

  it("AC1: moderatorName is null when moderator profile was anonymised (EC8)", async () => {
    const row = makeRow({
      status: "rejected",
      moderator: null,
      moderated_at: "2026-10-01T12:00:00Z",
    });
    makeChain([row]);
    const result = await listCommentsForModeration({ state: "rejected" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.comments[0].moderatorName).toBeNull();
  });

  it("AC1: returns 25 comments when 26 article rows exist (pagination slices merged result)", async () => {
    // The action merges article + video rows and slices to PAGE_SIZE.
    // With 26 article rows and 0 video rows, result should have 25 comments.
    // NOTE: nextCursor is always null (cross-table cursor pagination is a TODO).
    const rows = Array.from({ length: 26 }, (_, i) =>
      makeRow({ id: `cmt-${i}`, created_at: `2026-10-${String(i + 1).padStart(2, "0")}T10:00:00Z` })
    );
    makeChain(rows);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(25);
    }
  });

  it("AC1: nextCursor is null (cross-table cursor pagination is a TODO)", async () => {
    makeChain([makeRow()]);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.nextCursor).toBeNull();
  });

  it("EC5: anonymised writer (profiles null) shows 'Deleted user'", async () => {
    makeChain([makeRow({ profiles: null })]);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.comments[0].writerDisplayName).toBe("Deleted user");
  });

  it("EC3: comment on a deleted article (articles null) still appears with empty contentTitle and contentSlug", async () => {
    makeChain([makeRow({ articles: null })]);
    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(1);
      expect(result.comments[0].contentTitle).toBe("");
      expect(result.comments[0].contentSlug).toBe("");
      expect(result.comments[0].contentType).toBe("article");
    }
  });

  // ── L-010: new tests (all should FAIL until implementation is updated) ───────

  it("L-010: excludes super-admin's own pending comments", async () => {
    // getSuperAdminIds returns [saId]; the action passes that to .not("user_id","in",...)
    // The DB-side filtering is what actually excludes comments; we verify that the action
    // calls getSuperAdminIds and passes the exclusion. We simulate by having the article_comments
    // query return 0 rows (as the DB would after filtering) when SA IDs are non-empty.
    const saId = "sa-user-1";
    (getSuperAdminIds as ReturnType<typeof vi.fn>).mockResolvedValue([saId]);
    // article_comments returns 0 rows (SA excluded by DB); video_comments also 0
    makeChain([]);

    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(0);
      // Verify getSuperAdminIds was called
      expect(getSuperAdminIds).toHaveBeenCalledOnce();
    }
  });

  it("L-010: includes video comments in the pending list", async () => {
    const articleComment = makeRow({ id: "cmt-article-1" });
    const videoComment = {
      id: "cmt-video-1",
      body: "Great video",
      status: "pending",
      created_at: "2026-10-01T11:00:00Z",
      profiles: { display_name: "Bob", deleted_at: null },
      writer_suspended: false,
      videos: { title: "Fire Safety Video" },
      video_id: "vid-uuid-1",
      moderator: null,
      moderated_at: null,
    };

    const chain: Record<string, unknown> = {};
    const methods = ["from", "select", "eq", "order", "lt", "or", "gt", "lte", "gte", "is", "neq", "not", "in"];
    for (const m of methods) {
      chain[m] = vi.fn().mockReturnThis();
    }
    let rangeCallCount = 0;
    chain.range = vi.fn().mockImplementation(() => {
      rangeCallCount++;
      if (rangeCallCount === 1) return Promise.resolve({ data: [articleComment], error: null }); // article_comments
      return Promise.resolve({ data: [videoComment], error: null }); // video_comments
    });
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(chain);

    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(2);
    }
  });

  it("L-010: shows contentType=video for video comments", async () => {
    const videoComment = {
      id: "cmt-video-1",
      body: "Nice video",
      status: "pending",
      created_at: "2026-10-01T11:00:00Z",
      profiles: { display_name: "Carol", deleted_at: null },
      writer_suspended: false,
      videos: { title: "Safety Signs 101" },
      video_id: "vid-uuid-2",
      moderator: null,
      moderated_at: null,
    };

    const chain: Record<string, unknown> = {};
    const methods = ["from", "select", "eq", "order", "lt", "or", "gt", "lte", "gte", "is", "neq", "not", "in"];
    for (const m of methods) {
      chain[m] = vi.fn().mockReturnThis();
    }
    let rangeCallCount = 0;
    chain.range = vi.fn().mockImplementation(() => {
      rangeCallCount++;
      if (rangeCallCount === 1) return Promise.resolve({ data: [], error: null }); // article_comments
      return Promise.resolve({ data: [videoComment], error: null }); // video_comments
    });
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(chain);

    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(1);
      expect(result.comments[0].contentType).toBe("video");
      expect(result.comments[0].contentSlug).toBe("");
      expect(result.comments[0].contentId).toBe("vid-uuid-2");
    }
  });

  it("L-010: shows contentType=article for article comments", async () => {
    const articleComment = makeRow({ id: "cmt-article-99", article_id: "art-uuid-99" });
    makeChain([articleComment]);

    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments).toHaveLength(1);
      expect(result.comments[0].contentType).toBe("article");
      expect(result.comments[0].contentSlug).toBe("fire-safety");
      expect(result.comments[0].contentId).toBe("art-uuid-99");
    }
  });

  it("L-010: deleted article shows empty contentTitle", async () => {
    const articleComment = makeRow({ id: "cmt-article-del", articles: null, article_id: "art-uuid-del" });
    makeChain([articleComment]);

    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments[0].contentTitle).toBe("");
    }
  });

  it("L-010: deleted video shows empty contentTitle", async () => {
    const videoComment = {
      id: "cmt-video-del",
      body: "Gone video",
      status: "pending",
      created_at: "2026-10-01T11:00:00Z",
      profiles: { display_name: "Dave", deleted_at: null },
      writer_suspended: false,
      videos: null,
      video_id: "vid-uuid-del",
      moderator: null,
      moderated_at: null,
    };

    const chain: Record<string, unknown> = {};
    const methods = ["from", "select", "eq", "order", "lt", "or", "gt", "lte", "gte", "is", "neq", "not", "in"];
    for (const m of methods) {
      chain[m] = vi.fn().mockReturnThis();
    }
    let rangeCallCount = 0;
    chain.range = vi.fn().mockImplementation(() => {
      rangeCallCount++;
      if (rangeCallCount === 1) return Promise.resolve({ data: [], error: null }); // article_comments
      return Promise.resolve({ data: [videoComment], error: null }); // video_comments
    });
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(chain);

    const result = await listCommentsForModeration({ state: "pending" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comments[0].contentTitle).toBe("");
    }
  });
});
