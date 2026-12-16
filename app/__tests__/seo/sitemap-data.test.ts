import { describe, it, expect, vi, beforeEach } from "vitest";

// React's cache() is a no-op in tests — wrap the fn as-is
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: (fn: unknown) => fn };
});

// Mock Supabase and pages before importing sitemap-data
const mockRange = vi.fn();
const mockFrom = vi.fn(() => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  lte: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: mockRange,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(() => ({ from: mockFrom })),
}));

vi.mock("@/lib/pages/server", () => ({
  getPage: vi.fn(),
}));

import { listAllArticlesForSitemap } from "@/lib/seo/sitemap-data";

beforeEach(() => {
  mockRange.mockReset();
});

describe("paginateSlugRows — pagination loop", () => {
  it("collects all entries when results span two full batches", async () => {
    // First call: returns exactly 1000 rows (full batch → loop continues)
    // Second call: returns 1 row (partial batch → loop breaks)
    const batch1 = Array.from({ length: 1000 }, (_, i) => ({
      slug: `article-${i}`,
      updated_at: "2024-01-01T00:00:00Z",
    }));
    const batch2 = [{ slug: "article-1000", updated_at: "2024-01-01T00:00:00Z" }];

    mockRange
      .mockResolvedValueOnce({ data: batch1, error: null })
      .mockResolvedValueOnce({ data: batch2, error: null });

    const result = await listAllArticlesForSitemap();
    expect(result).toHaveLength(1001);
    expect(result[0].slug).toBe("article-0");
    expect(result[1000].slug).toBe("article-1000");
    expect(mockRange).toHaveBeenCalledTimes(2);
    // First call: range(0, 999); second call: range(1000, 1999)
    expect(mockRange).toHaveBeenNthCalledWith(1, 0, 999);
    expect(mockRange).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it("stops on the first full batch when second batch is empty", async () => {
    const batch1 = Array.from({ length: 1000 }, (_, i) => ({
      slug: `article-${i}`,
      updated_at: "2024-01-01T00:00:00Z",
    }));

    mockRange
      .mockResolvedValueOnce({ data: batch1, error: null })
      .mockResolvedValueOnce({ data: [], error: null });

    const result = await listAllArticlesForSitemap();
    expect(result).toHaveLength(1000);
    expect(mockRange).toHaveBeenCalledTimes(2);
  });

  it("throws when the first page returns a DB error (prevents empty sitemap on cold ISR miss)", async () => {
    mockRange.mockResolvedValueOnce({
      data: null,
      error: { message: "connection refused" },
    });

    await expect(listAllArticlesForSitemap()).rejects.toThrow(
      "sitemap data fetch failed"
    );
  });

  it("throws when a subsequent page returns a DB error", async () => {
    const batch1 = Array.from({ length: 1000 }, (_, i) => ({
      slug: `article-${i}`,
      updated_at: "2024-01-01T00:00:00Z",
    }));

    mockRange
      .mockResolvedValueOnce({ data: batch1, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "timeout" } });

    await expect(listAllArticlesForSitemap()).rejects.toThrow(
      "sitemap data fetch failed"
    );
  });
});
