// S-051 / L-010: moderateComment — both comment tables.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({
  checkAdminWriteLimit: vi.fn(),
  checkAdminDestructiveLimit: vi.fn(),
}));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));
vi.mock("@/lib/cache/purge", () => ({ purgeArticle: vi.fn(), purgeVideo: vi.fn() }));
vi.mock("@/lib/admin/today", () => ({ getSuperAdminIdsStrict: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { checkAdminWriteLimit, checkAdminDestructiveLimit } from "@/lib/ratelimit";
import { writeAuditRow } from "@/lib/audit/index";
import { purgeArticle, purgeVideo } from "@/lib/cache/purge";
import { getSuperAdminIdsStrict } from "@/lib/admin/today";
import { moderateComment } from "@/lib/engagement/actions/moderateComment";
import { fakeSupabase, type Reply } from "./helpers/fakeSupabase";

const STAFF_USER = { id: "7765b438-c85d-4489-8687-62317a39110f", claimedRole: "admin" as const };
const COMMENT_ID = "fb6706be-63c7-438f-a12c-c3ed2e38f16e";
const CONTENT_ID = "b7a8fb35-b9c5-4f1a-bb6a-cad9648fe00a";

const WRITER_ID = "c041b707-38ed-4695-bf71-52f9e0efc43b";

const CASES = [
  { contentType: "article" as const, table: "article_comments", fk: "article_id" },
  { contentType: "video" as const, table: "video_comments", fk: "video_id" },
];

function setup(opts: {
  status?: string | null;
  fk?: string;
  fetch?: Reply;
  write?: Reply;
} = {}) {
  const { status = "pending", fk = "article_id" } = opts;
  const fake = fakeSupabase((q) => {
    if (q.op === "select") {
      return (
        opts.fetch ?? {
          data: status === null ? null : { id: COMMENT_ID, status, user_id: WRITER_ID, [fk]: CONTENT_ID },
        }
      );
    }
    return opts.write ?? { data: [{ id: COMMENT_ID }] };
  });
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(fake.client as never);
  return fake;
}

const writes = (fake: ReturnType<typeof setup>) => fake.queries.filter((q) => q.op !== "select");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: STAFF_USER } as never);
  vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: true } as never);
  vi.mocked(checkAdminDestructiveLimit).mockResolvedValue({ ok: true } as never);
  vi.mocked(writeAuditRow).mockResolvedValue(undefined);
  vi.mocked(purgeArticle).mockResolvedValue({ ok: true });
  vi.mocked(purgeVideo).mockResolvedValue({ ok: true });
  vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([]);
});

