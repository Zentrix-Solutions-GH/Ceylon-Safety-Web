// L-018: listEmailLogs — validation, query, mapping. requireStaff is mocked here;
// access per role is tested in email-logs-roles.test.ts.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));

import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listEmailLogs } from "@/lib/admin/email-logs";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const ADMIN_USER = {
  id: "adm-00000001-0000-4000-8000-000000000001",
  email: "admin@example.com",
  claimedRole: "admin" as const,
  hasTotpEnrolled: true,
  hasAuthenticatorLevel: true,
};

function makeRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 100,
    to_email: "user@example.com",
    template: "welcome",
    related_type: "user",
    related_id: "u-001",
    status: "sent",
    error: null,
    created_at: "2026-12-25T10:00:00Z",
    ...overrides,
  };
}

// ── Supabase mock builder ─────────────────────────────────────────────────────

type QueryResult = { data: unknown; error: unknown };

function makeDbMock(result: QueryResult) {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "order", "lt", "eq", "limit"];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.then = (resolve: (v: QueryResult) => unknown) =>
    Promise.resolve(result).then(resolve);
  const client = { from: vi.fn().mockReturnValue(chain) };
  vi.mocked(createSupabaseServerClient).mockResolvedValue(client as never);
  return { client, chain };
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

function mockAuthAdmin() {
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: ADMIN_USER });
}

