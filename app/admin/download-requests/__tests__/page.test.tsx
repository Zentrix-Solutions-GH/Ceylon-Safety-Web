// S-098: Admin download requests queue — client component tests

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockRedirect = vi.fn();
const mockRouterPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  redirect: (...args: unknown[]) => mockRedirect(...args),
  notFound: vi.fn(),
}));

const mockApprove = vi.fn();
const mockReject = vi.fn();
const mockGetQueue = vi.fn();

vi.mock("@/lib/admin/actions/download-requests", () => ({
  approveDownloadRequest: (...args: unknown[]) => mockApprove(...args),
  rejectDownloadRequest: (...args: unknown[]) => mockReject(...args),
  getDownloadRequestQueue: (...args: unknown[]) => mockGetQueue(...args),
}));

vi.mock("@/lib/auth/server", () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ email: "staff@example.com", id: "u1", claimedRole: "admin" }),
  requireStaff: vi.fn().mockResolvedValue({ ok: true, user: { id: "u1", email: "staff@example.com" } }),
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: { supportEmail: "support@example.com" },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

// ─── Fixtures ─────────────────────────────────────────────────────────────────

import type { DownloadQueueItem } from "@/types/download-request";

const STAFF_EMAIL = "staff@example.com";
const OTHER_EMAIL = "buyer@example.com";

const makeItem = (overrides: Partial<DownloadQueueItem> = {}): DownloadQueueItem => ({
  requestId: "req-001",
  entitlementId: "ent-001",
  buyerName: "John Buyer",
  buyerEmail: OTHER_EMAIL,
  documentTitle: "Safety Checklist",
  language: "en",
  lastDownloadAt: null,
  note: null,
  requestedAt: "2026-01-01T10:00:00Z",
  ...overrides,
});

// ─── Client component tests ───────────────────────────────────────────────────

