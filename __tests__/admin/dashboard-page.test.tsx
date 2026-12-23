// L-001: /admin/dashboard page — design §6 (the eight cards), §8.2, §8.5.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";
import { axe, toHaveNoViolations } from "jest-axe";

expect.extend(toHaveNoViolations);

const mockGetAdminDashboard = vi.fn();

vi.mock("@/lib/admin/dashboard", () => ({
  getAdminDashboard: (...args: unknown[]) => mockGetAdminDashboard(...args),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/dashboard",
  useRouter: () => ({ push: vi.fn() }),
  redirect: vi.fn(),
}));

vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

import { t } from "@/messages/en";
import type { AdminDashboardResult } from "@/types/admin";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function months(fill = true) {
  return Array.from({ length: 12 }, (_, i) => ({
    monthStart: `2026-${String(i + 1).padStart(2, "0")}-01`,
    label: `M${i + 1}`,
    grossCents: fill ? (i + 1) * 100_00 : 0,
    paidOrders: fill ? i + 1 : 0,
    usersTotal: fill ? 100 + i : 0,
  }));
}

const FULL: AdminDashboardResult = {
  months: months(),
  grossCentsThisMonth: 248_500_00,
  paidOrdersThisMonth: 62,
  usersTotal: 1284,
  pendingComments: 4,
  commentPreview: [
    { id: "c1", label: "Nimal", detail: "Great article, thank you" },
    { id: "c2", label: "Kamal", detail: "Can I get this in Sinhala?" },
  ],
  publishedDocuments: 28,
  topDocuments: [{ id: "d1", label: "Fire Checklist", value: 42 }],
  downloadsThisMonth: 318,
  topDownloads: [{ id: "d1", label: "Fire Checklist", value: 42 }],
  publishedArticles: 17,
  topArticles: [{ id: "a1", label: "Scaffolding Safety", value: 900 }],
  publishedVideos: 9,
  recentVideos: [{ id: "v1", label: "PPE Basics" }],
};

const EMPTY: AdminDashboardResult = {
  months: months(false),
  grossCentsThisMonth: 0,
  paidOrdersThisMonth: 0,
  usersTotal: 0,
  pendingComments: 0,
  commentPreview: [],
  publishedDocuments: 0,
  topDocuments: [],
  downloadsThisMonth: 0,
  topDownloads: [],
  publishedArticles: 0,
  topArticles: [],
  publishedVideos: 0,
  recentVideos: [],
};

