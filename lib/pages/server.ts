import "server-only";
import { cache } from "react";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import { DEFAULT_LOCALE } from "@/lib/config";
import type { PageWithRevision, NotFound } from "@/types/page";

export const getPage = cache(async function getPage(
  slug: string
): Promise<PageWithRevision | NotFound> {
  const supabase = createSupabaseAnonClient();
  const { data, error } = await supabase
    .from("pages")
    .select("id, slug, page_revisions(id, title, body, published_at, version)")
    .eq("slug", slug)
    .eq("locale", DEFAULT_LOCALE)
    .order("version", { ascending: false, referencedTable: "page_revisions" })
    .limit(1, { referencedTable: "page_revisions" })
    .maybeSingle();

  if (error) {
    console.error("[getPage]", slug, error.message);
    return { type: "not_found" };
  }
  if (!data) return { type: "not_found" };
  const revisions = data.page_revisions as Array<{
    id: string;
    title: string | null;
    body: unknown;
    published_at: string | null;
    version: number;
  }>;
  if (!revisions || revisions.length === 0) return { type: "not_found" };
  const rev = revisions[0];
  // Treat missing or empty body as not_found (EC4: empty seeded text returns 404)
  const body = rev.body as Record<string, unknown> | null | undefined;
  const isValidBody =
    body !== null &&
    body !== undefined &&
    typeof body === "object" &&
    body.type === "doc" &&
    Array.isArray(body.content) &&
    (body.content as unknown[]).length > 0;
  if (!rev.published_at || !isValidBody) return { type: "not_found" };
  return {
    type: 'page' as const,
    slug: data.slug,
    title: rev.title ?? data.slug,
    body: rev.body,
    publishedAt: rev.published_at,
    revisionId: rev.id,
  };
});
