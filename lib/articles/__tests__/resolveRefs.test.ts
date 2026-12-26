// L-011 B8 — a soft-deleted video is treated as deleted.

import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { resolveArticleRefs } from "@/lib/articles/resolveRefs";

async function statusFor(video: { status: string; deleted_at: string | null }) {
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({
    from: () => ({ select: () => ({ in: async () => ({ data: [{ id: "v1", ...video }] }) }) }),
  } as never);
  const { resolvedVideos } = await resolveArticleRefs([
    { ref_type: "video", ref_id: "v1", node_id: "n1", phrase: null },
  ]);
  return resolvedVideos[0].status;
}

describe("resolveArticleRefs — L-011 B8", () => {
  it.each(["published", "hidden", "draft"])("a soft-deleted %s video is deleted", async (status) => {
    expect(await statusFor({ status, deleted_at: "2026-12-25T13:13:43.567446+00:00" })).toBe("deleted");
  });

  it("a live published video stays published", async () => {
    expect(await statusFor({ status: "published", deleted_at: null })).toBe("published");
  });
});
