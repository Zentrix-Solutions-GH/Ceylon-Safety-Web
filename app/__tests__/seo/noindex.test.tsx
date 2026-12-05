import { describe, it, expect, vi } from "vitest";
import { noindexMetadata } from "@/lib/seo/metadata";

// next/font/google is unavailable in jsdom — stub it so app/layout.tsx can be imported
vi.mock("next/font/google", () => ({
  Inter: () => ({ className: "inter", variable: "--font-inter" }),
  Noto_Sans_Sinhala: () => ({ className: "noto-sinhala", variable: "--font-sinhala" }),
  Noto_Sans_Tamil: () => ({ className: "noto-tamil", variable: "--font-tamil" }),
}));

describe("noindexMetadata", () => {
  it("AC5: noindexMetadata.robots exists", () => {
    expect(noindexMetadata.robots).toBeDefined();
  });

  it("AC5: noindexMetadata.robots.index === false", () => {
    expect((noindexMetadata.robots as { index: boolean; follow: boolean }).index).toBe(false);
  });

  it("AC5: noindexMetadata.robots.follow === true (link equity still passes through)", () => {
    expect((noindexMetadata.robots as { index: boolean; follow: boolean }).follow).toBe(true);
  });
});

describe("AC5: noindexMetadata is actually applied on the listed pages", () => {
  it("app/not-found.tsx exports noindexMetadata as its metadata", async () => {
    const mod = await import("@/app/not-found");
    expect(mod.metadata).toBe(noindexMetadata);
  });

  it("Jobs page generateMetadata has robots.index === false", async () => {
    vi.resetModules();
    const mod = await import("@/app/(public)/jobs/page");
    const metadata = await mod.generateMetadata();
    const robots = metadata.robots as { index: boolean } | undefined;
    expect(robots?.index).toBe(false);
  });

  it("Contact Coach generateMetadata returns noindex when no trainers are published", async () => {
    vi.resetModules();
    vi.doMock("@/lib/trainers/public", () => ({
      getContactCoachPage: vi.fn().mockResolvedValue({
        images: [],
        intro: null,
        trainers: [],
        services: null,
        companyContacts: { phone: null, email: null, whatsapp_number: null },
      }),
    }));
    const mod = await import("@/app/(public)/contact-coach/page");
    const metadata = await mod.generateMetadata();
    const robots = metadata.robots as { index: boolean } | undefined;
    expect(robots?.index).toBe(false);
    vi.doUnmock("@/lib/trainers/public");
  });

  it("Contact Coach generateMetadata does NOT set robots.index === false when trainers are published", async () => {
    vi.resetModules();
    vi.doMock("@/lib/trainers/public", () => ({
      getContactCoachPage: vi.fn().mockResolvedValue({
        images: [],
        intro: null,
        trainers: [{ id: "t1", name: "Test Trainer" }],
        services: null,
        companyContacts: { phone: null, email: null, whatsapp_number: null },
      }),
    }));
    const mod = await import("@/app/(public)/contact-coach/page");
    const metadata = await mod.generateMetadata();
    const robots = metadata.robots as { index: boolean } | undefined;
    expect(robots?.index).not.toBe(false);
    vi.doUnmock("@/lib/trainers/public");
  });
});

describe("AC4: root layout default OG image", () => {
  it("root layout metadata includes the default OG image at /images/og-image.png", async () => {
    const mod = await import("@/app/layout");
    const images = (mod.metadata as { openGraph?: { images?: { url: string }[] } })
      ?.openGraph?.images;
    expect(Array.isArray(images)).toBe(true);
    expect(images?.[0]?.url).toBe("/images/og-image.png");
  });
});
