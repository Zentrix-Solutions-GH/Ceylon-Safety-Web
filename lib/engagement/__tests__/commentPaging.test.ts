// L-010: the queue pages through two tables merged into one list. Comments that share a
// created_at must each appear exactly once, whichever table and page they fall on.

import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(async () => ({ ok: true, user: { id: "staff", claimedRole: "admin" } })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import type { CommentCursor } from "@/types/comment";
import { memorySupabase } from "./helpers/memorySupabase";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SAME = "2026-10-01T10:00:00.123456+00:00";
const ONE_MICROSECOND_LATER = "2026-10-01T10:00:00.123457+00:00";

// 64 rows, alternating between the tables: 2 newer by one microsecond, 60 equal, 2 older.
const all = Array.from({ length: 64 }, (_, n) => ({
  id: uuid(n),
  body: `Comment ${n}`,
  status: "pending",
  user_id: uuid(900),
  created_at: n < 2 ? ONE_MICROSECOND_LATER : n < 62 ? SAME : "2026-09-01T10:00:00.000000+00:00",
}));

describe("paging through comments with the same time", () => {
  it("shows every comment once, newest first, then by id", async () => {
    const db = memorySupabase({
      user_roles: [],
      article_comments: all.filter((_, n) => n % 2 === 0),
      video_comments: all.filter((_, n) => n % 2 === 1),
    });
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(db as never);

    const pages: string[][] = [];
    let cursor: CommentCursor | undefined;
    do {
      const page = await listCommentsForModeration({ state: "pending", cursor });
      if (!page.ok) throw new Error(page.code);
      pages.push(page.comments.map((c) => c.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor && pages.length < 10);

    expect(pages.map((p) => p.length)).toEqual([25, 25, 14]);
    const sameTime = Array.from({ length: 60 }, (_, i) => uuid(61 - i));
    expect(pages.flat()).toEqual([uuid(1), uuid(0), ...sameTime, uuid(63), uuid(62)]);
  });
});
