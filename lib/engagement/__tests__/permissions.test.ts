// S-051 AC8 / L-010: how the three moderation actions handle each requireStaff answer.
// Which role gets which answer is tested with the real gate in
// app/admin/comments/__tests__/access.test.tsx.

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
vi.mock("@/lib/admin/today", () => ({ getSuperAdminIdsStrict: vi.fn(), countPendingComments: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { checkAdminWriteLimit, checkAdminDestructiveLimit } from "@/lib/ratelimit";
import { writeAuditRow } from "@/lib/audit/index";
import { purgeArticle, purgeVideo } from "@/lib/cache/purge";
import { getSuperAdminIdsStrict, countPendingComments } from "@/lib/admin/today";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { moderateComment } from "@/lib/engagement/actions/moderateComment";
import { bulkRejectComments } from "@/lib/engagement/actions/bulkRejectComments";
import { fakeSupabase } from "./helpers/fakeSupabase";

const COMMENT_ID = "fb6706be-63c7-438f-a12c-c3ed2e38f16e";
const ref = { id: COMMENT_ID, contentType: "article" };

const ACTIONS = [
  ["listCommentsForModeration", () => listCommentsForModeration({ state: "pending" })],
  ["moderateComment", () => moderateComment({ ...ref, action: "approve", fromStatus: "pending" })],
  ["bulkRejectComments", () => bulkRejectComments([ref])],
] as const;

let fake: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: true } as never);
  vi.mocked(checkAdminDestructiveLimit).mockResolvedValue({ ok: true } as never);
  vi.mocked(writeAuditRow).mockResolvedValue(undefined);
  vi.mocked(purgeArticle).mockResolvedValue({ ok: true });
  vi.mocked(purgeVideo).mockResolvedValue({ ok: true });
  vi.mocked(getSuperAdminIdsStrict).mockResolvedValue([]);
  vi.mocked(countPendingComments).mockResolvedValue({ count: 0, failed: false });
  fake = fakeSupabase((q) => {
    if (q.calls.some(([m]) => m === "maybeSingle")) {
      return { data: { id: COMMENT_ID, status: "pending", article_id: COMMENT_ID } };
    }
    return { data: q.op === "select" ? [] : [{ id: COMMENT_ID, article_id: COMMENT_ID }] };
  });
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(fake.client as never);
});

describe.each(ACTIONS)("permissions — %s", (_name, run) => {
  it("asks for comments.moderate and runs when it is granted", async () => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: { id: COMMENT_ID } } as never);
    expect((await run()).ok).toBe(true);
    expect(requireStaff).toHaveBeenCalledWith("comments.moderate");
  });

  it("not_allowed is returned and audited", async () => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "not_allowed" });
    expect(await run()).toEqual({ ok: false, code: "not_allowed" });
    // No actor: requireStaff does not say who it refused, and a made-up id breaks the foreign key.
    expect(vi.mocked(writeAuditRow).mock.calls).toEqual([
      [{ action: "permission.denied", entityType: "comment", entityId: "", after: { permission: "comments.moderate" } }],
    ]);
    expect(fake.queries).toEqual([]);
  });

  it("not_allowed is still returned when the audit write fails", async () => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "not_allowed" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("audit down"));
    expect(await run()).toEqual({ ok: false, code: "not_allowed" });
  });

  it.each(["mfa_required", "reauth_required", "account_suspended", "unknown"] as const)(
    "%s is returned unchanged and not audited as denied",
    async (code) => {
      vi.mocked(requireStaff).mockResolvedValue({ ok: false, code });
      expect(await run()).toEqual({ ok: false, code });
      expect(writeAuditRow).not.toHaveBeenCalled();
      expect(fake.queries).toEqual([]);
    }
  );
});
