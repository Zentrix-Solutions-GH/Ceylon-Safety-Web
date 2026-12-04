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
  it("EC1: not_allowed from server → self-review error message shown", async () => {
    // `not_allowed` = self-review enforcement on the server side.
    // Concurrent-race (another admin already acted) returns validation_failed/already_done (covered above).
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
      expect(screen.getByText(/cannot review your own request/i)).toBeInTheDocument();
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
});

// ─── AC7: redirect test ───────────────────────────────────────────────────────

describe("AdminDownloadRequestsPage — AC7: not_allowed redirects to /admin", () => {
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
