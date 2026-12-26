// L-011: /admin/videos list — A1, filters, pagination, thumbnails.

import * as React from "react";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CAT_ID, CATEGORIES, makeVideo, staffOk } from "./fixtures";

const m = vi.hoisted(() => ({
  listAdminVideos: vi.fn(),
  listCategories: vi.fn(),
  replace: vi.fn(),
  cdn: { url: "https://cdn.test.example.com" },
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  useRouter: () => ({ push: vi.fn(), replace: m.replace, refresh: vi.fn() }),
  usePathname: () => "/admin/videos",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/config.public", () => ({
  publicConfig: {
    get mediaCdnUrl() {
      return m.cdn.url;
    },
  },
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn(async () => staffOk()) }));
vi.mock("@/lib/videos/actions/listAdminVideos", () => ({ listAdminVideos: m.listAdminVideos }));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: m.listCategories }));

import ListPage from "@/app/admin/videos/page";

type AnyPage = (props: unknown) => Promise<React.ReactNode>;
type Params = Record<string, string>;

const PLACEHOLDER = /\/images\/[a-z-]*placeholder/;

const VIDEOS = [
  makeVideo({ id: "v-draft", title: "Draft video" }),
  makeVideo({ id: "v-sched", title: "Scheduled video", status: "published", computedStatus: "scheduled", publishedAt: "2027-01-10T00:00:00+00:00" }),
  makeVideo({ id: "v-pub", title: "Published video", status: "published", computedStatus: "published", publishedAt: "2026-12-02T00:00:00+00:00" }),
  makeVideo({ id: "v-hid", title: "Hidden video", status: "hidden", computedStatus: "hidden" }),
];

async function renderList(params: Params = {}, data: { videos?: unknown[]; hasMore?: boolean } = {}) {
  m.listAdminVideos.mockResolvedValue({ ok: true, videos: data.videos ?? VIDEOS, hasMore: data.hasMore ?? false });
  const query = new URLSearchParams(params).toString();
  window.history.replaceState(null, "", "/admin/videos" + (query ? `?${query}` : ""));
  const element = await (ListPage as unknown as AnyPage)({ searchParams: Promise.resolve(params) });
  return render(<>{element}</>);
}

