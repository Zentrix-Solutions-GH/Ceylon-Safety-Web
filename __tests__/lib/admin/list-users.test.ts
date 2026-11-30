// S-105: listUsers — unit tests (no real DB; mocks Supabase, requireStaff, audit helpers)

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config.upstash", () => ({ upstashConfig: vi.fn().mockReturnValue(null) }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/audit/index", () => ({
  writeSessionStart: vi.fn().mockResolvedValue(undefined),
  writeSupportRead: vi.fn().mockResolvedValue(undefined),
  writeAuditRow: vi.fn().mockResolvedValue(undefined),
}));
// Upstash absent in tests — bulk-paging dedup uses in-memory fallback
vi.mock("@upstash/redis", () => ({ Redis: vi.fn() }));

import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { writeSessionStart, writeSupportRead, writeAuditRow } from "@/lib/audit/index";
import { upstashConfig } from "@/lib/config.upstash";
import { Redis } from "@upstash/redis";

// Import after mocks are in place
const { listUsers } = await import("@/lib/admin/list-users");

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const ADMIN_USER = {
  id: "a0000000-0000-4000-8000-000000000001",
  email: "admin@example.com",
  claimedRole: "admin" as const,
  hasAuthenticatorLevel: true,
  hasTotpEnrolled: false,
  lastFullSignIn: "2026-11-30T08:00:00Z",
};

const SUPER_ADMIN_USER = {
  id: "a0000000-0000-4000-8000-000000000002",
  email: "super@example.com",
  claimedRole: "super_admin" as const,
  hasAuthenticatorLevel: true,
  hasTotpEnrolled: true,
  lastFullSignIn: "2026-11-30T09:00:00Z",
};

// A minimal customer row as returned by the query
function makeCustomer(overrides: Record<string, unknown> = {}) {
  return {
    id: "c0000000-0000-4000-8000-000000000010",
    display_name: "Alice Test",
    email: "alice@example.com",
    created_at: "2026-01-01T00:00:00Z",
    status: "active",
    deleted_at: null,
    paid_orders_count: [{ count: 3 }], // Supabase join returns array of { count }
    ...overrides,
  };
}

function makeSupabaseMock(rows: unknown[], count = rows.length) {
  const selectMock = vi.fn().mockReturnThis();
  const notMock = vi.fn().mockReturnThis();
  const ilikeMock = vi.fn().mockReturnThis();
  const orMock = vi.fn().mockReturnThis();
  const eqMock = vi.fn().mockReturnThis();
  const orderMock = vi.fn().mockReturnThis();
  const rangeMock = vi.fn().mockResolvedValue({ data: rows, error: null, count });

  // getStaffIds calls .from("user_roles").select() directly (no .eq()).  Return empty list.
  const userRolesChain = {
    select: vi.fn().mockResolvedValue({ data: [], error: null }),
  };

  // main profiles query chain
  const profilesChain = {
    select: selectMock,
    not: notMock,
    ilike: ilikeMock,
    or: orMock,
    eq: eqMock,
    order: orderMock,
    range: rangeMock,
  };

  const fromMock = vi.fn().mockImplementation((table: string) => {
    if (table === "user_roles") return userRolesChain;
    return profilesChain;
  });

  return { from: fromMock, _select: selectMock, _not: notMock, _ilike: ilikeMock, _or: orMock, _eq: eqMock, _range: rangeMock };
}

const mockRequireStaff = vi.mocked(requireStaff);
const mockServiceClient = vi.mocked(createSupabaseServiceRoleClient);
const mockWriteSessionStart = vi.mocked(writeSessionStart);
const mockWriteSupportRead = vi.mocked(writeSupportRead);
const mockWriteAuditRow = vi.mocked(writeAuditRow);
const mockUpstashConfig = vi.mocked(upstashConfig);
const MockRedis = vi.mocked(Redis);

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── AC8: permission checks ───────────────────────────────────────────────────

