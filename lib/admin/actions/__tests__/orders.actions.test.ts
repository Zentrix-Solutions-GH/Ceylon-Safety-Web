// S-104: adminRegenerateInvoice, revokeDownload, checkPaymentStatus — AC2 coverage

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  r2Config: vi.fn(() => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn(), requireSuperAdmin: vi.fn() }));
vi.mock("@/lib/invoices/create", () => ({ regenerateInvoice: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff, requireSuperAdmin } from "@/lib/auth/server";
import { regenerateInvoice as regenerateInvoicePdf } from "@/lib/invoices/create";
import { writeAuditRow } from "@/lib/audit/index";
import {
  adminRegenerateInvoice,
  revokeDownload,
  checkPaymentStatus,
} from "@/lib/admin/actions/orders";

const SUPER_ADMIN = {
  id: "staff-sa-01",
  email: "sa@example.com",
  claimedRole: "super_admin" as const,
  hasTotpEnrolled: true,
  hasAuthenticatorLevel: true,
};

const ADMIN = {
  id: "staff-admin-01",
  email: "admin@example.com",
  claimedRole: "admin" as const,
  hasTotpEnrolled: true,
  hasAuthenticatorLevel: true,
};

// Synthetic v4-shaped UUIDs used as stable test fixtures.
const ORDER_ID = "00000000-0000-4000-8000-000000000001";
const ENT_ID = "00000000-0000-4000-8000-000000000002";
const INVALID_ID = "not-a-uuid";

/** Mocks both requireSuperAdmin and requireStaff as the given role / ok state. */
function mockAuth(ok = true) {
  if (ok) {
    vi.mocked(requireSuperAdmin).mockResolvedValue({ ok: true, user: SUPER_ADMIN } as never);
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: SUPER_ADMIN } as never);
  } else {
    vi.mocked(requireSuperAdmin).mockResolvedValue({ ok: false } as never);
    vi.mocked(requireStaff).mockResolvedValue({ ok: false } as never);
  }
}

/** Proves the M16 gate is on role: Super Admin passes, plain Admin is refused. */
function mockSuperAdminPasses() {
  vi.mocked(requireSuperAdmin).mockResolvedValue({ ok: true, user: SUPER_ADMIN } as never);
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: SUPER_ADMIN } as never);
}
function mockAdminRefused() {
  // requireSuperAdmin rejects an Admin credential (claimedRole !== "super_admin").
  vi.mocked(requireSuperAdmin).mockResolvedValue({ ok: false } as never);
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: ADMIN } as never);
}


beforeEach(() => {
  vi.resetAllMocks();
});

// ── adminRegenerateInvoice ────────────────────────────────────────────────────

describe("adminRegenerateInvoice", () => {
  it("returns validation_error for non-UUID orderId", async () => {
    const result = await adminRegenerateInvoice(INVALID_ID);
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });

  it("returns not_allowed when staff check fails", async () => {
    mockAuth(false);
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("returns unknown when regenerateInvoice PDF fails", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { status: "paid" }, error: null }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    vi.mocked(regenerateInvoicePdf).mockResolvedValue({ ok: false });
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "unknown" });
  });

  // P2: regenerateInvoicePdf throws (not resolves {ok:false}) → catch block must return unknown, not propagate
  it("returns unknown when regenerateInvoicePdf throws", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { status: "paid" }, error: null }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    vi.mocked(regenerateInvoicePdf).mockRejectedValue(new Error("unexpected"));
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "unknown" });
  });

  it("returns ok:true and writes audit row on success", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { status: "paid" }, error: null }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    vi.mocked(regenerateInvoicePdf).mockResolvedValue({ ok: true });
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: true });
    expect(vi.mocked(writeAuditRow)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "order.regenerate_invoice", entityId: ORDER_ID }),
    );
  });

  it("returns not_found when order does not exist", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: { message: "not found" } }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_found" });
  });

  it("returns not_found when order is not paid", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { status: "pending" }, error: null }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_found" });
  });

  // M16 role gate: Super Admin passes; plain Admin is refused.
  it("returns not_allowed when called by an Admin (non-Super-Admin) — M16 gate", async () => {
    mockAdminRefused();
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("proceeds past auth when called by a Super Admin — M16 gate", async () => {
    mockSuperAdminPasses();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { status: "paid" }, error: null }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    vi.mocked(regenerateInvoicePdf).mockResolvedValue({ ok: true });
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: true });
  });
});

// ── revokeDownload ────────────────────────────────────────────────────────────

