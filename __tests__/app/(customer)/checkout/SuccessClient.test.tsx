// S-093: SuccessClient — client-side poll states (session-expired, failed, timeout)
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import React from "react";

vi.mock("@/messages/en", () => ({
  t: (key: string) => key,
}));

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) =>
    React.createElement("a", { href, ...rest }, children),
}));

// Mock PaymentStatusPoller so we can trigger callbacks directly
let capturedCallbacks: {
  onPaid?: () => void;
  onTimeout?: () => void;
  onFailed?: () => void;
  onSessionExpired?: () => void;
} = {};

vi.mock("@/components/checkout/PaymentStatusPoller", () => ({
  default: (props: {
    onPaid: () => void;
    onTimeout: () => void;
    onFailed?: () => void;
    onSessionExpired?: () => void;
  }) => {
    capturedCallbacks = props;
    return null;
  },
}));

import SuccessClient from "@/app/(customer)/checkout/success/SuccessClient";

beforeEach(() => {
  capturedCallbacks = {};
  mockRefresh.mockReset();
});

// AC2/AC3: onPaid triggers router.refresh() so the server component reloads and shows download links
describe("SuccessClient — AC2/AC3: onPaid triggers router.refresh", () => {
  it("calls router.refresh() when onPaid fires", () => {
    render(<SuccessClient orderId="order-uuid-1" />);

    act(() => { capturedCallbacks.onPaid?.(); });

    expect(mockRefresh).toHaveBeenCalledOnce();
  });
});

// EC3: session-expired page-level render
describe("SuccessClient — EC3: session expired", () => {
  it("renders sign-in link with order param when onSessionExpired fires", () => {
    render(<SuccessClient orderId="order-uuid-1" />);

    act(() => { capturedCallbacks.onSessionExpired?.(); });

    expect(screen.getByText("checkout.success.expired.heading")).toBeTruthy();
    const link = screen.getByRole("link", { name: "checkout.success.expired.sign_in_link" });
    const url = new URL((link as HTMLAnchorElement).href, "http://x");
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("next")).toBe("/checkout/success?order=order-uuid-1");
  });
});

// P1 fix: failed/cancelled mid-poll renders failure UI, not "still confirming"
describe("SuccessClient — failed mid-poll", () => {
  it("renders failed heading and cart link when onFailed fires", () => {
    render(<SuccessClient orderId="order-uuid-1" />);

    act(() => { capturedCallbacks.onFailed?.(); });

    expect(screen.getByText("checkout.success.failed.heading")).toBeTruthy();
    const cartLink = screen.getByRole("link", { name: "checkout.success.failed.cart_link" });
    expect((cartLink as HTMLAnchorElement).href).toContain("/cart");
  });

  it("does NOT render the timeout heading when onFailed fires", () => {
    render(<SuccessClient orderId="order-uuid-1" />);

    act(() => { capturedCallbacks.onFailed?.(); });

    expect(screen.queryByText("checkout.success.timeout.heading")).toBeNull();
  });
});

// AC4: timeout state
describe("SuccessClient — AC4: timeout", () => {
  it("renders timeout heading and My Purchases link when onTimeout fires", () => {
    render(<SuccessClient orderId="order-uuid-1" />);

    act(() => { capturedCallbacks.onTimeout?.(); });

    expect(screen.getByText("checkout.success.timeout.heading")).toBeTruthy();
    const link = screen.getByRole("link", { name: "checkout.success.timeout.purchases_link" });
    expect((link as HTMLAnchorElement).href).toContain("/purchases");
  });
});
