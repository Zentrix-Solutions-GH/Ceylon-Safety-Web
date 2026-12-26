// AC7, AC8, EC7, EC8, EC9: changeDocumentPrice unit tests.
// No DB needed — mocks the supabase client and step-up helper.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));

const mockFrom = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(() => ({ from: mockFrom })),
}));

vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn().mockResolvedValue({
    ok: true,
    user: {
      id: "actor-uuid-0001",
      email: "admin@test.com",
      claimedRole: "admin",
      hasAuthenticatorLevel: true,
      hasTotpEnrolled: true,
    },
  }),
}));

vi.mock("@/lib/audit/index", () => ({
  writeAuditRow: vi.fn().mockResolvedValue(undefined),
  writeDenied: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/ratelimit/index", () => ({
  checkAdminWriteLimit: vi.fn().mockResolvedValue({ ok: true }),
  checkPriceDropLimit: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/alerts/owner-alert", () => ({
  sendOwnerAlert: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/auth/step-up", () => ({
  requireStepUp: vi.fn().mockResolvedValue(undefined),
  _resetCacheForTest: vi.fn(),
}));

import { changeDocumentPrice } from "@/lib/admin/actions/documents";
import { requireStaff } from "@/lib/auth/server";
import { requireStepUp } from "@/lib/auth/step-up";

const MOCK_USER = {
  id: "actor-uuid-0001",
  email: "admin@test.com",
  claimedRole: "admin" as const,
  hasAuthenticatorLevel: true,
  hasTotpEnrolled: true,
};

const DOC_ID = "aa010001-0000-4000-8000-000000000001";
const BASE_PRICE_CENTS = 100000; // LKR 1000

function makeDocRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: DOC_ID,
    price_cents: BASE_PRICE_CENTS,
    status: "draft",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function setupDocMock(docRow: ReturnType<typeof makeDocRow> | null, updateResult?: unknown) {
  let docCallCount = 0;
  mockFrom.mockImplementation((table: string) => {
    if (table === "documents") {
      docCallCount++;
      if (docCallCount === 1) {
        // Fetch call
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          is: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue(
            docRow
              ? { data: docRow, error: null }
              : { data: null, error: { code: "PGRST116", message: "not found" } }
          ),
        };
      }
      // Update call
      return {
        update: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue(
          updateResult ?? {
            data: {
              id: DOC_ID,
              price_cents: BASE_PRICE_CENTS * 2,
              updated_at: "2026-01-02T00:00:00.000Z",
            },
            error: null,
          }
        ),
      };
    }
    return { from: vi.fn() };
  });
}

describe("changeDocumentPrice — AC7: step-up required (EC8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
    vi.mocked(requireStepUp).mockResolvedValue(undefined);
  });

  it("returns mfa_required when step-up throws mfa_required", async () => {
    vi.mocked(requireStepUp).mockRejectedValueOnce(
      Object.assign(new Error("mfa_required"), { code: "mfa_required" })
    );
    setupDocMock(makeDocRow());

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 2000,
      confirmedLargeChange: false,
      authenticatorCode: undefined,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("mfa_required");
  });

  it("proceeds when step-up succeeds", async () => {
    setupDocMock(makeDocRow(), {
      data: { id: DOC_ID, price_cents: 200000, updated_at: "2026-01-02T00:00:00.000Z" },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 2000, // 100% increase — needs confirm
      confirmedLargeChange: true,
      authenticatorCode: "123456",
    });

    if (!result.ok) {
      expect(result.code).not.toBe("mfa_required");
    }
  });
});

