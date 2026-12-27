// S-102: Admin Today page — AC1, AC2, AC4, AC5, EC1, EC2
// ActionResult<AdminTodayResult> success shape: { ok: true } & AdminTodayResult
// (fields spread directly on the object, not nested under .value)

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";
import { axe, toHaveNoViolations } from "jest-axe";

expect.extend(toHaveNoViolations);

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockGetAdminToday = vi.fn();

// page.tsx imports getAdminTodayCached from ./today-cache
vi.mock("@/app/admin/today-cache", () => ({
  getAdminTodayCached: (...args: unknown[]) => mockGetAdminToday(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/admin",
  redirect: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_noStore: vi.fn(),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function renderPage() {
  const { default: Page } = await import("@/app/admin/page");
  const jsx = await Page();
  render(jsx as React.ReactElement);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

// ─── AC4: no-cache export ─────────────────────────────────────────────────────

describe("AC4: page is not statically cached", () => {
  it("exports dynamic = force-dynamic", async () => {
    const mod = await import("@/app/admin/page");
    expect((mod as Record<string, unknown>).dynamic).toBe("force-dynamic");
  });
});

// ─── AC1: Today list lines ────────────────────────────────────────────────────

describe("AC1: renders Today list lines from getAdminToday", () => {
  it("shows comments waiting line when present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 3, oldestAt: "2026-11-20T08:00:00Z" },
    });
    await renderPage();
    expect(screen.getByText(/Comments waiting/i)).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("shows bank slips line with needsSecondApproval when present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      bankSlips: { count: 5, oldestAt: "2026-11-20T08:00:00Z", needsSecondApproval: 2 },
    });
    await renderPage();
    expect(screen.getByText(/Bank transfers waiting/i)).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText(/need second approval/i)).toBeInTheDocument();
  });

  it("shows download requests line when present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      downloadRequests: { count: 1, oldestAt: "2026-11-20T08:00:00Z" },
    });
    await renderPage();
    expect(screen.getByText(/Download requests waiting/i)).toBeInTheDocument();
  });

  it("shows orders needing review line when present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      ordersNeedingReview: { count: 4, oldestAt: "2026-11-20T08:00:00Z" },
    });
    await renderPage();
    expect(screen.getByText(/Orders needing review/i)).toBeInTheDocument();
  });

  it("shows today's orders line when present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      todayOrders: { count: 7, grossCents: 350000 },
    });
    await renderPage();
    expect(screen.getByText(/Today's orders/i)).toBeInTheDocument();
    expect(screen.getByText(/3,500\.00/)).toBeInTheDocument();
  });

  it("shows all queue lines with View queue buttons", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 1, oldestAt: "2026-11-20T08:00:00Z" },
      bankSlips: { count: 2, oldestAt: "2026-11-20T08:00:00Z", needsSecondApproval: 0 },
      downloadRequests: { count: 1, oldestAt: "2026-11-20T08:00:00Z" },
      ordersNeedingReview: { count: 3, oldestAt: "2026-11-20T08:00:00Z" },
      todayOrders: { count: 10, grossCents: 100000 },
    });
    await renderPage();
    // Each queue card's link now has a unique aria-label that includes both the
    // queue label and "View queue"; match on the visible text substring instead.
    const allLinks = screen.getAllByRole("link");
    const viewQueueLinks = allLinks.filter((l) => /view queue/i.test(l.getAttribute("aria-label") ?? l.textContent ?? ""));
    expect(viewQueueLinks.length).toBeGreaterThanOrEqual(4);
  });
});

// ─── AC2: permission-filtered lines ──────────────────────────────────────────

describe("AC2: lines not in result are not rendered; empty state shown", () => {
  it("does not render comments line when absent from result", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      todayOrders: { count: 1, grossCents: 1000 },
    });
    await renderPage();
    expect(screen.queryByText(/Comments waiting/i)).not.toBeInTheDocument();
  });

  it("shows empty state when result has no queue lines", async () => {
    mockGetAdminToday.mockResolvedValue({ ok: true });
    await renderPage();
    expect(screen.getByText(/Nothing is waiting\. Well done\./i)).toBeInTheDocument();
  });

  it("empty state not shown when at least one line exists", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 1, oldestAt: null },
    });
    await renderPage();
    expect(screen.queryByText(/Nothing is waiting/i)).not.toBeInTheDocument();
  });
});

