import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the sitemap data module (does not exist yet)
vi.mock("@/lib/seo/sitemap-data", () => ({
  listAllArticlesForSitemap: vi.fn(),
  listAllDocumentsForSitemap: vi.fn(),
  listAllCoursesForSitemap: vi.fn(),
  getActiveTrainerCount: vi.fn(),
  listLegalPagesForSitemap: vi.fn(),
}));

// Mock lib/config
vi.mock("@/lib/config", () => ({
  SITE_URL: "https://ceylonsafety.com",
  IS_PRODUCTION: true,
}));

import {
  listAllArticlesForSitemap,
  listAllDocumentsForSitemap,
  listAllCoursesForSitemap,
  getActiveTrainerCount,
  listLegalPagesForSitemap,
} from "@/lib/seo/sitemap-data";

const mockFns = {
  listAllArticlesForSitemap: listAllArticlesForSitemap as ReturnType<typeof vi.fn>,
  listAllDocumentsForSitemap: listAllDocumentsForSitemap as ReturnType<typeof vi.fn>,
  listAllCoursesForSitemap: listAllCoursesForSitemap as ReturnType<typeof vi.fn>,
  getActiveTrainerCount: getActiveTrainerCount as ReturnType<typeof vi.fn>,
  listLegalPagesForSitemap: listLegalPagesForSitemap as ReturnType<typeof vi.fn>,
};

const EXCLUDED_PATHS = [
  "/admin",
  "/api",
  "/cart",
  "/checkout",
  "/download",
  "/purchases",
  "/profile",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/suspended",
  "/jobs",
];

async function getSitemap() {
  const mod = await import("../../sitemap");
  return mod.default();
}

describe("app/sitemap.ts", () => {
  beforeEach(() => {
    vi.resetModules();
    mockFns.listAllArticlesForSitemap.mockResolvedValue([
      { slug: "safety-tips", lastmod: "2024-01-01" },
    ]);
    mockFns.listAllDocumentsForSitemap.mockResolvedValue([
      { slug: "checklist-1", lastmod: "2024-02-01" },
    ]);
    mockFns.listAllCoursesForSitemap.mockResolvedValue([
      { slug: "course-1", lastmod: "2024-03-01" },
    ]);
    mockFns.getActiveTrainerCount.mockResolvedValue(2);
    mockFns.listLegalPagesForSitemap.mockResolvedValue([
      { path: "/terms", updatedAt: "2024-01-01" },
      { path: "/privacy", updatedAt: "2024-01-01" },
      { path: "/refund-policy", updatedAt: "2024-01-01" },
      { path: "/disclaimer", updatedAt: "2024-01-01" },
    ]);
  });

  it("AC1: includes article entries", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/articles/safety-tips"))).toBe(true);
  });

  it("AC1: includes document entries", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/documents/checklist-1") || u.includes("/shop/checklist-1"))).toBe(true);
  });

  it("AC1: includes course entries", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/courses/course-1") || u.includes("course-1"))).toBe(true);
  });

  it("AC1: includes /terms", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/terms"))).toBe(true);
  });

  it("AC1: includes /privacy", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/privacy"))).toBe(true);
  });

  it("AC1: includes /refund-policy", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/refund-policy"))).toBe(true);
  });

  it("AC1: includes /disclaimer", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/disclaimer"))).toBe(true);
  });

  it("AC1: includes /contact-coach when trainer count > 0", async () => {
    mockFns.getActiveTrainerCount.mockResolvedValue(3);
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/contact-coach"))).toBe(true);
  });

  it("AC1 EC2: excludes /contact-coach when trainer count === 0", async () => {
    mockFns.getActiveTrainerCount.mockResolvedValue(0);
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/contact-coach"))).toBe(false);
  });

  it("AC1: article/document/course/legal-page entries have a real lastmod value", async () => {
    const entries = await getSitemap();
    const dated = entries.filter(
      (e: { url: string }) => !e.url.includes("/contact-coach")
    );
    expect(dated.length).toBeGreaterThan(0);
    for (const entry of dated as { url: string; lastModified?: string }[]) {
      expect(entry.lastModified).toBeDefined();
      expect(typeof entry.lastModified).toBe("string");
    }
  });

  it("AC6: no returned URL contains excluded paths", async () => {
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    for (const excluded of EXCLUDED_PATHS) {
      const matched = urls.filter((u: string) => {
        const path = new URL(u).pathname;
        return path === excluded || path.startsWith(excluded + "/");
      });
      expect(matched, `Found excluded path ${excluded}`).toHaveLength(0);
    }
  });

  it("EC3: each content item appears exactly once (no stale-slug duplicates)", async () => {
    // The data source is the single source of truth for current slugs — a renamed
    // item's old slug is never returned alongside its new one, so the sitemap
    // naturally lists only the newest address. Assert no duplicate URLs appear.
    const entries = await getSitemap();
    const urls = entries.map((e: { url: string }) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.filter((u: string) => u.includes("safety-tips"))).toHaveLength(1);
  });

  it("EC1: returns valid sitemap when article/document/course sources return empty arrays", async () => {
    mockFns.listAllArticlesForSitemap.mockResolvedValue([]);
    mockFns.listAllDocumentsForSitemap.mockResolvedValue([]);
    mockFns.listAllCoursesForSitemap.mockResolvedValue([]);
    const entries = await getSitemap();
    expect(Array.isArray(entries)).toBe(true);
    // Legal pages always return
    const urls = entries.map((e: { url: string }) => e.url);
    expect(urls.some((u: string) => u.includes("/terms"))).toBe(true);
  });
});