describe("AC8: permission enforcement", () => {
  it("returns not_allowed for an Editor", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const result = await listUsers({ page: 1 });
    expect(result).toEqual({ ok: false, code: "not_allowed" });
    expect(mockRequireStaff).toHaveBeenCalledWith("users.read");
  });

  it("returns not_allowed for an Admin without users.read", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const result = await listUsers({ page: 1 });
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("propagates mfa_required from requireStaff", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "mfa_required" });
    const result = await listUsers({ page: 1 });
    expect(result).toEqual({ ok: false, code: "mfa_required" });
  });

  it("propagates reauth_required from requireStaff", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "reauth_required" });
    const result = await listUsers({ page: 1 });
    expect(result).toEqual({ ok: false, code: "reauth_required" });
  });
});

// ─── AC1: basic list return shape ─────────────────────────────────────────────

describe("AC1: returns UserListItem fields, 25 per page", () => {
  it("returns display_name, email, joined, status, paid_orders_count", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([makeCustomer()]);
    mockServiceClient.mockReturnValue(mock as never);

    const result = await listUsers({ page: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]).toMatchObject({
      displayName: "Alice Test",
      email: "alice@example.com",
      joinedAt: "2026-01-01T00:00:00Z",
      status: "active",
      paidOrdersCount: 3,
    });
  });

  it("filters orders to paid status only (AC1/AC7)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1 });
    expect(mock._eq).toHaveBeenCalledWith("orders.status", "paid");
  });

  it("requests exactly 25 rows (range 0-24 for page 1)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1 });
    expect(mock._range).toHaveBeenCalledWith(0, 24);
  });

  it("offsets correctly for page 2 (range 25-49)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 2 });
    expect(mock._range).toHaveBeenCalledWith(25, 49);
  });
});

// ─── AC2: search validation and rate limiting ─────────────────────────────────

describe("AC2: search validation", () => {
  it("returns validation_failed for a 1-character search", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: 1, search: "a" });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "search" });
  });

  it("returns validation_failed for a 2-character search", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: 1, search: "ab" });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "search" });
  });

  it("allows exactly 3 characters", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);
    const result = await listUsers({ page: 1, search: "abc" });
    expect(result.ok).toBe(true);
  });

  it("returns validation_failed for search > 30 characters", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: 1, search: "a".repeat(31) });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "search" });
  });

  it("returns rate_limited after 30 searches in one minute (in-memory fallback)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: { ...ADMIN_USER, id: `rate-test-${Date.now()}`, lastFullSignIn: `2026-11-30T10:00:00.${Date.now()}Z` } });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    for (let i = 0; i < 30; i++) {
      const r = await listUsers({ page: 1, search: "abc" });
      expect(r.ok).toBe(true);
    }
    const over = await listUsers({ page: 1, search: "abc" });
    expect(over).toEqual({ ok: false, code: "rate_limited" });
  });

  it("resets in-memory fixed window after 60 s and allows 30 more searches", async () => {
    const user = { ...ADMIN_USER, id: `rate-reset-${Date.now()}`, lastFullSignIn: `2026-11-30T10:01:00.${Date.now()}Z` };
    mockRequireStaff.mockResolvedValue({ ok: true, user });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    const base = Date.now();
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(base);

    // Fill the first window
    for (let i = 0; i < 30; i++) await listUsers({ page: 1, search: "abc" });
    const blocked = await listUsers({ page: 1, search: "abc" });
    expect(blocked).toEqual({ ok: false, code: "rate_limited" });

    // Advance 61 s — fixed window should have expired
    dateSpy.mockReturnValue(base + 61_000);
    const afterReset = await listUsers({ page: 1, search: "abc" });
    expect(afterReset.ok).toBe(true);

    dateSpy.mockRestore();
  });
});

// ─── EC1: SQL wildcard escaping ───────────────────────────────────────────────

