// @vitest-environment node
// L-010: the real list action against a real database, so a wrong column, a wrong embed
// or a cursor that PostgREST reads differently fails here. Needs supabase/seed.dev.sql.
// Runs with claims-hook.test.ts (see that file for how to run it).
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/types/database";
import type { CommentCursor, ModerationRow } from "@/types/comment";

const URL_ = process.env.SUPABASE_URL ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: async () => ({ ok: true, user: { id: "staff", claimedRole: "admin" } }),
}));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn(), writeSessionStart: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: () => db(),
}));

import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";

// The database never lets the last Super Admin go, so a real role row would stay behind and
// fail the pgTAP files. The role lookup still runs; the test's own account is added to its answer.
const SUPER_ADMIN = "0a020000-0000-0000-0000-000000000001";
const withSuperAdmin: typeof fetch = async (url, init) => {
  const res = await fetch(url, init);
  if (!res.ok || !String(url).includes("/rest/v1/user_roles?")) return res;
  return Response.json([...(await res.json()), { user_id: SUPER_ADMIN }]);
};

const db = () =>
  createClient<Database>(URL_, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: withSuperAdmin },
  });

// From the dev seed.
const WRITER = "02000010-0000-0000-0000-000000000001";
const ARTICLE = "02000030-0000-0000-0000-000000000001";
const VIDEO = "02000040-0000-0000-0000-000000000001";

// 60 comments of one moment, alternating between the tables. No version digit in the
// ids, like the seeded ones: Postgres accepts them.
const SAME = "2020-01-01T10:00:00.123456+00:00";
const ids = Array.from({ length: 60 }, (_, n) => `0a010000-0000-0000-0000-${String(n).padStart(12, "0")}`);
const row = (id: string) => ({ id, user_id: WRITER, body: "Queue test", status: "rejected", created_at: SAME });
const articleIds = ids.filter((_, n) => n % 2 === 0);
const videoIds = ids.filter((_, n) => n % 2 === 1);

// A Super Admin's comments: one of the same time in each table, and one pending in each.
const saRow = (n: number, extra: object) => ({
  id: `0a030000-0000-0000-0000-00000000000${n}`,
  user_id: SUPER_ADMIN,
  body: "Super Admin test",
  ...extra,
});
const saRejected = { status: "rejected", created_at: SAME };
const saPending = { status: "pending" };

describe.skipIf(!URL_ || !SERVICE_KEY)("the moderation queue on a real database", { timeout: 20000 }, () => {
  const clean = async () => {
    const replies = [
      await db().from("article_comments").delete().in("id", articleIds),
      await db().from("video_comments").delete().in("id", videoIds),
      await db().from("article_comments").delete().eq("user_id", SUPER_ADMIN),
      await db().from("video_comments").delete().eq("user_id", SUPER_ADMIN),
      await db().from("profiles").delete().eq("id", SUPER_ADMIN),
    ];
    for (const { error } of replies) expect(error).toBeNull();
  };

  beforeAll(async () => {
    await clean();
    const replies = [
      await db()
        .from("profiles")
        .insert({ id: SUPER_ADMIN, display_name: "Queue SA", email: "queue.sa@dev.invalid", status: "active" }),
      await db().from("article_comments").insert({ ...saRow(1, saRejected), article_id: ARTICLE }),
      await db().from("video_comments").insert({ ...saRow(2, saRejected), video_id: VIDEO }),
      await db().from("article_comments").insert(articleIds.map((id) => ({ ...row(id), article_id: ARTICLE }))),
      await db().from("video_comments").insert(videoIds.map((id) => ({ ...row(id), video_id: VIDEO }))),
    ];
    for (const { error } of replies) expect(error).toBeNull();
  });
  afterAll(clean);

  it("pages through comments of the same time once each, with their writer and title", async () => {
    const seen: ModerationRow[] = [];
    // Starts one microsecond above the test rows, so newer comments in a used database do not matter.
    let cursor: CommentCursor | undefined = {
      createdAt: SAME.replace("123456", "123457"),
      id: "ffffffff-ffff-ffff-ffff-ffffffffffff",
    };
    let pages = 0;
    do {
      const page = await listCommentsForModeration({ state: "rejected", cursor });
      if (!page.ok) throw new Error(page.code);
      seen.push(...page.comments);
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 20);

    expect(seen.filter((c) => c.body === "Super Admin test")).toEqual([]);
    const mine = seen.filter((c) => ids.includes(c.id));
    expect(mine.map((c) => c.id)).toEqual([...ids].reverse());
    expect(pages).toBeGreaterThanOrEqual(3);
    for (const c of mine) {
      expect(c).toMatchObject({ body: "Queue test", writerDisplayName: "Dev Customer A", createdAt: SAME });
      expect(c.contentTitle).toBe(
        c.contentType === "video" ? "How to Use a Fire Extinguisher" : "Fire Safety Tips for the Workplace"
      );
    }
  });

  it("leaves a Super Admin's pending comments out of the list and the count", async () => {
    const pending = async () => {
      const page = await listCommentsForModeration({ state: "pending" });
      if (!page.ok) throw new Error(page.code);
      return page;
    };
    const before = await pending();
    expect(before.pendingCount).not.toBeNull();

    // Newest of all, so they would be first on the page.
    const replies = [
      await db().from("article_comments").insert({ ...saRow(3, saPending), article_id: ARTICLE }),
      await db().from("video_comments").insert({ ...saRow(4, saPending), video_id: VIDEO }),
    ];
    for (const { error } of replies) expect(error).toBeNull();

    const after = await pending();
    expect(after.pendingCount).toBe(before.pendingCount);
    expect(after.comments).toEqual(before.comments);
  });
});
