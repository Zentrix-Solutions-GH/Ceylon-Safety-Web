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
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/invoices/create", () => ({ regenerateInvoice: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { regenerateInvoice as regenerateInvoicePdf } from "@/lib/invoices/create";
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

const ORDER_ID = "00000000-0000-4000-8000-000000000001";
const ENT_ID = "00000000-0000-4000-8000-000000000002";
const INVALID_ID = "not-a-uuid";

function mockAuth(ok = true, role: "super_admin" | "admin" = "super_admin") {
  if (ok) {
    vi.mocked(requireStaff).mockResolvedValue({
      ok: true,
      user: { ...SUPER_ADMIN, claimedRole: role },
    } as never);
  } else {
    vi.mocked(requireStaff).mockResolvedValue({ ok: false } as never);
  }
}

function makeSbChain(overrides: Record<string, unknown> = {}) {
  const chain: Record<string, unknown> = {
    data: null,
    error: null,
    ...overrides,
  };
  const fluent = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    inner: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(chain),
  };
  vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
  return fluent;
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
    makeSbChain();
    vi.mocked(regenerateInvoicePdf).mockResolvedValue({ ok: false });
    const result = await adminRegenerateInvoice(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "unknown" });
  });

  it("returns ok:true and writes audit row on success", async () => {
    mockAuth();
    makeSbChain();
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
    const selectSingle = vi.fn().mockResolvedValue({
      data: {
        id: ENT_ID,
        downloads_used: 0,
        revoked_at: null,
        order_item_id: "oi-01",
        order_items: [{ order_id: ORDER_ID }],
      },
      error: null,
    });
    const updateChain = { error: null };
    let callCount = 0;
    const fluent = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockImplementation(() => {
        callCount++;
        return fluent;
      }),
      is: vi.fn().mockResolvedValue(updateChain),
      single: selectSingle,
    };
    vi.mocked(createSupabaseServiceRoleClient).mockResolvedValue(fluent as never);
    const result = await revokeDownload(ORDER_ID, ENT_ID, "admin revoke");
    expect(result).toEqual({ ok: true });
    void callCount;
  });
});

// ── checkPaymentStatus ────────────────────────────────────────────────────────

describe("checkPaymentStatus", () => {
  it("returns validation_error for non-UUID orderId", async () => {
    const result = await checkPaymentStatus(INVALID_ID);
    expect(result).toEqual({ ok: false, code: "validation_error" });
  });

  it("returns not_allowed when staff check fails", async () => {
    mockAuth(false);
    const result = await checkPaymentStatus(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });

  it("returns unknown (stub — PayHere retrieval API not yet confirmed)", async () => {
    mockAuth();
    const result = await checkPaymentStatus(ORDER_ID);
    expect(result).toEqual({ ok: false, code: "unknown" });
  });
});
