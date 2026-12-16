// S-096: RequestDownloadButton tests (AC5, EC2)
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockRequestDownloadAction = vi.fn();
vi.mock("@/app/(customer)/purchases/actions", () => ({
  requestDownloadAction: (entitlementId: string) => mockRequestDownloadAction(entitlementId),
}));

import { RequestDownloadButton } from "@/components/purchases/RequestDownloadButton";

describe("RequestDownloadButton — AC5: open request → shows 'Request sent'", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders button text 'Request download' in idle state", () => {
    render(<RequestDownloadButton entitlementId="ent-1" hasOpenRequest={false} />);
    expect(screen.getByRole("button", { name: /request download/i })).toBeDefined();
  });

  it("shows 'Request sent' when hasOpenRequest is true (pre-existing open request)", () => {
    render(<RequestDownloadButton entitlementId="ent-1" hasOpenRequest={true} />);
    expect(screen.getByText(/request sent/i)).toBeDefined();
    // No button — it is not actionable when request is already open
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("transitions to 'Request sent' after successful action", async () => {
    mockRequestDownloadAction.mockResolvedValue({ ok: true, data: { requestId: "req-1" } });
    render(<RequestDownloadButton entitlementId="ent-1" hasOpenRequest={false} />);

    fireEvent.click(screen.getByRole("button", { name: /request download/i }));

    await waitFor(() => {
      expect(screen.getByText(/request sent/i)).toBeDefined();
    });
    expect(mockRequestDownloadAction).toHaveBeenCalledWith("ent-1");
  });

  it("EC2: shows error message on server error", async () => {
    mockRequestDownloadAction.mockResolvedValue({ ok: false, code: "unknown" });
    render(<RequestDownloadButton entitlementId="ent-1" hasOpenRequest={false} />);

    fireEvent.click(screen.getByRole("button", { name: /request download/i }));

    await waitFor(() => {
      expect(screen.getByText(/could not send request/i)).toBeDefined();
    });
  });

  it("EC2: shows rate-limited message when server returns request_already_open", async () => {
    mockRequestDownloadAction.mockResolvedValue({ ok: false, code: "request_already_open" });
    render(<RequestDownloadButton entitlementId="ent-1" hasOpenRequest={false} />);

    fireEvent.click(screen.getByRole("button", { name: /request download/i }));

    await waitFor(() => {
      expect(screen.getByText(/request sent/i)).toBeDefined();
    });
  });
});
