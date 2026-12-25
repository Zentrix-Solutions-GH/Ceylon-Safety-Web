// S-101: getAdminToday unit tests.
// No real DB — mocks Supabase client, requireStaff, writeSessionStart.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));

// next/cache mock — lets us spy on noStore() calls (factory avoids hoisting error)
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

// ─── Supabase mock ────────────────────────────────────────────────────────────

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockServiceRoleFrom = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(() => ({
    rpc: mockRpc,
    from: mockFrom,
  })),
  createSupabaseServiceRoleClient: vi.fn(() => ({
    rpc: mockRpc,
    from: mockServiceRoleFrom,
  })),
}));

// ─── requireStaff mock ────────────────────────────────────────────────────────

vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));

// ─── Audit mock ───────────────────────────────────────────────────────────────

vi.mock("@/lib/audit/index", () => ({
  writeSessionStart: vi.fn(),
}));

// ─── Import SUT after mocks ───────────────────────────────────────────────────

import { getAdminToday, todayColomboRange } from "@/lib/admin/today";
import { requireStaff } from "@/lib/auth/server";
import { writeSessionStart } from "@/lib/audit/index";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { unstable_noStore } from "next/cache";

const mockRequireStaff = vi.mocked(requireStaff);
const mockWriteSessionStart = vi.mocked(writeSessionStart);
const mockCreateServiceRoleClient = vi.mocked(createSupabaseServiceRoleClient);

// ─── Helpers ──────────────────────────────────────────────────────────────────

const LAST_SIGN_IN = "2026-11-24T08:00:00.000Z";

const ADMIN_USER = {
  id: "user-admin-0001",
  email: "admin@test.com",
  claimedRole: "admin" as const,
  hasAuthenticatorLevel: true,
  hasTotpEnrolled: true,
  lastFullSignIn: LAST_SIGN_IN,
};

/**
 * Smart query builder that adapts its resolution based on how select() is called:
 * - select(..., { head: true }) → resolves with { count, data: null }
 * - .maybeSingle()             → resolves with { data: singleData }
 * - plain .then               → resolves with { data: rows }
 *
 * opts.oldest is used for both created_at and requested_at single-row returns.
 */
function qb(opts: {
  count?: number;
  oldest?: string | null;
  rows?: unknown[];
}) {
  let isHead = false;
  const chain: Record<string, unknown> = {};
  const methods = ["eq", "neq", "in", "not", "is", "gte", "lt", "order", "limit", "single"];
  for (const m of methods) chain[m] = vi.fn(() => chain);

  chain.select = vi.fn((_cols: string, options?: { head?: boolean }) => {
    if (options?.head) isHead = true;
    return chain;
  });

  chain.maybeSingle = vi.fn(() => {
    const oldest = opts.oldest != null ? opts.oldest : null;
    return Promise.resolve({
      data: oldest !== null ? { created_at: oldest, requested_at: oldest } : null,
      error: null,
    });
  });

  chain.then = (resolve: (v: unknown) => void) =>
    Promise.resolve(
      isHead
        ? { data: null, count: opts.count ?? 0, error: null }
        : { data: opts.rows ?? null, error: null }
    ).then(resolve);

  return chain;
}

/** Sets up mockRpc for has_permission: returns true for all permissions. */
function allPermitted() {
  mockRpc.mockImplementation((fn: string) => {
    if (fn === "has_permission") return Promise.resolve({ data: true, error: null });
    return Promise.resolve({ data: null, error: null });
  });
}

/**
 * Sets mockRequireStaff so the first call (comments.moderate) succeeds, then
 * rpc returns true for remaining permissions (super_admin path skipped since
 * user is admin — the loop finds the first permitted perm, then checks rest via rpc).
 */
function setupAdminWithAllPerms() {
  // First requireStaff call succeeds (comments.moderate)
  mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
  allPermitted();
}

/** Returns not_allowed for every requireStaff call, simulating no permissions. */
function setupNoPermissions() {
  mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
  mockRpc.mockResolvedValue({ data: false, error: null });
}

/**
 * Sets up all queue tables to return empty counts.
 * user_roles returns [] for getSuperAdminIds.
 * orders also provides a rows array for the sum aggregate query.
 */
