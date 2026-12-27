// S-049: getArticleForEdit — AC7

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));
vi.mock("next/cache", () => ({
  unstable_noStore: vi.fn(),
}));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { getArticleForEdit } from "@/lib/articles/getArticleForEdit";
import { SCHEMA_VERSION } from "@/lib/content/schema";

const STAFF_USER = { id: "staff-1", claimedRole: "admin" as const };

function makeArticleChain(row: unknown | null) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "maybeSingle"]) {
    chain[m] = vi.fn().mockReturnThis();
  }
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
  return chain;
}

function makeAssetChain(assetStatus?: string) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "maybeSingle"]) {
    chain[m] = vi.fn().mockReturnThis();
  }
  chain.maybeSingle = vi
    .fn()
    .mockResolvedValue({ data: assetStatus ? { status: assetStatus } : null, error: null });
  return chain;
}

function makeInChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "in"]) {
    chain[m] = vi.fn().mockReturnThis();
  }
  chain.in = vi.fn().mockResolvedValue({ data: rows, error: null });
  return chain;
}

function makeSupabase(options: {
  articleRow: unknown;
  assetStatus?: string;
  videoRows?: { id: string; status: string; deleted_at?: string | null }[];
  docRows?: { id: string; status: string }[];
}) {
  const articleChain = makeArticleChain(options.articleRow);
  const assetChain = makeAssetChain(options.assetStatus);
  const videoChain = makeInChain(options.videoRows ?? []);
  const docChain = makeInChain(options.docRows ?? []);

  const supabase = {
    from: vi.fn().mockImplementation((table: string) => {
      if (table === "media_assets") return assetChain;
      if (table === "videos") return videoChain;
      if (table === "documents") return docChain;
      return articleChain;
    }),
  };
  (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(supabase);
  return supabase;
}

const BASE_ROW = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Draft Article",
  excerpt: null,
  slug: "draft-article",
  cover_image_key: null,
  cover_image_alt: null,
  cover_image_status: null,
  author_id: "author-1",
  category_id: "cat-1",
  published_at: null,
  status: "draft",
  body: { schema_version: SCHEMA_VERSION, type: "doc", content: [] },
  body_version: 3,
  seo_title: null,
  seo_description: null,
  article_refs: [],
};

const VALID_ID = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getArticleForEdit — AC7", () => {
  it("requires staff permission", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: false });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("not_allowed");
  });

  it("returns not_found for a non-UUID id without hitting the DB", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    const supabase = makeSupabase({ articleRow: null });
    const result = await getArticleForEdit("not-a-uuid");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("not_found");
    // DB should not have been touched
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("returns editor fields including body and body_version", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({ articleRow: BASE_ROW });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.bodyVersion).toBe(3);
    expect(result.data.body.type).toBe("doc");
  });

  it("returns not_found for unknown id", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({ articleRow: null });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("not_found");
  });

  it("returns cover image status", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({ articleRow: { ...BASE_ROW, cover_image_key: "k.jpg" }, assetStatus: "ready" });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.coverImageStatus).toBe("ready");
  });

  it("resolves video ref statuses via separate IN query", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({
      articleRow: {
        ...BASE_ROW,
        article_refs: [
          { ref_type: "video", ref_id: "vid-1", node_id: "n1", phrase: null },
          { ref_type: "video", ref_id: "vid-2", node_id: "n2", phrase: null },
        ],
      },
      videoRows: [
        { id: "vid-1", status: "published" },
        { id: "vid-2", status: "hidden" },
      ],
    });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const statuses = result.data.resolvedVideos.map((v) => v.status);
    expect(statuses).toContain("published");
    expect(statuses).toContain("hidden");
  });

  it("resolves document ref statuses via separate IN query", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({
      articleRow: {
        ...BASE_ROW,
        article_refs: [
          { ref_type: "document", ref_id: "doc-1", node_id: "d1", phrase: null },
        ],
      },
      docRows: [{ id: "doc-1", status: "published" }],
    });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.resolvedDocuments).toHaveLength(1);
    expect(result.data.resolvedDocuments[0].status).toBe("published");
  });

  it("resolves ref as not_found when ID is absent from the target table", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({
      articleRow: {
        ...BASE_ROW,
        article_refs: [
          { ref_type: "video", ref_id: "vid-missing", node_id: "n1", phrase: null },
        ],
      },
      videoRows: [], // vid-missing not returned by DB
    });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.resolvedVideos[0].status).toBe("not_found");
  });

  it("does not query videos or documents tables when article has no refs", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    const supabase = makeSupabase({ articleRow: BASE_ROW });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok).toBe(true);
    // videos and documents from() calls must not have happened
    const fromCalls = (supabase.from as ReturnType<typeof vi.fn>).mock.calls.map(
      (c: unknown[]) => c[0]
    );
    expect(fromCalls).not.toContain("videos");
    expect(fromCalls).not.toContain("documents");
  });
});

describe("getArticleForEdit — L-011 B8", () => {
  it("shows a soft-deleted video as deleted", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    makeSupabase({
      articleRow: {
        ...BASE_ROW,
        article_refs: [{ ref_type: "video", ref_id: "vid-1", node_id: "n1", phrase: null }],
      },
      videoRows: [{ id: "vid-1", status: "published", deleted_at: "2026-12-25T13:13:43.567446+00:00" }],
    });
    const result = await getArticleForEdit(VALID_ID);
    expect(result.ok && result.data.resolvedVideos[0].status).toBe("deleted");
  });
});

describe("getArticleForEdit — L-022 AC4: auth codes", () => {
  it.each([
    ["reauth_required", "reauth_required"],
    ["mfa_required", "mfa_required"],
    ["not_allowed", "not_allowed"],
    ["account_suspended", "not_allowed"],
    ["unknown", "unknown"],
  ])("requireStaff %s → %s", async (authCode, expected) => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: false, code: authCode });
    const result = await getArticleForEdit("00000000-0000-4000-8000-000000000001");
    expect(result).toEqual({ ok: false, code: expected });
    expect(createSupabaseServiceRoleClient).not.toHaveBeenCalled();
  });
});

describe("getArticleForEdit — a database error is not a missing article", () => {
  it("returns unknown when the article query fails", async () => {
    (requireStaff as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, user: STAFF_USER });
    const chain = makeArticleChain(null);
    chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: { code: "57014" } });
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue({ from: () => chain });

    const result = await getArticleForEdit("00000000-0000-4000-8000-000000000001");
    expect(result).toEqual({ ok: false, code: "unknown" });
  });
});
