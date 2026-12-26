// L-010: the moderation page asks for the pending count only; the Today page also wants the oldest date.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));

import { countComments, countPendingComments } from "@/lib/admin/today";

type Reply = { count?: number | null; data?: unknown; error?: unknown };

function setup(replies: Record<string, Reply>) {
  const asked: string[] = [];
  const from = (table: string) => ({
    select(columns: string) {
      const name = `${table}.${columns}`;
      asked.push(name);
      const q = {
        eq: () => q,
        not: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: () => q,
        then: (resolve: (r: Reply) => unknown) => resolve({ count: null, data: null, error: null, ...replies[name] }),
      };
      return q;
    },
  });
  return { client: { from } as never, asked };
}

const COUNTS = { "article_comments.id": { count: 2 }, "video_comments.id": { count: 3 } };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("countPendingComments", () => {
  it("adds both tables and runs only the two count queries", async () => {
    const { client, asked } = setup(COUNTS);
    expect(await countPendingComments(client, [])).toEqual({ count: 5, failed: false });
    expect(asked).toEqual(["article_comments.id", "video_comments.id"]);
  });

  it.each([
    ["an error", { count: null, error: { message: "down" } }],
    ["a missing count", { count: null }],
  ])("%s on one table is failed, and logged once", async (_name, reply) => {
    const { client } = setup({ ...COUNTS, "video_comments.id": reply });
    expect(await countPendingComments(client, [])).toEqual({ count: 2, failed: true });
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});

it("countComments gives the same count plus the oldest date", async () => {
  const { client } = setup({
    ...COUNTS,
    "article_comments.created_at": { data: { created_at: "2026-11-02T00:00:00Z" } },
    "video_comments.created_at": { data: { created_at: "2026-11-01T00:00:00Z" } },
  });
  expect(await countComments(client, [])).toEqual({ count: 5, oldestAt: "2026-11-01T00:00:00Z", failed: false });
});