describe("EC1: SQL wildcard escaping", () => {
  it("escapes % in search term before ILIKE", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1, search: "abc%" });
    // The .or() first arg should contain the escaped % (→ \%)
    expect(mock._or).toHaveBeenCalledWith(
      expect.stringContaining("\\%"),
      expect.anything(),
    );
  });

  it("escapes _ in search term before ILIKE", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1, search: "abc_def" });
    expect(mock._or).toHaveBeenCalledWith(
      expect.stringContaining("\\_"),
      expect.anything(),
    );
  });
});

// ─── AC4/AC5: anonymised rows ─────────────────────────────────────────────────

describe("AC4/AC5: anonymised rows", () => {
  it("returns displayName 'Deleted user' and email null for anonymised row", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([
      makeCustomer({ deleted_at: "2026-10-01T00:00:00Z", display_name: "Real Name", email: "real@example.com" }),
    ]);
    mockServiceClient.mockReturnValue(mock as never);

    const result = await listUsers({ page: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0].displayName).toBe("Deleted user");
    expect(result.items[0].email).toBeNull();
  });

  it("never returns phone, address, or billingDetails fields", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([
      makeCustomer({ phone: "0771234567", address: "123 Main St", billing_details: { card: "4111" } }),
    ]);
    mockServiceClient.mockReturnValue(mock as never);

    const result = await listUsers({ page: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = result.items[0] as unknown as Record<string, unknown>;
    expect(item.phone).toBeUndefined();
    expect(item.address).toBeUndefined();
    expect(item.billingDetails).toBeUndefined();
    expect(item.billing_details).toBeUndefined();
  });
});

// ─── AC6: bulk paging audit row ───────────────────────────────────────────────

describe("AC6: bulk paging audit row", () => {
  it("does not write users.bulk_paging on page 20", async () => {
    const ts = Date.now();
    const user = { ...ADMIN_USER, id: `bulk-p20-${ts}`, lastFullSignIn: `2026-11-30T10:${ts}Z` };
    mockRequireStaff.mockResolvedValue({ ok: true, user });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 20 });
    const bulkCalls = mockWriteAuditRow.mock.calls.filter(
      (c) => c[0].action === "users.bulk_paging"
    );
    expect(bulkCalls).toHaveLength(0);
  });

  it("writes users.bulk_paging exactly once when page 21 is first requested", async () => {
    const user = { ...ADMIN_USER, id: `bulk-p21-${Date.now()}`, lastFullSignIn: `2026-11-30T11:${Date.now()}Z` };
    mockRequireStaff.mockResolvedValue({ ok: true, user });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 21 });
    const bulkCalls = mockWriteAuditRow.mock.calls.filter(
      (c) => c[0].action === "users.bulk_paging"
    );
    expect(bulkCalls).toHaveLength(1);
    expect(bulkCalls[0][0].actorId).toBe(user.id);
  });

  it("writes users.bulk_paging only once across two requests beyond page 20 in the same session", async () => {
    const ts = Date.now();
    const user = { ...ADMIN_USER, id: `bulk-once-${ts}`, lastFullSignIn: `2026-11-30T12:${ts}Z` };
    mockRequireStaff.mockResolvedValue({ ok: true, user });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 21 });
    await listUsers({ page: 22 });
    const bulkCalls = mockWriteAuditRow.mock.calls.filter(
      (c) => c[0].action === "users.bulk_paging"
    );
    expect(bulkCalls).toHaveLength(1);
  });
});

// ─── AC9: support.read for Super Admin ───────────────────────────────────────

describe("AC9: Super Admin writes support.read once per session", () => {
  it("writes support.read when caller is Super Admin", async () => {
    const ts = Date.now();
    const user = { ...SUPER_ADMIN_USER, id: `sa-read-${ts}`, lastFullSignIn: `2026-11-30T13:${ts}Z` };
    mockRequireStaff.mockResolvedValue({ ok: true, user });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1 });
    const sessionKey = user.lastFullSignIn ?? user.id;
    expect(mockWriteSupportRead).toHaveBeenCalledWith(
      user.id,
      sessionKey,
      "users_list",
      "all",
    );
  });

  it("does not write support.read when caller is a regular Admin", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1 });
    expect(mockWriteSupportRead).not.toHaveBeenCalled();
  });
});

