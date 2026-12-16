// S-104: Admin order actions — AC3 (reason required), AC4 (already_done, error codes), EC1, EC3
// Tests for OrderDetailClient action dialogs and button states.

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

const mockCancelPendingOrder = vi.fn();
const mockResolveReview = vi.fn();
const mockResendOrderEmail = vi.fn();
const mockAdminRegenerateInvoice = vi.fn();
const mockRevokeDownload = vi.fn();
const mockGetAdminOrderDetail = vi.fn();
const mockGetCurrentUser = vi.fn();

vi.mock("@/lib/admin/actions/orders", () => ({
  getOrderDetail: (...args: unknown[]) => mockGetAdminOrderDetail(...args),
  cancelPendingOrder: (...args: unknown[]) => mockCancelPendingOrder(...args),
  resolveReview: (...args: unknown[]) => mockResolveReview(...args),
  resendOrderEmail: (...args: unknown[]) => mockResendOrderEmail(...args),
  adminRegenerateInvoice: (...args: unknown[]) => mockAdminRegenerateInvoice(...args),
  revokeDownload: (...args: unknown[]) => mockRevokeDownload(...args),
}));

vi.mock("@/lib/auth/server", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makePendingOrder(): import("@/types/order").AdminOrderDetail {
  return {
    orderId: "ord-001",
    orderNumber: "CS-00001",
    status: "pending",
    paymentMethod: "card",
    totalCents: 150000,
    createdAt: "2026-11-01T10:30:00.000Z",
    buyerName: "Kasun Perera",
    buyerEmail: "kasun@example.com",
    needsReview: false,
    reviewReason: null,
    billingSnapshot: { name: "Kasun Perera", email: "kasun@example.com", phone: "0771234567", company: null, address: null },
    couponSnapshot: null,
    invoiceUrl: null,
    items: [{ orderItemId: "oi-001", documentId: "doc-001", titleSnapshot: "Safety Checklist", language: "en", lineTotalCents: 150000 }],
    paymentEvents: [],
    downloads: [{ entitlementId: "ent-001", language: "en", downloadsUsed: 0, downloadLimit: 3, revokedAt: null }],
    bankSlips: [],
  };
}

function makeSuperAdmin() {
  return { id: "user-001", claimedRole: "super_admin" as const };
}

async function renderPage(orderId = "ord-001") {
  const { default: Page } = await import("@/app/admin/orders/[id]/page");
  const jsx = await Page({ params: Promise.resolve({ id: orderId }) });
  render(jsx as React.ReactElement);
}

// ─── AC3: reason required for cancel ─────────────────────────────────────────

describe("OrderDetailClient — AC3: reason required for cancel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // M16: cancel is Super Admin only in Release 1
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
  });

  it("cancel button opens confirmation dialog", { timeout: 30000 }, async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("dialog shows order number in confirmation text", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/CS-00001/);
  });

  it("confirm button is disabled when reason is empty", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    const confirmBtn = screen.getByRole("button", { name: /^cancel order$/i });
    expect(confirmBtn).toBeDisabled();
  });

  it("confirm button is enabled once reason is typed", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    const input = screen.getByRole("textbox", { name: /reason/i });
    await user.type(input, "Duplicate order");
    const confirmBtn = screen.getByRole("button", { name: /^cancel order$/i });
    expect(confirmBtn).toBeEnabled();
  });

  it("submitting cancel calls cancelPendingOrder with orderId and reason", async () => {
    mockCancelPendingOrder.mockResolvedValue({ ok: true });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Duplicate order");
    await user.click(screen.getByRole("button", { name: /^cancel order$/i }));
    expect(mockCancelPendingOrder).toHaveBeenCalledWith("ord-001", "Duplicate order");
  });

  it("calls router.refresh() after successful cancel", async () => {
    mockCancelPendingOrder.mockResolvedValue({ ok: true });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Test reason");
    await user.click(screen.getByRole("button", { name: /^cancel order$/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });
});

// ─── AC3: reason required for revoke ─────────────────────────────────────────

describe("OrderDetailClient — AC3: reason required for revoke", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
  });

  it("revoke button opens confirmation dialog with reason field", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^revoke$/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /reason/i })).toBeInTheDocument();
  });

  it("revoke confirm is disabled when reason is empty", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^revoke$/i }));
    expect(screen.getByRole("button", { name: /^revoke download$/i })).toBeDisabled();
  });

  it("submitting revoke calls revokeDownload with orderId, entitlementId, reason", async () => {
    mockRevokeDownload.mockResolvedValue({ ok: true });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^revoke$/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Policy violation");
    await user.click(screen.getByRole("button", { name: /^revoke download$/i }));
    expect(mockRevokeDownload).toHaveBeenCalledWith("ord-001", "ent-001", "Policy violation");
  });
});

// ─── AC4: already_done and error codes ───────────────────────────────────────