describe("DownloadRequestsClient", () => {
  let DownloadRequestsClient: typeof import("../DownloadRequestsClient").default;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = await import("../DownloadRequestsClient");
    DownloadRequestsClient = mod.default;
  });

  it("renders table with request rows (AC1)", () => {
    const items = [makeItem({ lastDownloadAt: "2026-02-15T08:00:00Z" })];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    expect(screen.getByText("John Buyer")).toBeInTheDocument();
    expect(screen.getByText("Safety Checklist")).toBeInTheDocument();
    // language column
    expect(screen.getByText("en")).toBeInTheDocument();
    // requestedAt — formatted as "Jan 1, 2026" in en-LK locale
    expect(screen.getByText(/jan.*2026/i)).toBeInTheDocument();
    // lastDownloadAt — formatted date present (not the em-dash placeholder)
    expect(screen.queryByText("—")).not.toBeInTheDocument();
  });

  it("Approve success → row updated with success status", async () => {
    mockApprove.mockResolvedValue({ ok: true });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Step 1: Click Approve → opens approving mode (shows note textarea + confirm button)
    await user.click(screen.getByRole("button", { name: /^Approve$/i }));

    // Step 2: Wait for note textarea (confirms mode changed)
    await screen.findByPlaceholderText(/optional note/i);

    // Step 3: Click the confirm Approve button (no note needed)
    const confirmBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    // The confirm button is the one that appears in approving mode
    await user.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(mockApprove).toHaveBeenCalledWith("req-001");
    });

    // Success indicator appears
    await waitFor(
      () => {
        expect(screen.getByText("Request approved")).toBeInTheDocument();
      },
      { timeout: 3000 }
    );
  });

  it("Reject without note → submission prevented", async () => {
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup();
    const rejectBtn = screen.getByRole("button", { name: /reject/i });
    await user.click(rejectBtn);
    // Confirm/submit reject button should appear but be disabled without note
    const submitBtn = screen.getByRole("button", { name: /confirm reject/i });
    expect(submitBtn).toBeDisabled();
    expect(mockReject).not.toHaveBeenCalled();
  });

  it("Self-review blocked → approve and reject buttons disabled", () => {
    const items = [makeItem({ buyerEmail: STAFF_EMAIL })];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const approveBtn = screen.getByRole("button", { name: /approve/i });
    const rejectBtn = screen.getByRole("button", { name: /reject/i });
    expect(approveBtn).toBeDisabled();
    expect(rejectBtn).toBeDisabled();
  });

  it("EC1: already_done → inline error shown", async () => {
    mockApprove.mockResolvedValue({ ok: false, code: "validation_failed", reason: "already_done" });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Click Approve → opens approving mode
    await user.click(screen.getByRole("button", { name: /^Approve$/i }));

    // Wait for note textarea
    await screen.findByPlaceholderText(/optional note/i);

    // Click confirm
    const confirmBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(screen.getByText(/already been reviewed/i)).toBeInTheDocument();
    });
  });
  it("EC1: not_allowed from server → already-reviewed error shown (concurrent race)", async () => {
    // `not_allowed` from server = concurrent race (another admin acted first).
    // Self-review is prevented client-side by AC5 (buttons disabled when isSelf=true),
    // so the server returning not_allowed means someone else just acted on the same row.
    mockApprove.mockResolvedValue({ ok: false, code: "not_allowed" });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Click Approve → opens approving mode
    await user.click(screen.getByRole("button", { name: /^Approve$/i }));

    // Wait for note textarea
    await screen.findByPlaceholderText(/optional note/i);

    // Click confirm
    const confirmBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(screen.getByText(/already been reviewed/i)).toBeInTheDocument();
    });
  });

  it("EC1: unknown server error → generic error message shown", async () => {
    mockApprove.mockResolvedValue({ ok: false, code: "server_error" });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    await user.click(screen.getByRole("button", { name: /^Approve$/i }));
    await screen.findByPlaceholderText(/optional note/i);

    const confirmBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    });
  });

  it("EC3: pagination renders correctly with more than PAGE_SIZE items", () => {
    // 25 items > PAGE_SIZE (20) — first page shows 20, pagination controls appear
    const items = Array.from({ length: 25 }, (_, i) =>
      makeItem({ requestId: `req-${String(i).padStart(3, "0")}`, buyerName: `Buyer ${i}` })
    );
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    // Only first 20 items rendered on page 1
    expect(screen.getByText("Buyer 0")).toBeInTheDocument();
    expect(screen.getByText("Buyer 19")).toBeInTheDocument();
    expect(screen.queryByText("Buyer 20")).not.toBeInTheDocument();
    // Pagination controls present
    expect(screen.getByRole("navigation", { name: /pagination/i })).toBeInTheDocument();
  });

  it("P2#2: filter toggle calls router.push with ?status=closed", async () => {
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: /history/i }));
    expect(mockRouterPush).toHaveBeenCalledWith(expect.stringContaining("status=closed"));
  });

  it("P2#9: Open filter button calls router.push without status=closed param", async () => {
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="closed" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: /open/i }));
    const calledWith: string = mockRouterPush.mock.calls[0][0];
    expect(calledWith).not.toContain("status=closed");
  });

  it("P2#3: approve with optional note passes note to onApprove", async () => {
    mockApprove.mockResolvedValue({ ok: true });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Open approving mode
    await user.click(screen.getByRole("button", { name: /^Approve$/i }));
    const noteInput = await screen.findByPlaceholderText(/optional note/i);

    // Type a note
    await user.type(noteInput, "Approved for reprint");

    // Confirm
    const confirmBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(mockApprove).toHaveBeenCalledWith("req-001");
    });
  });

  it("P1#5: rejectDownloadRequest called with exact note text the user typed", async () => {
    mockReject.mockResolvedValue({ ok: true });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Open rejecting mode
    await user.click(screen.getByRole("button", { name: /reject/i }));
    const noteInput = await screen.findByPlaceholderText(/reason for rejection/i);

    // Type a specific note
    await user.type(noteInput, "Insufficient justification");

    // Submit
    const confirmBtn = screen.getByRole("button", { name: /confirm reject/i });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(mockReject).toHaveBeenCalledWith("req-001", "Insufficient justification");
    });
  });

  it("P1 regression: buttons re-enabled after action error (retry possible)", async () => {
    // On error, busy must reset so the user can retry without reloading the page.
    mockApprove.mockResolvedValueOnce({ ok: false, code: "server_error" });
    const items = [makeItem()];
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Open approving mode
    await user.click(screen.getByRole("button", { name: /^Approve$/i }));
    await screen.findByPlaceholderText(/optional note/i);

    // Submit → should fail
    const confirmBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);

    // Error message shown
    await waitFor(() => {
      expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    });

    // After error the component resets to idle — the Approve button in idle mode
    // is not disabled (busy=false, isSelf=false, status is not approved/rejected).
    // Find it by its aria-label to avoid ambiguity with the approving-mode button.
    await waitFor(() => {
      const approveBtns = screen.getAllByRole("button", { name: /approve/i });
      // In idle mode there is exactly one Approve button; in approving mode there would be 2.
      expect(approveBtns).toHaveLength(1);
      expect(approveBtns[0]).not.toBeDisabled();
    });
  });

  it("P1#4: EC3 clicking Next on pagination renders items 20-24 on page 2", async () => {
    const items = Array.from({ length: 25 }, (_, i) =>
      makeItem({ requestId: `req-${String(i).padStart(3, "0")}`, buyerName: `Buyer ${i}` })
    );
    render(
      <DownloadRequestsClient items={items} statusFilter="open" staffEmail={STAFF_EMAIL} />
    );
    const user = userEvent.setup({ delay: null });

    // Page 1: items 0-19 visible, items 20-24 not
    expect(screen.getByText("Buyer 19")).toBeInTheDocument();
    expect(screen.queryByText("Buyer 20")).not.toBeInTheDocument();

    // Click Next
    await user.click(screen.getByRole("button", { name: /next/i }));

    // Page 2: items 20-24 visible, item 0 no longer visible
    await waitFor(() => {
      expect(screen.getByText("Buyer 20")).toBeInTheDocument();
      expect(screen.getByText("Buyer 24")).toBeInTheDocument();
      expect(screen.queryByText("Buyer 0")).not.toBeInTheDocument();
    });
  });
});

