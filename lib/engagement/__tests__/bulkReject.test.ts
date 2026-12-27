// S-051 / L-010: bulkRejectComments — both comment tables.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ checkAdminWriteLimit: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));
vi.mock("@/lib/cache/purge", () => ({ purgeArticle: vi.fn(), purgeVideo: vi.fn() }));
vi.mock("@/lib/admin/today", () => ({ getSuperAdminIdsStrict: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { checkAdminWriteLimit } from "@/lib/ratelimit";
import { writeAuditRow } from "@/lib/audit/index";
import { purgeArticle, purgeVideo } from "@/lib/cache/purge";
import { getSuperAdminIdsStrict } from "@/lib/admin/today";
import { bulkRejectComments } from "@/lib/engagement/actions/bulkRejectComments";
import { fakeSupabase, type Reply } from "./helpers/fakeSupabase";

const STAFF_USER = { id: "7765b438-c85d-4489-8687-62317a39110f", claimedRole: "admin" as const };
const ART_1 = "52e62569-331f-4656-bde7-adcacabe5696";
const ART_2 = "07be518e-a9f9-42c5-85c6-754a2e6f415b";
const VID_1 = "c041b707-38ed-4695-bf71-52f9e0efc43b";
const VID_2 = "0710bdf0-2da9-4544-96c4-309b9827cafb";
const ARTICLE_ID = "b7a8fb35-b9c5-4f1a-bb6a-cad9648fe00a";
const VIDEO_ID = "1d7c056f-9d90-4330-96af-57487502ff8c";

const art = (id: string) => ({ id, contentType: "article" });
const vid = (id: string) => ({ id, contentType: "video" });
const artRow = (id: string) => ({ id, article_id: ARTICLE_ID });
const vidRow = (id: string) => ({ id, video_id: VIDEO_ID });
const dbError = { error: { code: "XX000", message: "boom" } };

/** `article` / `video` are what each guarded UPDATE returns (only rows still pending). */
function setup(opts: { article?: Reply; video?: Reply } = {}) {
  const fake = fakeSupabase((q) =>
    q.table === "article_comments"
      ? (opts.article ?? { data: [artRow(ART_1), artRow(ART_2)] })
      : (opts.video ?? { data: [vidRow(VID_1), vidRow(VID_2)] })
  );
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(fake.client as never);
  return fake;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: STAFF_USER } as never);
  vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: true } as never);
  vi.mocked(writeAuditRow).mockResolvedValue(undefined);
  vi.mocked(purgeArticle).mockResolvedValue({ ok: true });
  vi.mocked(purgeVideo).mockResolvedValue({ ok: true });
  vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([]);
});