/** The query string of the last URL the screen wrote. */
function lastUrl(): URLSearchParams {
  const url = m.replace.mock.calls.at(-1)?.[0] as string;
  expect(url).toMatch(/^\/admin\/videos(\?|$)/);
  return new URL(url, "https://localhost").searchParams;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.cdn.url = "https://cdn.test.example.com";
  m.listCategories.mockResolvedValue(CATEGORIES);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("list — A1 columns and rows", () => {
  it("shows the columns, the Add button and an Edit link per video", async () => {
    await renderList();
    for (const name of [/thumbnail/i, /^title$/i, /category/i, /status/i, /published/i, /updated/i]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: /add video/i })).toHaveAttribute("href", "/admin/videos/new");
    const hrefs = screen.getAllByRole("link", { name: /^edit/i }).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(VIDEOS.map((v) => `/admin/videos/${v.id}/edit`));
    const row = screen.getByText("Published video").closest("tr")!;
    expect(within(row).getByText("Fire Safety")).toBeInTheDocument();
  });

  it("keeps the server order (last change first)", async () => {
    await renderList();
    const rows = screen.getAllByRole("row").slice(1);
    rows.forEach((row, i) => expect(row).toHaveTextContent(VIDEOS[i].title));
  });

  it.each([
    ["v-draft", "Draft"],
    ["v-sched", "Scheduled"],
    ["v-pub", "Published"],
    ["v-hid", "Hidden"],
  ])("status badge of %s reads %s", async (id, label) => {
    await renderList();
    expect(screen.getByTestId(`status-badge-${id}`)).toHaveTextContent(label);
  });

  it("asks for video categories only", async () => {
    await renderList();
    expect(m.listCategories).toHaveBeenCalledWith({ appliesTo: "video" });
  });

  it("shows an empty state", async () => {
    await renderList({}, { videos: [] });
    expect(screen.getByText("No videos found.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("list — dates", () => {
  it("are shown in Sri Lanka time, whatever the machine's zone", async () => {
    vi.stubEnv("TZ", "UTC");
    const late = "2026-12-01T20:00:00+00:00"; // 2 December in Colombo
    await renderList({}, { videos: [makeVideo({ publishedAt: late, updatedAt: late })] });
    expect(screen.getAllByText("12/2/2026")).toHaveLength(2);
    vi.unstubAllEnvs();
  });
});

describe("list — thumbnails", () => {
  it("renders a 32x18 image from the media base URL", async () => {
    await renderList();
    const img = screen.getByTestId("video-thumb-v-draft");
    expect(img).toHaveAttribute("src", "https://cdn.test.example.com/videos/thumb-480.webp");
    expect(img).toHaveAttribute("width", "32");
    expect(img).toHaveAttribute("height", "18");
  });

  it("falls back to the local placeholder when the image fails", async () => {
    await renderList();
    const img = screen.getByTestId("video-thumb-v-draft");
    fireEvent.error(img);
    expect(screen.getByTestId("video-thumb-v-draft").getAttribute("src")).toMatch(PLACEHOLDER);
  });

  it("does not crash when the media base URL is missing", async () => {
    m.cdn.url = "";
    await renderList();
    expect(screen.getByText("Draft video")).toBeInTheDocument();
    expect(screen.getByTestId("video-thumb-v-draft").getAttribute("src")).toMatch(PLACEHOLDER);
  });
});

describe("list — filters are read from the URL", () => {
  it("passes status, category, search, deleted and page to the data layer", async () => {
    await renderList({ status: "scheduled", category: CAT_ID, search: "fire", deleted: "1", page: "3" });
    expect(m.listAdminVideos).toHaveBeenCalledWith({
      status: "scheduled",
      categoryId: CAT_ID,
      search: "fire",
      deleted: true,
      page: 3,
    });
  });

  it.each(["-1", "0", "abc", ""])("unsafe page=%j becomes page 1", async (page) => {
    await renderList({ page });
    expect(m.listAdminVideos.mock.calls[0][0].page).toBe(1);
  });

  it("a category that is not an id, which the data layer refuses, is dropped", async () => {
    await renderList({ category: "nope" });
    expect(m.listAdminVideos.mock.calls[0][0].categoryId).toBeUndefined();
    expect(screen.getByText("Draft video")).toBeInTheDocument();
  });

  it("a category id the database can hold is kept, even if it is not RFC 4122", async () => {
    await renderList({ category: "11111111-1111-1111-1111-111111111111" });
    expect(m.listAdminVideos.mock.calls[0][0].categoryId).toBe("11111111-1111-1111-1111-111111111111");
  });

  it("an unknown status is dropped", async () => {
    await renderList({ status: "bogus" });
    expect(m.listAdminVideos.mock.calls[0][0].status).toBeUndefined();
    expect(screen.getByText("Draft video")).toBeInTheDocument();
  });
});

describe("list — filters are written to the URL and reset the page", () => {
  it("status filter", async () => {
    const user = userEvent.setup();
    await renderList({ page: "3" });
    await user.selectOptions(screen.getByTestId("filter-status"), "scheduled");
    expect(lastUrl().get("status")).toBe("scheduled");
    expect(lastUrl().has("page")).toBe(false);
  });

  it("category filter", async () => {
    const user = userEvent.setup();
    await renderList({ page: "3" });
    await user.selectOptions(screen.getByTestId("filter-category"), CAT_ID);
    expect(lastUrl().get("category")).toBe(CAT_ID);
    expect(lastUrl().has("page")).toBe(false);
  });

  it("show deleted", async () => {
    const user = userEvent.setup();
    await renderList({ page: "3" });
    await user.click(screen.getByRole("checkbox", { name: /show deleted/i }));
    expect(lastUrl().get("deleted")).toBe("1");
    expect(lastUrl().has("page")).toBe(false);
  });

  it("search waits 300 ms after the last key", async () => {
    await renderList({ page: "3" });
    vi.useFakeTimers();
    const input = screen.getByTestId("filter-search");
    fireEvent.change(input, { target: { value: "fi" } });
    act(() => vi.advanceTimersByTime(200));
    fireEvent.change(input, { target: { value: "fire" } });
    act(() => vi.advanceTimersByTime(200));
    expect(m.replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(100));
    expect(m.replace).toHaveBeenCalledTimes(1);
    expect(lastUrl().get("search")).toBe("fire");
    expect(lastUrl().has("page")).toBe(false);
  });
});

describe("list — quick successive changes", () => {
  // router.replace is mocked, so the address bar never moves: the state between two fast clicks.
  it("a second filter keeps the first", async () => {
    const user = userEvent.setup();
    await renderList();
    await user.selectOptions(screen.getByTestId("filter-status"), "draft");
    await user.selectOptions(screen.getByTestId("filter-category"), CAT_ID);
    await user.click(screen.getByRole("checkbox", { name: /show deleted/i }));
    expect(Object.fromEntries(lastUrl())).toEqual({ status: "draft", category: CAT_ID, deleted: "1" });
  });

  it("a filter change takes the pending search with it, once", async () => {
    await renderList();
    vi.useFakeTimers();
    fireEvent.change(screen.getByTestId("filter-search"), { target: { value: "fire" } });
    fireEvent.change(screen.getByTestId("filter-status"), { target: { value: "draft" } });
    expect(Object.fromEntries(lastUrl())).toEqual({ status: "draft", search: "fire" });
    act(() => vi.advanceTimersByTime(1000));
    expect(m.replace).toHaveBeenCalledTimes(1);
  });
});

describe("list — controls follow navigation", () => {
  /** What the server sends for a URL: a new result array every time. */
  async function land(view: Awaited<ReturnType<typeof renderList>>, params: Params, hasMore = false) {
    m.listAdminVideos.mockResolvedValue({ ok: true, videos: [...VIDEOS], hasMore });
    const element = await (ListPage as unknown as AnyPage)({ searchParams: Promise.resolve(params) });
    view.rerender(<>{element}</>);
  }

  const statusSelect = () => screen.getByTestId("filter-status") as HTMLSelectElement;
  const categorySelect = () => screen.getByTestId("filter-category") as HTMLSelectElement;
  const searchBox = () => screen.getByTestId("filter-search") as HTMLInputElement;
  const deletedBox = () => screen.getByRole("checkbox", { name: /show deleted/i }) as HTMLInputElement;
  const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

  it("all filters cleared (the sidebar link)", async () => {
    const view = await renderList({ status: "draft", category: CAT_ID, search: "fire", deleted: "1" });
    await land(view, {});
    expect(statusSelect().value).toBe("");
    expect(categorySelect().value).toBe("");
    expect(searchBox().value).toBe("");
    expect(deletedBox().checked).toBe(false);
  });

  it("Back to an earlier filter, after the later one landed", async () => {
    const view = await renderList({ status: "draft" });
    change(statusSelect(), "hidden");
    await land(view, { status: "hidden" });
    await land(view, { status: "draft" });
    expect(statusSelect().value).toBe("draft");
    change(categorySelect(), CAT_ID);
    expect(Object.fromEntries(lastUrl())).toEqual({ status: "draft", category: CAT_ID });
  });

  it("Show deleted follows the URL", async () => {
    const view = await renderList({});
    await land(view, { deleted: "1" });
    expect(deletedBox().checked).toBe(true);
    await land(view, {});
    expect(deletedBox().checked).toBe(false);
  });

  it("an earlier navigation landing does not undo newer input, and the box keeps focus", async () => {
    const view = await renderList({});
    vi.useFakeTimers();
    const input = searchBox();
    input.focus();
    change(input, "fi");
    act(() => vi.advanceTimersByTime(300));
    change(input, "fire");
    await land(view, { search: "fi" });
    expect(searchBox()).toBe(input);
    expect(input).toHaveFocus();
    expect(input.value).toBe("fire");
    act(() => vi.advanceTimersByTime(300));
    expect(lastUrl().get("search")).toBe("fire");
  });

  it("two quick changes survive the first one landing", async () => {
    const view = await renderList({});
    change(statusSelect(), "draft");
    change(categorySelect(), CAT_ID);
    await land(view, { status: "draft" });
    expect(categorySelect().value).toBe(CAT_ID);
    await land(view, { status: "draft", category: CAT_ID });
    expect(statusSelect().value).toBe("draft");
    expect(categorySelect().value).toBe(CAT_ID);
  });

  /** A link outside the list, such as the sidebar "Videos" link. */
  function clickLink(init: MouseEventInit = {}, href = "/admin/videos") {
    const link = document.createElement("a");
    link.href = href;
    link.addEventListener("click", (e) => e.preventDefault());
    document.body.appendChild(link);
    fireEvent.click(link, init);
    link.remove();
  }

  it("All, then Draft, then the sidebar link before either lands: ends on All", async () => {
    const view = await renderList({ status: "hidden" });
    change(statusSelect(), "");
    change(statusSelect(), "draft");
    clickLink();
    await land(view, {});
    expect(statusSelect().value).toBe("");
  });

  it("the sidebar link with the same filters drops a change that had not landed", async () => {
    const view = await renderList({});
    change(statusSelect(), "draft");
    clickLink();
    await land(view, {});
    expect(statusSelect().value).toBe("");
  });

  it("Back drops a change that had not landed", async () => {
    const view = await renderList({ status: "hidden" });
    change(statusSelect(), "draft");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await land(view, {});
    expect(statusSelect().value).toBe("");
  });

  it("clicking a link cancels the pending search", async () => {
    await renderList({});
    vi.useFakeTimers();
    change(searchBox(), "fire");
    clickLink({}, "/admin/videos/new");
    act(() => vi.advanceTimersByTime(1000));
    expect(m.replace).not.toHaveBeenCalled();
  });

  it.each([
    [{ ctrlKey: true }, "/admin/videos/new"],
    [{}, "#main-content"],
  ])("a click that does not leave the page (%o %s) keeps the search", async (init, href) => {
    await renderList({});
    vi.useFakeTimers();
    change(searchBox(), "fire");
    clickLink(init, href);
    act(() => vi.advanceTimersByTime(300));
    expect(lastUrl().get("search")).toBe("fire");
  });

  it("paging is disabled while a search waits or a filter is loading", async () => {
    const view = await renderList({ page: "2" }, { hasMore: true });
    const prev = () => screen.getByTestId("pagination-prev");
    const next = () => screen.getByTestId("pagination-next");
    change(searchBox(), "fire");
    expect(prev()).toBeDisabled();
    expect(next()).toBeDisabled();
    change(statusSelect(), "draft");
    expect(prev()).toBeDisabled();
    expect(next()).toBeDisabled();
    await land(view, { status: "draft", search: "fire" }, true);
    expect(next()).toBeEnabled(); // the new list is on screen, at page 1
    expect(prev()).toBeDisabled();
  });

  it("an outside navigation cancels the pending search", async () => {
    const view = await renderList({ status: "draft" });
    vi.useFakeTimers();
    change(searchBox(), "fire");
    await land(view, {});
    act(() => vi.advanceTimersByTime(1000));
    expect(searchBox().value).toBe("");
    expect(m.replace).not.toHaveBeenCalled();
  });
});

describe("list — pagination uses hasMore", () => {
  it("page 1 with more: previous disabled, next goes to page 2", async () => {
    const user = userEvent.setup();
    await renderList({ status: "draft" }, { hasMore: true });
    expect(screen.getByTestId("pagination-prev")).toBeDisabled();
    await user.click(screen.getByTestId("pagination-next"));
    expect(lastUrl().get("page")).toBe("2");
    expect(lastUrl().get("status")).toBe("draft");
  });

  it("last page: next disabled, previous goes back", async () => {
    const user = userEvent.setup();
    await renderList({ page: "2" });
    expect(screen.getByTestId("pagination-next")).toBeDisabled();
    await user.click(screen.getByTestId("pagination-prev"));
    expect(lastUrl().get("page") ?? "1").toBe("1");
  });
});

describe("list — deleted view", () => {
  it("has no Edit link", async () => {
    await renderList({ deleted: "1" });
    expect(screen.getByText("Draft video")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^edit/i })).not.toBeInTheDocument();
  });
});