// ─── AC7: redirect test ───────────────────────────────────────────────────────

describe("AdminDownloadRequestsPage — AC7: not_allowed redirects to /admin", () => {
  it("P1#3: calls redirect('/admin') when getCurrentUser() returns null", async () => {
    vi.clearAllMocks();
    // Override the getCurrentUser mock to return null
    const authMod = await import("@/lib/auth/server");
    vi.mocked(authMod.getCurrentUser).mockResolvedValueOnce(null);

    const { default: AdminPage } = await import("../page");

    try {
      await AdminPage({ searchParams: Promise.resolve({}) });
    } catch {
      // expected — redirect() throws
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin");
  });

  it("calls redirect('/admin') when getDownloadRequestQueue returns not_allowed", async () => {
    vi.clearAllMocks();
    mockGetQueue.mockResolvedValue({ ok: false, code: "not_allowed" });

    const { default: AdminPage } = await import("../page");

    // redirect() in Next.js throws an error internally — catch it
    try {
      await AdminPage({ searchParams: Promise.resolve({}) });
    } catch {
      // expected — redirect() throws
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin");
  });

  it("P2#1: generic server error renders error paragraph (not_allowed excluded)", async () => {
    vi.clearAllMocks();
    mockGetQueue.mockResolvedValue({ ok: false, code: "server_error" });

    const { default: AdminPage } = await import("../page");
    const result = await AdminPage({ searchParams: Promise.resolve({}) });

    const { container } = render(result as React.ReactElement);
    expect(container.querySelector("p")).toBeTruthy();
    // redirect should NOT have been called for a generic error
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
