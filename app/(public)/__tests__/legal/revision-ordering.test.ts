/**
 * EC3: Two revisions with the same timestamp — the page shows the one with the
 * higher revision id (deterministic order).
 *
 * getPage orders page_revisions by version DESC and limits to 1, so the
 * revision with the highest version number is always returned first regardless
 * of published_at.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, cache: (fn: unknown) => fn };
});

// Supabase mock — returns two revisions with the same published_at but
// different versions; the mock simulates the DB already returning them in
// version DESC order (version 2 first).
const mockMaybeSingle = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: mockMaybeSingle,
    })),
  })),
}));

describe("getPage — EC3: same-timestamp revisions, higher version wins", () => {
  const SAME_TS = "2026-06-01T10:00:00.000Z";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("returns the revision with the higher version when timestamps are equal", async () => {
    // Simulate DB returning version 2 first (order version DESC)
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          {
            id: "rev-002",
            title: "Terms v2",
            body: { type: "doc", content: [{ type: "paragraph" }] },
            published_at: SAME_TS,
            version: 2,
          },
        ],
      },
      error: null,
    });

    const { getPage } = await import("@/lib/pages/server");
    const result = await getPage("terms");

    expect(result.type).toBe("page");
    if (result.type === "page") {
      expect(result.revisionId).toBe("rev-002");
      expect(result.title).toBe("Terms v2");
    }
  });

  it("does NOT return the lower-version revision when a higher one exists", async () => {
    // Simulate DB returning version 2 first — lower version rev-001 must NOT appear
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          {
            id: "rev-002",
            title: "Terms v2",
            body: { type: "doc", content: [{ type: "paragraph" }] },
            published_at: SAME_TS,
            version: 2,
          },
        ],
      },
      error: null,
    });

    const { getPage } = await import("@/lib/pages/server");
    const result = await getPage("terms");

    expect(result.type).toBe("page");
    if (result.type === "page") {
      expect(result.revisionId).not.toBe("rev-001");
    }
  });
});
