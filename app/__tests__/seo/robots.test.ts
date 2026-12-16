import { describe, it, expect, vi, beforeEach } from "vitest";
import type { MetadataRoute } from "next";

type RuleEntry = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] };

// Normalises rules to an array regardless of whether the implementation returns
// a single rule object or an array (MetadataRoute.Robots['rules'] is a union).
function getRules(result: MetadataRoute.Robots): RuleEntry[] {
  return Array.isArray(result.rules) ? result.rules : [result.rules as RuleEntry];
}

// We need to re-import the module per test to pick up different IS_PRODUCTION values
// So we use vi.doMock inside each describe block

describe("app/robots.ts — IS_PRODUCTION=true", () => {
  let robotsResult: MetadataRoute.Robots;

  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("@/lib/config", () => ({
      SITE_URL: "https://ceylonsafety.com",
      IS_PRODUCTION: true,
    }));
    const mod = await import("../../robots");
    robotsResult = mod.default();
  });

  it("AC2: does not disallow '/' (allows crawling)", () => {
    const allDisallowed = getRules(robotsResult).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
    );
    expect(allDisallowed).not.toContain("/");
  });

  it("AC2: disallows /admin", () => {
    const allDisallowed = getRules(robotsResult).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
    );
    expect(allDisallowed).toContain("/admin");
  });

  it("AC2: disallows /api", () => {
    const allDisallowed = getRules(robotsResult).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
    );
    expect(allDisallowed).toContain("/api");
  });

  it("AC2: disallows /cart, /checkout, /download, /purchases, /profile", () => {
    const allDisallowed = getRules(robotsResult).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
    );
    for (const path of ["/cart", "/checkout", "/download", "/purchases", "/profile"]) {
      expect(allDisallowed, `Expected ${path} to be disallowed`).toContain(path);
    }
  });

  it("AC2: disallows auth paths", () => {
    const allDisallowed = getRules(robotsResult).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
    );
    for (const path of ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/verify-email", "/suspended"]) {
      expect(allDisallowed, `Expected ${path} to be disallowed`).toContain(path);
    }
  });

  it("AC2: includes sitemap URL", () => {
    expect(robotsResult.sitemap).toBeDefined();
    expect(typeof robotsResult.sitemap).toBe("string");
    expect(robotsResult.sitemap).toContain("sitemap.xml");
  });
});

describe("app/robots.ts — IS_PRODUCTION=false", () => {
  let robotsResult: MetadataRoute.Robots;

  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("@/lib/config", () => ({
      SITE_URL: "https://ceylonsafety.com",
      IS_PRODUCTION: false,
    }));
    const mod = await import("../../robots");
    robotsResult = mod.default();
  });

  it("AC2: disallows everything ('/')", () => {
    const allDisallowed = getRules(robotsResult).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
    );
    expect(allDisallowed).toContain("/");
  });

  it("AC2: does NOT include sitemap URL", () => {
    expect(robotsResult.sitemap).toBeUndefined();
  });
});