describe("changeDocumentPrice — AC8: 50% large-change guard (EC7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
    vi.mocked(requireStepUp).mockResolvedValue(undefined);
  });

  it("allows exactly 50% increase without confirmation", async () => {
    // BASE = 100000 cents; 50% up = 150000 cents = LKR 1500
    setupDocMock(makeDocRow({ price_cents: 100000 }), {
      data: { id: DOC_ID, price_cents: 150000, updated_at: "2026-01-02T00:00:00.000Z" },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1500,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    // Exactly 50% — no large-change guard triggered
    if (!result.ok) {
      expect(result.code).not.toBe("validation_failed");
    }
  });

  it("refuses > 50% increase without confirmation (EC7)", async () => {
    // BASE = 100000 cents; 51% up = 151000 cents = LKR 1510
    setupDocMock(makeDocRow({ price_cents: 100000 }));

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1510,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("validation_failed");
      expect((result as { reason: string }).reason).toBe("confirm_large_change");
    }
  });

  it("allows > 50% increase with confirmation", async () => {
    setupDocMock(makeDocRow({ price_cents: 100000 }), {
      data: { id: DOC_ID, price_cents: 151000, updated_at: "2026-01-02T00:00:00.000Z" },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1510,
      confirmedLargeChange: true,
      authenticatorCode: "123456",
    });

    if (!result.ok) {
      expect(result.code).not.toBe("validation_failed");
    }
  });

  it("refuses > 50% drop without confirmation", async () => {
    // BASE = 100000 cents; drop to LKR 490 = 49000 cents (51% drop)
    setupDocMock(makeDocRow({ price_cents: 100000 }));

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 490,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("validation_failed");
      expect((result as { reason: string }).reason).toBe("confirm_large_change");
    }
  });

  it("allows exactly 50% drop without confirmation (EC7)", async () => {
    // BASE = 100000 cents; exactly 50% down = 50000 cents = LKR 500
    setupDocMock(makeDocRow({ price_cents: 100000 }), {
      data: { id: DOC_ID, price_cents: 50000, updated_at: "2026-01-02T00:00:00.000Z" },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 500,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    // Exactly 50% — not a large change
    if (!result.ok) {
      expect(result.code).not.toBe("validation_failed");
    }
  });
});

describe("changeDocumentPrice — EC9: daily drop limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
    vi.mocked(requireStepUp).mockResolvedValue(undefined);
  });

  const DROP = { documentId: DOC_ID, newPriceLkr: 400, confirmedLargeChange: true, authenticatorCode: "123456" };

  it("refuses a drop over 50% with rate_limited when the daily limit is used up, and changes nothing", async () => {
    vi.mocked(checkPriceDropLimit).mockResolvedValueOnce({ ok: false, reason: "rate_limited" });
    setupDocMock(makeDocRow({ price_cents: 100000 }));

    await expect(changeDocumentPrice(DROP)).resolves.toEqual({ ok: false, code: "rate_limited", reason: "daily_drop_limit" });
    expect(checkPriceDropLimit).toHaveBeenCalledWith("actor-uuid-0001");
    expect(mockFrom).toHaveBeenCalledTimes(1); // the read only, no update
  });

  it("does not blame the daily limit when the limiter itself is down", async () => {
    vi.mocked(checkPriceDropLimit).mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    setupDocMock(makeDocRow({ price_cents: 100000 }));

    await expect(changeDocumentPrice(DROP)).resolves.toMatchObject({ ok: false, code: "unknown" });
    expect(mockFrom).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a large increase", 1510],
    ["a drop of exactly 50%", 500],
  ])("does not use the daily limit for %s", async (_name, newPriceLkr) => {
    setupDocMock(makeDocRow({ price_cents: 100000 }));
    const result = await changeDocumentPrice({ ...DROP, newPriceLkr });
    expect(result.ok).toBe(true);
    expect(checkPriceDropLimit).not.toHaveBeenCalled();
  });
});

