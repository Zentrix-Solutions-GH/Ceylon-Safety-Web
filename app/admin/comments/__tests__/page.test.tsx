// L-010: /admin/comments server page — load states, URL parameters, access per role.

import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { t } from "@/messages/en";

const mockList = vi.fn();
const mockModerate = vi.fn();
const mockGetCurrentUser = vi.fn();
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`redirect:${url}`);
});

vi.mock("@/lib/engagement/actions/listCommentsForModeration", () => ({
  listCommentsForModeration: (...args: unknown[]) => mockList(...args),
}));
vi.mock("@/app/admin/comments/actions", () => ({
  moderateCommentAction: (input: unknown) => mockModerate(input),
  bulkRejectAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  redirect: (url: string) => mockRedirect(url),
}));
// Only the layout uses these.
vi.mock("@/lib/auth/server", () => ({ getCurrentUser: () => mockGetCurrentUser() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/app/admin/today-cache", () => ({ getAdminTodayCached: vi.fn() }));
vi.mock("@/app/admin/AdminShell", () => ({ default: () => null }));

import Page, { metadata, dynamic } from "@/app/admin/comments/page";
import AdminLayout from "@/app/admin/layout";

const ID = "0b8f6a52-1111-4222-8333-944455556666";
const AT = "2026-11-01T10:00:00.123456+00:00";

const ROW = {
  id: ID,
  body: "Queue body",
  status: "pending",
  contentType: "article",
  contentTitle: "Safety",
  contentSlug: "safety",
  contentId: "c1",
  writerDisplayName: "Alice",
  writerSuspended: false,
  createdAt: AT,
  moderatorName: null,
  moderatedAt: null,
};

async function renderPage(params: Record<string, string | string[]> = {}) {
  return render(await Page({ searchParams: Promise.resolve(params) }));
}

beforeEach(() => {
  mockList.mockReset();
  mockModerate.mockReset();
  mockGetCurrentUser.mockReset();
  mockRedirect.mockClear();
  mockList.mockResolvedValue({ ok: true, comments: [ROW], nextCursor: null, pendingCount: null });
  mockModerate.mockResolvedValue({ ok: true });
});
afterEach(() => vi.restoreAllMocks());

describe("page", () => {
  it("is dynamic, titled and noindex", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.title).toBe(`${t("admin.comments.page_title")} — CeylonSafety Admin`);
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("renders the queue without its own main element", async () => {
    const { container } = await renderPage();
    expect(screen.getByRole("heading", { level: 1, name: t("admin.comments.page_title") })).toBeInTheDocument();
    expect(screen.getByText("Queue body")).toBeInTheDocument();
    expect(container.querySelector("main")).toBeNull();
    expect(mockList).toHaveBeenCalledWith({ state: "pending", cursor: undefined });
  });

  it.each([
    [{ state: "approved" }, "approved"],
    [{ state: "rejected" }, "rejected"],
    [{ state: "deleted" }, "pending"],
    [{ state: ["approved", "rejected"] }, "pending"],
  ])("state %o loads %s and marks its tab", async (params, state) => {
    await renderPage(params);
    expect(mockList).toHaveBeenCalledWith({ state, cursor: undefined });
    for (const s of ["pending", "approved", "rejected"] as const) {
      const link = screen.getByRole("link", { name: t(`admin.comments.filter.${s}`) });
      expect(link).toHaveAttribute("href", `?state=${s}`);
      expect(link.getAttribute("aria-current")).toBe(s === state ? "page" : null);
    }
  });

  it("the next page link round-trips the cursor, including the plus sign", async () => {
    mockList.mockResolvedValue({ ok: true, comments: [ROW], nextCursor: { createdAt: AT, id: ID } });
    await renderPage({ state: "approved" });
    const href = screen.getByRole("link", { name: t("admin.comments.next_page") }).getAttribute("href")!;
    expect(href).toContain("%2B00%3A00");
    expect(screen.queryByRole("link", { name: t("admin.comments.first_page") })).not.toBeInTheDocument();

    mockList.mockClear();
    const sp = new URLSearchParams(href.slice(1));
    await renderPage({ state: sp.get("state")!, cursor: sp.get("cursor")! });
    expect(mockList).toHaveBeenCalledWith({ state: "approved", cursor: { createdAt: AT, id: ID } });
    expect(screen.getByRole("link", { name: t("admin.comments.first_page") })).toHaveAttribute("href", "?state=approved");
  });

  it.each([
    "garbage",
    `${AT}`,
    `not-a-date|${ID}`,
    `${AT}|not-a-uuid`,
    `${AT}|${ID}|extra`,
    [`${AT}|${ID}`, `${AT}|${ID}`],
    `2026-99-99T00:00:00Z|${ID}`,
    `2026-02-30T00:00:00Z|${ID}`,
    `2026-11-01T25:00:00Z|${ID}`,
  ])("malformed cursor %o gives the first page", async (cursor) => {
    await renderPage({ cursor });
    expect(mockList).toHaveBeenCalledWith({ state: "pending", cursor: undefined });
    expect(screen.queryByRole("link", { name: t("admin.comments.first_page") })).not.toBeInTheDocument();
  });

  it.each([
    ["not_allowed", t("admin.comments.error_not_allowed"), t("admin.load_error.retry"), "/admin/comments"],
    ["mfa_required", t("admin.load_error.mfa_required"), t("admin.load_error.go_to_mfa"), "/admin/mfa"],
    ["reauth_required", t("admin.load_error.reauth_required"), t("admin.load_error.go_to_sign_in"), "/sign-in"],
    ["rate_limited", t("admin.load_error.rate_limited"), t("admin.load_error.retry"), "/admin/comments"],
    ["unknown", t("admin.comments.error_generic_load"), t("admin.load_error.retry"), "/admin/comments"],
  ])("%s shows the error screen, not the empty state", async (code, sentence, label, href) => {
    mockList.mockResolvedValue({ ok: false, code });
    await renderPage();
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(screen.queryByText(t("admin.comments.empty"))).not.toBeInTheDocument();
    if (code !== "not_allowed") {
      expect(screen.queryByText(t("admin.comments.error_not_allowed"))).not.toBeInTheDocument();
    }
  });

  it("a thrown error shows the error screen and logs name and message only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mockList.mockRejectedValue(Object.assign(new Error("boom"), { payload: "secret" }));
    await renderPage();
    expect(screen.getByText(t("admin.comments.error_generic_load"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.comments.empty"))).not.toBeInTheDocument();
    expect(log).toHaveBeenCalledWith("[admin/comments] listCommentsForModeration threw: Error: boom");
  });
});

describe("pending count", () => {
  it.each(["pending", "approved", "rejected"])("is on the Pending tab on the %s tab", async (state) => {
    mockList.mockResolvedValue({ ok: true, comments: [], nextCursor: null, pendingCount: 12 });
    await renderPage({ state });
    expect(screen.getByRole("link", { name: t("admin.comments.filter.pending_count", { count: "12" }) })).toHaveAttribute(
      "href",
      "?state=pending",
    );
  });

  it("is left out when it could not be counted", async () => {
    await renderPage();
    expect(screen.getByRole("link", { name: t("admin.comments.filter.pending") })).toBeInTheDocument();
  });
});

describe("switching tab or page", () => {
  const select = () => screen.getByRole("checkbox", { name: t("admin.comments.select_comment", { name: "Alice" }) });

  it.each([
    ["page", { cursor: `${AT}|${ID}` }],
    ["tab", { state: "approved" }],
  ])("another %s drops the selection", async (_label, params) => {
    const view = await renderPage();
    fireEvent.click(select());
    expect(select()).toBeChecked();
    view.rerender(await Page({ searchParams: Promise.resolve(params) }));
    view.rerender(await Page({ searchParams: Promise.resolve({}) }));
    expect(select()).not.toBeChecked();
  });

  it.each([
    ["page", { cursor: `${AT}|${ID}` }],
    ["tab", { state: "approved" }],
  ])("another %s drops the notice", async (_label, params) => {
    const view = await renderPage();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("admin.comments.action.approve_aria", { name: "Alice" }) }));
    });
    expect(screen.getByRole("status")).toHaveTextContent(t("admin.comments.success.approve"));
    view.rerender(await Page({ searchParams: Promise.resolve(params) }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("access per role", () => {
  it.each(["super_admin", "admin", "editor"])("%s passes the admin layout and gets the queue", async (role) => {
    mockGetCurrentUser.mockResolvedValue({ id: "u1", email: "s@example.test", claimedRole: role });
    await expect(AdminLayout({ children: null })).resolves.toBeTruthy();
    expect(mockRedirect).not.toHaveBeenCalled();
    await renderPage();
    expect(screen.getByText("Queue body")).toBeInTheDocument();
  });

  it.each([
    ["customer", { id: "u2", email: "c@example.test" }],
    ["signed out", null],
  ])("%s is redirected by the admin layout", async (_role, user) => {
    mockGetCurrentUser.mockResolvedValue(user);
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/sign-in");
  });
});
