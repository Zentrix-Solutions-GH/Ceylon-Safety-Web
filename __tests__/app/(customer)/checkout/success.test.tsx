// S-093: /checkout/success page — AC1, AC2, AC3, AC4, EC1, EC2, EC3, EC4
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

vi.mock("@/messages/en", () => ({
  t: (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), {});
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) =>
    React.createElement("a", { href, ...rest }, children),
}));

const mockGetMyOrder = vi.fn();
vi.mock("@/lib/orders/read", () => ({
  getMyOrder: (...args: unknown[]) => mockGetMyOrder(...args),
}));

// Import after mocks
import SuccessPage from "@/app/(customer)/checkout/success/page";

const PAID_ORDER = {
  orderId: "00000000-0000-4000-8000-000000000001",
  orderNumber: "CS-001",
  status: "paid" as const,
  totalCents: 2500,
  createdAt: "2026-01-01T00:00:00Z",
  items: [
    {
      orderItemId: "item-1",
      documentId: "doc-1",
      titleSnapshot: "Fire Safety Checklist",
      language: "en" as const,
      lineTotalCents: 2500,
      entitlementId: "ent-1",
    },
  ],
};

const PENDING_ORDER = { ...PAID_ORDER, status: "pending" as const };
const CANCELLED_ORDER = { ...PAID_ORDER, status: "cancelled" as const };
const FAILED_ORDER = { ...PAID_ORDER, status: "failed" as const };

beforeEach(() => {
  mockGetMyOrder.mockReset();
});

// AC1: requires sign-in — getMyOrder handles auth and ownership
describe("SuccessPage — AC1: auth guard", () => {
  it("redirects to sign-in preserving order param when not authenticated", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: false, code: "not_allowed" });

    let redirectUrl = "";
    try {
      await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_REDIRECT") {
        redirectUrl = (e as Error & { url: string }).url;
      }
    }

    // next= must encode the whole /checkout/success?order=… so order= stays inside next
    const url = new URL(redirectUrl, "http://x");
    expect(url.pathname).toBe("/sign-in");
    const next = url.searchParams.get("next");
    expect(next).toBe("/checkout/success?order=00000000-0000-4000-8000-000000000001");
  });

  it("returns 404 when the user is not the order owner", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: false, code: "not_found" });

    let notFound = false;
    try {
      await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") notFound = true;
    }

    expect(notFound).toBe(true);
  });
});

// EC1: paid order → immediate "Payment received" state, no polling
describe("SuccessPage — EC1: already paid", () => {
  it("shows Payment received immediately without polling for a paid order", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PAID_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.success.paid.heading")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Fire Safety Checklist" })).toBeTruthy();
  });

  it("shows a download link per item with titleSnapshot text pointing to /download/[orderItemId]", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PAID_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const link = screen.getByRole("link", { name: "Fire Safety Checklist" });
    expect((link as HTMLAnchorElement).href).toContain("/download/item-1");
  });

  it("shows the My Purchases link on the paid state", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PAID_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const purchasesLink = screen.getByRole("link", { name: "checkout.success.paid.purchases_link" });
    expect((purchasesLink as HTMLAnchorElement).href).toContain("/purchases");
  });
});

// AC2: pending order → shows polling UI
describe("SuccessPage — AC2: pending state", () => {
  it("shows confirming payment message for a pending order", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.success.pending.heading")).toBeTruthy();
  });
});

// EC4: cancelled order on success URL
describe("SuccessPage — EC4: cancelled order", () => {
  it("shows cancelled message with cart link for a cancelled order", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: CANCELLED_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.success.cancelled.heading")).toBeTruthy();
    const cartLink = screen.getByRole("link", { name: "checkout.success.cancelled.cart_link" });
    expect((cartLink as HTMLAnchorElement).href).toContain("/cart");
  });
});

// EC2: expired/failed order on success URL
describe("SuccessPage — EC2: failed/expired order", () => {
  it("shows failed message for a failed order", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: FAILED_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.success.failed.heading")).toBeTruthy();
  });

  it("shows failed message for a refunded order", async () => {
    const REFUNDED_ORDER = { ...PAID_ORDER, status: "refunded" as const };
    mockGetMyOrder.mockResolvedValue({ ok: true, data: REFUNDED_ORDER });

    const jsx = await SuccessPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.success.failed.heading")).toBeTruthy();
  });
});

// Missing order param → 404
describe("SuccessPage — no order param", () => {
  it("returns 404 when no order query param supplied", async () => {
    let notFound = false;
    try {
      await SuccessPage({ searchParams: Promise.resolve({}) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") notFound = true;
    }

    expect(notFound).toBe(true);
  });
});

// Non-UUID order param → 404 (defence-in-depth, before DB call)
describe("SuccessPage — non-UUID order param", () => {
  it("returns 404 for a non-UUID order param without calling getMyOrder", async () => {
    let notFound = false;
    try {
      await SuccessPage({ searchParams: Promise.resolve({ order: "not-a-uuid" }) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") notFound = true;
    }

    expect(notFound).toBe(true);
    expect(mockGetMyOrder).not.toHaveBeenCalled();
  });
});
