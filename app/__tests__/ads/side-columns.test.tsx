// @vitest-environment jsdom
// Tests AC4: sticky wrapper and responsive aside classes

import { render } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const nowS = Math.floor(Date.now() / 1000);
const mockCookiesGet = vi.fn((name: string) => {
  if (name === "hs_consent") return { value: "accepted" };
  if (name === "hs_consent_ts") return { value: String(nowS) };
  return undefined;
});
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({ get: mockCookiesGet }),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/settings/ads", () => ({
  getAdsSettings: vi.fn().mockResolvedValue({
    adsEnabled: true,
    clientId: "ca-pub-1",
    slotLeft: "s-left",
    slotRight: "s-right",
    slotInArticle: null,
  }),
  getAdSettings: vi.fn().mockResolvedValue({
    adsEnabled: true,
    clientId: "ca-pub-1",
    slotLeft: "s-left",
    slotRight: "s-right",
    slotInArticle: null,
  }),
}));

vi.mock("@/components/ads/AdUnit", () => ({
  AdUnit: ({ slot }: { slot: string }) => <div data-testid="ad-unit" data-slot={slot} />,
}));

// Stub SideAdColumn as a sync component for articles page rendering test
vi.mock("@/components/ads/SideAdColumn", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ads/SideAdColumn")>();
  return {
    ...actual,
    SideAdColumn: ({ side }: { side: string }) => (
      <div data-testid={`ad-column-${side}`} className="sticky top-20" style={{ width: "160px" }} />
    ),
  };
});

// Mock articles page dependencies
vi.mock("@/lib/articles/listArticles", () => ({
  listArticles: vi.fn().mockResolvedValue({ ok: true, data: { items: [], next: null } }),
}));
vi.mock("@/lib/articles/listCategories", () => ({
  listCategories: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/config.public", () => ({
  publicConfig: {
    appUrl: "https://localhost:3000",
    mediaCdnUrl: "https://cdn.test.example.com",
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn().mockReturnValue({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn().mockReturnValue("/articles"),
  useSearchParams: vi.fn().mockReturnValue(new URLSearchParams()),
}));

describe("SideAdColumn — sticky wrapper (AC4)", () => {
  beforeEach(() => {
    // Default: consent accepted with valid timestamp
    mockCookiesGet.mockImplementation((name: string) => {
      if (name === "hs_consent") return { value: "accepted" };
      if (name === "hs_consent_ts") return { value: String(nowS) };
      return undefined;
    });
  });

  it("production: sticky wrapper has 'sticky' and 'bottom-0' classes (AC4 — stops at footer)", async () => {
    const { SideAdColumn } = await vi.importActual<typeof import("@/components/ads/SideAdColumn")>("@/components/ads/SideAdColumn");
    const ui = await SideAdColumn({ side: "left" });
    const { container } = render(ui as React.ReactElement);
    const sticky = container.querySelector(".sticky");
    expect(sticky).not.toBeNull();
    expect(sticky?.classList.contains("bottom-0")).toBe(true);
  });

  it("production: width is on the inner wrapper, not the aside", async () => {
    const { SideAdColumn } = await vi.importActual<typeof import("@/components/ads/SideAdColumn")>("@/components/ads/SideAdColumn");
    const ui = await SideAdColumn({ side: "right" });
    const { container } = render(ui as React.ReactElement);
    const wrapper = container.firstElementChild as HTMLElement | null;
    expect(wrapper?.style.width).toBe("160px");
  });

  it("returns null when consent cookie is 'rejected' — no layout space reserved (AC5)", async () => {
    mockCookiesGet.mockImplementation(() => ({ value: "rejected" }));
    const { SideAdColumn } = await vi.importActual<typeof import("@/components/ads/SideAdColumn")>("@/components/ads/SideAdColumn");
    const ui = await SideAdColumn({ side: "left" });
    expect(ui).toBeNull();
  });

  it("returns null when consent cookie is absent — no layout space reserved (AC5)", async () => {
    mockCookiesGet.mockImplementation(() => undefined);
    const { SideAdColumn } = await vi.importActual<typeof import("@/components/ads/SideAdColumn")>("@/components/ads/SideAdColumn");
    const ui = await SideAdColumn({ side: "left" });
    expect(ui).toBeNull();
  });
});

describe("Articles page aside classes (AC4)", () => {
  it("articles list page aside has hidden and xl:block classes", async () => {
    const { default: ArticlesPage } = await import(
      "@/app/(public)/articles/(list)/page"
    );
    const ui = await ArticlesPage({ searchParams: Promise.resolve({}) });
    const { container } = render(ui as React.ReactElement);
    const asides = container.querySelectorAll("aside");
    expect(asides.length).toBeGreaterThanOrEqual(2);
    const leftAside = asides[0];
    expect(leftAside.className).toContain("hidden");
    expect(leftAside.className).toContain("xl:block");
  });
});
