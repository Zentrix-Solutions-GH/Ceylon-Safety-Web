// L-022 review: a failed load must not redirect the authors list to itself
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const mockRedirect = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

const mockListAuthors = vi.fn();
vi.mock("@/lib/authors/actions/listAuthors", () => ({ listAuthors: () => mockListAuthors() }));
vi.mock("@/lib/authors/actions/saveAuthor", () => ({ saveAuthor: vi.fn() }));
vi.mock("@/lib/authors/actions/setAuthorActive", () => ({ setAuthorActive: vi.fn() }));

import AdminAuthorsPage from "@/app/admin/authors/page";
import EditAuthorPage from "@/app/admin/authors/[id]/edit/page";

const ALICE = { id: "a1", name: "Alice", slug: "alice", bio: null, isActive: true, updatedAt: "2026-10-01T00:00:00Z" };
const PAGES = [
  ["list", "Authors", "/admin/authors", () => AdminAuthorsPage()],
  ["edit", "Edit author", "/admin/authors/a1/edit", () => EditAuthorPage({ params: Promise.resolve({ id: "a1" }) })],
] as const;

beforeEach(() => {
  mockRedirect.mockClear();
});

describe.each(PAGES)("authors %s page", (_name, heading, path, page) => {
  it("shows an inline error with a retry link when loading fails", async () => {
    mockListAuthors.mockResolvedValue({ ok: false, code: "unknown" });
    render(await page());
    expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByText("Could not load the authors.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", path);
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("sends a denied person to /admin", async () => {
    mockListAuthors.mockResolvedValue({ ok: false, code: "not_allowed" });
    await expect(page()).rejects.toThrow("NEXT_REDIRECT:/admin");
    expect(mockRedirect.mock.calls).toEqual([["/admin"]]);
  });

  it("renders the working page when loading succeeds", async () => {
    mockListAuthors.mockResolvedValue({ ok: true, authors: [ALICE] });
    render(await page());
    expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
