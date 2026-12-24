// L-001: the pending-comment count shared by the dashboard, Today list and sidebar.
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeSessionStart: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

import { countComments } from "@/lib/admin/today";

type Result = { data: null; count: number | null; error: unknown };
const ok = (count: number): Result => ({ data: null, count, error: null });
const failed: Result = { data: null, count: null, error: { message: "boom" } };

/** A client whose head-count and oldest-row queries resolve per table. */
function client(article: Result, video: Result, oldestError: unknown = null) {
  return {
    from: (table: string) => {
      const result = table === "article_comments" ? article : video;
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "not", "order", "limit"]) chain[m] = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: null, error: oldestError });
      chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
      return chain;
    },
  } as never;
}

afterEach(() => vi.restoreAllMocks());

describe("countComments", () => {
  it("adds both tables and reports success", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await countComments(client(ok(4), ok(2)), [])).toEqual({ count: 6, oldestAt: null, failed: false });
    expect(log).not.toHaveBeenCalled();
  });

  it("reports failure and logs when both counts fail", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await countComments(client(failed, failed), [])).failed).toBe(true);
    expect(log).toHaveBeenCalledWith("[countComments] query failed:", { message: "boom" });
  });

  it.each([
    ["article_comments", failed, ok(3)],
    ["video_comments", ok(3), failed],
  ])("reports failure when only the %s count fails, as the total is partial", async (_t, article, video) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await countComments(client(article, video), [])).failed).toBe(true);
  });

  it("treats a missing count with no error as a failure", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const noCount: Result = { data: null, count: null, error: null };
    expect((await countComments(client(noCount, ok(0)), [])).failed).toBe(true);
    expect(log).toHaveBeenCalled();
  });

  it("does not fail the count when only the oldest-row lookup errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await countComments(client(ok(4), ok(0), { message: "boom" }), []);
    expect(res).toMatchObject({ count: 4, failed: false });
    expect(log).toHaveBeenCalled();
  });
});