function mockAuthDenied(code: "not_allowed" | "reauth_required" = "not_allowed") {
  vi.mocked(requireStaff).mockResolvedValue({ ok: false, code } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("listEmailLogs", () => {
  // 1. Denial codes
  it("returns not_allowed when requireStaff returns not_allowed", async () => {
    mockAuthDenied("not_allowed");
    const result = await listEmailLogs({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });

  it("returns reauth_required when requireStaff returns reauth_required", async () => {
    mockAuthDenied("reauth_required");
    const result = await listEmailLogs({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("reauth_required");
  });

  // 2. No query when denied
  it("does not query the DB when denied", async () => {
    mockAuthDenied();
    const { client } = makeDbMock({ data: [], error: null });
    await listEmailLogs({});
    expect(client.from).not.toHaveBeenCalled();
  });

  // 3. Requires email_logs.read permission
  it("calls requireStaff with email_logs.read", async () => {
    mockAuthAdmin();
    makeDbMock({ data: [], error: null });
    await listEmailLogs({});
    expect(vi.mocked(requireStaff)).toHaveBeenCalledWith("email_logs.read");
  });

  // 4. Uses the server client (not service role)
  it("uses createSupabaseServerClient, not the service role client", async () => {
    mockAuthAdmin();
    makeDbMock({ data: [], error: null });
    await listEmailLogs({});
    expect(createSupabaseServerClient).toHaveBeenCalled();
  });

  // 5. Validation — invalid status
  it("returns validation_failed for unknown status", async () => {
    mockAuthAdmin();
    const { client } = makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({ status: "unknown_status" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
    expect(client.from).not.toHaveBeenCalled();
  });

  // 6. Validation — invalid template
  it("returns validation_failed for unknown template", async () => {
    mockAuthAdmin();
    const { client } = makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({ template: "not_a_real_template" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
    expect(client.from).not.toHaveBeenCalled();
  });

  // 7. Validation — cursor must be digits
  it("returns validation_failed for non-numeric cursor", async () => {
    mockAuthAdmin();
    const { client } = makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({ cursor: "abc" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
    expect(client.from).not.toHaveBeenCalled();
  });

  // 8. Validation — array param returns validation_failed
  it("returns validation_failed when status is an array", async () => {
    mockAuthAdmin();
    const { client } = makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({ status: ["sent", "failed"] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
    expect(client.from).not.toHaveBeenCalled();
  });

  it("returns validation_failed when template is an array", async () => {
    mockAuthAdmin();
    const { client } = makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({ template: ["welcome", "receipt"] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
    expect(client.from).not.toHaveBeenCalled();
  });

  it("returns validation_failed when cursor is an array", async () => {
    mockAuthAdmin();
    const { client } = makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({ cursor: ["1", "2"] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
    expect(client.from).not.toHaveBeenCalled();
  });

  // 9. Valid empty params (no filters)
  it("happy path with empty params returns ok", async () => {
    mockAuthAdmin();
    const rows = [makeRow({ id: 10 }), makeRow({ id: 9 })];
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(2);
      expect(result.nextCursor).toBeNull();
    }
  });

  // 10. Status filter
  it("applies status filter to query when status is valid", async () => {
    mockAuthAdmin();
    const { chain } = makeDbMock({ data: [], error: null });
    await listEmailLogs({ status: "sent" });
    expect(chain.eq).toHaveBeenCalledWith("status", "sent");
  });

  // 11. Template filter
  it("applies template filter to query when template is valid", async () => {
    mockAuthAdmin();
    const { chain } = makeDbMock({ data: [], error: null });
    await listEmailLogs({ template: "welcome" });
    expect(chain.eq).toHaveBeenCalledWith("template", "welcome");
  });

  // 12. Cursor filter
  it("applies .lt(id, cursor) when cursor is set", async () => {
    mockAuthAdmin();
    const { chain } = makeDbMock({ data: [], error: null });
    await listEmailLogs({ cursor: "500" });
    expect(chain.lt).toHaveBeenCalledWith("id", 500);
  });

  // 13. No cursor filter when cursor is empty string
  it("does not apply .lt when cursor is empty string", async () => {
    mockAuthAdmin();
    const { chain } = makeDbMock({ data: [], error: null });
    await listEmailLogs({ cursor: "" });
    expect(chain.lt).not.toHaveBeenCalled();
  });

  // 14. Page boundary: 51 rows returned → return 50, set nextCursor
  it("returns 50 rows and nextCursor when 51 rows come back", async () => {
    mockAuthAdmin();
    const rows = Array.from({ length: 51 }, (_, i) =>
      makeRow({ id: 100 - i })
    );
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(50);
      // nextCursor = id of the 50th row (index 49)
      expect(result.nextCursor).toBe(100 - 49);
    }
  });

  // 15. Page boundary: exactly 50 rows → no nextCursor
  it("returns null nextCursor when exactly 50 rows come back", async () => {
    mockAuthAdmin();
    const rows = Array.from({ length: 50 }, (_, i) => makeRow({ id: 100 - i }));
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(50);
      expect(result.nextCursor).toBeNull();
    }
  });

  // 16. Empty result
  it("returns empty rows and null nextCursor for empty DB result", async () => {
    mockAuthAdmin();
    makeDbMock({ data: [], error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toHaveLength(0);
      expect(result.nextCursor).toBeNull();
    }
  });

  // 17. DB error
  it("returns unknown code on DB error (logs error code only)", async () => {
    mockAuthAdmin();
    makeDbMock({ data: null, error: { code: "PGRST301", message: "some error" } });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await listEmailLogs({});
    // Code is logged, free-text message is not
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("email-logs"), "PGRST301");
    expect(spy).not.toHaveBeenCalledWith(expect.anything(), expect.stringContaining("some error"));
    spy.mockRestore();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("unknown");
  });

  // 18. Error sanitising — valid error passes through
  it("passes through a short valid error class name", async () => {
    mockAuthAdmin();
    const rows = [makeRow({ error: "SMTP_TIMEOUT" })];
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0].error).toBe("SMTP_TIMEOUT");
  });

  // 19. Error sanitising — invalid error returns 'unrecognised_error'
  it("replaces long/unsafe error values with unrecognised_error", async () => {
    mockAuthAdmin();
    const rows = [makeRow({ error: "a".repeat(200) })];
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0].error).toBe("unrecognised_error");
  });

  // 20. Error sanitising — provider sentence with customer data is replaced
  it("replaces a plain sentence containing spaces with unrecognised_error", async () => {
    mockAuthAdmin();
    const rows = [makeRow({ error: "Delivery failed for user@example.com: timeout" })];
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0].error).toBe("unrecognised_error");
  });

  it("replaces an email address without spaces with unrecognised_error", async () => {
    mockAuthAdmin();
    makeDbMock({ data: [makeRow({ error: "user@example.com" })], error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0].error).toBe("unrecognised_error");
  });

  // 21. Error sanitising — null stays null
  it("passes through null error as null", async () => {
    mockAuthAdmin();
    const rows = [makeRow({ error: null })];
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0].error).toBeNull();
  });

  // 21. Limit 51 called on query
  it("calls .limit(51) on the query", async () => {
    mockAuthAdmin();
    const { chain } = makeDbMock({ data: [], error: null });
    await listEmailLogs({});
    expect(chain.limit).toHaveBeenCalledWith(51);
  });

  // 22. Order by id descending
  it("orders by id descending", async () => {
    mockAuthAdmin();
    const { chain } = makeDbMock({ data: [], error: null });
    await listEmailLogs({});
    expect(chain.order).toHaveBeenCalledWith("id", { ascending: false });
  });

  // 23. Maps snake_case DB columns to camelCase
  it("maps DB columns to camelCase EmailLogRow fields", async () => {
    mockAuthAdmin();
    const rows = [makeRow({ id: 42, to_email: "x@example.com", related_type: "order", related_id: "ord-1", created_at: "2026-12-25T00:00:00Z" })];
    makeDbMock({ data: rows, error: null });
    const result = await listEmailLogs({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      const row = result.rows[0];
      expect(row.id).toBe(42);
      expect(row.toEmail).toBe("x@example.com");
      expect(row.relatedType).toBe("order");
      expect(row.relatedId).toBe("ord-1");
      expect(row.createdAt).toBe("2026-12-25T00:00:00Z");
    }
  });

  // 24. Valid status values pass validation
  it("accepts all valid status values without validation failure", async () => {
    for (const status of ["queued", "sent", "failed", "bounced"]) {
      vi.clearAllMocks();
      mockAuthAdmin();
      makeDbMock({ data: [], error: null });
      const result = await listEmailLogs({ status });
      expect(result.ok).toBe(true);
    }
  });
});
