// S-096: ResendReceiptButton tests
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";

const mockResendReceiptAction = vi.fn();
vi.mock("@/app/(customer)/purchases/actions", () => ({
  cancelOrderAction: vi.fn(),
  requestDownloadAction: vi.fn(),
  resendReceiptAction: (...args: unknown[]) => mockResendReceiptAction(...args),
}));

import { ResendReceiptButton } from "@/components/purchases/ResendReceiptButton";

describe("ResendReceiptButton", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders idle state with correct label", () => {
    const { getByText } = render(<ResendReceiptButton orderId="ord-1" />);
    expect(getByText("Email me my receipt again")).toBeDefined();
  });

  it("shows 'Receipt sent' on success", async () => {
    mockResendReceiptAction.mockResolvedValue({ ok: true });
    const { getByText } = render(<ResendReceiptButton orderId="ord-1" />);

    fireEvent.click(getByText("Email me my receipt again"));
    await waitFor(() => expect(getByText("Receipt sent")).toBeDefined());
  });

  it("shows rate-limited message when code is rate_limited", async () => {
    mockResendReceiptAction.mockResolvedValue({ ok: false, code: "rate_limited" });
    const { getByText } = render(<ResendReceiptButton orderId="ord-1" />);

    fireEvent.click(getByText("Email me my receipt again"));
    await waitFor(() =>
      expect(getByText("Too many requests today — try again tomorrow")).toBeDefined(),
    );
  });

  it("shows generic error message on other failures", async () => {
    mockResendReceiptAction.mockResolvedValue({ ok: false, code: "error" });
    const { getByText } = render(<ResendReceiptButton orderId="ord-1" />);

    fireEvent.click(getByText("Email me my receipt again"));
    await waitFor(() =>
      expect(getByText("Could not send receipt — please try again")).toBeDefined(),
    );
  });
});