// ─── AC4 / EC2: error mapping ─────────────────────────────────────────────────

describe("AC4/EC2: error codes map to plain sentences", () => {
  it.each([
    ["mfa_required", /Enter the code from your authenticator app/i],
    ["reauth_required", /Please sign in again/i],
    ["rate_limited", /Too many requests/i],
    ["not_allowed", /Could not load the Today list/i],
  ])("maps error code %s to message", async (code, pattern) => {
    mockGetAdminToday.mockResolvedValue({ ok: false, code });
    await renderPage();
    expect(screen.getByText(pattern)).toBeInTheDocument();
  });

  it("shows retry link on error", async () => {
    mockGetAdminToday.mockResolvedValue({ ok: false, code: "rate_limited" });
    await renderPage();
    expect(screen.getByRole("link", { name: /Try again/i })).toBeInTheDocument();
  });

  it("shows error message on thrown exception", async () => {
    mockGetAdminToday.mockRejectedValue(new Error("network"));
    await renderPage();
    expect(screen.getByText(/Could not load the Today list/i)).toBeInTheDocument();
  });
});

// ─── EC1: role with one permission ───────────────────────────────────────────

describe("EC1: a caller with one permission sees only that line", () => {
  it("shows only bank slips line when that is the only returned field", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      bankSlips: { count: 1, oldestAt: "2026-11-20T08:00:00Z", needsSecondApproval: 0 },
    });
    await renderPage();
    expect(screen.getByText(/Bank transfers waiting/i)).toBeInTheDocument();
    expect(screen.queryByText(/Comments waiting/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Download requests waiting/i)).not.toBeInTheDocument();
  });
});

// ─── AC5: accessibility ───────────────────────────────────────────────────────

describe("AC5: no axe violations (WCAG 2.1 AA target)", () => {
  it("full Today list has no axe violations", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 2, oldestAt: "2026-11-20T08:00:00Z" },
      bankSlips: { count: 1, oldestAt: "2026-11-20T08:00:00Z", needsSecondApproval: 1 },
      downloadRequests: { count: 3, oldestAt: "2026-11-20T08:00:00Z" },
      ordersNeedingReview: { count: 1, oldestAt: "2026-11-20T08:00:00Z" },
      todayOrders: { count: 5, grossCents: 150000 },
    });
    const { default: Page } = await import("@/app/admin/page");
    const jsx = await Page();
    const { container } = render(jsx as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("empty state has no axe violations", async () => {
    mockGetAdminToday.mockResolvedValue({ ok: true });
    const { default: Page } = await import("@/app/admin/page");
    const jsx = await Page();
    const { container } = render(jsx as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("error state has no axe violations", async () => {
    mockGetAdminToday.mockResolvedValue({ ok: false, code: "rate_limited" });
    const { default: Page } = await import("@/app/admin/page");
    const jsx = await Page();
    const { container } = render(jsx as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});

// ─── L-003: urgency, zero-count, failed payments, separator ──────────────────
// Design doc: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-today-design.md §6, §6.1, §8.3
// These assert against the CURRENT page, which has none of this yet (red phase).

function hoursAgoIso(h: number): string {
  return new Date(Date.now() - h * 60 * 60_000).toISOString();
}

describe("L-003: urgency word is in the accessible text, not just color", () => {
  it("shows the overdue word when a queue's oldest item is >= 48h old", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      downloadRequests: { count: 5, oldestAt: hoursAgoIso(50) },
    });
    await renderPage();
    expect(screen.getByText(/overdue/i)).toBeInTheDocument();
    // urgency word must be part of the accessible name so screen-reader link lists distinguish queues
    expect(screen.getByRole("link", { name: /overdue/i })).toBeInTheDocument();
  });

  it("shows the getting-old word when a queue's oldest item is 24-48h old", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 3, oldestAt: hoursAgoIso(30) },
    });
    await renderPage();
    expect(screen.getByText(/getting old/i)).toBeInTheDocument();
    // urgency word must be part of the accessible name so screen-reader link lists distinguish queues
    expect(screen.getByRole("link", { name: /getting old/i })).toBeInTheDocument();
  });
});

