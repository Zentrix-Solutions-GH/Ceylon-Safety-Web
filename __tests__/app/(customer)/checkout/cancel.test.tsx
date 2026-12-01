// S-093: /checkout/cancel page — AC6, AC7, AC8, EC2, EC6, EC7
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

vi.mock("@/messages/en", () => ({
  t: (key: string) => key,
  errorMessage: (code: string) => code,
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

const mockCancelPendingOrderAction = vi.fn();
const mockCreateCheckoutAction = vi.fn();
vi.mock("@/app/(customer)/checkout/actions", () => ({
  cancelPendingOrderAction: (...args: unknown[]) => mockCancelPendingOrderAction(...args),
  createCheckoutAction: (...args: unknown[]) => mockCreateCheckoutAction(...args),
}));

import CancelPage from "@/app/(customer)/checkout/cancel/page";

const PENDING_ORDER = {
  orderId: "00000000-0000-4000-8000-000000000001",
  orderNumber: "CS-001",
  status: "pending" as const,
  totalCents: 2500,
  createdAt: "2026-01-01T00:00:00Z",
  items: [
    {
      orderItemId: "item-1",
      documentId: "doc-1",
      titleSnapshot: "Fire Safety Checklist",
      language: "en" as const,
      lineTotalCents: 2500,
      entitlementId: null,
    },
  ],
};

beforeEach(() => {
  mockGetMyOrder.mockReset();
  mockCancelPendingOrderAction.mockReset();
  mockCreateCheckoutAction.mockReset();
});

// AC6: auth guard
describe("CancelPage — AC6: auth guard", () => {
  it("redirects to sign-in when not authenticated", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: false, code: "not_allowed" });

    let redirectUrl = "";
    try {
      await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_REDIRECT") {
        redirectUrl = (e as Error & { url: string }).url;
      }
    }

    // next= must encode the whole /checkout/cancel?order=… so order= stays inside next
    const url = new URL(redirectUrl, "http://x");
    expect(url.pathname).toBe("/sign-in");
    const next = url.searchParams.get("next");
    expect(next).toBe("/checkout/cancel?order=00000000-0000-4000-8000-000000000001");
  });

  it("returns 404 for non-owner", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: false, code: "not_found" });

    let notFound = false;
    try {
      await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") notFound = true;
    }

    expect(notFound).toBe(true);
  });
});

// AC6: shows order + retry + cancel options
describe("CancelPage — AC6: order display", () => {
  it("shows the order number and both action buttons", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("CS-001")).toBeTruthy();
    expect(screen.getByRole("link", { name: "checkout.cancel.retry_btn" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "checkout.cancel.cancel_btn" })).toBeTruthy();
  });
});

// AC6: cancel button calls cancelPendingOrderAction
describe("CancelPage — AC6: cancel action", () => {
  it("calls cancelPendingOrderAction with the order id", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });
    mockCancelPendingOrderAction.mockResolvedValue({ ok: true });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "checkout.cancel.cancel_btn" }));

    await waitFor(() => {
      expect(mockCancelPendingOrderAction).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000001");
    });
  });
});

// AC7: payment_in_progress feedback
describe("CancelPage — AC7: payment_in_progress", () => {
  it("shows payment_in_progress feedback when cancel is refused", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });
    mockCancelPendingOrderAction.mockResolvedValue({ ok: false, code: "payment_in_progress" });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "checkout.cancel.cancel_btn" }));

    await waitFor(() => {
      expect(screen.getByText("checkout.cancel.error.payment_in_progress")).toBeTruthy();
    });
  });
});

// EC2: expired order (already_done from cancel RPC)
describe("CancelPage — EC7: expired order cancel", () => {
  it("shows already done message when cancel is refused with already_done", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });
    mockCancelPendingOrderAction.mockResolvedValue({ ok: false, code: "validation_failed", reason: "already_done" });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "checkout.cancel.cancel_btn" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "checkout.cancel.purchases_link" })).toBeTruthy();
    });
  });
});

// EC2: terminal order status on cancel page
describe("CancelPage — EC2: terminal order", () => {
  it("shows expired message with cart link for a cancelled order", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: { ...PENDING_ORDER, status: "cancelled" } });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.cancel.expired.heading")).toBeTruthy();
    const cartLink = screen.getByRole("link", { name: "checkout.cancel.expired.cart_link" });
    expect((cartLink as HTMLAnchorElement).href).toContain("/cart");
  });

  it("shows expired message with cart link for a failed order", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: { ...PENDING_ORDER, status: "failed" } });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    expect(screen.getByText("checkout.cancel.expired.heading")).toBeTruthy();
  });
});

// AC6: retry link href is /checkout (reuses pending order per commerce design §4.2)
describe("CancelPage — AC6: retry link href", () => {
  it("retry link points to /checkout", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const retryLink = screen.getByRole("link", { name: "checkout.cancel.retry_btn" });
    expect((retryLink as HTMLAnchorElement).getAttribute("href")).toBe("/checkout");
  });
});

// Cancelled confirmation UI state
describe("CancelPage — cancelled confirmation", () => {
  it("shows cancelled heading and My Purchases link after successful cancel", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });
    mockCancelPendingOrderAction.mockResolvedValue({ ok: true });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "checkout.cancel.cancel_btn" }));

    await waitFor(() => {
      expect(screen.getByText("checkout.cancel.cancelled.heading")).toBeTruthy();
      expect(screen.getByText("checkout.cancel.cancelled.body")).toBeTruthy();
      expect(screen.getByRole("link", { name: "checkout.cancel.purchases_link" })).toBeTruthy();
    });
  });
});

// Generic error path
describe("CancelPage — generic error", () => {
  it("shows generic error message for an unknown cancel error code", async () => {
    mockGetMyOrder.mockResolvedValue({ ok: true, data: PENDING_ORDER });
    mockCancelPendingOrderAction.mockResolvedValue({ ok: false, code: "unexpected_error" });

    const jsx = await CancelPage({ searchParams: Promise.resolve({ order: "00000000-0000-4000-8000-000000000001" }) });
    render(jsx as React.ReactElement);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "checkout.cancel.cancel_btn" }));

    await waitFor(() => {
      expect(screen.getByText("checkout.cancel.error.generic")).toBeTruthy();
    });
  });
});

// Missing order param → 404
describe("CancelPage — no order param", () => {
  it("returns 404 when no order param supplied", async () => {
    let notFound = false;
    try {
      await CancelPage({ searchParams: Promise.resolve({}) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") notFound = true;
    }

    expect(notFound).toBe(true);
  });
});

// Non-UUID order param → 404 (defence-in-depth, before DB call)
describe("CancelPage — non-UUID order param", () => {
  it("returns 404 for a non-UUID order param without calling getMyOrder", async () => {
    let notFound = false;
    try {
      await CancelPage({ searchParams: Promise.resolve({ order: "not-a-uuid" }) });
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") notFound = true;
    }

    expect(notFound).toBe(true);
    expect(mockGetMyOrder).not.toHaveBeenCalled();
  });
});