function setupEmptyQueues() {
  mockFrom.mockImplementation((table: string) => {
    if (table === "user_roles") return qb({ rows: [] });
    if (table === "orders") return qb({ count: 0, oldest: null, rows: [{ gross: 0 }] });
    return qb({ count: 0, oldest: null });
  });
  mockServiceRoleFrom.mockImplementation((table: string) => {
    if (table === "user_roles") return qb({ rows: [] });
    return qb({ count: 0, oldest: null }); // bank_transfer_queue
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockWriteSessionStart.mockResolvedValue(undefined);
  // Default: service role returns empty rows (bank_transfer_queue + user_roles cache)
  mockServiceRoleFrom.mockImplementation((table: string) => {
    if (table === "user_roles") return qb({ rows: [] });
    return qb({ count: 0, oldest: null });
  });
});

// ─── AC6 / S17: auth error propagation ───────────────────────────────────────

describe("AC6 / S17: auth error propagation", () => {
  it("propagates mfa_required from requireStaff on first call", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "mfa_required" });
    const result = await getAdminToday();
    expect(result).toEqual({ ok: false, code: "mfa_required" });
    expect(mockWriteSessionStart).not.toHaveBeenCalled();
  });

  it("propagates reauth_required from requireStaff on first call", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "reauth_required" });
    const result = await getAdminToday();
    expect(result).toEqual({ ok: false, code: "reauth_required" });
    expect(mockWriteSessionStart).not.toHaveBeenCalled();
  });

  it("S17: propagates not_allowed for a suspended/blocked account", async () => {
    // requireStaff returns not_allowed for all 4 perms (suspended account path)
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const result = await getAdminToday();
    expect(result).toEqual({ ok: false, code: "not_allowed" });
    expect(mockWriteSessionStart).not.toHaveBeenCalled();
  });
});

// ─── AC2: permission filtering ────────────────────────────────────────────────

describe("AC2: permission filtering", () => {
  it("returns not_allowed when staff has no queue permissions at all", async () => {
    setupNoPermissions();
    const result = await getAdminToday();
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("returns only lines the caller may open", async () => {
    // requireStaff succeeds on first call (comments.moderate)
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    // Only comments.moderate permitted via rpc
    mockRpc.mockImplementation((_fn: string, { p_action }: { p_action: string }) =>
      Promise.resolve({ data: p_action === "comments.moderate", error: null })
    );
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      return qb({ count: 2, oldest: "2026-01-01T00:00:00Z" });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.comments).toBeDefined();
    expect(result.bankSlips).toBeUndefined();
    expect(result.downloadRequests).toBeUndefined();
    expect(result.ordersNeedingReview).toBeUndefined();
    expect(result.todayOrders).toBeUndefined();
  });
});

// ─── AC7: session_start audit row ────────────────────────────────────────────

describe("AC7: session_start audit", () => {
  it("calls writeSessionStart with userId and lastFullSignIn after auth passes", async () => {
    setupAdminWithAllPerms();
    setupEmptyQueues();
    await getAdminToday();
    // Session key is user.lastFullSignIn (stable across token refreshes — P1d fix)
    expect(mockWriteSessionStart).toHaveBeenCalledWith(ADMIN_USER.id, LAST_SIGN_IN);
  });

  it("falls back to user.id when lastFullSignIn is undefined", async () => {
    const userNoSignIn = { ...ADMIN_USER, lastFullSignIn: undefined };
    mockRequireStaff.mockResolvedValue({ ok: true, user: userNoSignIn });
    allPermitted();
    setupEmptyQueues();
    await getAdminToday();
    expect(mockWriteSessionStart).toHaveBeenCalledWith(ADMIN_USER.id, ADMIN_USER.id);
  });
});

// ─── P0 fix: bank slips uses service-role client ─────────────────────────────

describe("countBankSlips: service-role client", () => {
  it("queries bank_transfer_queue via createSupabaseServiceRoleClient, not session client", async () => {
    setupAdminWithAllPerms();
    setupEmptyQueues();
    await getAdminToday();
    expect(mockCreateServiceRoleClient).toHaveBeenCalled();
    // SA IDs also use service role; both calls go to the same mock.
    // Verify bank_transfer_queue was queried via the service-role from.
    const calls = mockServiceRoleFrom.mock.calls.map((c) => c[0]);
    expect(calls).toContain("bank_transfer_queue");
  });
});

// ─── AC1: counts per queue ────────────────────────────────────────────────────

describe("AC1: counts returned per queue", () => {
  it("returns all five lines when caller has all permissions", async () => {
    setupAdminWithAllPerms();
    let callCount = 0;
    const countingQb = () => {
      callCount++;
      return qb({ count: callCount, oldest: "2026-11-01T08:00:00.000Z", rows: [{ gross: callCount * 100 }] });
    };
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      return countingQb();
    });
    mockServiceRoleFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      return countingQb();
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.comments).toBeDefined();
    expect(result.bankSlips).toBeDefined();
    expect(result.downloadRequests).toBeDefined();
    expect(result.ordersNeedingReview).toBeDefined();
    expect(result.todayOrders).toBeDefined();
  });
});