describe("changeDocumentPrice — owner alert on a drop over 50%", () => {
  const DROP = { documentId: DOC_ID, newPriceLkr: 400, confirmedLargeChange: true, authenticatorCode: "123456" };

  beforeEach(setupB2BeforeEach);

  it("sends price.drop_over_50pct with the document, old and new price", async () => {
    setupDocMock(makeDocRow({ price_cents: 100000, title: "Fire Checklist" }), {
      data: { id: DOC_ID, price_cents: 40000, updated_at: "2026-01-02T00:00:00.000Z" }, error: null,
    });
    const result = await changeDocumentPrice(DROP);
    expect(result.ok).toBe(true);
    expect(sendOwnerAlert).toHaveBeenCalledTimes(1);
    expect(sendOwnerAlert).toHaveBeenCalledWith("price.drop_over_50pct", expect.objectContaining({
      actorId: "actor-uuid-0001",
      field: "Price of Fire Checklist",
      oldValue: "LKR 1,000.00",
      newValue: "LKR 400.00",
    }));
  });

  it("gives every drop its own id: the email log silently drops a repeated one", async () => {
    for (const updated_at of ["2026-01-02T00:00:00.000Z", "2026-01-03T00:00:00.000Z"]) {
      setupDocMock(makeDocRow(), { data: { id: DOC_ID, price_cents: 40000, updated_at }, error: null });
      await changeDocumentPrice(DROP);
    }
    const ids = vi.mocked(sendOwnerAlert).mock.calls.map(([, d]) => d.auditRowId);
    expect(new Set(ids).size).toBe(2);
    // sendOwnerAlert stores parseInt(id) as an audit row link, so it must not start with a digit
    for (const id of ids) expect(parseInt(id, 10)).toBeNaN();
  });

  it.each([
    ["a drop of exactly 50%", 500],
    ["a large increase", 1510],
  ])("sends nothing for %s", async (_name, newPriceLkr) => {
    setupDocMock(makeDocRow());
    expect((await changeDocumentPrice({ ...DROP, newPriceLkr })).ok).toBe(true);
    expect(sendOwnerAlert).not.toHaveBeenCalled();
  });

  it("still alerts when the audit row cannot be written, because the price is already lower", async () => {
    vi.mocked(writeAuditRow).mockRejectedValueOnce(new Error("audit down"));
    setupDocMock(makeDocRow(), { data: { id: DOC_ID, price_cents: 40000, updated_at: "2026-01-02T00:00:00.000Z" }, error: null });
    await expect(changeDocumentPrice(DROP)).rejects.toThrow("audit down");
    expect(sendOwnerAlert).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the price was not saved", async () => {
    setupDocMock(makeDocRow(), { data: null, error: { code: "PGRST116" } });
    expect((await changeDocumentPrice(DROP)).ok).toBe(false);
    expect(sendOwnerAlert).not.toHaveBeenCalled();
  });

  it("still reports success when the alert itself fails", async () => {
    vi.mocked(sendOwnerAlert).mockRejectedValueOnce(new Error("mail down"));
    setupDocMock(makeDocRow());
    expect((await changeDocumentPrice(DROP)).ok).toBe(true);
  });
});

describe("changeDocumentPrice — permission", () => {
  beforeEach(setupB2BeforeEach);

  it("asks for documents.price, and a denied caller changes nothing", async () => {
    vi.mocked(requireStaff).mockResolvedValueOnce({ ok: false, code: "not_allowed" });
    await expect(
      changeDocumentPrice({ documentId: DOC_ID, newPriceLkr: 1200 }),
    ).resolves.toEqual({ ok: false, code: "not_allowed" });
    expect(requireStaff).toHaveBeenCalledWith("documents.price");
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("changeDocumentPrice — EC1: price validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
    vi.mocked(requireStepUp).mockResolvedValue(undefined);
  });

  it("refuses price 0", async () => {
    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 0,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
  });

  it("refuses negative price", async () => {
    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: -100,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
  });
});

describe("changeDocumentPrice — EC6: role removed", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns not_allowed when requireStaff fails", async () => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "not_allowed" } as never);

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1000,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });
});

describe("changeDocumentPrice — AC9: orders table never touched", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
    vi.mocked(requireStepUp).mockResolvedValue(undefined);
  });

  it("never calls supabase.from('order_items') or supabase.from('orders')", async () => {
    setupDocMock(makeDocRow({ price_cents: 100000 }), {
      data: { id: DOC_ID, price_cents: 120000, updated_at: "2026-01-02T00:00:00.000Z" },
      error: null,
    });

    const calledTables: string[] = [];
    const originalMockFrom = mockFrom.getMockImplementation();
    mockFrom.mockImplementation((table: string) => {
      calledTables.push(table);
      return originalMockFrom ? originalMockFrom(table) : {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
      };
    });

    await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    expect(calledTables).not.toContain("orders");
    expect(calledTables).not.toContain("order_items");
  });
});

describe("changeDocumentPrice — AC11: rate limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
    vi.mocked(requireStepUp).mockResolvedValue(undefined);
  });

  it("returns rate_limited when checkAdminWriteLimit refuses", async () => {
    const { checkAdminWriteLimit } = await import("@/lib/ratelimit/index");
    vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: false } as never);

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1000,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("rate_limited");
  });
});

// ── B2: optional updatedAt — version conflict guard ───────────────────────────
// Root cause of previous "rate_limited" failures: vi.clearAllMocks() clears call
// history but NOT mockResolvedValue implementations. The AC11 test sets
// checkAdminWriteLimit → { ok: false }; that implementation survived into these
// blocks. Fix: explicitly reset it to { ok: true } in every B2 beforeEach.

