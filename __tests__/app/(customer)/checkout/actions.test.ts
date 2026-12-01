// S-093: cancelPendingOrderAction — UUID validation at action boundary (P2)
import { describe, it, expect, vi } from "vitest";

const mockCancelPendingOrder = vi.fn();
vi.mock("@/lib/orders/create", () => ({
  createCheckout: vi.fn(),
  createBankOrder: vi.fn(),
  cancelPendingOrder: (...args: unknown[]) => mockCancelPendingOrder(...args),
}));

import { cancelPendingOrderAction } from "@/app/(customer)/checkout/actions";

describe("cancelPendingOrderAction — input validation", () => {
  it("returns validation_failed for a non-UUID string without calling the lib", async () => {
    const result = await cancelPendingOrderAction("not-a-uuid");
    expect(result).toEqual({ ok: false, code: "validation_failed" });
    expect(mockCancelPendingOrder).not.toHaveBeenCalled();
  });

  it("returns validation_failed for an empty string", async () => {
    const result = await cancelPendingOrderAction("");
    expect(result).toEqual({ ok: false, code: "validation_failed" });
    expect(mockCancelPendingOrder).not.toHaveBeenCalled();
  });

  it("delegates to cancelPendingOrder for a valid UUID", async () => {
    mockCancelPendingOrder.mockResolvedValue({ ok: true });
    const uuid = "123e4567-e89b-12d3-a456-426614174000"; // RFC 4122 example UUID — valid format only
    const result = await cancelPendingOrderAction(uuid);
    expect(mockCancelPendingOrder).toHaveBeenCalledWith(uuid);
    expect(result).toEqual({ ok: true });
  });

  it("passes not_allowed from the lib through to the caller unchanged", async () => {
    mockCancelPendingOrder.mockResolvedValue({ ok: false, code: "not_allowed" });
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const result = await cancelPendingOrderAction(uuid);
    expect(result).toEqual({ ok: false, code: "not_allowed" });
  });
});