// ─── EC1: empty queues ────────────────────────────────────────────────────────

describe("EC1: empty queues", () => {
  it("returns all lines with count 0 when queues are empty", async () => {
    setupAdminWithAllPerms();
    setupEmptyQueues();
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.comments).toEqual({ count: 0, oldestAt: null });
    expect(result.bankSlips).toEqual({ count: 0, oldestAt: null, needsSecondApproval: 0 });
    expect(result.downloadRequests).toEqual({ count: 0, oldestAt: null });
    expect(result.ordersNeedingReview).toEqual({ count: 0, oldestAt: null });
    expect(result.todayOrders).toEqual({ count: 0, grossCents: 0 });
  });
});

// ─── EC4: video_comments counted when article_comments is empty ───────────────

describe("EC4: video_comments positive path", () => {
  it("counts video comments when article_comments is empty", async () => {
    setupAdminWithAllPerms();
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "article_comments") return qb({ count: 0, oldest: null });
      if (table === "video_comments") return qb({ count: 3, oldest: "2026-11-20T07:00:00.000Z" });
      return qb({ count: 0, oldest: null, rows: [{ gross: 0 }] });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.comments).toEqual({
      count: 3,
      oldestAt: "2026-11-20T07:00:00.000Z",
    });
  });
});

// ─── AC2: last-position permission succeeds ───────────────────────────────────

describe("AC2: last-position permission loop", () => {
  it("returns orders lines when only orders.read is granted (first 3 perms denied)", async () => {
    // requireStaff returns not_allowed for the first 3 perms, ok for the 4th
    let callCount = 0;
    mockRequireStaff.mockImplementation(() => {
      callCount++;
      if (callCount < 4) return Promise.resolve({ ok: false, code: "not_allowed" });
      return Promise.resolve({ ok: true, user: ADMIN_USER });
    });
    // has_permission for the already-denied perms: return false; orders.read not re-checked
    mockRpc.mockResolvedValue({ data: false, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      return qb({ count: 1, oldest: "2026-11-24T01:00:00.000Z", rows: [{ gross: 1000 }] });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.comments).toBeUndefined();
    expect(result.bankSlips).toBeUndefined();
    expect(result.downloadRequests).toBeUndefined();
    expect(result.ordersNeedingReview).toBeDefined();
    expect(result.todayOrders).toBeDefined();
  });
});

// ─── AC3: noStore() called on every invocation ───────────────────────────────

describe("AC3: noStore() is called", () => {
  it("calls noStore() before returning results", async () => {
    setupAdminWithAllPerms();
    setupEmptyQueues();
    await getAdminToday();
    expect(vi.mocked(unstable_noStore)).toHaveBeenCalled();
  });
});

// ─── Super-admin exclusion with non-empty saIds ───────────────────────────────

describe("super-admin exclusion: non-empty saIds filters counts", () => {
  it("applies NOT IN filter when super_admin IDs are present", async () => {
    // Expire the module-level _saIdCache so getSuperAdminIds() re-fetches
    vi.useFakeTimers();
    vi.advanceTimersByTime(6 * 60 * 1000);

    setupAdminWithAllPerms();
    const SA_ID = "11111111-1111-1111-1111-111111111111";
    // Track all query-builder instances returned by mockFrom so we can inspect .not() calls
    const capturedChains: Array<{ table: string; chain: ReturnType<typeof qb> }> = [];
    mockServiceRoleFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [{ user_id: SA_ID }] });
      return qb({ count: 2, oldest: "2026-11-01T08:00:00.000Z" });
    });
    mockFrom.mockImplementation((table: string) => {
      const chain = table === "orders"
        ? qb({ count: 1, oldest: null, rows: [{ gross: 5000 }] })
        : qb({ count: 2, oldest: "2026-11-01T08:00:00.000Z" });
      capturedChains.push({ table, chain });
      return chain;
    });
    const result = await getAdminToday();
    vi.useRealTimers();

    expect(result).toMatchObject({ ok: true });

    // Verify that .not("user_id", "in", ...) was called on article_comments and download_requests chains
    const commentChain = capturedChains.find((c) => c.table === "article_comments")?.chain;
    const downloadChain = capturedChains.find((c) => c.table === "download_requests")?.chain;
    expect(commentChain).toBeDefined();
    expect(downloadChain).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((commentChain as any).not).toHaveBeenCalledWith("user_id", "in", `(${SA_ID})`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((downloadChain as any).not).toHaveBeenCalledWith("user_id", "in", `(${SA_ID})`);
  });
});

