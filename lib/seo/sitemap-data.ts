import "server-only";
import { cache } from "react";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import { getPage } from "@/lib/pages/server";

const LEGAL_SLUGS = ["terms", "privacy", "refund-policy", "disclaimer"] as const;
const BATCH = 1000;

export async function listAllArticlesForSitemap(): Promise<{ slug: string; lastmod: string }[]> {
  const supabase = createSupabaseAnonClient();
  const rows: { slug: string; lastmod: string }[] = [];
  const now = new Date().toISOString();
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("articles")
      .select("slug, updated_at, published_at")
      .eq("status", "published")
      .lte("published_at", now)
      .is("deleted_at", null)
      .order("published_at", { ascending: false })
      .range(from, from + BATCH - 1);
    if (error || !data || data.length === 0) break;
    for (const r of data) rows.push({ slug: r.slug as string, lastmod: r.updated_at as string });
    if (data.length < BATCH) break;
    from += BATCH;
  }
  return rows;
}

export async function listAllDocumentsForSitemap(): Promise<{ slug: string; lastmod: string }[]> {
  const supabase = createSupabaseAnonClient();
  const rows: { slug: string; lastmod: string }[] = [];
  const now = new Date().toISOString();
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("documents")
      .select("slug, updated_at, published_at")
      .eq("status", "published")
      .lte("published_at", now)
      .is("deleted_at", null)
      .range(from, from + BATCH - 1);
    if (error || !data || data.length === 0) break;
    for (const r of data) rows.push({ slug: r.slug as string, lastmod: r.updated_at as string });
    if (data.length < BATCH) break;
    from += BATCH;
  }
  return rows;
}

export async function listAllCoursesForSitemap(): Promise<{ slug: string; lastmod: string }[]> {
  const supabase = createSupabaseAnonClient();
  const rows: { slug: string; lastmod: string }[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("courses")
      .select("slug, updated_at")
      .eq("status", "published")
      .is("deleted_at", null)
      .range(from, from + BATCH - 1);
    if (error || !data || data.length === 0) break;
    for (const r of data) rows.push({ slug: r.slug as string, lastmod: r.updated_at as string });
    if (data.length < BATCH) break;
    from += BATCH;
  }
  return rows;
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
