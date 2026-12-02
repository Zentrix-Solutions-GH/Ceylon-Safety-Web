// S-104: Admin order detail — AC1 (detail renders), AC2 (buttons per role), EC2 (needs_review)
// Tests for AdminOrderDetailPage server component and OrderDetailClient component.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
  usePathname: () => "/admin/orders/ord-001",
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

const mockGetAdminOrderDetail = vi.fn();
const mockGetCurrentUser = vi.fn();

vi.mock("@/lib/admin/actions/orders", () => ({
  getOrderDetail: (...args: unknown[]) => mockGetAdminOrderDetail(...args),
  cancelPendingOrder: vi.fn(),
  resolveReview: vi.fn(),
  resendOrderEmail: vi.fn(),
  adminRegenerateInvoice: vi.fn(),
  revokeDownload: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeOrder(overrides: Partial<import("@/types/order").AdminOrderDetail> = {}): import("@/types/order").AdminOrderDetail {
  return {
    orderId: "ord-001",
    orderNumber: "CS-00001",
    status: "paid",
    paymentMethod: "card",
    totalCents: 150000,
    createdAt: "2026-11-01T10:30:00.000Z",
    buyerName: "Kasun Perera",
    buyerEmail: "kasun@example.com",
    needsReview: false,
    reviewReason: null,
    billingSnapshot: { name: "Kasun Perera", email: "kasun@example.com", phone: "0771234567", company: null, address: { line1: "10 Main St", city: "Colombo" } },
    couponSnapshot: null,
    invoiceUrl: "/api/invoice/ord-001",
    items: [
      {
        orderItemId: "oi-001",
        documentId: "doc-001",
        titleSnapshot: "Safety Checklist",
        language: "en",
        lineTotalCents: 150000,
      },
    ],
    paymentEvents: [
      {
        id: "pe-001",
        receivedAt: "2026-11-01T10:35:00.000Z",
        statusCode: 2,
        outcome: "SUCCESS",
        payload: undefined,
      },
    ],
    downloads: [
      {
        entitlementId: "ent-001",
        language: "en",
        downloadsUsed: 0,
        downloadLimit: 3,
        revokedAt: null,
      },
    ],
    bankSlips: [],
    ...overrides,
  };
}

function makeAdminUser(role: "admin" | "super_admin" = "admin") {
  return { id: "user-001", claimedRole: role };
}

async function renderPage(orderId = "ord-001") {
  const { default: Page } = await import("@/app/admin/orders/[id]/page");
  const jsx = await Page({ params: Promise.resolve({ id: orderId }) });
  render(jsx as React.ReactElement);
}

// ─── AC1: order detail renders correctly ──────────────────────────────────────

describe("AdminOrderDetailPage — AC1: order detail fields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder() });
  });

  it("renders order number", async () => {
    await renderPage();
    expect(screen.getAllByText(/CS-00001/).length).toBeGreaterThan(0);
  });

  it("renders buyer name", async () => {
    await renderPage();
    expect(screen.getAllByText("Kasun Perera").length).toBeGreaterThan(0);
  });

  it("renders buyer email", async () => {
    await renderPage();
    expect(screen.getAllByText("kasun@example.com").length).toBeGreaterThan(0);
  });

  it("renders item title and language", async () => {
    await renderPage();
    expect(screen.getByText("Safety Checklist")).toBeInTheDocument();
    // language "en" appears in items table
    expect(screen.getAllByText("en").length).toBeGreaterThan(0);
  });

  it("renders total formatted in LKR", async () => {
    await renderPage();
    expect(screen.getAllByText(/1,500\.00/).length).toBeGreaterThan(0);
  });

  it("renders order status", async () => {
    await renderPage();
    expect(screen.getAllByText(/paid/i).length).toBeGreaterThan(0);
  });

  it("renders payment method", async () => {
    await renderPage();
    expect(screen.getAllByText(/card/i).length).toBeGreaterThan(0);
  });

  it("renders invoice link when invoiceUrl is set", async () => {
    await renderPage();
    const links = screen.getAllByRole("link", { name: /invoice|pdf/i });
    expect(links.some((l) => l.getAttribute("href") === "/api/invoice/ord-001")).toBe(true);
  });

  it("does not render invoice link when invoiceUrl is null", async () => {
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder({ invoiceUrl: null }) });
    await renderPage();
    expect(screen.queryByRole("link", { name: /download pdf/i })).toBeNull();
  });

  it("renders payment event status code and outcome", async () => {
    await renderPage();
    expect(screen.getByText(/SUCCESS/)).toBeInTheDocument();
  });

  it("does not render payload section for non-super-admin", async () => {
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({
        paymentEvents: [
          { id: "pe-001", receivedAt: "2026-11-01T10:35:00.000Z", statusCode: 2, outcome: "SUCCESS", payload: undefined },
        ],
      }),
    });
    await renderPage();
    expect(screen.queryByText(/gateway payload/i)).toBeNull();
  });

  it("renders payload section for super_admin when payload is present", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({
        paymentEvents: [
          { id: "pe-001", receivedAt: "2026-11-01T10:35:00.000Z", statusCode: 2, outcome: "SUCCESS", payload: { status_code: "2", order_id: "ord-001" } },
        ],
      }),
    });
    await renderPage();
    expect(screen.getByText(/gateway payload/i)).toBeInTheDocument();
  });

  it("renders coupon when present", async () => {
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({ couponSnapshot: { code: "SAVE10", type: "percent", value: 10 } }),
    });
    await renderPage();
    expect(screen.getByText(/SAVE10/)).toBeInTheDocument();
  });

  it("renders download entitlement row", async () => {
    await renderPage();
    // "0/3 downloads used" or similar text in the downloads section
    expect(screen.getByText(/downloads used/i)).toBeInTheDocument();
  });
});