// ─── countTodayOrders: grossCents pass-through ────────────────────────────────

describe("countTodayOrders: grossCents > 0", () => {
  it("returns grossCents from the aggregate when orders exist", async () => {
    setupAdminWithAllPerms();
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") return qb({ count: 3, oldest: null, rows: [{ gross: 150000 }] });
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.todayOrders).toEqual({ count: 3, grossCents: 150000 });
  });
});

// ─── getSuperAdminIds: cache hit / miss ───────────────────────────────────────

describe("getSuperAdminIds: cache behaviour", () => {
  it("calls service-role DB after TTL expires (stale cache)", async () => {
    // Advance time 15 minutes to expire whatever cache is loaded from prior tests
    // (prior tests may have advanced fake timers, so use a large margin)
    vi.useFakeTimers();
    vi.advanceTimersByTime(15 * 60 * 1000);
    setupAdminWithAllPerms();
    setupEmptyQueues();
    mockServiceRoleFrom.mockClear();
    await getAdminToday();
    const userRoleCalls = mockServiceRoleFrom.mock.calls.filter((c) => c[0] === "user_roles");
    expect(userRoleCalls.length).toBeGreaterThanOrEqual(1);
    vi.useRealTimers();
  });

  it("does not call DB again within the 5-minute TTL (warm cache)", async () => {
    setupAdminWithAllPerms();
    setupEmptyQueues();
    // First call populates cache
    await getAdminToday();

    // Reset only the call count, not the implementation
    mockServiceRoleFrom.mockClear();
    mockServiceRoleFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      return qb({ count: 0, oldest: null });
    });
    setupAdminWithAllPerms();

    await getAdminToday();
    const userRoleCallsSecond = mockServiceRoleFrom.mock.calls.filter((c) => c[0] === "user_roles").length;
    // Cache hit: no additional user_roles DB call
    expect(userRoleCallsSecond).toBe(0);
  });
});

// ─── AC4 / EC3: Sri Lanka day boundary ───────────────────────────────────────

describe("AC4/EC3: Sri Lanka day boundary", () => {
  it("todayColomboRange returns a range enclosing a Colombo midnight", () => {
    // 2026-11-24 00:00 Colombo = 2026-11-23T18:30:00Z
    vi.setSystemTime(new Date("2026-11-24T10:00:00Z")); // 15:30 Colombo — same day
    const { start, end } = todayColomboRange();
    expect(new Date(start).toISOString()).toBe("2026-11-23T18:30:00.000Z");
    expect(new Date(end).toISOString()).toBe("2026-11-24T18:30:00.000Z");
    vi.useRealTimers();
  });

  it("an order at 23:59 Colombo lands on the right day", () => {
    vi.setSystemTime(new Date("2026-11-24T18:00:00Z")); // 23:30 Colombo
    const { start, end } = todayColomboRange();
    const orderAt = new Date("2026-11-24T18:29:00Z"); // 23:59 Colombo
    expect(orderAt >= new Date(start) && orderAt < new Date(end)).toBe(true);
    vi.useRealTimers();
  });

  it("an order at 00:01 Colombo next day falls outside today's range", () => {
    vi.setSystemTime(new Date("2026-11-24T18:00:00Z")); // today is 24 Nov Colombo
    const { start, end } = todayColomboRange();
    const orderAt = new Date("2026-11-24T18:31:00Z"); // 00:01 Colombo 25 Nov
    expect(orderAt >= new Date(start) && orderAt < new Date(end)).toBe(false);
    vi.useRealTimers();
  });
});

// ─── L-003 / 8.5: failedPaymentsToday (RED — field does not exist yet) ───────
// Design doc 2026-12-23-ceylonsafety-admin-today-design.md §5.2, §8.1, §8.2, §8.5.
//
// `countFailedPaymentsToday` mirrors `countTodayOrders`: one head-count query
// plus one total_cents.sum() aggregate, filtered status = 'failed' and
// updated_at in [start, end). Gated behind the existing orders.read permission.

