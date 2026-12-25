// L-022 AC4: article edit page routes auth codes without showing a denial

import { describe, it, expect, vi, beforeEach } from "vitest";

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
vi.mock("@/lib/authors/actions/listAuthors", () => ({
  listAuthors: vi.fn(async () => ({ ok: true, authors: [] })),
}));
vi.mock("@/lib/articles/listCategories", () => ({
  listCategories: vi.fn(async () => []),
}));
vi.mock("@/components/admin/ArticleEditor/index", () => ({ default: () => null }));

import ArticleEditPage from "@/app/admin/articles/[id]/edit/page";

beforeEach(() => {
  mockRedirect.mockClear();
  mockGetArticleForEdit.mockReset();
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
});
