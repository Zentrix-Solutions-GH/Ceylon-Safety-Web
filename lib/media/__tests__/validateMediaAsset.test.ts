// L-011 B2 — the returned key must be an object that exists in the bucket.

import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));

import { validateMediaAsset } from "@/lib/media/validateMediaAsset";

function makeSupabase(declared_widths: number[] | null, over: { bucket?: string; kind?: string } = {}) {
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) builder[m] = () => builder;
  builder.maybeSingle = async () => ({
    data: { file_key: "images/abc/def", status: "ready", bucket: "public", kind: "image", declared_widths, ...over },
    error: null,
  });
  return { from: () => builder } as never;
}

describe("validateMediaAsset — L-011 B2: servable variant key", () => {
  it.each([
    [[480, 1200], "images/abc/def_480w"],
    [[1200, 480], "images/abc/def_480w"],
    [[300], "images/abc/def_300w"],
    [null, "images/abc/def_480w"],
    [[], "images/abc/def_480w"],
  ])("declared widths %j give %s", async (widths, key) => {
    expect(await validateMediaAsset("m1", makeSupabase(widths))).toEqual({ ok: true, key });
  });
});

describe("validateMediaAsset — L-011: only public images", () => {
  it.each([
    [{ bucket: "private" }],
    [{ kind: "document" }],
    [{ bucket: "private", kind: "document" }],
  ])("returns not_found for %j", async (over) => {
    expect(await validateMediaAsset("m1", makeSupabase([480], over))).toEqual({ ok: false, code: "not_found" });
  });
});