/**
 * Builds a mock "orders" table query-builder that inspects the `eq()` filters
 * actually passed by the implementation (status, and any date columns via
 * gte/lt) so today-orders and failed-payments queries can be told apart,
 * unlike the generic `qb()` helper above which ignores filter arguments.
 */
function ordersFilterAwareMock(byStatus: Record<string, { count: number; grossCents: number }>) {
  return () => {
    const filters: Record<string, unknown> = {};
    let isHead = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chain: Record<string, any> = {};
    const passthrough = ["order", "limit", "single", "not", "in", "is", "neq"];
    for (const m of passthrough) chain[m] = vi.fn(() => chain);
    chain.gte = vi.fn((col: string, val: unknown) => {
      filters[`gte:${col}`] = val;
      return chain;
    });
    chain.lt = vi.fn((col: string, val: unknown) => {
      filters[`lt:${col}`] = val;
      return chain;
    });
    chain.eq = vi.fn((col: string, val: unknown) => {
      filters[col] = val;
      return chain;
    });
    chain.select = vi.fn((cols: string, options?: { head?: boolean }) => {
      if (options?.head) isHead = true;
      filters.__cols = cols;
      return chain;
    });
    chain.maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }));
    chain.then = (resolve: (v: unknown) => void) => {
      const status = (filters.status as string) ?? "paid";
      const bucket = byStatus[status] ?? { count: 0, grossCents: 0 };
      const isSum = typeof filters.__cols === "string" && (filters.__cols as string).includes("sum()");
      const result = isHead
        ? { data: null, count: bucket.count, error: null }
        : isSum
          ? { data: [{ gross: bucket.grossCents }], error: null }
          : { data: null, error: null };
      return Promise.resolve(result).then(resolve);
    };
    return chain;
  };
}