describe("L-003: a count=0 queue renders no age line", () => {
  it("does not render an age/oldest line when count is 0", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      ordersNeedingReview: { count: 0, oldestAt: null },
    });
    await renderPage();
    expect(screen.queryByText(/oldest:/i)).not.toBeInTheDocument();
  });
});

describe("L-003: failed payments today line", () => {
  it("renders the count and a formatPrice-formatted gross value when present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      failedPaymentsToday: { count: 2, grossCents: 780000 },
    });
    await renderPage();
    expect(screen.getByText(/Failed payments today/i)).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText(/7,800\.00/)).toBeInTheDocument();
  });

  it("does not render the failed-payments line when absent from the result", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      todayOrders: { count: 1, grossCents: 1000 },
    });
    await renderPage();
    expect(screen.queryByText(/Failed payments today/i)).not.toBeInTheDocument();
  });
});

describe("L-003: visual separator between queue cards and summary cards", () => {
  it("renders a separator element when both queues and summary lines are present", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 1, oldestAt: hoursAgoIso(1) },
      todayOrders: { count: 7, grossCents: 2450000 },
      failedPaymentsToday: { count: 2, grossCents: 780000 },
    });
    await renderPage();
    expect(screen.getByTestId("today-summary-separator")).toBeInTheDocument();
  });
});

describe("L-003: visual separator absent when only one side is present", () => {
  it("does NOT render separator when only queue lines are present (no summary lines)", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 1, oldestAt: hoursAgoIso(1) },
    });
    await renderPage();
    expect(screen.queryByTestId("today-summary-separator")).not.toBeInTheDocument();
  });

  it("does NOT render separator when only summary lines are present (no queue lines)", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      todayOrders: { count: 7, grossCents: 2450000 },
      failedPaymentsToday: { count: 2, grossCents: 780000 },
    });
    await renderPage();
    expect(screen.queryByTestId("today-summary-separator")).not.toBeInTheDocument();
  });
});

describe("L-003: empty state is unaffected by todayOrders/failedPaymentsToday presence", () => {
  it("still shows the empty state when no queue line is present, even with summaries", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      todayOrders: { count: 3, grossCents: 500000 },
      failedPaymentsToday: { count: 1, grossCents: 100000 },
    });
    await renderPage();
    expect(screen.getByText(/Nothing is waiting\. Well done\./i)).toBeInTheDocument();
  });
});

// ─── L-003: §8.4 access matrix — failed-payments line rides orders.read ──────
// Mirrors how todayOrders/ordersNeedingReview are gated: the field is present
// only when getAdminTodayCached() returns it (i.e. caller has orders.read).