// ─── AC7: notFound when not_allowed ──────────────────────────────────────────

describe("AdminOrderDetailPage — AC7: not found", () => {
  it("calls notFound when getOrderDetail returns not_allowed", async () => {
    vi.clearAllMocks();
    const { notFound } = await import("next/navigation");
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage().catch(() => {});
    expect(notFound).toHaveBeenCalled();
  });

  it("calls notFound when getCurrentUser returns null", async () => {
    vi.clearAllMocks();
    const { notFound } = await import("next/navigation");
    mockGetCurrentUser.mockResolvedValue(null);
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder() });
    await renderPage().catch(() => {});
    expect(notFound).toHaveBeenCalled();
  });
});

// ─── AC2: buttons per role ────────────────────────────────────────────────────

describe("OrderDetailClient — AC2: buttons per role", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("admin does NOT see resend email or cancel buttons (M16: Super Admin only in Release 1)", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({ status: "pending" }),
    });
    await renderPage();
    expect(screen.queryByRole("button", { name: /resend email/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /cancel order/i })).toBeNull();
  });

  it("super_admin sees resend email button for paid order", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder({ status: "paid" }) });
    await renderPage();
    expect(screen.getByRole("button", { name: /resend email/i })).toBeInTheDocument();
  });

  it("admin does NOT see regenerate invoice button (super admin only)", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder({ status: "paid" }) });
    await renderPage();
    expect(screen.queryByRole("button", { name: /regenerate invoice/i })).toBeNull();
  });

  it("admin does NOT see revoke button (super admin only)", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder() });
    await renderPage();
    expect(screen.queryByRole("button", { name: /revoke/i })).toBeNull();
  });

  it("super_admin sees regenerate invoice button for paid order", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder({ status: "paid" }) });
    await renderPage();
    expect(screen.getByRole("button", { name: /regenerate invoice/i })).toBeInTheDocument();
  });

  it("super_admin sees revoke button for unrevoked entitlement with 0 downloads", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder() });
    await renderPage();
    expect(screen.getByRole("button", { name: /revoke/i })).toBeInTheDocument();
  });

  it("super_admin does NOT see revoke button for already-revoked entitlement", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({
        downloads: [{ entitlementId: "ent-001", language: "en", downloadsUsed: 0, downloadLimit: 3, revokedAt: "2026-11-01T12:00:00.000Z" }],
      }),
    });
    await renderPage();
    expect(screen.queryByRole("button", { name: /revoke/i })).toBeNull();
  });

  it("cancel button does NOT appear for a paid order", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder({ status: "paid" }) });
    await renderPage();
    expect(screen.queryByRole("button", { name: /cancel order/i })).toBeNull();
  });

  it("checkPaymentStatus button is hidden (Release 1 scope cut)", async () => {
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder() });
    await renderPage();
    expect(screen.queryByRole("button", { name: /check payment/i })).toBeNull();
  });
});

// ─── EC2: needs_review area ───────────────────────────────────────────────────

describe("OrderDetailClient — EC2: needs_review", () => {
  it("shows review section when needsReview is true", async () => {
    vi.clearAllMocks();
    // M16: resolve button only for super_admin
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({ needsReview: true, reviewReason: "Suspicious payment pattern" }),
    });
    await renderPage();
    expect(screen.getByText(/suspicious payment pattern/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /mark resolved/i })).toBeInTheDocument();
  });

  it("admin does not see resolve button (M16: Super Admin only)", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({ needsReview: true, reviewReason: "Suspicious payment pattern" }),
    });
    await renderPage();
    expect(screen.queryByRole("button", { name: /mark resolved/i })).toBeNull();
  });

  it("does not show review section when needsReview is false", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makeOrder({ needsReview: false }) });
    await renderPage();
    expect(screen.queryByRole("button", { name: /mark resolved/i })).toBeNull();
  });
});

// ─── AC7: notFound when getOrderDetail returns null data ──────────────────────

describe("AdminOrderDetailPage — AC7: notFound on null data", () => {
  it("calls notFound when getOrderDetail returns ok:true but data is null", async () => {
    vi.clearAllMocks();
    const { notFound } = await import("next/navigation");
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("super_admin"));
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: null });
    await renderPage().catch(() => {});
    expect(notFound).toHaveBeenCalled();
  });
});

// ─── EC4: Super Admin buyer PII hidden from admin-role staff ──────────────────

describe("AdminOrderDetailPage — EC4: Super Admin buyer masking", () => {
  it("admin-role staff sees empty buyer name/email when backend masks it", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeAdminUser("admin"));
    // Backend returns empty strings when buyer is super_admin and caller is not
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: makeOrder({ buyerName: "", buyerEmail: "" }),
    });
    await renderPage();
    expect(screen.queryByText(/kasun@example\.com/i)).toBeNull();
    expect(screen.queryByText(/Kasun Perera/i)).toBeNull();
  });
});