// ─── writeSessionStart called on every request ───────────────────────────────

describe("audit: writeSessionStart called on every request", () => {
  it("calls writeSessionStart with actorId and sessionKey (lastFullSignIn)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1 });
    const sessionKey = ADMIN_USER.lastFullSignIn ?? ADMIN_USER.id;
    expect(mockWriteSessionStart).toHaveBeenCalledWith(ADMIN_USER.id, sessionKey);
  });
});

// ─── AC3: Super Admin hidden from query ──────────────────────────────────────

describe("AC3: Super Admin IDs excluded from query", () => {
  it("includes the real super_admin UUID in the .not() exclusion argument", async () => {
    const saId = "eeeeeeee-0000-4000-8000-000000000001";
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });

    // Advance time by 60 min to bust any prior cache (5-min TTL, prior tests may set future expiresAt).
    const realNow = Date.now();
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(realNow + 60 * 60 * 1000);

    const userRolesChain = {
      select: vi.fn().mockResolvedValue({ data: [{ user_id: saId }], error: null }),
    };
    const profilesChain = {
      select: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
    };
    mockServiceClient.mockReturnValue({
      from: vi.fn().mockImplementation((t: string) =>
        t === "user_roles" ? userRolesChain : profilesChain,
      ),
    } as never);

    await listUsers({ page: 1 });
    dateSpy.mockRestore();

    // The saId must appear inside the (..) exclusion string passed to .not()
    expect(profilesChain.not).toHaveBeenCalledWith(
      "id",
      "in",
      expect.stringContaining(saId),
    );
  });
});

// ─── Page validation ──────────────────────────────────────────────────────────

describe("page validation", () => {
  it("returns validation_failed for page 0", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: 0 });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "page" });
  });

  it("returns validation_failed for negative page", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: -1 });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "page" });
  });
});

// ─── EC1b: PostgREST injection characters ────────────────────────────────────

describe("EC1b: PostgREST filter injection characters rejected", () => {
  it("returns validation_failed for search containing a comma", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: 1, search: "abc,xyz" });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "search" });
  });

  it("returns validation_failed for search containing a parenthesis", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });
    const result = await listUsers({ page: 1, search: "abc(d" });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "search" });
  });
});

// ─── EC2: staff Admin IDs excluded from customer list ────────────────────────

describe("EC2: staff (Admin) rows excluded from results", () => {
  it("excludes a staff Admin ID via .not() so an Admin email search returns empty", async () => {
    const staffId = "d0000000-0000-4000-8000-000000000099";
    mockRequireStaff.mockResolvedValue({ ok: true, user: ADMIN_USER });

    // Advance time by 90 min past real now to bust any cache a prior test may have
    // populated (caches have 5-min TTL; prior AC3 test sets expiresAt at realNow+60min).
    const realNow = Date.now();
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(realNow + 90 * 60 * 1000);

    // getStaffIds: awaits select() directly (no .eq()) — includes all roles.
    const userRolesChain = {
      select: vi.fn().mockResolvedValue({ data: [{ user_id: staffId }], error: null }),
    };
    const profilesChain = {
      select: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
    };
    mockServiceClient.mockReturnValue({
      from: vi.fn().mockImplementation((table: string) =>
        table === "user_roles" ? userRolesChain : profilesChain,
      ),
    } as never);

    const result = await listUsers({ page: 1, search: "adm" });
    dateSpy.mockRestore();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // .not() must have been called with the staffId in the exclusion list
    expect(profilesChain.not).toHaveBeenCalledWith(
      "id",
      "in",
      expect.stringContaining(staffId),
    );
    expect(result.items).toHaveLength(0);
  });
});

// ─── AC2: Upstash Redis rate-limit path ──────────────────────────────────────
// The module-level _redis singleton is set once on the first getRedis() call.
// We test the Redis code path by pre-configuring the Redis constructor mock
// before the module is first imported, via the top-level MockRedis mock.
// We control per-call behaviour by capturing the constructed instance.

