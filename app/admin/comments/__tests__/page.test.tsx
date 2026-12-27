// L-010: /admin/comments server page — load states and URL parameters.
// Access per role is in access.test.tsx.

import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { t } from "@/messages/en";

const mockList = vi.fn();
const mockModerate = vi.fn();

vi.mock("@/lib/engagement/actions/listCommentsForModeration", () => ({
  listCommentsForModeration: (...args: unknown[]) => mockList(...args),
}));
vi.mock("@/app/admin/comments/actions", () => ({
  moderateCommentAction: (input: unknown) => mockModerate(input),
  bulkRejectAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import Page, { metadata, dynamic } from "@/app/admin/comments/page";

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

  it("a last row with an id in the seeded form (no RFC version digits) still opens the next page", async () => {
    const id = "02000031-0000-0000-0000-000000000001";
    await renderPage({ cursor: `${AT}|${id}` });
    expect(mockList).toHaveBeenCalledWith({ state: "pending", cursor: { createdAt: AT, id } });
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
    ["reauth_required", t("admin.load_error.reauth_required"), t("admin.load_error.go_to_sign_in"), "/sign-in?next=%2Fadmin%2Fcomments"],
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

  it("a thrown error shows the error screen and logs only its name", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mockList.mockRejectedValue(new TypeError("comment by alice@example.test"));
    await renderPage();
    expect(screen.getByText(t("admin.comments.error_generic_load"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.comments.empty"))).not.toBeInTheDocument();
    expect(log).toHaveBeenCalledWith("[admin/comments] listCommentsForModeration threw: TypeError");
  });
});

describe("empty queue", () => {
  const next = { createdAt: AT, id: ID };

  it.each([
    ["the only page", {}, null, "admin.comments.empty"],
    ["a later page", { cursor: `${AT}|${ID}` }, null, "admin.comments.empty_page"],
    ["a page with more after it", {}, next, "admin.comments.empty_page"],
  ] as const)("%s", async (_label, params, nextCursor, key) => {
    mockList.mockResolvedValue({ ok: true, comments: [], nextCursor, pendingCount: null });
    await renderPage(params);
    expect(screen.getByText(t(key))).toBeInTheDocument();
  });

  it("handling the last row of a page does not say the whole queue is empty", async () => {
    mockList.mockResolvedValue({ ok: true, comments: [ROW], nextCursor: next, pendingCount: null });
    await renderPage();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("admin.comments.action.approve_aria", { name: "Alice" }) }));
    });
    expect(screen.getByText(t("admin.comments.empty_page"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.comments.empty"))).not.toBeInTheDocument();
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