describe.each(CASES)("moderateComment — $contentType comments", ({ contentType, table, fk }) => {
  const SEEN: Record<string, string> = { approve: "pending", reject: "pending", delete: "approved", restore: "rejected" };
  const run = (action: string, fromStatus = SEEN[action]) =>
    moderateComment({ id: COMMENT_ID, contentType, action, fromStatus });

  function expectPurged() {
    if (contentType === "article") {
      expect(purgeArticle).toHaveBeenCalledWith(CONTENT_ID, "publish", STAFF_USER.id);
      expect(purgeVideo).not.toHaveBeenCalled();
    } else {
      expect(purgeVideo).toHaveBeenCalledWith(CONTENT_ID, STAFF_USER.id);
      expect(purgeArticle).not.toHaveBeenCalled();
    }
  }

  it.each([
    ["approve", "pending", "approved"],
    ["reject", "pending", "rejected"],
    ["reject", "approved", "rejected"],
    ["restore", "rejected", "approved"],
  ])("%s from %s: guarded update, audit and purge", async (action, from, to) => {
    const fake = setup({ status: from, fk });
    expect(await run(action, from)).toEqual({ ok: true });

    expect(fake.queries.map((q) => [q.table, q.op])).toEqual([
      [table, "select"],
      [table, "update"],
    ]);
    expect(fake.queries[0].select).toBe(`id, status, user_id, ${fk}`);
    expect(fake.queries[0].calls).toEqual([["eq", "id", COMMENT_ID], ["maybeSingle"]]);
    const [update] = writes(fake);
    expect(update.values).toEqual({
      status: to,
      moderated_by: STAFF_USER.id,
      moderated_at: expect.any(String),
    });
    expect(update.calls).toEqual([
      ["eq", "id", COMMENT_ID],
      ["eq", "status", from],
    ]);
    expect(update.select).toBe("id");
    expect(writeAuditRow).toHaveBeenCalledWith({
      action: `comment.${action}`,
      actorId: STAFF_USER.id,
      entityType: "comment",
      entityId: COMMENT_ID,
      after: { status: to, contentType, contentId: CONTENT_ID },
    });
    expectPurged();
  });

  it("delete removes the approved row with a guarded DELETE", async () => {
    const fake = setup({ status: "approved", fk });
    expect(await run("delete")).toEqual({ ok: true });

    const [del] = writes(fake);
    expect([del.table, del.op]).toEqual([table, "delete"]);
    expect(del.calls).toEqual([
      ["eq", "id", COMMENT_ID],
      ["eq", "status", "approved"],
    ]);
    expect(del.select).toBe("id");
    expect(writeAuditRow).toHaveBeenCalledWith({
      action: "comment.delete",
      actorId: STAFF_USER.id,
      entityType: "comment",
      entityId: COMMENT_ID,
      after: { contentType, contentId: CONTENT_ID },
    });
    expectPurged();
  });

  it.each(["pending", "rejected"])("delete on a %s comment is wrong_state", async (status) => {
    const fake = setup({ status, fk });
    expect(await run("delete", status)).toEqual({ ok: false, code: "validation_failed", reason: "wrong_state" });
    expect(writes(fake)).toEqual([]);
  });

  it.each([
    ["approve", "pending"],
    ["delete", "approved"],
  ])("%s losing the race (0 rows) is already_done, no audit or purge", async (action, status) => {
    setup({ status, fk, write: { data: [] } });
    expect(await run(action)).toEqual({ ok: false, code: "validation_failed", reason: "already_done" });
    expect(writeAuditRow).not.toHaveBeenCalled();
    expect(purgeArticle).not.toHaveBeenCalled();
    expect(purgeVideo).not.toHaveBeenCalled();
  });

  it.each([
    ["reject", "pending", "approved"],
    ["reject", "pending", "rejected"],
    ["approve", "pending", "rejected"],
    ["delete", "approved", "rejected"],
    ["restore", "rejected", "approved"],
  ])("%s from a stale %s view of a now %s comment is already_done and writes nothing", async (action, seen, now) => {
    const fake = setup({ status: now, fk });
    expect(await run(action, seen)).toEqual({ ok: false, code: "validation_failed", reason: "already_done" });
    expect(writes(fake)).toEqual([]);
    expect(writeAuditRow).not.toHaveBeenCalled();
  });

  it.each(["approve", "reject", "delete", "restore"])(
    "%s on a Super Admin's comment is not_found, audited against the actor, nothing written",
    async (action) => {
      vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([WRITER_ID]);
      const fake = setup({ status: SEEN[action], fk });
      expect(await run(action)).toEqual({ ok: false, code: "not_found" });
      expect(writes(fake)).toEqual([]);
      expect(vi.mocked(writeAuditRow).mock.calls).toEqual([
        [
          {
            action: "permission.denied",
            actorId: STAFF_USER.id,
            entityType: "comment",
            entityId: COMMENT_ID,
            after: { permission: "comments.moderate", contentType },
          },
        ],
      ]);
      expect(purgeArticle).not.toHaveBeenCalled();
      expect(purgeVideo).not.toHaveBeenCalled();
    }
  );

  it("a Super Admin target is still not_found when the audit write fails", async () => {
    vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([WRITER_ID]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("audit down"));
    setup({ fk });
    expect(await run("approve")).toEqual({ ok: false, code: "not_found" });
    expect(log).toHaveBeenCalledWith("[audit]", "write failed", expect.objectContaining({ action: "permission.denied" }));
  });

  it("an unreadable Super Admin list is unknown and nothing is written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getSuperAdminIdsStrict).mockRejectedValue(new Error("down"));
    const fake = setup({ fk });
    expect(await run("approve")).toEqual({ ok: false, code: "unknown" });
    expect(writes(fake)).toEqual([]);
  });

  it("a failing audit write keeps the saved result and still purges", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("audit down"));
    setup({ fk });
    expect(await run("approve")).toEqual({ ok: true });
    expectPurged();
  });

  it("a delete whose audit write fails is logged with who, what and which comment", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("audit down"));
    setup({ status: "approved", fk });
    expect(await run("delete")).toEqual({ ok: true });
    expect(log.mock.calls).toEqual([
      [
        "[audit]",
        "write failed",
        {
          action: "comment.delete",
          actorId: STAFF_USER.id,
          entityId: COMMENT_ID,
          after: { contentType, contentId: CONTENT_ID },
          message: "audit down",
        },
      ],
    ]);
  });

  it("a comment that is gone is not_found", async () => {
    const fake = setup({ status: null, fk });
    expect(await run("delete")).toEqual({ ok: false, code: "not_found" });
    expect(writes(fake)).toEqual([]);
  });

  it("a failing read is unknown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup({ fk, fetch: { error: { code: "42703", message: "no column" } } });
    expect(await run("approve")).toEqual({ ok: false, code: "unknown" });
  });

  it("a failing write is unknown and nothing is audited", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup({ fk, write: { error: { code: "23514", message: "check" } } });
    expect(await run("approve")).toEqual({ ok: false, code: "unknown" });
    expect(writeAuditRow).not.toHaveBeenCalled();
  });

  it("returns purge_failed when the purge fails", async () => {
    setup({ fk });
    vi.mocked(purgeArticle).mockResolvedValue({ ok: false, code: "purge_failed" });
    vi.mocked(purgeVideo).mockResolvedValue({ ok: false, code: "purge_failed" });
    expect(await run("approve")).toEqual({ ok: false, code: "purge_failed" });
  });
});