describe("AC2: Upstash Redis rate-limit path", () => {
  // Shared per-describe: Redis instance whose methods we control per test.
  const redisMethods = {
    set: vi.fn(),
    incr: vi.fn(),
  };

  beforeEach(() => {
    // Activate the Redis path: upstashConfig returns a config and Redis constructor
    // returns our controlled instance.
    mockUpstashConfig.mockReturnValue({ url: "https://fake.upstash.io", token: "fake", hashSecret: "fake" });
    MockRedis.mockImplementation(() => redisMethods as never);
    // Reset per-test method behaviour
    redisMethods.set.mockReset();
    redisMethods.incr.mockReset();
  });

  afterEach(() => {
    // Restore: subsequent tests use in-memory fallback
    mockUpstashConfig.mockReturnValue(null);
  });

  it("calls SET NX EX on every search to initialise key with TTL", async () => {
    redisMethods.set.mockResolvedValue("OK");
    redisMethods.incr.mockResolvedValue(1);

    mockRequireStaff.mockResolvedValue({ ok: true, user: { ...ADMIN_USER, id: `redis-set-${Date.now()}` } });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1, search: "abc" });

    expect(redisMethods.set).toHaveBeenCalledWith(
      expect.stringContaining("list-users-search:"),
      "0",
      { nx: true, ex: 60 },
    );
    expect(redisMethods.incr).toHaveBeenCalledTimes(1);
  });

  it("returns rate_limited when Redis INCR returns 31", async () => {
    redisMethods.set.mockResolvedValue(null);
    redisMethods.incr.mockResolvedValue(31);

    mockRequireStaff.mockResolvedValue({ ok: true, user: { ...ADMIN_USER, id: `redis-rl-${Date.now()}` } });

    const result = await listUsers({ page: 1, search: "abc" });
    expect(result).toEqual({ ok: false, code: "rate_limited" });
  });

  it("allows call 30 (INCR=30) and blocks call 31 (INCR=31)", async () => {
    redisMethods.set.mockResolvedValue(null);

    mockRequireStaff.mockResolvedValue({ ok: true, user: { ...ADMIN_USER, id: `redis-30-${Date.now()}` } });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    redisMethods.incr.mockResolvedValue(30);
    const allowed = await listUsers({ page: 1, search: "abc" });
    expect(allowed.ok).toBe(true);

    redisMethods.incr.mockResolvedValue(31);
    const blocked = await listUsers({ page: 1, search: "abc" });
    expect(blocked).toEqual({ ok: false, code: "rate_limited" });
  });

  it("fails open when Redis set throws", async () => {
    redisMethods.set.mockRejectedValue(new Error("connection refused"));

    mockRequireStaff.mockResolvedValue({ ok: true, user: { ...ADMIN_USER, id: `redis-err-${Date.now()}` } });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    const result = await listUsers({ page: 1, search: "abc" });
    expect(result.ok).toBe(true); // fail open
  });
});

// ─── AC9 dedup: Super Admin second call in same session ──────────────────────

describe("AC9 dedup: Super Admin support.read written only once per session", () => {
  it("calls writeSupportRead exactly once even when listUsers is called twice in the same session", async () => {
    const ts = Date.now();
    const user = { ...SUPER_ADMIN_USER, id: `sa-dedup2-${ts}`, lastFullSignIn: `2026-11-30T14:${ts}Z` };
    mockRequireStaff.mockResolvedValue({ ok: true, user });
    const mock = makeSupabaseMock([]);
    mockServiceClient.mockReturnValue(mock as never);

    await listUsers({ page: 1 });
    await listUsers({ page: 1 });

    // listUsers deduplicates via _supportReadWritten; second call must not invoke writeSupportRead again.
    expect(mockWriteSupportRead).toHaveBeenCalledTimes(1);
    const sessionKey = user.lastFullSignIn ?? user.id;
    expect(mockWriteSupportRead).toHaveBeenCalledWith(user.id, sessionKey, "users_list", "all");
  });
});
