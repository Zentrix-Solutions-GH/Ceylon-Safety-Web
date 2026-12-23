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

function client(error: unknown) {
  const result = { data: null, count: null, error };
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = () => Promise.resolve(result);
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return { from: () => chain } as never;
}

afterEach(() => vi.restoreAllMocks());

describe("countComments", () => {
  it("logs a failed query instead of silently counting zero", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await countComments(client({ message: "boom" }), []);
    expect(log).toHaveBeenCalledWith("[countComments] query failed:", { message: "boom" });
  });

  it("logs nothing when the queries succeed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await countComments(client(null), [])).toEqual({ count: 0, oldestAt: null });
    expect(log).not.toHaveBeenCalled();
  });
});