import { checkAdminWriteLimit, checkPriceDropLimit } from "@/lib/ratelimit/index";
import { sendOwnerAlert } from "@/lib/alerts/owner-alert";
import { writeAuditRow } from "@/lib/audit/index";

function setupB2BeforeEach() {
  vi.clearAllMocks();
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: MOCK_USER });
  vi.mocked(requireStepUp).mockResolvedValue(undefined);
  // Explicitly restore the limiter — clearAllMocks does not reset implementations.
  vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: true } as never);
}

describe("changeDocumentPrice — B2: matching updatedAt proceeds", () => {
  beforeEach(setupB2BeforeEach);

  it("proceeds and returns new price when updatedAt matches the row exactly", async () => {
    const rowUpdatedAt = "2026-01-01T00:00:00.000Z";
    const newUpdatedAt = "2026-01-02T00:00:00.000Z";
    setupDocMock(makeDocRow({ updated_at: rowUpdatedAt }), {
      data: { id: DOC_ID, price_cents: 120000, updated_at: newUpdatedAt },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      updatedAt: rowUpdatedAt,
    } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.newPriceCents).toBe(120000);
      expect(result.updatedAt).toBe(newUpdatedAt);
    }
  });

  it("proceeds when updatedAt is the same instant in Postgres '+00:00' format with microseconds", async () => {
    // Postgres: "2026-01-01T00:00:00.000000+00:00"; caller sends "2026-01-01T00:00:00.000Z".
    // Both parse to the same instant via new Date().toISOString().
    const rowUpdatedAt = "2026-01-01T00:00:00.000000+00:00";
    const callerUpdatedAt = "2026-01-01T00:00:00.000Z";
    const newUpdatedAt = "2026-01-02T00:00:00.000Z";

    setupDocMock(makeDocRow({ updated_at: rowUpdatedAt }), {
      data: { id: DOC_ID, price_cents: 120000, updated_at: newUpdatedAt },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      updatedAt: callerUpdatedAt,
    } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.newPriceCents).toBe(120000);
      expect(result.updatedAt).toBe(newUpdatedAt);
    }
  });
});

describe("changeDocumentPrice — B2: mismatched updatedAt returns version_conflict", () => {
  beforeEach(setupB2BeforeEach);

  it("returns version_conflict when updatedAt differs from the row", async () => {
    const rowUpdatedAt = "2026-01-01T00:00:00.000Z";
    const staleUpdatedAt = "2025-12-31T00:00:00.000Z";
    setupDocMock(makeDocRow({ updated_at: rowUpdatedAt }));

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      updatedAt: staleUpdatedAt,
    } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });

    expect(result.ok).toBe(false);
    expect((result as { code: string }).code).toBe("version_conflict");
  });

  it("makes no DB update on version_conflict", async () => {
    const rowUpdatedAt = "2026-01-01T00:00:00.000Z";
    const staleUpdatedAt = "2025-12-31T00:00:00.000Z";

    const updateSpy = vi.fn().mockReturnThis();
    mockFrom.mockImplementation((table: string) => {
      if (table === "documents") {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          is: vi.fn().mockReturnThis(),
          update: updateSpy,
          single: vi.fn().mockResolvedValue({
            data: makeDocRow({ updated_at: rowUpdatedAt }),
            error: null,
          }),
        };
      }
      return {};
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      updatedAt: staleUpdatedAt,
    } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });

    // Verify it's actually a conflict (not some earlier refusal)
    expect(result.ok).toBe(false);
    expect((result as { code: string }).code).toBe("version_conflict");
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("writes no audit row on version_conflict", async () => {
    const rowUpdatedAt = "2026-01-01T00:00:00.000Z";
    const staleUpdatedAt = "2025-12-31T00:00:00.000Z";
    setupDocMock(makeDocRow({ updated_at: rowUpdatedAt }));

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      updatedAt: staleUpdatedAt,
    } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });

    expect(result.ok).toBe(false);
    expect((result as { code: string }).code).toBe("version_conflict");
    expect(vi.mocked(writeAuditRow)).not.toHaveBeenCalled();
  });

  it("does not use a daily large-drop allowance on version_conflict (two allowed drops still succeed after conflicts)", async () => {
    const rowUpdatedAt = "2026-01-01T00:00:00.000Z";
    const staleUpdatedAt = "2025-12-31T00:00:00.000Z";

    // Three conflict attempts (large drops — >50% — with stale updatedAt)
    for (let i = 0; i < 3; i++) {
      mockFrom.mockReset();
      // After mockReset the ratelimiter mock is gone — restore it
      vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: true } as never);
      setupDocMock(makeDocRow({ updated_at: rowUpdatedAt, price_cents: 100000 }));
      const conflict = await changeDocumentPrice({
        documentId: DOC_ID,
        newPriceLkr: 400, // >50% drop
        confirmedLargeChange: true,
        authenticatorCode: "123456",
        updatedAt: staleUpdatedAt,
      } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });
      // Each must be a conflict (verify the counter was not consumed)
      expect(conflict.ok).toBe(false);
      expect((conflict as { code: string }).code).toBe("version_conflict");
    }

    expect(checkPriceDropLimit).not.toHaveBeenCalled();

    // Now two large drops with the correct updatedAt must still succeed
    let successCount = 0;
    for (let i = 0; i < 2; i++) {
      mockFrom.mockReset();
      vi.mocked(checkAdminWriteLimit).mockResolvedValue({ ok: true } as never);
      setupDocMock(makeDocRow({ updated_at: rowUpdatedAt, price_cents: 100000 }), {
        data: { id: DOC_ID, price_cents: 40000, updated_at: `2026-01-0${i + 2}T00:00:00.000Z` },
        error: null,
      });
      const r = await changeDocumentPrice({
        documentId: DOC_ID,
        newPriceLkr: 400,
        confirmedLargeChange: true,
        authenticatorCode: "123456",
        updatedAt: rowUpdatedAt,
      } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });
      if (r.ok) successCount++;
      else expect((r as { code: string }).code).not.toBe("rate_limited");
    }
    expect(successCount).toBe(2);
  });
});

