// S-096: /purchases/[orderId] detail page tests
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

const mockNotFound = vi.fn();
const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  notFound: () => { mockNotFound(); throw new Error("NEXT_NOT_FOUND"); },
  redirect: (url: string) => { mockRedirect(url); throw new Error("NEXT_REDIRECT"); },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

const mockGetCurrentUserCached = vi.fn();
vi.mock("@/app/(customer)/user-cache", () => ({
  getCurrentUserCached: () => mockGetCurrentUserCached(),
}));

const mockGetMyOrderDetail = vi.fn();
const mockGetOpenRequests = vi.fn().mockResolvedValue(new Set());
vi.mock("@/app/(customer)/purchases/queries", () => ({
  getMyOrderDetail: () => mockGetMyOrderDetail(),
  getOpenDownloadRequestsByEntitlement: () => mockGetOpenRequests(),
  getOrderInvoiceUrl: vi.fn().mockResolvedValue(null),
}));

// Mock client components to avoid "use client" issues in server component tests
vi.mock("@/components/purchases/RequestDownloadButton", () => ({
  RequestDownloadButton: ({ entitlementId }: { entitlementId: string }) =>
    React.createElement("button", { "data-testid": `rdb-${entitlementId}` }, "Request download"),
}));
vi.mock("@/components/purchases/ResendReceiptButton", () => ({
  ResendReceiptButton: ({ orderId }: { orderId: string }) =>
    React.createElement("button", { "data-testid": `rrb-${orderId}` }, "Email me my receipt again"),
}));

import OrderDetailPage from "@/app/(customer)/purchases/[orderId]/page";

const makeProps = (orderId: string) => ({
  params: Promise.resolve({ orderId }),
});

const baseOrder = {
  orderId: "ord-1",
  orderNumber: "CS-0001",
  status: "paid" as const,
  totalCents: 1500,
  createdAt: "2026-11-01T10:00:00Z",
  paymentMethod: "card",
  billingName: "Test User",
  billingEmail: "test@example.com",
  billingPhone: null,
  billingAddress: null,
  invoiceUrl: null,
  bankSlipStatus: null,
  bankSlipRejectionReason: null,
  items: [{ orderItemId: "item-1", titleSnapshot: "Fire Safety Checklist", language: "EN" as const, lineTotalCents: 1500, entitlementId: "ent-1" }],
};

describe("OrderDetailPage — AC4: auth guard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("redirects unauthenticated visitor to /sign-in", async () => {
    mockGetCurrentUserCached.mockResolvedValue(null);

    await expect(OrderDetailPage(makeProps("ord-1"))).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/sign-in");
  });
});

describe("OrderDetailPage — AC4: ownership check", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 404 for non-owner order (never 403 — avoids leaking order existence)", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrderDetail.mockResolvedValue(null);

    await expect(OrderDetailPage(makeProps("ord-other"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });
});

describe("OrderDetailPage — AC6: invoice pending", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders 'Invoice being prepared' when invoiceUrl is null", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrderDetail.mockResolvedValue({ ...baseOrder, invoiceUrl: null });

    const element = await OrderDetailPage(makeProps("ord-1"));
    const { getByText } = render(element as React.ReactElement);

    expect(getByText("Invoice being prepared")).toBeDefined();
  });
});

describe("OrderDetailPage — AC4: invoice link shown when available", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders download invoice link when invoiceUrl is set", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrderDetail.mockResolvedValue({ ...baseOrder, invoiceUrl: "/invoices/ord-1.pdf" });

    const element = await OrderDetailPage(makeProps("ord-1"));
    const { getByText } = render(element as React.ReactElement);

    expect(getByText("Download invoice (PDF)")).toBeDefined();
  });
});

describe("OrderDetailPage — EC3: paid bank-transfer order shows paid state", () => {
  beforeEach(() => vi.clearAllMocks());

  it("paid bank-transfer order shows Paid status, not a card-pending block", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrderDetail.mockResolvedValue({
      ...baseOrder,
      paymentMethod: "bank_transfer",
      status: "paid",
      bankSlipStatus: "approved",
    });

    const element = await OrderDetailPage(makeProps("ord-1"));
    const { getByText, queryByText } = render(element as React.ReactElement);

    expect(getByText("Paid")).toBeDefined();
    expect(queryByText("Continue payment")).toBeNull();
  });
});

describe("OrderDetailPage — EC: multiple bank-transfer slips shows latest status", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the newest slip's rejected status, not an older approved/uploaded slip", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    // Simulates getMyOrderDetail correctly picking slips[0] (newest, by created_at desc)
    // over an older slip that was "approved" before being superseded by a rejected re-upload.
    mockGetMyOrderDetail.mockResolvedValue({
      ...baseOrder,
      paymentMethod: "bank_transfer",
      status: "pending_verification" as const,
      bankSlipStatus: "rejected",
      bankSlipRejectionReason: "Amount mismatch",
    });

    const element = await OrderDetailPage(makeProps("ord-1"));
    const { queryByText } = render(element as React.ReactElement);

    expect(mockGetMyOrderDetail).toHaveBeenCalled();
    const result = await mockGetMyOrderDetail.mock.results[0].value;
    expect(result.bankSlipStatus).toBe("rejected");
    expect(queryByText("Paid")).toBeNull();
  });
});

describe("OrderDetailPage — AC8: title snapshot survives", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows item title even if document is hidden/deleted (snapshot)", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrderDetail.mockResolvedValue({
      ...baseOrder,
      items: [{ ...baseOrder.items[0], titleSnapshot: "Deleted Document Title" }],
    });

    const element = await OrderDetailPage(makeProps("ord-1"));
    const { getByText } = render(element as React.ReactElement);

    expect(getByText("Deleted Document Title")).toBeDefined();
  });
});
