// L-001: /admin/dashboard page — design §6 (the eight cards), §8.2, §8.5.

import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";
import { axe, toHaveNoViolations } from "jest-axe";

expect.extend(toHaveNoViolations);

const mockGetAdminDashboard = vi.fn();
const mockGetCurrentUser = vi.fn();
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`redirect:${url}`);
});

vi.mock("@/lib/admin/dashboard", () => ({
  getAdminDashboard: (...args: unknown[]) => mockGetAdminDashboard(...args),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/dashboard",
  useRouter: () => ({ push: vi.fn() }),
  redirect: (url: string) => mockRedirect(url),
}));

// Only the layout uses these (signed-out row of §8.5).
vi.mock("@/lib/auth/server", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/app/admin/today-cache", () => ({ getAdminTodayCached: vi.fn() }));
vi.mock("@/app/admin/AdminShell", () => ({ default: () => null }));

vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

import { t } from "@/messages/en";
import type { AdminDashboardResult } from "@/types/admin";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

// Three differently shaped series, so a chart fed the wrong one is detected.
const GROSS = [90_000_00, 120_000_00, 100_000_00, 150_000_00, 140_000_00, 160_000_00,
  155_000_00, 190_000_00, 170_000_00, 210_000_00, 230_000_00, 248_500_00];
const ORDERS = [30, 12, 44, 18, 50, 21, 39, 48, 25, 70, 55, 62];
const USERS = [1_100, 1_101, 1_102, 1_103, 1_105, 1_110, 1_130, 1_160, 1_200, 1_250, 1_270, 1_284];

function months(fill = true) {
  return Array.from({ length: 12 }, (_, i) => ({
    monthStart: `2026-${String(i + 1).padStart(2, "0")}-01`,
    label: `M${i + 1}`,
    grossCents: fill ? GROSS[i] : 0,
    paidOrders: fill ? ORDERS[i] : 0,
    usersTotal: fill ? USERS[i] : 0,
  }));
}

const HOSTILE_BODY = "<img src=x onerror=alert(1)>";

const FULL: AdminDashboardResult = {
  failedPreviews: [],
  months: months(),
  grossCentsThisMonth: 248_500_00,
  paidOrdersThisMonth: 62,
  usersTotal: 1284,
  pendingComments: 4,
  commentPreview: [
    { id: "c1", label: "Nimal", detail: "Great article, thank you" },
    { id: "c2", label: "Kamal", detail: "Can I get this in Sinhala?" },
    { id: "c3", label: "Sunil", detail: HOSTILE_BODY },
  ],
  publishedDocuments: 28,
  topDocuments: [{ id: "d1", label: "Fire Checklist", value: 42 }],
  downloadsThisMonth: 318,
  topDownloads: [{ id: "d2", label: "PPE Signs", value: 31 }],
  publishedArticles: 17,
  topArticles: [{ id: "a1", label: "Scaffolding Safety", value: 1900 }],
  publishedVideos: 9,
  recentVideos: [{ id: "v1", label: "PPE Basics" }],
};

const EMPTY: AdminDashboardResult = {
  failedPreviews: [],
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

/** The card link that holds the heading with this title. */
function card(key: Parameters<typeof t>[0]) {
  const link = screen.getByRole("heading", { level: 2, name: t(key) }).closest("a");
  expect(link).not.toBeNull();
  return link as HTMLAnchorElement;
}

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
    // Assert the LITERAL text, not t(key) against itself: comparing the helper
    // with its own output passes for any wording, including "Total income".
    // §5.1 binds the actual words, so the test must bind them too.
    const title = t("admin.dashboard.gross_sales_title");
    expect(title).toBe("Gross sales (LKR)");
    expect(screen.getByText("Gross sales (LKR)")).toBeInTheDocument();
    expect(title).toMatch(/LKR/);
    expect(title).not.toMatch(/income|revenue/i);
    expect(screen.queryByText(/income/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/revenue/i)).not.toBeInTheDocument();
  });

  it("renders the eight cards in the §6 order", async () => {
    const { container } = await renderPage();
    const headings = Array.from(container.querySelectorAll("h2")).map((h) =>
      h.textContent?.trim()
    );
    expect(headings).toEqual([
      "Gross sales (LKR)",
      "Paid orders",
      "Registered users",
      "Comments waiting",
      "Published documents",
      "Downloads this month",
      "Published articles",
      "Published videos",
    ]);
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

  it.each([
    ["admin.dashboard.gross_sales_title", "/admin/orders", "248,500.00"],
    ["admin.dashboard.orders_title", "/admin/orders", "62"],
    ["admin.dashboard.users_title", "/admin/users", "1,284"],
    ["admin.dashboard.comments_title", "/admin/comments", "4"],
    ["admin.dashboard.documents_title", "/admin/documents", "28"],
    ["admin.dashboard.downloads_title", "/admin/documents", "318"],
    ["admin.dashboard.articles_title", "/admin/articles", "17"],
    ["admin.dashboard.videos_title", "/admin/videos", "9"],
  ] as const)("%s: links to %s and names the link with its figure", async (key, href, figure) => {
    await renderPage();
    const link = card(key);
    expect(link).toHaveAttribute("href", href);
    expect(link).toHaveAccessibleName(`${t(key)} ${figure}`);
  });

  it("announces the note, preview and chart summary as the link description", async () => {
    await renderPage();
    const gross = card("admin.dashboard.gross_sales_title");
    expect(gross).toHaveAccessibleDescription(
      new RegExp(`${t("admin.dashboard.gross_sales_note")}.*248,500\\.00 in M12`)
    );
    expect(card("admin.dashboard.videos_title")).toHaveAccessibleDescription(/PPE Basics/);
  });

  it.each([
    ["admin.dashboard.comments_title", ["Nimal — Great article, thank you", "Kamal — Can I get this in Sinhala?", `Sunil — ${HOSTILE_BODY}`]],
    ["admin.dashboard.documents_title", ["Fire Checklist42"]],
    ["admin.dashboard.downloads_title", ["PPE Signs31"]],
    ["admin.dashboard.articles_title", ["Scaffolding Safety1,900"]],
    ["admin.dashboard.videos_title", ["PPE Basics"]],
  ] as const)("%s: previews its own rows", async (key, rows) => {
    await renderPage();
    const items = within(card(key)).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(rows);
  });

  it("renders a hostile comment body as text, never as markup", async () => {
    const { container } = await renderPage();
    expect(screen.getByText(new RegExp("<img src=x onerror=alert\\(1\\)>"))).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it.each([
    ["admin.dashboard.gross_sales_title", "admin.dashboard.chart_aria_gross_sales", GROSS, "90,000.00", "248,500.00"],
    ["admin.dashboard.orders_title", "admin.dashboard.chart_aria_orders", ORDERS, "30", "62"],
    ["admin.dashboard.users_title", "admin.dashboard.chart_aria_users", USERS, "1,100", "1,284"],
  ] as const)("%s: charts its own series and says so in text", async (key, aria, series, first, last) => {
    await renderPage();
    const chart = within(card(key)).getByRole("img", { name: t(aria) });

    const points = chart.querySelector("polyline")!.getAttribute("points")!.trim().split(/\s+/);
    expect(points).toHaveLength(12);
    // Height above the baseline (y=52, plot height 48) is the value's share of the peak.
    const max = Math.max(...series);
    points.forEach((p, i) => {
      expect((52 - Number(p.split(",")[1])) / 48).toBeCloseTo(series[i]! / max, 3);
    });

    expect(
      within(card(key)).getByText(
        t("admin.dashboard.chart_summary", { first, firstMonth: "M1", last, lastMonth: "M12" })
      )
    ).toHaveClass("sr-only");
  });

  it("draws three charts", async () => {
    const { container } = await renderPage();
    expect(container.querySelectorAll("svg[role='img']")).toHaveLength(3);
  });

  it("uses no client JavaScript — the page is a server component (§7 approach A)", async () => {
    // Reading page.tsx alone proves nothing: the page is only a server page if
    // everything it renders is too. A "use client" added to SparkLine or
    // DashboardCard used to pass this test.
    const fs = await import("node:fs");
    for (const file of [
      "app/admin/dashboard/page.tsx",
      "components/admin/DashboardCard.tsx",
      "components/admin/SparkLine.tsx",
      "components/admin/AdminLoadError.tsx",
    ]) {
      expect(fs.readFileSync(file, "utf8"), `${file} must stay a server component`)
        .not.toContain('"use client"');
    }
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

  // "With access, not right now" must lead somewhere that can fix it; only
  // rate_limited is genuinely a matter of trying the same page again.
  it.each([
    ["mfa_required", "/admin/mfa", t("admin.load_error.go_to_mfa")],
    ["reauth_required", "/sign-in?next=%2Fadmin%2Fdashboard", t("admin.load_error.go_to_sign_in")],
    ["rate_limited", "/admin/dashboard", t("admin.load_error.retry")],
  ])("offers a way forward on %s", async (code, href, label) => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code });
    await renderPage();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  it("shows the MFA message, not the denial message, on mfa_required", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "mfa_required" });
    await renderPage();
    expect(screen.getByText(t("admin.load_error.mfa_required"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.dashboard.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("shows the re-auth message, not the denial message, on reauth_required", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.getByText(t("admin.load_error.reauth_required"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.dashboard.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("shows the rate-limit message on rate_limited", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "rate_limited" });
    await renderPage();
    expect(screen.getByText(t("admin.load_error.rate_limited"))).toBeInTheDocument();
  });

  it("shows a generic message and a retry link when the data layer throws", async () => {
    mockGetAdminDashboard.mockRejectedValue(new Error("boom"));
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_generic"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("admin.load_error.retry") })).toBeInTheDocument();
  });

  // Signed out: the existing admin sign-in redirect (§8.5).
  it("signed out: the admin layout redirects to sign-in before the page renders", async () => {
    mockGetCurrentUser.mockResolvedValue(null);
    const { default: AdminLayout } = await import("@/app/admin/layout");
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/sign-in");
    expect(mockRedirect).toHaveBeenCalledWith("/sign-in");
  });

  // The real signed-out path is the AdminLayout redirect asserted above; this
  // case only pins what the page renders in isolation if it is ever reached
  // without a session, so it is named for what it actually covers.
  it("reauth_required: the page on its own shows no cards or figures, and says why", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    // "with access, not right now" — never the denial sentence (§8.5).
    expect(screen.getByText(t("admin.load_error.reauth_required"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.dashboard.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("mfa_required and reauth_required link somewhere new, not back to this page", async () => {
    for (const [code, href, label] of [
      ["mfa_required", "/admin/mfa", t("admin.load_error.go_to_mfa")],
      ["reauth_required", "/sign-in?next=%2Fadmin%2Fdashboard", t("admin.load_error.go_to_sign_in")],
    ] as const) {
      mockGetAdminDashboard.mockResolvedValue({ ok: false, code });
      const { unmount } = await renderPage();
      const link = screen.getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
      // The whole point: not a reload of the page that just refused.
      expect(link).not.toHaveAttribute("href", "/admin/dashboard");
      unmount();
    }
  });

  it("not_allowed still offers only the retry link, never a sign-in route", async () => {
    mockGetAdminDashboard.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    expect(screen.getByText(t("admin.dashboard.error_not_allowed"))).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: t("admin.load_error.retry") })
    ).toHaveAttribute("href", "/admin/dashboard");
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
    // getAllByText("0").length > 0 passed when a single card showed 0 and the
    // rest rendered blank. Assert the zero sits inside each named count card.
    for (const key of [
      "admin.dashboard.orders_title",
      "admin.dashboard.users_title",
      "admin.dashboard.comments_title",
      "admin.dashboard.documents_title",
      "admin.dashboard.downloads_title",
      "admin.dashboard.articles_title",
      "admin.dashboard.videos_title",
    ] as const) {
      const card = screen.getByText(t(key)).closest("a");
      expect(card, `${key} card`).not.toBeNull();
      // Target the figure element itself (the second id in aria-labelledby),
      // not the card's concatenated textContent — "waiting0Nothing yet" would
      // satisfy a loose regex while proving nothing about the number shown.
      const valueId = card!.getAttribute("aria-labelledby")!.split(" ")[1];
      // getElementById, not querySelector: React's useId emits ":r0:"-style ids,
      // which are not valid CSS selectors.
      const figure = document.getElementById(valueId);
      expect(figure, `${key} figure element`).not.toBeNull();
      expect(figure!.textContent, `${key} big number`).toBe("0");
    }

    const charts = container.querySelectorAll("svg[role='img']");
    expect(charts).toHaveLength(3);
    // A flat line still has 12 points, all at the same height.
    for (const chart of Array.from(charts)) {
      const pts = chart.querySelector("polyline")!.getAttribute("points")!.trim().split(/\s+/);
      expect(pts).toHaveLength(12);
      const ys = new Set(pts.map((p) => p.split(",")[1]));
      expect([...ys]).toEqual(["52"]);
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

// ─── A preview that could not load is not an empty one ────────────────────────

describe("failed preview queries", () => {
  const PREVIEW_CARDS = {
    commentPreview: "admin.dashboard.comments_title",
    topDocuments: "admin.dashboard.documents_title",
    topArticles: "admin.dashboard.articles_title",
    recentVideos: "admin.dashboard.videos_title",
  } as const;
  const KEYS = Object.keys(PREVIEW_CARDS) as (keyof typeof PREVIEW_CARDS)[];

  it.each(KEYS)("%s: only that card says it could not load", async (failed) => {
    mockGetAdminDashboard.mockResolvedValue({ ok: true, ...EMPTY, failedPreviews: [failed] });
    await renderPage();
    for (const key of KEYS) {
      const inCard = within(card(PREVIEW_CARDS[key]));
      const [shown, hidden] =
        key === failed
          ? (["admin.dashboard.preview_failed", "admin.dashboard.preview_empty"] as const)
          : (["admin.dashboard.preview_empty", "admin.dashboard.preview_failed"] as const);
      expect(inCard.getByText(t(shown))).toBeInTheDocument();
      expect(inCard.queryByText(t(hidden))).not.toBeInTheDocument();
    }
  });
});
