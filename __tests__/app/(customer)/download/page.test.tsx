// S-095: /download/[orderItemId] page — AC1–AC8, EC1–EC3
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

vi.mock("@/messages/en", () => ({
  t: (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), {});
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) =>
    React.createElement("a", { href, ...rest }, children),
}));

const mockRequireActiveAccount = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireActiveAccount: () => mockRequireActiveAccount(),
}));

const mockGetDownloadPageData = vi.fn();
vi.mock("@/lib/downloads/claim", () => ({
  getDownloadPageData: (...args: unknown[]) => mockGetDownloadPageData(...args),
}));

// Import after mocks
import DownloadPage from "@/app/(customer)/download/[orderItemId]/page";
import DownloadClient from "@/app/(customer)/download/[orderItemId]/DownloadClient";

const ORDER_ITEM_ID = "00000000-0000-4000-8000-000000000001";
const ENTITLEMENT_ID = "00000000-0000-4000-8000-000000000002";
const USER_ID = "user-123";

const PAGE_DATA = {
  entitlementId: ENTITLEMENT_ID,
  titleSnapshot: "Fire Safety Checklist",
  language: "en",
  downloadsLeft: 1,
};

const PAGE_PARAMS = { params: Promise.resolve({ orderItemId: ORDER_ITEM_ID }) };

beforeAll(() => {
  delete (window as unknown as { location?: unknown }).location;
  (window as unknown as { location: { href: string } }).location = { href: "" };
});

beforeEach(() => {
  vi.resetAllMocks();
  mockRequireActiveAccount.mockReset();
  mockGetDownloadPageData.mockReset();
  mockRequireActiveAccount.mockResolvedValue({ ok: true, user: { id: USER_ID } });
  mockGetDownloadPageData.mockResolvedValue({ ok: true, data: PAGE_DATA });
});

// ─── Page (server component) ──────────────────────────────────────────────────

describe("DownloadPage — AC1: auth guard", () => {
  it("redirects unauthenticated users to sign-in preserving next param", async () => {
    mockRequireActiveAccount.mockResolvedValue({ ok: false, code: "unauthenticated" });

    let redirectUrl = "";
    try {
      await DownloadPage(PAGE_PARAMS);
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_REDIRECT") {
        redirectUrl = (e as Error & { url: string }).url;
      }
    }

    const url = new URL(redirectUrl, "http://x");
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("next")).toBe(`/download/${ORDER_ITEM_ID}`);
  });

  it("returns 404 for non-owner (AC1)", async () => {
    mockGetDownloadPageData.mockResolvedValue({ ok: false, code: "not_found" });

    let threw = false;
    try {
      await DownloadPage(PAGE_PARAMS);
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "NEXT_NOT_FOUND") threw = true;
    }
    expect(threw).toBe(true);
  });
});

describe("DownloadPage — AC2: page renders document info", () => {
  it("renders document title and language", async () => {
    const result = await DownloadPage(PAGE_PARAMS);
    render(result as React.ReactElement);

    expect(screen.getByText("Fire Safety Checklist")).toBeInTheDocument();
    expect(screen.getByText("en")).toBeInTheDocument();
  });
});

describe("DownloadPage — AC2: language null branch", () => {
  it("renders without language when language is null", async () => {
    mockGetDownloadPageData.mockResolvedValue({
      ok: true,
      data: { ...PAGE_DATA, language: null },
    });
    const result = await DownloadPage(PAGE_PARAMS);
    render(result as React.ReactElement);

    expect(screen.getByText("Fire Safety Checklist")).toBeInTheDocument();
    expect(screen.queryByText("en")).toBeNull();
  });
});

describe("DownloadPage — AC6: one-time warning", () => {
  it("renders the one-time download warning text", async () => {
    const result = await DownloadPage(PAGE_PARAMS);
    render(result as React.ReactElement);

    // The key is rendered by t("download.one_time_warning") → "download.one_time_warning"
    expect(screen.getByText("download.one_time_warning")).toBeInTheDocument();
  });
});

// ─── DownloadClient (client component) ───────────────────────────────────────

function renderClient(pageData = PAGE_DATA) {
  render(<DownloadClient pageData={pageData} orderItemId={ORDER_ITEM_ID} />);
}

beforeEach(() => {
  global.fetch = vi.fn();
});

describe("DownloadClient — AC3: POST on click", () => {
  it("sends POST to /api/download/[entitlementId] on button click", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "https://cdn.example.com/file.pptx?sig=abc" }),
    });

    renderClient();

    const btn = screen.getByRole("button", { name: "download.button" });
    await user.click(btn);

    expect(global.fetch).toHaveBeenCalledWith(
      `/api/download/${ENTITLEMENT_ID}`,
      expect.objectContaining({ method: "POST" })
    );
  });

  it("navigates to signed URL on success (AC3)", async () => {
    const SIGNED_URL = "https://r2.example.com/file.pptx?sig=xyz&expires=9999";
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: SIGNED_URL }),
    });

    let capturedHref = "";
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", {
      value: {
        ...window.location,
        set href(url: string) { capturedHref = url; },
        get href() { return capturedHref; },
      },
      writable: true,
      configurable: true,
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(capturedHref).toBe(SIGNED_URL);
    });

    if (originalDescriptor) {
      Object.defineProperty(window, "location", originalDescriptor);
    }
  });
});