describe("changeDocumentPrice — B2: omitted updatedAt behaves as before", () => {
  beforeEach(setupB2BeforeEach);

  it("proceeds without updatedAt and returns updated price", async () => {
    setupDocMock(makeDocRow({ price_cents: 100000 }), {
      data: { id: DOC_ID, price_cents: 120000, updated_at: "2026-01-02T00:00:00.000Z" },
      error: null,
    });

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1200,
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      // updatedAt intentionally omitted
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.newPriceCents).toBe(120000);
    }
  });
});

describe("changeDocumentPrice — B2: invalid updatedAt string", () => {
  beforeEach(setupB2BeforeEach);

  it("returns validation_failed for a non-ISO updatedAt string and does not throw", async () => {
    let threw = false;
    let result: Awaited<ReturnType<typeof changeDocumentPrice>> | undefined;

    try {
      result = await changeDocumentPrice({
        documentId: DOC_ID,
        newPriceLkr: 1200,
        confirmedLargeChange: false,
        authenticatorCode: "123456",
        updatedAt: "not-a-date",
      } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });
    } catch {
      threw = true;
    }

    expect(threw).toBe(false);
    expect(result).toBeDefined();
    // Unconditional: must be validation_failed, not any other code
    expect(result!.ok).toBe(false);
    expect((result as { code: string }).code).toBe("validation_failed");
  });
});

describe("changeDocumentPrice — B2: mismatch with large unconfirmed change returns version_conflict not confirm_large_change", () => {
  beforeEach(setupB2BeforeEach);

  it("returns version_conflict (not confirm_large_change) when updatedAt is stale and change is large", async () => {
    const rowUpdatedAt = "2026-01-01T00:00:00.000Z";
    const staleUpdatedAt = "2025-12-31T00:00:00.000Z";
    // version_conflict must be checked before large-change guard
    setupDocMock(makeDocRow({ updated_at: rowUpdatedAt, price_cents: 100000 }));

    const result = await changeDocumentPrice({
      documentId: DOC_ID,
      newPriceLkr: 1510, // >50% increase — would trigger confirm_large_change without the check
      confirmedLargeChange: false,
      authenticatorCode: "123456",
      updatedAt: staleUpdatedAt,
    } as Parameters<typeof changeDocumentPrice>[0] & { updatedAt?: string });

    expect(result.ok).toBe(false);
    expect((result as { code: string }).code).toBe("version_conflict");
    // confirm_large_change must NOT appear
    if ("reason" in result) {
      expect((result as { reason?: string }).reason).not.toBe("confirm_large_change");
    }
  });
});