describe("revokeDownload", () => {
  it("returns validation_error for invalid orderId", async () => {
    const result = await revokeDownload(INVALID_ID, ENT_ID, "reason");
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });

  it("returns validation_error for invalid entitlementId", async () => {
    const result = await revokeDownload(ORDER_ID, INVALID_ID, "reason");
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });

  it("returns validation_error for empty reason", async () => {
    const result = await revokeDownload(ORDER_ID, ENT_ID, "");
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });

  it("returns not_allowed when staff check fails", async () => {
    mockAuth(false);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("returns not_found when entitlement row is missing", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: { message: "not found" } }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "not_found" });
  });

  it("returns not_found when entitlement belongs to a different order", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: {
          id: ENT_ID,
          downloads_used: 0,
          revoked_at: null,
          order_item_id: "oi-01",
          order_items: [{ order_id: "00000000-0000-4000-8000-000000000099" }],
        },
        error: null,
      }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "not_found" });
  });

  it("returns already_done when entitlement is already revoked", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: {
          id: ENT_ID,
          downloads_used: 0,
          revoked_at: "2026-01-01T00:00:00Z",
          order_item_id: "oi-01",
          order_items: [{ order_id: ORDER_ID }],
        },
        error: null,
      }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "validation_failed", reason: "already_done" });
  });

  it("returns not_allowed when download has already been used", async () => {
    mockAuth();
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: {
          id: ENT_ID,
          downloads_used: 1,
          revoked_at: null,
          order_item_id: "oi-01",
          order_items: [{ order_id: ORDER_ID }],
        },
        error: null,
      }),
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("returns ok:true on successful revoke", async () => {
    mockAuth();
    // select() is called twice: once on the READ chain (.select(fields).eq().single())
    // and once to terminate the UPDATE chain (.update().eq().is().eq().select() → {count}).
    // mockReturnThis on first call lets the read chain chain .eq(); resolvedValue on second call ends the update.
    const selectMock = vi.fn()
      .mockReturnValueOnce({ eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: ENT_ID, downloads_used: 0, revoked_at: null, order_item_id: "oi-01", order_items: [{ order_id: ORDER_ID }] }, error: null }) })
      .mockResolvedValueOnce({ error: null, count: 1 });
    const fluent = {
      from: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: selectMock,
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: true });
  });

  // P2: audit row written on success
  it("writes audit row on successful revoke", async () => {
    mockAuth();
    const selectMock = vi.fn()
      .mockReturnValueOnce({ eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: ENT_ID, downloads_used: 0, revoked_at: null, order_item_id: "oi-01", order_items: [{ order_id: ORDER_ID }] }, error: null }) })
      .mockResolvedValueOnce({ error: null, count: 1 });
    const fluent = {
      from: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: selectMock,
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(vi.mocked(writeAuditRow)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "order.revoke_download", entityId: ORDER_ID }),
    );
  });

  // Race: concurrent download increments downloads_used between SELECT and UPDATE → count=0
  it("returns not_allowed when concurrent download wins the race (count=0)", async () => {
    mockAuth();
    const selectMock = vi.fn()
      .mockReturnValueOnce({ eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: ENT_ID, downloads_used: 0, revoked_at: null, order_item_id: "oi-01", order_items: [{ order_id: ORDER_ID }] }, error: null }) })
      .mockResolvedValueOnce({ error: null, count: 0 });
    const fluent = {
      from: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: selectMock,
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  // P1: DB update failure
  it("returns unknown when the DB update fails", async () => {
    mockAuth();
    const selectMock = vi.fn()
      .mockReturnValueOnce({ eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: ENT_ID, downloads_used: 0, revoked_at: null, order_item_id: "oi-01", order_items: [{ order_id: ORDER_ID }] }, error: null }) })
      .mockResolvedValueOnce({ error: { message: "db error" }, count: null });
    const fluent = {
      from: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: selectMock,
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "unknown" });
  });

  // M16 role gate: Super Admin passes; plain Admin is refused.
  it("returns not_allowed when called by an Admin (non-Super-Admin) — M16 gate", async () => {
    mockAdminRefused();
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("proceeds past auth when called by a Super Admin — M16 gate", async () => {
    mockSuperAdminPasses();
    const selectMock = vi.fn()
      .mockReturnValueOnce({ eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: ENT_ID, downloads_used: 0, revoked_at: null, order_item_id: "oi-01", order_items: [{ order_id: ORDER_ID }] }, error: null }) })
      .mockResolvedValueOnce({ error: null, count: 1 });
    const fluent = {
      from: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: selectMock,
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: true });
  });

  // P2: reason over 500 chars → validation_error (REASON_SCHEMA max)
  it("returns validation_error for reason over 500 chars", async () => {
    const result = await revokeDownload(ORDER_ID, ENT_ID, "a".repeat(501));
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });
});

// ── checkPaymentStatus ────────────────────────────────────────────────────────

describe("checkPaymentStatus", () => {
  it("returns validation_error for non-UUID orderId", async () => {
    const result = await checkPaymentStatus(INVALID_ID);
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });

  // M16 role gate: Super Admin passes; plain Admin is refused.
  it("returns not_allowed when called by an Admin (non-Super-Admin) — M16 gate", async () => {
    mockAdminRefused();
    const result = await checkPaymentStatus(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("returns not_implemented (stub) when called by a Super Admin", async () => {
    mockSuperAdminPasses();
    const result = await checkPaymentStatus(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_implemented" });
  });
});
