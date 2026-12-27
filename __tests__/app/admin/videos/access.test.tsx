// L-011: access check for /admin/videos, /admin/videos/new and /admin/videos/[id]/edit, per role.

import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CATEGORIES, STAFF_ROLES, makeVideo, staffOk } from "./fixtures";

const m = vi.hoisted(() => ({
  requireStaff: vi.fn(),
  listAdminVideos: vi.fn(),
  getVideoForEdit: vi.fn(),
  listCategories: vi.fn(),
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: m.redirect,
  notFound: m.notFound,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/videos",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: m.requireStaff }));
vi.mock("@/lib/videos/actions/listAdminVideos", () => ({ listAdminVideos: m.listAdminVideos }));
vi.mock("@/lib/videos/actions/getVideoForEdit", () => ({ getVideoForEdit: m.getVideoForEdit }));
vi.mock("@/lib/videos/actions/videoActions", () => ({
  addVideoAction: vi.fn(),
  updateVideoAction: vi.fn(),
  publishVideoAction: vi.fn(),
  setVideoStatusAction: vi.fn(),
}));
// The real hook pulls server actions (and server config) into jsdom.
vi.mock("@/hooks/useMediaUpload", () => ({
  useMediaUpload: () => ({ status: "idle", errorCode: null, upload: vi.fn(), retry: vi.fn() }),
}));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: m.listCategories }));

import ListPage, { metadata as listMetadata } from "@/app/admin/videos/page";
import NewPage, { metadata as newMetadata } from "@/app/admin/videos/new/page";
import EditPage, { metadata as editMetadata } from "@/app/admin/videos/[id]/edit/page";

const VIDEO = makeVideo();

// The pages take Next.js props; loosen the type so each can be called the same way.
type AnyPage = (props: unknown) => Promise<React.ReactNode> | React.ReactNode;

const PAGES = [
  {
    name: "list",
    path: "/admin/videos",
    open: async () => (ListPage as unknown as AnyPage)({ searchParams: Promise.resolve({}) }),
    deny: (code: string) => m.listAdminVideos.mockResolvedValue({ ok: false, code }),
    works: () => {
      expect(screen.getByText(VIDEO.title)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /add video/i })).toHaveAttribute("href", "/admin/videos/new");
    },
  },
  {
    name: "new",
    path: "/admin/videos/new",
    open: async () => (NewPage as unknown as AnyPage)({ searchParams: Promise.resolve({}) }),
    deny: (code: string) => m.requireStaff.mockResolvedValue({ ok: false, code }),
    works: () => {
      expect(screen.getByLabelText(/youtube link/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add video" })).toBeInTheDocument();
    },
  },
  {
    name: "edit",
    path: `/admin/videos/${VIDEO.id}/edit`,
    open: async () =>
      (EditPage as unknown as AnyPage)({
        params: Promise.resolve({ id: VIDEO.id }),
        searchParams: Promise.resolve({}),
      }),
    deny: (code: string) => m.getVideoForEdit.mockResolvedValue({ ok: false, code }),
    works: () => {
      expect(screen.getByDisplayValue(VIDEO.title)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  m.requireStaff.mockResolvedValue(staffOk());
  m.listAdminVideos.mockResolvedValue({ ok: true, videos: [VIDEO], hasMore: false });
  m.getVideoForEdit.mockResolvedValue({ ok: true, video: VIDEO, articleCount: 0 });
  m.listCategories.mockResolvedValue(CATEGORIES);
});

describe.each(PAGES)("admin videos $name page — access by role", ({ name, path, open, deny, works }) => {
  // Signing in again returns to the page that asked for it.
  const signIn = `/sign-in?next=${encodeURIComponent(path)}`;

  it.each(STAFF_ROLES)("%s: gets the working page", async (role) => {
    m.requireStaff.mockResolvedValue(staffOk(role));
    render(<>{await open()}</>);
    works();
    expect(m.redirect).not.toHaveBeenCalled();
    if (name === "new") expect(m.requireStaff).toHaveBeenCalledWith("videos.*");
  });

  const noVideoData = () => {
    expect(screen.queryByText(VIDEO.title)).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue(VIDEO.title)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  };

  // The codes the real requireStaff returns for people who are not staff.
  it("customer with TOTP and a fresh sign-in (not_allowed): is redirected to /admin", async () => {
    deny("not_allowed");
    await expect(open()).rejects.toThrow(/^NEXT_REDIRECT:\/admin$/);
    noVideoData();
  });

  it.each([
    ["signed out", "reauth_required", "Go to sign in", signIn],
    ["customer without TOTP", "mfa_required", "Enter your code", "/admin/mfa"],
  ])("%s (%s): sees only the way forward", async (_who, code, label, href) => {
    deny(code);
    render(<>{await open()}</>);
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    noVideoData();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it.each([
    ["mfa_required", "Enter the code from your authenticator app.", "Enter your code", "/admin/mfa"],
    ["reauth_required", "Please sign in again to continue.", "Go to sign in", signIn],
  ])("%s: shows the way forward, never the denial", async (code, sentence, label, href) => {
    deny(code);
    render(<>{await open()}</>);
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(screen.queryByText(/not allowed|permission/i)).not.toBeInTheDocument();
    expect(screen.queryByText(VIDEO.title)).not.toBeInTheDocument();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("suspended staff: says the account is suspended, with a way out", async () => {
    deny("account_suspended");
    render(<>{await open()}</>);
    expect(screen.getByText("This account is suspended. Please contact a Super Admin.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
    noVideoData();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("unknown: shows an inline error with a retry link and does not redirect", async () => {
    deny("unknown");
    render(<>{await open()}</>);
    expect(screen.getByRole("link", { name: "Try again" })).toBeInTheDocument();
    expect(m.redirect).not.toHaveBeenCalled();
  });
});

describe("admin videos edit page — missing video", () => {
  it("not_found: renders the 404 page", async () => {
    m.getVideoForEdit.mockResolvedValue({ ok: false, code: "not_found" });
    await expect(PAGES[2].open()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("repeated query parameters arrive as arrays", () => {
  it("list: the first value of each is used", async () => {
    const element = await (ListPage as unknown as AnyPage)({
      searchParams: Promise.resolve({
        status: ["draft", "hidden"],
        category: [CATEGORIES[0].id, "x"],
        search: ["a", "b"],
        deleted: ["1", "0"],
        page: ["2", "3"],
      }),
    });
    render(<>{element}</>);
    expect(m.listAdminVideos).toHaveBeenCalledWith({
      status: "draft",
      categoryId: CATEGORIES[0].id,
      search: "a",
      deleted: true,
      page: 2,
    });
  });

  it("edit: thumbnail", async () => {
    const element = await (EditPage as unknown as AnyPage)({
      params: Promise.resolve({ id: VIDEO.id }),
      searchParams: Promise.resolve({ thumbnail: ["missing", "missing"] }),
    });
    render(<>{element}</>);
    expect(screen.getByText(/thumbnail could not be copied/i)).toBeInTheDocument();
  });
});

describe("AC5: admin videos pages are not indexed", () => {
  it.each([
    ["list", listMetadata],
    ["new", newMetadata],
    ["edit", editMetadata],
  ])("%s page", (_name, metadata) => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