describe("DownloadClient — AC4: loading state", () => {
  it("disables button while POST is in flight then re-enables after success", async () => {
    const user = userEvent.setup();
    let resolveResponse!: (v: unknown) => void;
    const pending = new Promise((res) => { resolveResponse = res; });
    (global.fetch as ReturnType<typeof vi.fn>).mockReturnValue(pending);

    let capturedHref = "";
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", {
      value: { ...window.location, set href(url: string) { capturedHref = url; }, get href() { return capturedHref; } },
      writable: true, configurable: true,
    });

    renderClient();

    const btn = screen.getByRole("button", { name: "download.button" }) as HTMLButtonElement;
    await user.click(btn);

    await waitFor(() => { expect(btn.disabled).toBe(true); });

    resolveResponse({
      ok: true,
      json: () => Promise.resolve({ url: "https://cdn.example.com/file.pptx" }),
    });

    // After fetch resolves, button re-enables (done state shows "Download again")
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "download.button_done" })).toBeInTheDocument();
      expect((screen.getByRole("button", { name: "download.button_done" }) as HTMLButtonElement).disabled).toBe(false);
    });

    if (originalDescriptor) {
      Object.defineProperty(window, "location", originalDescriptor);
    }
  });
});

describe("DownloadClient — AC5: download_limit_reached", () => {
  it("shows limit-reached message instead of button when downloadsLeft is 0", () => {
    renderClient({ ...PAGE_DATA, downloadsLeft: 0 });

    expect(screen.queryByRole("button", { name: "download.button" })).toBeNull();
    expect(screen.getByText("download.limit_reached")).toBeInTheDocument();
  });

  it("shows limit-reached message after server returns download_limit_reached", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 402,
      json: () => Promise.resolve({ code: "download_limit_reached" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.limit_reached")).toBeInTheDocument();
    });
  });
});

describe("DownloadClient — AC7: expired link friendly error", () => {
  it("shows expired-link error message when server returns code: expired", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 410,
      json: () => Promise.resolve({ code: "expired" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.error_expired")).toBeInTheDocument();
    });
    // Button re-enabled after expired error
    expect(screen.getByRole("button", { name: "download.button" })).not.toBeDisabled();
  });

  it("shows generic retry error when server returns unknown code", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ code: "unknown" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.error_retry")).toBeInTheDocument();
    });
    // Button re-enabled after error
    expect(screen.getByRole("button", { name: "download.button" })).not.toBeDisabled();
  });
});

describe("DownloadClient — AC8: file unavailable error", () => {
  it("shows file-unavailable message when server returns file_unavailable", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 503,
      json: () => Promise.resolve({ code: "file_unavailable" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.error_file_unavailable")).toBeInTheDocument();
    });
  });
});

describe("DownloadClient — rate_limited fallback", () => {
  it("shows error_retry message when server returns rate_limited (intentional fallback)", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ code: "rate_limited" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.error_retry")).toBeInTheDocument();
    });
  });
});

describe("DownloadClient — not_found maps to error_not_allowed", () => {
  it("shows not-available message when server returns not_found", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ code: "not_found" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.error_not_allowed")).toBeInTheDocument();
    });
  });
});

describe("DownloadClient — done state: second click allowed", () => {
  it("re-enables button after successful download (done state)", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "https://cdn.example.com/file.pptx" }),
    });

    let capturedHref = "";
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", {
      value: { ...window.location, set href(url: string) { capturedHref = url; }, get href() { return capturedHref; } },
      writable: true, configurable: true,
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      const doneBtn = screen.getByRole("button", { name: "download.button_done" }) as HTMLButtonElement;
      expect(doneBtn.disabled).toBe(false);
    });

    // Second click does fire fetch (user can retry the download)
    await user.click(screen.getByRole("button", { name: "download.button_done" }));
    expect(global.fetch).toHaveBeenCalledTimes(2);

    if (originalDescriptor) {
      Object.defineProperty(window, "location", originalDescriptor);
    }
  });
});

describe("DownloadClient — EC2: revoked entitlement", () => {
  it("shows not-available message when server returns not_allowed", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ code: "not_allowed" }),
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(screen.getByText("download.error_not_allowed")).toBeInTheDocument();
    });
  });
});

describe("DownloadClient — EC3: session expired", () => {
  it("redirects to sign-in when server returns 401", async () => {
    const user = userEvent.setup();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ code: "unauthenticated" }),
    });

    // Track href assignment via a setter spy
    let capturedHref = "";
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", {
      value: {
        ...window.location,
        set href(url: string) { capturedHref = url; },
        get href() { return capturedHref; },
      },
      writable: true,
      configurable: true,
    });

    renderClient();
    await user.click(screen.getByRole("button", { name: "download.button" }));

    await waitFor(() => {
      expect(capturedHref).toContain("/sign-in");
      expect(capturedHref).toContain(`next=%2Fdownload%2F${ORDER_ITEM_ID}`);
    });

    if (originalDescriptor) {
      Object.defineProperty(window, "location", originalDescriptor);
    }
  });
});
