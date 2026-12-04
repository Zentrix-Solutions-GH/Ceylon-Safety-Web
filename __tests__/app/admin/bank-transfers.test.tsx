import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach } from "vitest";

// Mock next/navigation (used by both server and client components)
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn() })),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
// Mock next/link
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
// Mock messages/en
vi.mock("@/messages/en", () => ({ t: (k: string) => k, errorMessage: (k: string) => k }));
// Mock admin actions
vi.mock("@/lib/admin/actions/bank-transfers", () => ({
  getBankTransferQueue: vi.fn(),
}));

import BankTransfersListClient from "@/app/admin/bank-transfers/BankTransfersListClient";
import AdminBankTransfersPage from "@/app/admin/bank-transfers/page";
import { getBankTransferQueue } from "@/lib/admin/actions/bank-transfers";
import type { BankQueueItem } from "@/types/bank-slip";

const makeItem = (overrides: Partial<BankQueueItem> = {}): BankQueueItem => ({
  orderId: "ord-1",
  orderNumber: "ORD-001",
  createdAt: "2026-01-01T00:00:00Z",
  amountCents: 500000,
  buyerName: "Alice",
  latestSlipId: "slip-1",
  latestSlipUploadedAt: "2026-01-01T12:00:00Z",
  awaitingSecondApproval: false,
  ...overrides,
});

describe("BankTransfersListClient", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("renders pending items in default tab", () => {
    const item = makeItem();
    render(<BankTransfersListClient pending={[item]} secondApproval={[]} />);
    expect(screen.getByText("ORD-001")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("shows empty state when no pending items", () => {
    render(<BankTransfersListClient pending={[]} secondApproval={[]} />);
    expect(screen.getByText("admin.bank_transfers.empty")).toBeInTheDocument();
  });

  it("switches to second approval tab", async () => {
    const user = userEvent.setup();
    const secondItem = makeItem({ orderId: "ord-2", orderNumber: "ORD-002", awaitingSecondApproval: true });
    render(<BankTransfersListClient pending={[]} secondApproval={[secondItem]} />);
    await user.click(screen.getByRole("tab", { name: "admin.bank_transfers.tab.second_approval" }));
    expect(screen.getByText("ORD-002")).toBeInTheDocument();
  });

  it("switches to all tab showing all items", async () => {
    const user = userEvent.setup();
    const item1 = makeItem({ orderId: "ord-1", orderNumber: "ORD-001" });
    const item2 = makeItem({ orderId: "ord-2", orderNumber: "ORD-002", awaitingSecondApproval: true });
    render(<BankTransfersListClient pending={[item1]} secondApproval={[item2]} />);
    await user.click(screen.getByRole("tab", { name: "admin.bank_transfers.tab.all" }));
    expect(screen.getByText("ORD-001")).toBeInTheDocument();
    expect(screen.getByText("ORD-002")).toBeInTheDocument();
  });
});

describe("AdminBankTransfersPage permission gate (AC8)", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("calls notFound() when getBankTransferQueue returns not_allowed", async () => {
    vi.mocked(getBankTransferQueue).mockResolvedValue({ ok: false, code: "not_allowed" });
    await expect(AdminBankTransfersPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders queue page when getBankTransferQueue succeeds", async () => {
    const item = makeItem();
    vi.mocked(getBankTransferQueue).mockResolvedValue({ ok: true, data: { pending: [item], secondApproval: [] } });
    const element = await AdminBankTransfersPage();
    render(element as React.ReactElement);
    expect(screen.getByText("admin.bank_transfers.heading")).toBeInTheDocument();
  });
});