describe("bulkRejectComments", () => {
  it("mixed bulk: one pending-guarded UPDATE per table, audit and purge", async () => {
    const fake = setup();
    const result = await bulkRejectComments([art(ART_1), vid(VID_1), art(ART_2), vid(VID_2)]);
    expect(result).toEqual({ ok: true, rejected: [ART_1, ART_2, VID_1, VID_2], skipped: [] });

    expect(fake.queries.map((q) => [q.table, q.op, q.select])).toEqual([
      ["article_comments", "update", "id, article_id"],
      ["video_comments", "update", "id, video_id"],
    ]);
    expect(fake.queries[0].calls).toEqual([
      ["in", "id", [ART_1, ART_2]],
      ["eq", "status", "pending"],
    ]);
    expect(fake.queries[1].calls).toEqual([
      ["in", "id", [VID_1, VID_2]],
      ["eq", "status", "pending"],
    ]);
    for (const q of fake.queries) {
      expect(q.values).toEqual({
        status: "rejected",
        moderated_by: STAFF_USER.id,
        moderated_at: expect.any(String),
      });
    }

    expect(writeAuditRow).toHaveBeenCalledTimes(4);
    expect(writeAuditRow).toHaveBeenCalledWith({
      action: "comment.reject",
      actorId: STAFF_USER.id,
      entityType: "comment",
      entityId: VID_1,
      after: { status: "rejected", contentType: "video", contentId: VIDEO_ID },
    });
    // two comments on the same content purge it once
    expect(vi.mocked(purgeArticle).mock.calls).toEqual([[ARTICLE_ID, "publish", STAFF_USER.id]]);
    expect(vi.mocked(purgeVideo).mock.calls).toEqual([[VIDEO_ID, STAFF_USER.id]]);
  });

  it("race: a row approved meanwhile is skipped, not audited", async () => {
    setup({ article: { data: [artRow(ART_1)] }, video: { data: [] } });
    const result = await bulkRejectComments([art(ART_1), art(ART_2), vid(VID_1)]);
    expect(result).toEqual({ ok: true, rejected: [ART_1], skipped: [ART_2, VID_1] });
    expect(writeAuditRow).toHaveBeenCalledTimes(1);
    expect(purgeVideo).not.toHaveBeenCalled();
  });

  it("excludes Super Admin authors in both UPDATEs and reports their refs as skipped", async () => {
    const sa = "c041b707-38ed-4695-bf71-52f9e0efc000";
    vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([sa]);
    // The database leaves the Super Admin rows out of what it returns.
    const fake = setup({ article: { data: [artRow(ART_1)] }, video: { data: [] } });
    const result = await bulkRejectComments([art(ART_1), art(ART_2), vid(VID_1)]);
    expect(result).toEqual({ ok: true, rejected: [ART_1], skipped: [ART_2, VID_1] });
    const updates = fake.queries.filter((q) => q.op === "update");
    expect(updates).toHaveLength(2);
    for (const q of updates) {
      expect(q.op).toBe("update");
      expect(q.calls).toContainEqual(["not", "user_id", "in", `(${sa})`]);
    }
  });

  describe("a Super Admin's comment in the request", () => {
    const SA = "c041b707-38ed-4695-bf71-52f9e0efc000";
    const denied = (entityId: string, contentType: string) => ({
      action: "permission.denied",
      actorId: STAFF_USER.id,
      entityType: "comment",
      entityId,
      after: { permission: "comments.moderate", contentType },
    });

    /** ART_1 is rejected; ART_2 and VID_1 are Super Admin comments. */
    function setupDenied(lookup: Reply = {}) {
      vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([SA]);
      const fake = fakeSupabase((q) => {
        const isArticle = q.table === "article_comments";
        if (q.op === "update") return { data: isArticle ? [artRow(ART_1)] : [] };
        return { data: [{ id: isArticle ? ART_2 : VID_1 }], ...lookup };
      });
      vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(fake.client as never);
      return fake;
    }

    it("is skipped and audited as denied, one row each", async () => {
      const fake = setupDenied();
      const result = await bulkRejectComments([art(ART_1), art(ART_2), vid(VID_1)]);
      expect(result).toEqual({ ok: true, rejected: [ART_1], skipped: [ART_2, VID_1] });
      expect(writeAuditRow).toHaveBeenCalledTimes(3);
      expect(writeAuditRow).toHaveBeenCalledWith(denied(ART_2, "article"));
      expect(writeAuditRow).toHaveBeenCalledWith(denied(VID_1, "video"));
      // Only the skipped refs are looked up.
      expect(fake.queries.filter((q) => q.op === "select").map((q) => [q.table, q.calls])).toEqual([
        ["article_comments", [["in", "id", [ART_2]], ["in", "user_id", [SA]]]],
        ["video_comments", [["in", "id", [VID_1]], ["in", "user_id", [SA]]]],
      ]);
    });

    it("is audited even when the cache purge fails", async () => {
      setupDenied();
      vi.mocked(purgeArticle).mockResolvedValue({ ok: false } as never);
      expect(await bulkRejectComments([art(ART_1), art(ART_2)])).toEqual({ ok: false, code: "purge_failed" });
      expect(writeAuditRow).toHaveBeenCalledWith(denied(ART_2, "article"));
    });

    it("a failed lookup is logged and keeps the saved result", async () => {
      setupDenied({ data: null, ...dbError });
      const result = await bulkRejectComments([art(ART_1), art(ART_2)]);
      expect(result).toEqual({ ok: true, rejected: [ART_1], skipped: [ART_2] });
      expect(console.error).toHaveBeenCalledWith("[bulkRejectComments]", "denied lookup failed", {
        code: "XX000",
        actorId: STAFF_USER.id,
        contentType: "article",
        commentIds: [ART_2],
      });
    });

    it("nothing skipped means no extra query", async () => {
      const fake = setupDenied();
      await bulkRejectComments([art(ART_1)]);
      expect(fake.queries.map((q) => q.op)).toEqual(["update"]);
    });
  });

  it("an unreadable Super Admin list is unknown and nothing is written", async () => {
    vi.mocked(getSuperAdminIdsStrict).mockRejectedValue(new Error("down"));
    const fake = setup();
    expect(await bulkRejectComments([art(ART_1)])).toEqual({ ok: false, code: "unknown" });
    expect(fake.queries).toEqual([]);
  });

  it("duplicate refs are sent once per table", async () => {
    const fake = setup({ article: { data: [artRow(ART_1)] }, video: { data: [vidRow(VID_1)] } });
    const result = await bulkRejectComments([art(ART_1), vid(VID_1), art(ART_1), vid(VID_1)]);
    expect(result).toEqual({ ok: true, rejected: [ART_1, VID_1], skipped: [] });
    expect(fake.queries[0].calls[0]).toEqual(["in", "id", [ART_1]]);
    expect(fake.queries[1].calls[0]).toEqual(["in", "id", [VID_1]]);
  });

  it("the same id in both tables is counted once per table", async () => {
    setup({ article: { data: [artRow(ART_1)] }, video: { data: [] } });
    expect(await bulkRejectComments([art(ART_1), vid(ART_1)])).toEqual({
      ok: true,
      rejected: [ART_1],
      skipped: [ART_1],
    });
  });

  it("a failing audit write keeps the saved result and still purges", async () => {
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("audit down"));
    setup({ article: { data: [artRow(ART_1)] }, video: { data: [vidRow(VID_1)] } });
    expect(await bulkRejectComments([art(ART_1), vid(VID_1)])).toEqual({
      ok: true,
      rejected: [ART_1, VID_1],
      skipped: [],
    });
    expect(vi.mocked(console.error).mock.calls.map((c) => (c[2] as { entityId: string }).entityId)).toEqual([ART_1, VID_1]);
    expect(purgeArticle).toHaveBeenCalledTimes(1);
    expect(purgeVideo).toHaveBeenCalledTimes(1);
  });

  it("does not query a table that has no refs", async () => {
    const fake = setup();
    await bulkRejectComments([vid(VID_1)]);
    expect(fake.queries.map((q) => q.table)).toEqual(["video_comments"]);
  });

  it.each([
    ["article", { article: dbError }, VID_1, "video"],
    ["video", { video: dbError }, ART_1, "article"],
  ])("%s update failing: the other table's changes are still audited and purged", async (_t, opts, changed, type) => {
    setup({ article: { data: [artRow(ART_1)] }, video: { data: [vidRow(VID_1)] }, ...opts });
    const result = await bulkRejectComments([art(ART_1), vid(VID_1)]);
    expect(result).toEqual({ ok: false, code: "unknown" });
    expect(writeAuditRow).toHaveBeenCalledTimes(1);
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ entityId: changed }));
    expect(type === "video" ? purgeVideo : purgeArticle).toHaveBeenCalledTimes(1);
    expect(type === "video" ? purgeArticle : purgeVideo).not.toHaveBeenCalled();
  });

  it("one id in the seeded form (no RFC version digits) does not fail the request", async () => {
    const seeded = "02000031-0000-0000-0000-000000000001";
    setup({ article: { data: [artRow(ART_1), artRow(seeded)] } });
    const result = await bulkRejectComments([art(ART_1), art(seeded)]);
    expect(result).toEqual({ ok: true, rejected: [ART_1, seeded], skipped: [] });
  });

  it.each([
    ["101 refs", Array.from({ length: 101 }, () => art(ART_1))],
    ["no refs", []],
    ["bare ids", [ART_1]],
    ["missing contentType", [{ id: ART_1 }]],
  ])("%s is validation_failed and touches nothing", async (_name, input) => {
    const fake = setup();
    expect(await bulkRejectComments(input)).toEqual({ ok: false, code: "validation_failed" });
    expect(fake.queries).toEqual([]);
  });

  it("accepts exactly 100 refs", async () => {
    setup();
    const result = await bulkRejectComments(Array.from({ length: 100 }, () => art(ART_1)));
    expect(result.ok).toBe(true);
  });

  it("returns rate_limited when the write limit is exceeded", async () => {
    const fake = setup();
    vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: false, reason: "rate_limited" } as never);
    expect(await bulkRejectComments([art(ART_1)])).toEqual({ ok: false, code: "rate_limited" });
    expect(fake.queries).toEqual([]);
  });

  it.each([
    ["article", purgeArticle],
    ["video", purgeVideo],
  ])("returns purge_failed when the %s purge fails", async (_t, purge) => {
    setup();
    vi.mocked(purge).mockResolvedValue({ ok: false, code: "purge_failed" });
    expect(await bulkRejectComments([art(ART_1), vid(VID_1)])).toEqual({ ok: false, code: "purge_failed" });
  });
});
