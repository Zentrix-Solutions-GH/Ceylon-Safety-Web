// L-017: listAuditLog — /admin/audit-log, Super Admin only

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireSuperAdmin: vi.fn(),
}));

import { requireSuperAdmin } from "@/lib/auth/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { listAuditLog } from "@/lib/admin/audit-log";
import type { AuditEventName } from "@/types/audit";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const SUPER_ADMIN = {
  id: "sa-00000001-0000-4000-8000-000000000001",
  email: "sa@example.com",
  claimedRole: "super_admin" as const,
  hasTotpEnrolled: true,
  hasAuthenticatorLevel: true,
};

const ACTOR_A = "actor-0001-0000-4000-8000-000000000001";
const ACTOR_B = "actor-0002-0000-4000-8000-000000000002";

function makeRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 1,
    actor_id: ACTOR_A,
    action: "article.save" as AuditEventName,
    entity_type: "article",
    entity_id: "ent-001",
    before: null,
    after: { title: "Test" },
    created_at: "2026-12-24T10:00:00Z",
    profiles: { display_name: "Alice" },
    ...overrides,
  };
}

// ── Supabase mock builder ─────────────────────────────────────────────────────

type QueryResult = { data: unknown; error: unknown };

function makeDbMock(result: QueryResult) {
  // Chain: .from().select().order().order().lt/gte/eq/...().limit()
  // We need to support arbitrary chaining, returning `this` until the terminal `.then`.
  const chain: Record<string, unknown> = {};
  const methods = ["select", "order", "lt", "lte", "gte", "eq", "limit", "or"];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  // Make it thenable so `await db.from(...).select(...)...` resolves
  chain.then = (resolve: (v: QueryResult) => unknown) => Promise.resolve(result).then(resolve);
  const from = vi.fn().mockReturnValue(chain);
  const client = { from };
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(client as never);
  return { from, chain };
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

function mockAuthSuperAdmin() {
  vi.mocked(requireSuperAdmin).mockResolvedValue({ ok: true, user: SUPER_ADMIN });
}

function mockAuthDenied(code: "not_allowed" | "unauthenticated" = "not_allowed") {
  vi.mocked(requireSuperAdmin).mockResolvedValue({ ok: false, code } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("listAuditLog", () => {
  // 1. not_allowed: admin role
  it("returns not_allowed when requireSuperAdmin returns not_allowed (admin role)", async () => {
    mockAuthDenied("not_allowed");

    const result = await listAuditLog({});

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("not_allowed");
    }
  });

  // 2. not_allowed: editor role (same gate, different caller context)
  it("returns not_allowed when requireSuperAdmin returns not_allowed (editor role)", async () => {
    vi.mocked(requireSuperAdmin).mockResolvedValue({
      ok: false,
      code: "not_allowed",
    } as never);

    const result = await listAuditLog({});

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("not_allowed");
    }
  });

  // 3. not_allowed: signed out
  it("returns unauthenticated when requireSuperAdmin returns unauthenticated", async () => {
    mockAuthDenied("unauthenticated");

    const result = await listAuditLog({});

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("unauthenticated");
    }
  });

  // 4. happy path: rows returned newest-first
  it("returns rows in created_at DESC order", async () => {
    mockAuthSuperAdmin();
    const rows = [
      makeRow({ id: 3, created_at: "2026-12-24T12:00:00Z" }),
      makeRow({ id: 2, created_at: "2026-12-24T11:00:00Z" }),
      makeRow({ id: 1, created_at: "2026-12-24T10:00:00Z" }),
    ];
    makeDbMock({ data: rows, error: null });

    const result = await listAuditLog({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(3);
      // Verify newest-first ordering preserved as returned from DB
      expect(result.rows[0].createdAt >= result.rows[1].createdAt).toBe(true);
      expect(result.rows[1].createdAt >= result.rows[2].createdAt).toBe(true);
      // AC1: actor name resolved from profiles join
      expect(result.rows[0].actorName).toBe("Alice");
    }
  });

  // 5. cursor pagination: second page
  it("returns nextCursor when more rows exist, and accepts cursor for second page", async () => {
    mockAuthSuperAdmin();
    const PAGE_SIZE = 50; // whatever the implementation uses
    // First page: returns PAGE_SIZE rows; function should detect more and provide nextCursor
    const firstPageRows = Array.from({ length: PAGE_SIZE + 1 }, (_, i) =>
      makeRow({ id: PAGE_SIZE + 1 - i, created_at: `2026-12-24T${String(10 + i).padStart(2, "0")}:00:00Z` })
    );
    makeDbMock({ data: firstPageRows, error: null });

    const page1 = await listAuditLog({});

    expect(page1.ok).toBe(true);
    if (page1.ok) {
      expect(page1.nextCursor).toBeDefined();
      // The sentinel row must be popped; returned rows must be exactly PAGE_SIZE, not PAGE_SIZE+1
      expect(page1.rows).toHaveLength(PAGE_SIZE);
    }

    // Second page with cursor
    mockAuthSuperAdmin();
    const secondPageRows = [makeRow({ id: 10, created_at: "2026-12-20T10:00:00Z" })];
    makeDbMock({ data: secondPageRows, error: null });

    const cursor = page1.ok ? page1.nextCursor : undefined;
    const page2 = await listAuditLog({ cursor });

    expect(page2.ok).toBe(true);
    if (page2.ok) {
      expect(page2.rows).toHaveLength(1);
    }
  });

  // 6. filter by action
  it("passes action filter through to the query", async () => {
    mockAuthSuperAdmin();
    const filtered = [makeRow({ action: "article.publish" as AuditEventName })];
    const { chain } = makeDbMock({ data: filtered, error: null });

    const result = await listAuditLog({ action: "article.publish" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].action).toBe("article.publish");
    }
    // The chain's eq should have been called (filter applied)
    expect(chain.eq).toHaveBeenCalled();
  });

  // 7. filter by actor_id
  it("passes actor_id filter through to the query", async () => {
    mockAuthSuperAdmin();
    const filtered = [makeRow({ actor_id: ACTOR_B })];
    const { chain } = makeDbMock({ data: filtered, error: null });

    const result = await listAuditLog({ actorId: ACTOR_B });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].actorId).toBe(ACTOR_B);
    }
    expect(chain.eq).toHaveBeenCalled();
  });

  // 8. filter by date_from + date_to
  it("passes date range filters through to the query", async () => {
    mockAuthSuperAdmin();
    const filtered = [makeRow({ created_at: "2026-12-20T10:00:00Z" })];
    const { chain } = makeDbMock({ data: filtered, error: null });

    const result = await listAuditLog({
      dateFrom: "2026-12-19T00:00:00Z",
      dateTo: "2026-12-21T00:00:00Z",
    });

    expect(result.ok).toBe(true);
    // gte and lte (or lt) should have been called for date filtering
    const gteOrLte = (chain.gte as ReturnType<typeof vi.fn>).mock.calls.length +
      (chain.lte as ReturnType<typeof vi.fn>).mock.calls.length +
      (chain.lt as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(gteOrLte).toBeGreaterThanOrEqual(1);
  });

  // 9. deleted entity_id: row still returned
  it("returns rows whose entity_id references a deleted entity", async () => {
    mockAuthSuperAdmin();
    const rows = [makeRow({ entity_id: "deleted-ent-999", entity_type: "article" })];
    makeDbMock({ data: rows, error: null });

    const result = await listAuditLog({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows[0].entityId).toBe("deleted-ent-999");
    }
  });

  // 10. large before/after JSON
  it("returns raw JSONB regardless of size without truncating", async () => {
    mockAuthSuperAdmin();
    const largeJson = { content: "x".repeat(100_000), nested: { a: 1, b: 2 } };
    const rows = [makeRow({ before: largeJson, after: largeJson })];
    makeDbMock({ data: rows, error: null });

    const result = await listAuditLog({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows[0].before).toEqual(largeJson);
      expect(result.rows[0].after).toEqual(largeJson);
    }
  });
});