describe("OrderDetailClient — AC4: error codes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // M16: actions are Super Admin only in Release 1
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
  });

  it("shows already_done message when cancelPendingOrder returns validation_failed/already_done", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
    mockCancelPendingOrder.mockResolvedValue({ ok: false, code: "validation_failed", reason: "already_done" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Test");
    await user.click(screen.getByRole("button", { name: /^cancel order$/i }));
    await waitFor(() => expect(screen.getByText(/already done/i)).toBeInTheDocument());
  });

  it("shows already_done message when revokeDownload returns validation_failed/already_done", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
    mockRevokeDownload.mockResolvedValue({ ok: false, code: "validation_failed", reason: "already_done" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^revoke$/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Test");
    await user.click(screen.getByRole("button", { name: /^revoke download$/i }));
    await waitFor(() => expect(screen.getByText(/already done/i)).toBeInTheDocument());
  });

  it("shows error message when cancelPendingOrder returns not_allowed", async () => {
    mockCancelPendingOrder.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Test");
    await user.click(screen.getByRole("button", { name: /^cancel order$/i }));
    await waitFor(() => expect(screen.getByText(/not allowed/i)).toBeInTheDocument());
  });

  it("shows error message when resendOrderEmail returns email_failed", async () => {
    mockResendOrderEmail.mockResolvedValue({ ok: false, code: "email_failed" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /resend email/i }));
    await waitFor(() => expect(screen.getByText(/email could not be sent/i)).toBeInTheDocument());
  });

  it("buttons disable while a call is in progress", async () => {
    let resolve!: (v: { ok: boolean }) => void;
    mockResendOrderEmail.mockReturnValue(new Promise<{ ok: boolean }>(r => { resolve = r; }));
    await renderPage();
    const user = userEvent.setup();
    const btn = screen.getByRole("button", { name: /resend email/i });
    await user.click(btn);
    expect(btn).toBeDisabled();
    resolve({ ok: true });
    await waitFor(() => expect(btn).not.toBeDisabled());
  });
});

// ─── EC1: stale state — action returns error, page refreshes ─────────────────

describe("OrderDetailClient — EC1: stale state", () => {
  it("calls router.refresh() even when cancel returns not_allowed (stale state)", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
    mockCancelPendingOrder.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Test");
    await user.click(screen.getByRole("button", { name: /^cancel order$/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });
});

// ─── EC3: cancel on paid order ────────────────────────────────────────────────

describe("OrderDetailClient — EC3: cancel on paid order", () => {
  it("cancel button does not appear for paid order so server never sees the request", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({
      ok: true,
      data: { ...makePendingOrder(), status: "paid" as const, invoiceUrl: "/api/invoice/ord-001" },
    });
    await renderPage();
    expect(screen.queryByRole("button", { name: /cancel order/i })).toBeNull();
  });

  it("shows server error sentence when server refuses cancel on a stale-state paid order", async () => {
    // EC3: "the page shows why" — server returns validation_failed and the page renders the mapped sentence
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
    mockCancelPendingOrder.mockResolvedValue({ ok: false, code: "validation_failed", reason: "wrong_status" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    await user.type(screen.getByRole("textbox", { name: /reason/i }), "Test");
    await user.click(screen.getByRole("button", { name: /^cancel order$/i }));
    await waitFor(() => expect(screen.getByText(/invalid request/i)).toBeInTheDocument());
  });
});

// ─── EC2: router.refresh() after resolveReview ───────────────────────────────

describe("OrderDetailClient — EC2: router.refresh() after resolveReview", () => {
  it("calls router.refresh() after successful resolveReview", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    const reviewOrder = { ...makePendingOrder(), needsReview: true, reviewReason: "Suspicious" };
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: reviewOrder });
    mockResolveReview.mockResolvedValue({ ok: true });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /mark resolved/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });
});

// ─── AC2: adminRegenerateInvoice ──────────────────────────────────────────────

describe("OrderDetailClient — AC2: adminRegenerateInvoice", () => {
  function makePaidOrder() {
    return { ...makePendingOrder(), status: "paid" as const, invoiceUrl: "/api/invoice/ord-001" };
  }

  it("shows success message after regenerate invoice succeeds", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePaidOrder() });
    mockAdminRegenerateInvoice.mockResolvedValue({ ok: true });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /regenerate invoice/i }));
    await waitFor(() => expect(screen.getByText(/invoice regenerated/i)).toBeInTheDocument());
  });

  it("shows mapped error when regenerate invoice returns not_allowed", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePaidOrder() });
    mockAdminRegenerateInvoice.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /regenerate invoice/i }));
    await waitFor(() => expect(screen.getByText(/not allowed/i)).toBeInTheDocument());
  });
});

// ─── AC3: revoke dialog confirmation text ────────────────────────────────────

describe("OrderDetailClient — AC3: revoke dialog confirmation text", () => {
  it("revoke dialog names the effect (buyer loses access)", async () => {
    vi.clearAllMocks();
    mockGetCurrentUser.mockResolvedValue(makeSuperAdmin());
    mockGetAdminOrderDetail.mockResolvedValue({ ok: true, data: makePendingOrder() });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^revoke$/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/buyer will lose access/i);
  });
});
