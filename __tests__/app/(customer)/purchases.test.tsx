// S-096: /purchases list page tests
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error("NEXT_REDIRECT");
  },
}));

// Mock Link as a simple anchor for test rendering
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

const mockGetCurrentUserCached = vi.fn();
vi.mock("@/app/(customer)/user-cache", () => ({
  getCurrentUserCached: () => mockGetCurrentUserCached(),
}));

const mockGetMyOrders = vi.fn();
vi.mock("@/app/(customer)/purchases/queries", () => ({
  getMyOrders: () => mockGetMyOrders(),
}));

vi.mock("@/components/purchases/CancelOrderButton", () => ({
  CancelOrderButton: ({ orderId }: { orderId: string }) =>
    React.createElement("button", { "data-testid": `cancel-${orderId}` }, "Cancel this order"),
}));

import PurchasesPage from "@/app/(customer)/purchases/page";

const pendingCardOrder = {
  orderId: "ord-pending",
  orderNumber: "CS-0002",
  status: "pending" as const,
  totalCents: 2000,
  createdAt: "2026-11-02T10:00:00Z",
  paymentMethod: "card",
  items: [{ orderItemId: "item-2", titleSnapshot: "Toolbox Talk", language: "EN" as const, lineTotalCents: 2000, entitlementId: null }],
  bankSlipStatus: null,
  bankSlipRejectionReason: null,
  invoiceUrl: null,
};

describe("PurchasesPage — AC1: auth guard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("redirects unauthenticated visitor to /sign-in", async () => {
    mockGetCurrentUserCached.mockResolvedValue(null);

    await expect(PurchasesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/sign-in");
  });
});

describe("PurchasesPage — EC1: empty state", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders empty state with browse link when user has no orders", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrders.mockResolvedValue([]);

    const element = await PurchasesPage();
    const { getByText } = render(element as React.ReactElement);

    expect(getByText("No purchases yet")).toBeDefined();
    expect(getByText("Browse documents")).toBeDefined();
  });
});

describe("PurchasesPage — AC1: list renders with orders", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders order list with status badge for paid order", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrders.mockResolvedValue([
      {
        orderId: "ord-1",
        orderNumber: "CS-0001",
        status: "paid",
        totalCents: 1500,
        createdAt: "2026-11-01T10:00:00Z",
        paymentMethod: "card",
        items: [{ orderItemId: "item-1", titleSnapshot: "Fire Safety Checklist", language: "EN", lineTotalCents: 1500, entitlementId: "ent-1" }],
        bankSlipStatus: null,
        bankSlipRejectionReason: null,
        invoiceUrl: null,
      },
    ]);

    const element = await PurchasesPage();
    const { getByText } = render(element as React.ReactElement);

    expect(getByText("#CS-0001")).toBeDefined();
    expect(getByText("Paid")).toBeDefined();
  });
});

describe("PurchasesPage — AC2: pending card order shows continue + cancel buttons", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders Continue payment link and Cancel button for pending card order", async () => {
    mockGetCurrentUserCached.mockResolvedValue({ id: "user-1" });
    mockGetMyOrders.mockResolvedValue([pendingCardOrder]);

    const element = await PurchasesPage();
    const { getByText, getByTestId } = render(element as React.ReactElement);

    const continueLink = getByText("Continue payment").closest("a");
    expect(continueLink?.getAttribute("href")).toBe("/checkout/success?order=ord-pending");
    expect(getByTestId("cancel-ord-pending")).toBeDefined();
  });
});
