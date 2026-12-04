import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach } from "vitest";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: mockPush })),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
vi.mock("@/messages/en", () => ({ t: (k: string) => k, errorMessage: (k: string) => k }));
vi.mock("@/lib/admin/actions/bank-transfers", () => ({
  approveBankOrder: vi.fn(),
  rejectBankOrder: vi.fn(),
  getBankTransferDetail: vi.fn(),
}));

// Mock fetch for SlipViewer
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

import BankTransferDetailClient from "@/app/admin/bank-transfers/[id]/BankTransferDetailClient";
import AdminBankTransferDetailPage from "@/app/admin/bank-transfers/[id]/page";
import { approveBankOrder, rejectBankOrder, getBankTransferDetail } from "@/lib/admin/actions/bank-transfers";
import type { BankTransferDetail } from "@/types/bank-slip";

const mockDetail: BankTransferDetail = {
  orderId: "ord-1",
  orderNumber: "ORD-001",
  amountCents: 500000,
  buyerName: "Alice",
  orderUserId: "user-buyer",
  currentUserId: "user-staff",
  latestSlipId: "slip-1",
  latestSlipStatus: "uploaded",
  awaitingSecondApproval: false,
};

function setupSlipFetchSuccess() {
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({ url: "https://cdn.example.com/slip.jpg" }) });
}
function setupSlipFetchFail() {
  mockFetch.mockRejectedValue(new Error("network error"));
}

describe("BankTransferDetailClient", () => {
  beforeEach(() => { vi.clearAllMocks(); mockPush.mockReset(); });

  it("renders order info", async () => {
    setupSlipFetchSuccess();
    render(<BankTransferDetailClient detail={mockDetail} />);
    expect(screen.getByText(/ORD-001/)).toBeInTheDocument();
    expect(screen.getByText(/Alice/)).toBeInTheDocument();
  });

  it("shows Approve and Reject buttons for non-self order", async () => {
    setupSlipFetchSuccess();
    render(<BankTransferDetailClient detail={mockDetail} />);
    expect(screen.getByRole("button", { name: "admin.bank_transfers.detail.approve" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "admin.bank_transfers.detail.reject" })).toBeInTheDocument();
  });

  it("greys out Approve with tooltip for self order (AC5)", async () => {
    setupSlipFetchSuccess();
    const selfDetail = { ...mockDetail, orderUserId: "user-staff", currentUserId: "user-staff" };
    render(<BankTransferDetailClient detail={selfDetail} />);
    const approveBtn = screen.getByRole("button", { name: "admin.bank_transfers.detail.approve" });
    expect(approveBtn).toBeDisabled();
    expect(screen.getByRole("tooltip")).toHaveTextContent("admin.bank_transfers.detail.self_approval");
  });

  it("EC1: shows reload button on slip fetch failure", async () => {
    setupSlipFetchFail();
    render(<BankTransferDetailClient detail={mockDetail} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "admin.bank_transfers.detail.slip_error" })).toBeInTheDocument());
  });

  it("EC3: Reject form prevents submission without reason", async () => {
    setupSlipFetchSuccess();
    const user = userEvent.setup();
    render(<BankTransferDetailClient detail={mockDetail} />);
    await user.click(screen.getByRole("button", { name: "admin.bank_transfers.detail.reject" }));
    const submitBtn = screen.getByRole("button", { name: "admin.bank_transfers.detail.reject", hidden: false });
    expect(submitBtn).toBeDisabled();
  });

  it("calls approveBankOrder with correct args on Approve", async () => {
    setupSlipFetchSuccess();
    vi.mocked(approveBankOrder).mockResolvedValue({ ok: true, data: { outcome: "first_approved" } });
    const user = userEvent.setup();
    render(<BankTransferDetailClient detail={mockDetail} />);
    await user.type(screen.getByLabelText("admin.bank_transfers.detail.mfa_label"), "123456");
    await user.click(screen.getByRole("button", { name: "admin.bank_transfers.detail.approve" }));
    await waitFor(() => expect(approveBankOrder).toHaveBeenCalledWith("ord-1", "slip-1", "123456"));
  });

  it("EC2: shows already-paid error on already_done reason", async () => {
    setupSlipFetchSuccess();
    vi.mocked(approveBankOrder).mockResolvedValue({ ok: false, code: "validation_failed", reason: "already_done" } as never);
    const user = userEvent.setup();
    render(<BankTransferDetailClient detail={mockDetail} />);
    await user.click(screen.getByRole("button", { name: "admin.bank_transfers.detail.approve" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("admin.bank_transfers.detail.already_paid"));
  });

  it("calls rejectBankOrder with reason on Reject submit", async () => {
    setupSlipFetchSuccess();
    vi.mocked(rejectBankOrder).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<BankTransferDetailClient detail={mockDetail} />);
    await user.click(screen.getByRole("button", { name: "admin.bank_transfers.detail.reject" }));
    await user.type(screen.getByLabelText("admin.bank_transfers.detail.reason_label"), "Slip unclear");
    await user.type(screen.getByLabelText("admin.bank_transfers.detail.mfa_label"), "654321");
    await user.click(screen.getAllByRole("button", { name: "admin.bank_transfers.detail.reject" })[0]);
    await waitFor(() => expect(rejectBankOrder).toHaveBeenCalledWith("ord-1", "slip-1", "Slip unclear", "654321"));
  });

  it("shows second approval badge for awaiting orders (AC6)", async () => {
    setupSlipFetchSuccess();
    const detail = { ...mockDetail, awaitingSecondApproval: true };
    render(<BankTransferDetailClient detail={detail} />);
    expect(screen.getByText("admin.bank_transfers.detail.second_approval_badge")).toBeInTheDocument();
  });

  it("AC7: shows success toast and navigates to queue after approve", async () => {
    setupSlipFetchSuccess();
    vi.mocked(approveBankOrder).mockResolvedValue({ ok: true, data: { outcome: "first_approved" } });
    const user = userEvent.setup();
    render(<BankTransferDetailClient detail={mockDetail} />);
    await user.click(screen.getByRole("button", { name: "admin.bank_transfers.detail.approve" }));
    await waitFor(() => expect(screen.getByRole("status")).toBeInTheDocument());
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/admin/bank-transfers"), { timeout: 3000 });
  });
});

describe("AdminBankTransferDetailPage permission gate (AC8)", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("calls notFound() when getBankTransferDetail returns not_allowed", async () => {
    vi.mocked(getBankTransferDetail).mockResolvedValue({ ok: false, code: "not_allowed" } as never);
    await expect(AdminBankTransferDetailPage({ params: Promise.resolve({ id: "ord-1" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("calls notFound() when getBankTransferDetail returns not_found", async () => {
    vi.mocked(getBankTransferDetail).mockResolvedValue({ ok: false, code: "not_found" } as never);
    await expect(AdminBankTransferDetailPage({ params: Promise.resolve({ id: "ord-1" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