async function renderPage() {
  const { default: Page } = await import("@/app/admin/dashboard/page");
  const jsx = await Page();
  return render(jsx as React.ReactElement);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

// ─── §8.2 page contract ───────────────────────────────────────────────────────

describe("§8.2 page contract", () => {
  it("is never statically cached", async () => {
    const mod = await import("@/app/admin/dashboard/page");
    expect((mod as Record<string, unknown>).dynamic).toBe("force-dynamic");
  });

  it("is noindex", async () => {
    const mod = (await import("@/app/admin/dashboard/page")) as {
      metadata: { robots: { index: boolean; follow: boolean } };
    };
    expect(mod.metadata.robots).toEqual({ index: false, follow: false });
  });
});

// ─── §6 the eight cards ───────────────────────────────────────────────────────

describe("§6: an allowed role sees all eight cards with live figures", () => {
  beforeEach(() => mockGetAdminDashboard.mockResolvedValue({ ok: true, ...FULL }));

  it("renders all eight card titles", async () => {
    await renderPage();
    for (const key of [
      "admin.dashboard.gross_sales_title",
      "admin.dashboard.orders_title",
      "admin.dashboard.users_title",
      "admin.dashboard.comments_title",
      "admin.dashboard.documents_title",
      "admin.dashboard.downloads_title",
      "admin.dashboard.articles_title",
      "admin.dashboard.videos_title",
    ] as const) {
      expect(screen.getByText(t(key))).toBeInTheDocument();
    }
  });

  it("labels money as gross sales in LKR, never bare income or revenue (§5.1)", async () => {
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.gross_sales_title"))).toBeInTheDocument();
    expect(screen.queryByText(/^Income$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Revenue$/i)).not.toBeInTheDocument();
  });

  it("formats the money figure through formatPrice (cents → LKR)", async () => {
    await renderPage();
    expect(screen.getByText("248,500.00")).toBeInTheDocument();
  });

  it("shows the big numbers for the count cards", async () => {
    await renderPage();
    for (const n of ["62", "1,284", "4", "28", "318", "17", "9"]) {
      expect(screen.getByText(n)).toBeInTheDocument();
    }
  });

  it("links every card to that area's admin page (§6)", async () => {
    await renderPage();
    const hrefs = screen.getAllByRole("link").map((el) => el.getAttribute("href"));
    for (const href of [
      "/admin/orders",
      "/admin/users",
      "/admin/comments",
      "/admin/documents",
      "/admin/articles",
      "/admin/videos",
    ]) {
      expect(hrefs).toContain(href);
    }
    // Card 6 points at documents, not the download-request approval queue.
    expect(hrefs).not.toContain("/admin/download-requests");
  });

  it("renders comment previews as plain text, author and truncated body", async () => {
    const { container } = await renderPage();
    expect(screen.getByText("Nimal")).toBeInTheDocument();
    expect(screen.getByText(/Great article, thank you/)).toBeInTheDocument();
    // Comment bodies are user-written: never injected as HTML.
    expect(container.innerHTML).not.toContain("<script");
  });

  it("draws three 12-point charts with accessible names", async () => {
    const { container } = await renderPage();
    const charts = container.querySelectorAll("svg[role='img']");
    expect(charts).toHaveLength(3);
    for (const chart of Array.from(charts)) {
      const polyline = chart.querySelector("polyline");
      expect(polyline).not.toBeNull();
      expect(polyline!.getAttribute("points")!.trim().split(/\s+/)).toHaveLength(12);
      expect(chart.getAttribute("aria-label")).toBeTruthy();
    }
  });

  it("gives each chart a text fallback so it is not sighted-only (§8.2)", async () => {
    const { container } = await renderPage();
    const summaries = container.querySelectorAll(".sr-only");
    expect(summaries.length).toBeGreaterThanOrEqual(3);
  });

  it("uses no client JavaScript — the page is a server component (§7 approach A)", async () => {
    const src = await import("node:fs").then((fs) =>
      fs.readFileSync("app/admin/dashboard/page.tsx", "utf8")
    );
    expect(src).not.toContain('"use client"');
  });

  it("has no accessibility violations", async () => {
    const { container } = await renderPage();
    expect(await axe(container)).toHaveNoViolations();
  });
});

// ─── §8.5 denial and the "not right now" states ───────────────────────────────

describe("§8.5: a denied role gets a clean sentence, never a crash", () => {
  it("shows the denial sentence on not_allowed and no card figures", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_not_allowed"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.dashboard.gross_sales_title"))).not.toBeInTheDocument();
  });

  it("shows the MFA message, not the denial message, on mfa_required", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "mfa_required" });
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_mfa_required"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.dashboard.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("shows the re-auth message, not the denial message, on reauth_required", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_reauth_required"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.dashboard.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("shows the rate-limit message on rate_limited", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "rate_limited" });
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_rate_limited"))).toBeInTheDocument();
  });

  it("shows a generic message and a retry link when the data layer throws", async () => {
    mockGetAdminDashboard.mockRejectedValue(new Error("boom"));
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_generic"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("admin.dashboard.retry") })).toBeInTheDocument();
  });

  it("the denial screen has no accessibility violations either", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "not_allowed" });
    const { container } = await renderPage();
    expect(await axe(container)).toHaveNoViolations();
  });
});

// ─── Edge case: brand-new site ────────────────────────────────────────────────

describe("edge case: an allowed role on a brand-new site", () => {
  beforeEach(() => mockGetAdminDashboard.mockResolvedValue({ ok: true, ...EMPTY }));

  it("shows zeros and flat charts, not an error", async () => {
    const { container } = await renderPage();
    expect(screen.queryByText(t("admin.dashboard.error_generic"))).not.toBeInTheDocument();
    expect(screen.getByText("0.00")).toBeInTheDocument();
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);

    const charts = container.querySelectorAll("svg[role='img']");
    expect(charts).toHaveLength(3);
    // A flat line still has 12 points, all at the same height.
    for (const chart of Array.from(charts)) {
      const pts = chart.querySelector("polyline")!.getAttribute("points")!.trim().split(/\s+/);
      expect(pts).toHaveLength(12);
      const ys = new Set(pts.map((p) => p.split(",")[1]));
      expect(ys.size).toBe(1);
    }
  });

  it("shows an empty-preview sentence rather than a blank card", async () => {
    await renderPage();
    expect(screen.getAllByText(t("admin.dashboard.preview_empty")).length).toBeGreaterThan(0);
  });

  it("still renders all eight cards", async () => {
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.documents_title"))).toBeInTheDocument();
    expect(screen.getByText(t("admin.dashboard.videos_title"))).toBeInTheDocument();
  });

  it("has no accessibility violations when empty", async () => {
    const { container } = await renderPage();
    expect(await axe(container)).toHaveNoViolations();
  });
});
