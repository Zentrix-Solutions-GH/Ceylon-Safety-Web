// L-022 AC4: article edit page routes auth codes without showing a denial

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const mockRedirect = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const mockGetArticleForEdit = vi.fn();
vi.mock("@/lib/articles/getArticleForEdit", () => ({
  getArticleForEdit: (id: string) => mockGetArticleForEdit(id),
}));
const mockListAuthors = vi.fn();
vi.mock("@/lib/authors/actions/listAuthors", () => ({
  listAuthors: () => mockListAuthors(),
}));
vi.mock("@/lib/articles/listCategories", () => ({
  listCategories: vi.fn(async () => []),
}));
vi.mock("@/components/admin/ArticleEditor/index", () => ({ default: () => null }));

import ArticleEditPage from "@/app/admin/articles/[id]/edit/page";

beforeEach(() => {
  mockRedirect.mockClear();
  mockGetArticleForEdit.mockReset();
  mockListAuthors.mockReset().mockResolvedValue({ ok: true, authors: [] });
});

describe("L-022 AC4 — edit page", () => {
  it.each([
    ["reauth_required", "/admin"],
    ["mfa_required", "/admin/mfa"],
    ["not_allowed", "/admin/articles"],
  ])("%s redirects to %s", async (code, target) => {
    mockGetArticleForEdit.mockResolvedValue({ ok: false, code });
    await expect(ArticleEditPage({ params: Promise.resolve({ id: "art-1" }) })).rejects.toThrow(
      `NEXT_REDIRECT:${target}`
    );
    expect(mockRedirect).toHaveBeenCalledWith(target);
  });

  it.each([
    ["not_allowed", "NEXT_REDIRECT:/admin/articles"],
    ["not_found", "NEXT_NOT_FOUND"],
  ])("a failed authors load does not hide %s", async (code, outcome) => {
    mockGetArticleForEdit.mockResolvedValue({ ok: false, code });
    mockListAuthors.mockResolvedValue({ ok: false, code: "unknown" });
    await expect(ArticleEditPage({ params: Promise.resolve({ id: "art-1" }) })).rejects.toThrow(outcome);
  });

  it.each([
    ["the article", { ok: false, code: "unknown" }, { ok: true, authors: [] }],
    ["the authors", { ok: true, data: {} }, { ok: false, code: "unknown" }],
  ])("offers a retry when loading %s failed", async (_name, article, authors) => {
    mockGetArticleForEdit.mockResolvedValue(article);
    mockListAuthors.mockResolvedValue(authors);
    render(await ArticleEditPage({ params: Promise.resolve({ id: "art-1" }) }));
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the article.");
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/admin/articles/art-1/edit");
  });
});
