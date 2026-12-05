import "server-only";
import { cache } from "react";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import { getPage } from "@/lib/pages/server";

const LEGAL_SLUGS = ["terms", "privacy", "refund-policy", "disclaimer"] as const;
const BATCH = 1000;

type SlugRow = { slug: string; updated_at: string };
type PageFetcher = (from: number, to: number) => PromiseLike<{ data: SlugRow[] | null; error: unknown }>;

// Range-loops through a slug+updated_at query in BATCH-row pages until exhausted.
// Every caller must order the underlying query (e.g. by updated_at) — Supabase's
// range() has no defined row order without one, which can skip or duplicate rows
// across page boundaries once a table exceeds BATCH rows.
// Throws on the first DB error so Next.js ISR can serve the previous cached sitemap
// instead of silently emitting an empty one for the full revalidation window.
async function paginateSlugRows(fetchPage: PageFetcher): Promise<{ slug: string; lastmod: string }[]> {
  const rows: { slug: string; lastmod: string }[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await fetchPage(from, from + BATCH - 1);
    if (error) throw new Error(`sitemap data fetch failed: ${String(error)}`);
    if (!data || data.length === 0) break;
    for (const r of data) rows.push({ slug: r.slug, lastmod: r.updated_at });
    if (data.length < BATCH) break;
    from += BATCH;
  }
  return rows;
}

export async function listAllArticlesForSitemap(): Promise<{ slug: string; lastmod: string }[]> {
  const supabase = createSupabaseAnonClient();
  const now = new Date().toISOString();
  return paginateSlugRows((from, to) =>
    supabase
      .from("articles")
      .select("slug, updated_at")
      .eq("status", "published")
      .lte("published_at", now)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .range(from, to)
  );
}

export async function listAllDocumentsForSitemap(): Promise<{ slug: string; lastmod: string }[]> {
  const supabase = createSupabaseAnonClient();
  const now = new Date().toISOString();
  return paginateSlugRows((from, to) =>
    supabase
      .from("documents")
      .select("slug, updated_at")
      .eq("status", "published")
      .lte("published_at", now)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .range(from, to)
  );
}

export async function listAllCoursesForSitemap(): Promise<{ slug: string; lastmod: string }[]> {
  const supabase = createSupabaseAnonClient();
  return paginateSlugRows((from, to) =>
    supabase
      .from("courses")
      .select("slug, updated_at")
      .eq("status", "published")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .range(from, to)
  );
}

export const getActiveTrainerCount = cache(async function getActiveTrainerCount(): Promise<number> {
  const supabase = createSupabaseAnonClient();
  const { count, error } = await supabase
    .from("trainers")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true);
  if (error || count === null) return 0;
  return count;
});

export async function listLegalPagesForSitemap(): Promise<{ path: string; updatedAt: string }[]> {
  const results = await Promise.all(
    LEGAL_SLUGS.map(async (slug) => {
      const page = await getPage(slug);
      if (page.type === "not_found") return null;
      return {
        path: `/${slug}`,
        updatedAt: page.publishedAt ?? new Date(0).toISOString(),
      };
    })
  );
  return results.filter((r): r is { path: string; updatedAt: string } => r !== null);
}
