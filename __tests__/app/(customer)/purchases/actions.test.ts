// S-096: purchases server actions — validation + resendReceiptAction code mapping
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRequireActiveAccount = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireActiveAccount: (...args: unknown[]) => mockRequireActiveAccount(...args),
}));

const mockRequestDownload = vi.fn();
vi.mock("@/lib/downloads/requests", () => ({
  requestDownload: (...args: unknown[]) => mockRequestDownload(...args),
}));

const mockResendMyReceiptLib = vi.fn();
vi.mock("@/lib/orders/resend-receipt", () => ({
  resendMyReceiptLib: (...args: unknown[]) => mockResendMyReceiptLib(...args),
}));

const mockCancelPendingOrder = vi.fn();
vi.mock("@/lib/orders/create", () => ({
  cancelPendingOrder: (...args: unknown[]) => mockCancelPendingOrder(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn().mockResolvedValue({}),
}));

import { cancelOrderAction, resendReceiptAction } from "@/app/(customer)/purchases/actions";

const uuid = "123e4567-e89b-12d3-a456-426614174000";

describe("cancelOrderAction — input validation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns validation_failed for a malformed UUID without calling the lib", async () => {
    const result = await cancelOrderAction("not-a-uuid");
    expect(result).toEqual({ ok: false, code: "validation_failed" });
    expect(mockCancelPendingOrder).not.toHaveBeenCalled();
  });

  it("returns validation_failed for an empty string", async () => {
    const result = await cancelOrderAction("");
    expect(result).toEqual({ ok: false, code: "validation_failed" });
    expect(mockCancelPendingOrder).not.toHaveBeenCalled();
  });

  it("delegates to cancelPendingOrder for a valid UUID", async () => {
    mockCancelPendingOrder.mockResolvedValue({ ok: true });
    const result = await cancelOrderAction(uuid);
    expect(mockCancelPendingOrder).toHaveBeenCalledWith(uuid);
    expect(result).toEqual({ ok: true });
  });
});

describe("resendReceiptAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error without calling the lib when the account is not active", async () => {
    mockRequireActiveAccount.mockResolvedValue({ ok: false });
    const result = await resendReceiptAction(uuid);
    expect(result).toEqual({ ok: false, code: "error" });
    expect(mockResendMyReceiptLib).not.toHaveBeenCalled();
  });

  it("returns ok: true when the lib send succeeds", async () => {
    mockRequireActiveAccount.mockResolvedValue({ ok: true, user: { id: "user-1" } });
    mockResendMyReceiptLib.mockResolvedValue({ ok: true });
    const result = await resendReceiptAction(uuid);
    expect(result).toEqual({ ok: true });
  });

  it("maps the lib's rate-limit error to code: rate_limited", async () => {
    mockRequireActiveAccount.mockResolvedValue({ ok: true, user: { id: "user-1" } });
    mockResendMyReceiptLib.mockResolvedValue({
      ok: false,
      error: "Rate limit: too many resend requests today",
    });
    const result = await resendReceiptAction(uuid);
    expect(result).toEqual({ ok: false, code: "rate_limited" });
  });

  it("maps any other lib error to code: error", async () => {
    mockRequireActiveAccount.mockResolvedValue({ ok: true, user: { id: "user-1" } });
    mockResendMyReceiptLib.mockResolvedValue({ ok: false, error: "Send failed" });
    const result = await resendReceiptAction(uuid);
    expect(result).toEqual({ ok: false, code: "error" });
  });
});
