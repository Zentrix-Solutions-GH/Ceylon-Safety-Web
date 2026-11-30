import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { notFound } from "next/navigation";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
  redirect: vi.fn(),
}));

vi.mock("@/lib/bank/slips", () => ({
  getBankOrderView: vi.fn(),
}));

vi.mock("@/app/(customer)/user-cache", () => ({
  getCurrentUserCached: vi.fn().mockResolvedValue({ id: "user-1", email: "test@example.com" }),
}));

vi.mock("@/components/checkout/SlipUpload", () => ({
  SlipUpload: ({ orderId }: { orderId: string }) => (
    <div data-testid="slip-upload" data-order-id={orderId} />
  ),
}));

import CheckoutPendingPage from "@/app/(customer)/checkout/pending/page";
import { getBankOrderView } from "@/lib/bank/slips";
import { getCurrentUserCached } from "@/app/(customer)/user-cache";
import type { BankOrderView } from "@/types/bank-slip";

const mockGetBankOrderView = vi.mocked(getBankOrderView);
const mockGetCurrentUserCached = vi.mocked(getCurrentUserCached);

// createdAt is not yet in BankOrderView (pending backend contract update per S-094 Contract section).
// Tests that need it cast to unknown first.
const BASE_ORDER: BankOrderView = {
  orderId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  orderNumber: "ORD-0001",
  status: "pending_verification",
  bankDetails: "BOC / 0012345678 / P. Perera",
  slips: [],
};

async function renderPage(searchParams: Record<string, string> = { order: "a1b2c3d4-e5f6-7890-abcd-ef1234567890" }) {
  const result = await CheckoutPendingPage({ searchParams: Promise.resolve(searchParams) });
  render(result as React.ReactElement);
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── AC1: auth / ownership ────────────────────────────────────────────────────

describe("AC1: not_found cases", () => {
  it("redirects to sign-in when unauthenticated", async () => {
    const { redirect } = await import("next/navigation");
    mockGetCurrentUserCached.mockResolvedValueOnce(null);
    // redirect throws in Next.js, so we expect the promise to settle without rendering
    await renderPage().catch(() => {});
    expect(redirect).toHaveBeenCalledWith("/auth/sign-in");
  });

  it("calls notFound (not getBankOrderView) when order param is missing or not a UUID", async () => {
    await expect(renderPage({ order: "" })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
    expect(mockGetBankOrderView).not.toHaveBeenCalled();
  });

  it("calls notFound (not getBankOrderView) for a non-UUID order param", async () => {
    await expect(renderPage({ order: "not-a-uuid" })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockGetBankOrderView).not.toHaveBeenCalled();
  });

  it("calls notFound when getBankOrderView returns not_found", async () => {
    mockGetBankOrderView.mockResolvedValue({ ok: false, code: "not_found" });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("calls notFound when getBankOrderView returns not_allowed (unauthenticated)", async () => {
    mockGetBankOrderView.mockResolvedValue({ ok: false, code: "not_allowed" });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("does not call notFound for a valid bank-transfer order", async () => {
    mockGetBankOrderView.mockResolvedValue({ ok: true, data: BASE_ORDER });
    await renderPage();
    expect(notFound).not.toHaveBeenCalled();
  });
});

// ─── AC2: bank details ────────────────────────────────────────────────────────

describe("AC2: bank details display", () => {
  it("shows bankDetails string from getBankOrderView", async () => {
    mockGetBankOrderView.mockResolvedValue({ ok: true, data: BASE_ORDER });
    await renderPage();
    expect(screen.getByText("BOC / 0012345678 / P. Perera")).toBeInTheDocument();
  });

  it("shows unavailable message when bankDetails is empty (EC4)", async () => {
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: { ...BASE_ORDER, bankDetails: "" },
    });
    await renderPage();
    expect(screen.getByText(/Bank details unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText("BOC")).toBeNull();
  });
});

// ─── AC3: order number reference ─────────────────────────────────────────────

describe("AC3: order number shown as payment reference", () => {
  it("shows the order number", async () => {
    mockGetBankOrderView.mockResolvedValue({ ok: true, data: BASE_ORDER });
    await renderPage();
    expect(screen.getByText("ORD-0001")).toBeInTheDocument();
  });
});

// ─── AC5: slip received confirmation ─────────────────────────────────────────

describe("AC5: slip received state", () => {
  it("shows 'Slip received' when latest slip is uploaded (EC3)", async () => {
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: {
        ...BASE_ORDER,
        slips: [{ status: "uploaded", uploadedAt: new Date().toISOString(), rejectionReason: null }],
      },
    });
    await renderPage();
    expect(screen.getByText(/Slip received/i)).toBeInTheDocument();
    expect(screen.queryByTestId("slip-upload")).toBeNull();
  });
});

// ─── AC6: rejected slip ───────────────────────────────────────────────────────

describe("AC6: rejected slip shows reason and re-upload", () => {
  it("shows rejection reason and re-upload component when latest slip is rejected", async () => {
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: {
        ...BASE_ORDER,
        slips: [
          { status: "rejected", uploadedAt: new Date().toISOString(), rejectionReason: "Amount does not match" },
        ],
      },
    });
    await renderPage();
    expect(screen.getByText(/Amount does not match/i)).toBeInTheDocument();
    expect(screen.getByTestId("slip-upload")).toBeInTheDocument();
  });
});

// ─── AC7: expiry warning ──────────────────────────────────────────────────────
// NOTE: AC7 requires createdAt in BankOrderView (backend contract update pending).
// Tests use type cast until types/bank-slip.ts is updated by the backend owner.

describe("AC7: expiry warning", () => {
  it("shows expiry warning when order is more than 2 days old (< 1 day remaining)", async () => {
    const twoAndHalfDaysAgo = new Date(Date.now() - 2.5 * 24 * 60 * 60 * 1000).toISOString();
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: { ...BASE_ORDER, createdAt: twoAndHalfDaysAgo } as unknown as BankOrderView,
    });
    await renderPage();
    expect(screen.getByText(/expire/i)).toBeInTheDocument();
  });

  it("does not show expiry warning when order is less than 2 days old", async () => {
    const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: { ...BASE_ORDER, createdAt: oneDayAgo, slips: [] } as unknown as BankOrderView,
    });
    await renderPage();
    expect(screen.queryByText(/expire in less than/i)).toBeNull();
  });
});

