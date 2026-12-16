import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import {
  listAllArticlesForSitemap,
  listAllDocumentsForSitemap,
  listAllCoursesForSitemap,
  getActiveTrainerCount,
  listLegalPagesForSitemap,
} from "@/lib/seo/sitemap-data";

export const revalidate = 3600;
// Prevent build-time prerendering: sitemap requires a live DB connection.
// ISR (revalidate) still caches the response after the first real request.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = SITE_URL.replace(/\/$/, "");

  const [articles, documents, courses, trainerCount, legalPages] = await Promise.all([
    listAllArticlesForSitemap(),
    listAllDocumentsForSitemap(),
    listAllCoursesForSitemap(),
    getActiveTrainerCount(),
    listLegalPagesForSitemap(),
  ]);

  const entries: MetadataRoute.Sitemap = [];

  for (const a of articles) {
    entries.push({ url: `${base}/articles/${a.slug}`, lastModified: a.lastmod });
  }
  for (const d of documents) {
    entries.push({ url: `${base}/documents/${d.slug}`, lastModified: d.lastmod });
  }
  for (const c of courses) {
    entries.push({ url: `${base}/courses/${c.slug}`, lastModified: c.lastmod });
  }
  for (const p of legalPages) {
    entries.push({ url: `${base}${p.path}`, lastModified: p.updatedAt });
  }
  if (trainerCount > 0) {
    // No stable updated_at source for the trainer roster as a whole; omit lastModified
    // rather than stamping the current time (which would force a recrawl every hour).
    entries.push({ url: `${base}/contact-coach` });
  }

  return entries;
}