describe("L-003 8.5: failedPaymentsToday (data layer, not yet implemented)", () => {
  it("is present in the result for a caller with orders.read permission", async () => {
    setupAdminWithAllPerms();
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") {
        return ordersFilterAwareMock({
          paid: { count: 0, grossCents: 0 },
          failed: { count: 2, grossCents: 7800 },
        })();
      }
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((result as any).failedPaymentsToday).toEqual({ count: 2, grossCents: 7800 });
  });

  it("is absent (undefined) for a caller without orders.read", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    // Only comments.moderate permitted — orders.read denied.
    mockRpc.mockImplementation((_fn: string, { p_action }: { p_action: string }) =>
      Promise.resolve({ data: p_action === "comments.moderate", error: null })
    );
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((result as any).failedPaymentsToday).toBeUndefined();
  });

  it("does NOT count a cancelled order", async () => {
    setupAdminWithAllPerms();
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") {
        return ordersFilterAwareMock({
          paid: { count: 0, grossCents: 0 },
          failed: { count: 0, grossCents: 0 },
          cancelled: { count: 1, grossCents: 5000 },
        })();
      }
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((result as any).failedPaymentsToday).toEqual({ count: 0, grossCents: 0 });
  });

  it("does NOT count a chargeback order", async () => {
    setupAdminWithAllPerms();
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") {
        return ordersFilterAwareMock({
          paid: { count: 0, grossCents: 0 },
          failed: { count: 0, grossCents: 0 },
          chargeback: { count: 1, grossCents: 9900 },
        })();
      }
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((result as any).failedPaymentsToday).toEqual({ count: 0, grossCents: 0 });
  });

  it("failed-payments query filters on updated_at, not paid_at (design doc §5.2)", async () => {
    setupAdminWithAllPerms();
    const capturedFilterSets: Array<Record<string, unknown>> = [];

    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") {
        const filters: Record<string, unknown> = {};
        let isHead = false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const chain: Record<string, any> = {};
        const passthrough = ["order", "limit", "single", "not", "in", "is", "neq"];
        for (const m of passthrough) chain[m] = vi.fn(() => chain);
        chain.eq = vi.fn((col: string, val: unknown) => { filters[col] = val; return chain; });
        chain.gte = vi.fn((col: string, val: unknown) => { filters[`gte:${col}`] = val; return chain; });
        chain.lt = vi.fn((col: string, val: unknown) => { filters[`lt:${col}`] = val; return chain; });
        chain.select = vi.fn((cols: string, options?: { head?: boolean }) => {
          if (options?.head) isHead = true;
          filters.__cols = cols;
          return chain;
        });
        chain.maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }));
        chain.then = (resolve: (v: unknown) => void) => {
          capturedFilterSets.push({ ...filters });
          const isSum = typeof filters.__cols === "string" && (filters.__cols as string).includes("sum()");
          const result = isHead
            ? { data: null, count: 0, error: null }
            : isSum
              ? { data: [{ gross: 0 }], error: null }
              : { data: null, error: null };
          return Promise.resolve(result).then(resolve);
        };
        return chain;
      }
      return qb({ count: 0, oldest: null });
    });

    await getAdminToday();

    // The failed-payments query (status === "failed") must filter on updated_at,
    // not paid_at — a failed order has no paid_at (design doc §5.2).
    const failedFilters = capturedFilterSets.filter((f) => f.status === "failed");
    expect(failedFilters.length).toBeGreaterThan(0);
    for (const f of failedFilters) {
      const gteKeys = Object.keys(f).filter((k) => k.startsWith("gte:"));
      const ltKeys = Object.keys(f).filter((k) => k.startsWith("lt:"));
      expect(gteKeys).toEqual(["gte:updated_at"]);
      expect(ltKeys).toEqual(["lt:updated_at"]);
    }
  });

  it("does NOT count a failed order whose updated_at was yesterday (Colombo day boundary)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T10:00:00Z")); // 15:30 Colombo, 24 Nov
    setupAdminWithAllPerms();

    // A filter-aware mock that only counts a failed row when the gte/lt bounds
    // passed by the implementation actually bracket "today" — a failed order
    // updated yesterday must fall outside [start, end) and not be summed.
    const YESTERDAY_UPDATED_AT = "2026-11-23T10:00:00.000Z"; // 23 Nov Colombo
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") {
        const filters: Record<string, unknown> = {};
        let isHead = false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const chain: Record<string, any> = {};
        const passthrough = ["order", "limit", "single", "not", "in", "is", "neq"];
        for (const m of passthrough) chain[m] = vi.fn(() => chain);
        chain.eq = vi.fn((col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        });
        chain.gte = vi.fn((col: string, val: unknown) => {
          filters[`gte_${col}`] = val;
          return chain;
        });
        chain.lt = vi.fn((col: string, val: unknown) => {
          filters[`lt_${col}`] = val;
          return chain;
        });
        chain.select = vi.fn((cols: string, options?: { head?: boolean }) => {
          if (options?.head) isHead = true;
          filters.__cols = cols;
          return chain;
        });
        chain.maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }));
        chain.then = (resolve: (v: unknown) => void) => {
          const status = filters.status as string;
          const inRange =
            status === "failed" &&
            filters.gte_updated_at &&
            filters.lt_updated_at &&
            YESTERDAY_UPDATED_AT >= (filters.gte_updated_at as string) &&
            YESTERDAY_UPDATED_AT < (filters.lt_updated_at as string);
          const count = inRange ? 1 : 0;
          const gross = inRange ? 5000 : 0;
          const isSum = typeof filters.__cols === "string" && (filters.__cols as string).includes("sum()");
          const result = isHead
            ? { data: null, count: status === "paid" ? 0 : count, error: null }
            : isSum
              ? { data: [{ gross: status === "paid" ? 0 : gross }], error: null }
              : { data: null, error: null };
          return Promise.resolve(result).then(resolve);
        };
        return chain;
      }
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    vi.useRealTimers();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((result as any).failedPaymentsToday).toEqual({ count: 0, grossCents: 0 });
  });

  it("counts a failed order whose updated_at is today, summing total_cents into grossCents", async () => {
    setupAdminWithAllPerms();
    mockFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return qb({ rows: [] });
      if (table === "orders") {
        return ordersFilterAwareMock({
          paid: { count: 0, grossCents: 0 },
          failed: { count: 3, grossCents: 12345 },
        })();
      }
      return qb({ count: 0, oldest: null });
    });
    const result = await getAdminToday();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((result as any).failedPaymentsToday).toEqual({ count: 3, grossCents: 12345 });
  });

  it("returns { count: 0, grossCents: 0 } for zero failed orders today, never an error/throw", async () => {
    setupAdminWithAllPerms();
    setupEmptyQueues();
    const result = await expect(getAdminToday()).resolves.toMatchObject({ ok: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = (await getAdminToday()) as any;
    expect(r.failedPaymentsToday).toEqual({ count: 0, grossCents: 0 });
    void result;
  });
});