// ─── AC8: expired order ───────────────────────────────────────────────────────

describe("AC8: expired order", () => {
  it("shows expired message and cart link when order status is expired", async () => {
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: { ...BASE_ORDER, status: "expired" },
    });
    await renderPage();
    expect(screen.getByText(/This order has expired/i)).toBeInTheDocument();
    const cartLink = screen.getByRole("link", { name: /Return to cart/i });
    expect(cartLink).toHaveAttribute("href", "/cart");
    expect(screen.queryByTestId("slip-upload")).toBeNull();
  });
});

// ─── AC9: awaiting_second_approval ───────────────────────────────────────────

describe("AC9: awaiting second approval (EC5)", () => {
  it("shows Slip received with no re-upload when slip is awaiting_second_approval", async () => {
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: {
        ...BASE_ORDER,
        slips: [
          { status: "awaiting_second_approval", uploadedAt: new Date().toISOString(), rejectionReason: null },
        ],
      },
    });
    await renderPage();
    expect(screen.getByText(/Slip received/i)).toBeInTheDocument();
    expect(screen.queryByTestId("slip-upload")).toBeNull();
  });
});

// ─── AC10: accepted order ─────────────────────────────────────────────────────

describe("AC10: accepted order (EC6)", () => {
  it("shows Payment confirmed when order is accepted", async () => {
    mockGetBankOrderView.mockResolvedValue({
      ok: true,
      data: { ...BASE_ORDER, status: "accepted" },
    });
    await renderPage();
    expect(screen.getByText(/Payment confirmed/i)).toBeInTheDocument();
    expect(screen.queryByTestId("slip-upload")).toBeNull();
    expect(screen.queryByText("BOC / 0012345678 / P. Perera")).toBeNull();
  });
});
