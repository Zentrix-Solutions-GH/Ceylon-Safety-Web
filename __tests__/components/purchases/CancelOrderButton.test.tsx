// S-096: CancelOrderButton tests
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";

const mockCancelOrderAction = vi.fn();
vi.mock("@/app/(customer)/purchases/actions", () => ({
  cancelOrderAction: (...args: unknown[]) => mockCancelOrderAction(...args),
  requestDownloadAction: vi.fn(),
  resendReceiptAction: vi.fn(),
}));

import { CancelOrderButton } from "@/components/purchases/CancelOrderButton";

describe("CancelOrderButton", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders idle state with correct label", () => {
    const { getByText } = render(<CancelOrderButton orderId="ord-1" />);
    expect(getByText("Cancel this order")).toBeDefined();
  });

  it("calls cancelOrderAction with the orderId on click", async () => {
    mockCancelOrderAction.mockResolvedValue({ ok: true });
    const { getByText } = render(<CancelOrderButton orderId="ord-1" />);

    fireEvent.click(getByText("Cancel this order"));
    await waitFor(() => expect(mockCancelOrderAction).toHaveBeenCalledWith("ord-1"));
  });

  it("shows cancelled message on success", async () => {
    mockCancelOrderAction.mockResolvedValue({ ok: true });
    const { getByText } = render(<CancelOrderButton orderId="ord-1" />);

    fireEvent.click(getByText("Cancel this order"));
    await waitFor(() => expect(getByText("Order cancelled")).toBeDefined());
  });

  it("shows error message when cancelOrderAction fails", async () => {
    mockCancelOrderAction.mockResolvedValue({ ok: false, code: "error" });
    const { getByText } = render(<CancelOrderButton orderId="ord-1" />);

    fireEvent.click(getByText("Cancel this order"));
    await waitFor(() =>
      expect(getByText("Could not cancel — please try again")).toBeDefined(),
    );
  });
});