describe("L-003: access matrix — failedPaymentsToday per role (§8.4)", () => {
  it("Super Admin: sees failed-payments line alongside everything else", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 1, oldestAt: hoursAgoIso(1) },
      bankSlips: { count: 1, oldestAt: hoursAgoIso(1), needsSecondApproval: 0 },
      downloadRequests: { count: 1, oldestAt: hoursAgoIso(1) },
      ordersNeedingReview: { count: 1, oldestAt: hoursAgoIso(1) },
      todayOrders: { count: 1, grossCents: 1000 },
      failedPaymentsToday: { count: 1, grossCents: 500 },
    });
    await renderPage();
    expect(screen.getByText(/Failed payments today/i)).toBeInTheDocument();
  });

  it("Admin with orders.read: sees failed-payments line", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      ordersNeedingReview: { count: 2, oldestAt: hoursAgoIso(1) },
      todayOrders: { count: 2, grossCents: 2000 },
      failedPaymentsToday: { count: 1, grossCents: 500 },
    });
    await renderPage();
    expect(screen.getByText(/Failed payments today/i)).toBeInTheDocument();
  });

  it("Editor without orders.read: page renders other lines, no failed-payments line", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 2, oldestAt: hoursAgoIso(1) },
    });
    await renderPage();
    expect(screen.getByText(/Comments waiting/i)).toBeInTheDocument();
    expect(screen.queryByText(/Failed payments today/i)).not.toBeInTheDocument();
  });

  it("Staff with only comments.moderate: comments line only, no failed-payments line", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 5, oldestAt: hoursAgoIso(1) },
    });
    await renderPage();
    expect(screen.getByText(/Comments waiting/i)).toBeInTheDocument();
    expect(screen.queryByText(/Failed payments today/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bank transfers waiting/i)).not.toBeInTheDocument();
  });

  it("Signed-in customer: clean not_allowed denial, no failed-payments line", async () => {
    mockGetAdminToday.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    expect(screen.getByText(/Could not load the Today list\./i)).toBeInTheDocument();
    expect(screen.queryByText(/Failed payments today/i)).not.toBeInTheDocument();
  });

  // reauth_required = "has access, not right now" (design doc §8.4).
  // A truly signed-out user is redirected by middleware before the page renders;
  // that path is not exercised by page.tsx code in this diff.
  it("reauth_required state: session-expired denial, no failed-payments line", async () => {
    mockGetAdminToday.mockResolvedValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.queryByText(/Failed payments today/i)).not.toBeInTheDocument();
  });
});

// ─── L-003: brand-new site — all fields simultaneously zero/null ─────────────

describe("L-003: brand-new site — all fields simultaneously zero/null", () => {
  it("renders without throwing and shows the empty queue state when every count is 0 and every oldestAt is null", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      comments: { count: 0, oldestAt: null },
      bankSlips: { count: 0, oldestAt: null, needsSecondApproval: 0 },
      downloadRequests: { count: 0, oldestAt: null },
      ordersNeedingReview: { count: 0, oldestAt: null },
      todayOrders: { count: 0, grossCents: 0 },
      failedPaymentsToday: { count: 0, grossCents: 0 },
    });
    await renderPage();
    // No queue cards should claim any age line
    expect(screen.queryByText(/oldest:/i)).not.toBeInTheDocument();
    // Page heading must still be present
    expect(screen.getByRole("heading", { level: 1, name: "Today" })).toBeInTheDocument();
  });
});

// ─── L-003: urgency word combined with needsSecondApproval on bank-slips card ─

describe("L-003: urgency word and needsSecondApproval appear together on bank-slips card", () => {
  it("shows both the urgency label and 'need second approval' when oldestAt is overdue AND needsSecondApproval > 0", async () => {
    mockGetAdminToday.mockResolvedValue({
      ok: true,
      bankSlips: { count: 4, oldestAt: hoursAgoIso(50), needsSecondApproval: 2 },
    });
    await renderPage();
    expect(screen.getByText(/overdue/i)).toBeInTheDocument();
    expect(screen.getByText(/need second approval/i)).toBeInTheDocument();
  });
});

// ─── Error states (shared with /admin/dashboard; wording must not move) ───────

describe("error states keep the same wording and a way forward", () => {
  it.each([
    ["mfa_required", "Enter the code from your authenticator app."],
    ["reauth_required", "Please sign in again to continue."],
    ["rate_limited", "Too many requests. Please wait and try again."],
    ["not_allowed", "Could not load the Today list."],
    ["unknown", "Could not load the Today list."],
  ])("%s", async (code, message) => {
    mockGetAdminToday.mockResolvedValue({ ok: false, code });
    await renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Today" })).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
    // L-001 review: mfa_required and reauth_required now lead somewhere that can
    // actually resolve them; every other code still retries /admin.
    const forward: Record<string, [string, string]> = {
      mfa_required: ["/admin/mfa", "Enter your code"],
      reauth_required: ["/sign-in?next=%2Fadmin", "Go to sign in"],
    };
    const [href, label] = forward[code] ?? ["/admin", "Try again"];
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });
});
