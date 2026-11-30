// S-093: PaymentStatusPoller — AC2, AC4, AC5
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import React from "react";

vi.mock("@/messages/en", () => ({
  t: (key: string) => key,
}));

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

import PaymentStatusPoller from "@/components/checkout/PaymentStatusPoller";

function makeFetchResponse(status: string, httpStatus = 200) {
  return Promise.resolve({
    ok: httpStatus < 400,
    status: httpStatus,
    json: () => Promise.resolve({ status }),
  } as Response);
}

beforeEach(() => {
  vi.useFakeTimers();
  mockFetch.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("PaymentStatusPoller — AC2: polling", () => {
  it("calls the status endpoint on mount", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("pending"));
    const onPaid = vi.fn();
    const onTimeout = vi.fn();

    render(
      <PaymentStatusPoller
        orderId="order-uuid-1"
        onPaid={onPaid}
        onTimeout={onTimeout}
      />,
    );

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(mockFetch).toHaveBeenCalledWith("/api/orders/order-uuid-1/status");
  });

  it("fires onPaid when status becomes paid", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("paid"));
    const onPaid = vi.fn();

    render(
      <PaymentStatusPoller orderId="order-uuid-1" onPaid={onPaid} onTimeout={vi.fn()} />,
    );

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(onPaid).toHaveBeenCalledOnce();
  });

  it("continues polling while status is pending", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("pending"));
    const onPaid = vi.fn();

    render(
      <PaymentStatusPoller orderId="order-uuid-1" onPaid={onPaid} onTimeout={vi.fn()} />,
    );

    // Advance 9 seconds (3 polls at 3s interval)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(onPaid).not.toHaveBeenCalled();
  });
});

describe("PaymentStatusPoller — AC4: timeout at 60s", () => {
  it("fires onTimeout and stops polling after 60 seconds", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("pending"));
    const onTimeout = vi.fn();

    render(
      <PaymentStatusPoller orderId="order-uuid-1" onPaid={vi.fn()} onTimeout={onTimeout} />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(61000);
    });

    expect(onTimeout).toHaveBeenCalledOnce();
    const callCountAt61s = mockFetch.mock.calls.length;

    // No more calls after timeout
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(mockFetch).toHaveBeenCalledTimes(callCountAt61s);
  });
});

describe("PaymentStatusPoller — AC5: minimum 2s interval", () => {
  it("enforces at least 2000ms between polls regardless of prop", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("pending"));

    // Pass interval of 0 (below floor)
    render(
      <PaymentStatusPoller
        orderId="order-uuid-1"
        onPaid={vi.fn()}
        onTimeout={vi.fn()}
        intervalMs={0}
      />,
    );

    // At 1.9s no poll should have fired yet (floor is 2s)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1900);
    });
    expect(mockFetch).not.toHaveBeenCalled();

    // At 2.1s exactly one poll should have fired
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe("PaymentStatusPoller — onFailed: failed/cancelled status", () => {
  it("calls onFailed (not onTimeout) when status is failed", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("failed"));
    const onFailed = vi.fn();
    const onTimeout = vi.fn();

    render(
      <PaymentStatusPoller
        orderId="order-uuid-1"
        onPaid={vi.fn()}
        onTimeout={onTimeout}
        onFailed={onFailed}
      />,
    );

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("calls onFailed (not onTimeout) when status is cancelled", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("cancelled"));
    const onFailed = vi.fn();
    const onTimeout = vi.fn();

    render(
      <PaymentStatusPoller
        orderId="order-uuid-1"
        onPaid={vi.fn()}
        onTimeout={onTimeout}
        onFailed={onFailed}
      />,
    );

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("falls back to onTimeout when onFailed is not provided and status is failed", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("failed"));
    const onTimeout = vi.fn();

    render(
      <PaymentStatusPoller orderId="order-uuid-1" onPaid={vi.fn()} onTimeout={onTimeout} />,
    );

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(onTimeout).toHaveBeenCalledOnce();
  });
});

describe("PaymentStatusPoller — AC5: minimum 2s interval (sub-floor value)", () => {
  it("enforces 2s floor when intervalMs is 1500 (non-zero sub-floor)", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("pending"));

    render(
      <PaymentStatusPoller
        orderId="order-uuid-1"
        onPaid={vi.fn()}
        onTimeout={vi.fn()}
        intervalMs={1500}
      />,
    );

    // At 1.9s no poll should fire (floor is 2s, not 1.5s)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1900);
    });
    expect(mockFetch).not.toHaveBeenCalled();

    // At 2.1s exactly one poll should fire
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe("PaymentStatusPoller — EC3: 401 stops polling", () => {
  it("calls onSessionExpired when status returns 401", async () => {
    mockFetch.mockReturnValue(makeFetchResponse("", 401));
    const onSessionExpired = vi.fn();

    render(
      <PaymentStatusPoller
        orderId="order-uuid-1"
        onPaid={vi.fn()}
        onTimeout={vi.fn()}
        onSessionExpired={onSessionExpired}
      />,
    );

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });
});
