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

const db = () =>
  createClient<Database>(URL_, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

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

describe.skipIf(!URL_ || !SERVICE_KEY)("the moderation queue on a real database", { timeout: 20000 }, () => {
  const clean = async () => {
    const replies = [
      await db().from("article_comments").delete().in("id", articleIds),
      await db().from("video_comments").delete().in("id", videoIds),
    ];
    for (const { error } of replies) expect(error).toBeNull();
  };

  beforeAll(async () => {
    await clean();
    const replies = [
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
});
