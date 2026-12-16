/**
 * AC5: Each page has a <title>, description, and canonical.
 * Tests generateMetadata for all four legal pages.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/pages/server", () => ({
  getPage: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));

import { getPage } from "@/lib/pages/server";

const mockGetPage = getPage as ReturnType<typeof vi.fn>;

const makeRevision = (slug: string, title: string) => ({
  type: "page" as const,
  slug,
  title,
  body: { type: "doc", content: [{ type: "paragraph" }] },
  publishedAt: "2026-06-01T00:00:00.000Z",
  revisionId: "rev-001",
});

describe("Legal pages — AC5: generateMetadata returns title, description, canonical", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });

  it("terms: title from DB revision, description and canonical set", async () => {
    mockGetPage.mockResolvedValue(makeRevision("terms", "Terms of Use"));
    const { generateMetadata } = await import("@/app/(public)/terms/page");
    const meta = await generateMetadata();
    expect(meta.title).toBe("Terms of Use | CeylonSafety");
    expect(typeof meta.description).toBe("string");
    expect((meta.description as string).length).toBeGreaterThan(0);
    expect(meta.alternates?.canonical).toBe("https://localhost:3000/terms");
  });

  it("terms: falls back to static title when no revision", async () => {
    mockGetPage.mockResolvedValue({ type: "not_found" });
    const { generateMetadata } = await import("@/app/(public)/terms/page");
    const meta = await generateMetadata();
    expect(typeof meta.title).toBe("string");
    expect((meta.title as string).length).toBeGreaterThan(0);
    expect(meta.alternates?.canonical).toBe("https://localhost:3000/terms");
  });

  it("privacy: title from DB revision, canonical /privacy", async () => {
    mockGetPage.mockResolvedValue(makeRevision("privacy", "Privacy Policy"));
    const { generateMetadata } = await import("@/app/(public)/privacy/page");
    const meta = await generateMetadata();
    expect(meta.title).toBe("Privacy Policy | CeylonSafety");
    expect(meta.alternates?.canonical).toBe("https://localhost:3000/privacy");
  });

  it("refund-policy: title from DB revision, canonical /refund-policy", async () => {
    mockGetPage.mockResolvedValue(makeRevision("refund-policy", "Refund Policy"));
    const { generateMetadata } = await import("@/app/(public)/refund-policy/page");
    const meta = await generateMetadata();
    expect(meta.title).toBe("Refund Policy | CeylonSafety");
    expect(meta.alternates?.canonical).toBe("https://localhost:3000/refund-policy");
  });

  it("disclaimer: title from DB revision, canonical /disclaimer", async () => {
    mockGetPage.mockResolvedValue(makeRevision("disclaimer", "Disclaimer"));
    const { generateMetadata } = await import("@/app/(public)/disclaimer/page");
    const meta = await generateMetadata();
    expect(meta.title).toBe("Disclaimer | CeylonSafety");
    expect(meta.alternates?.canonical).toBe("https://localhost:3000/disclaimer");
  });
});
