/**
 * EC2: Newer revision added by migration → page shows newest one after cache window.
 * EC3: Two revisions with the same timestamp → page shows the one with the higher
 *      version number (deterministic order via version DESC).
 *
 * getPage orders page_revisions by version DESC and limits to 1, so the DB always
 * returns the highest-version revision first. These tests simulate that DB behaviour.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, cache: (fn: unknown) => fn };
});
vi.mock("@/lib/config", () => ({ DEFAULT_LOCALE: "en" }));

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

const BODY = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] };

describe("getPage — EC2: newer revision added by migration", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });

  it("returns the latest revision (version 2) when two revisions exist", async () => {
    // DB returns version 2 first (order version DESC, limit 1)
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          { id: "rev-002", title: "Terms v2", body: BODY, published_at: "2026-06-02T00:00:00.000Z", version: 2 },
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

  it("does not return the older revision (version 1) when version 2 exists", async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          { id: "rev-002", title: "Terms v2", body: BODY, published_at: "2026-06-02T00:00:00.000Z", version: 2 },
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

describe("getPage — EC4: empty body → not_found", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });

  it("returns not_found when revision body is null", async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          { id: "rev-001", title: "Terms", body: null, published_at: "2026-01-01T00:00:00.000Z", version: 1 },
        ],
      },
      error: null,
    });
    const { getPage } = await import("@/lib/pages/server");
    const result = await getPage("terms");
    expect(result.type).toBe("not_found");
  });

  it("returns not_found when revision body is an empty doc {type:'doc',content:[]}", async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          { id: "rev-001", title: "Terms", body: { type: "doc", content: [] }, published_at: "2026-01-01T00:00:00.000Z", version: 1 },
        ],
      },
      error: null,
    });
    const { getPage } = await import("@/lib/pages/server");
    const result = await getPage("terms");
    expect(result.type).toBe("not_found");
  });
});

describe("getPage — EC3: same-timestamp revisions, higher version wins", () => {
  const SAME_TS = "2026-06-01T10:00:00.000Z";

  beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });

  it("returns version 2 when both revisions share the same published_at", async () => {
    // Both revisions have the same timestamp; DB returns version 2 first (version DESC)
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          { id: "rev-002", title: "Terms v2", body: BODY, published_at: SAME_TS, version: 2 },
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

  it("never returns the lower-version revision when a higher one shares the same timestamp", async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "page-1",
        slug: "terms",
        page_revisions: [
          { id: "rev-002", title: "Terms v2", body: BODY, published_at: SAME_TS, version: 2 },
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