describe("moderateComment — state, input and limits", () => {
  const input = { id: COMMENT_ID, contentType: "article", action: "approve", fromStatus: "pending" };

  it("repeating a decision is already_done", async () => {
    setup({ status: "approved" });
    expect(await moderateComment({ ...input, fromStatus: "approved" })).toEqual({
      ok: false,
      code: "validation_failed",
      reason: "already_done",
    });
  });

  it("restore on a pending comment is wrong_state", async () => {
    setup();
    expect(await moderateComment({ ...input, action: "restore" })).toEqual({
      ok: false,
      code: "validation_failed",
      reason: "wrong_state",
    });
  });

  // Postgres accepts an id without RFC version digits; the seeded comments have one.
  it("accepts an id in the seeded form", async () => {
    const id = "02000031-0000-0000-0000-000000000001";
    const fake = setup();
    await moderateComment({ ...input, id });
    expect(fake.queries[0].calls).toContainEqual(["eq", "id", id]);
  });

  it.each([
    ["no contentType", { id: COMMENT_ID, action: "approve", fromStatus: "pending" }],
    ["no fromStatus", { id: COMMENT_ID, contentType: "article", action: "approve" }],
    ["unknown fromStatus", { ...input, fromStatus: "deleted" }],
    ["unknown contentType", { ...input, contentType: "page" }],
    ["bad id", { ...input, id: "not-a-uuid" }],
    ["unknown action", { ...input, action: "purge" }],
    ["not an object", COMMENT_ID],
  ])("%s is validation_failed and touches nothing", async (_name, bad) => {
    const fake = setup();
    expect(await moderateComment(bad)).toEqual({ ok: false, code: "validation_failed" });
    expect(fake.queries).toEqual([]);
  });

  it.each(["approve", "delete", "restore"])("%s uses the destructive rate limit bucket", async (action) => {
    const fromStatus = { approve: "pending", delete: "approved", restore: "rejected" }[action];
    const fake = setup({ status: fromStatus });
    vi.mocked(checkAdminDestructiveLimit).mockResolvedValue({ ok: false, reason: "rate_limited" } as never);
    expect(await moderateComment({ ...input, action, fromStatus })).toEqual({ ok: false, code: "rate_limited" });
    expect(checkAdminDestructiveLimit).toHaveBeenCalledWith(STAFF_USER.id);
    expect(checkAdminWriteLimit).not.toHaveBeenCalled();
    expect(fake.queries).toEqual([]);
  });

  it("reject uses the write rate limit bucket", async () => {
    setup({ status: "pending" });
    await moderateComment({ ...input, action: "reject", fromStatus: "pending" });
    expect(checkAdminWriteLimit).toHaveBeenCalledWith(STAFF_USER.id);
    expect(checkAdminDestructiveLimit).not.toHaveBeenCalled();
  });
});
