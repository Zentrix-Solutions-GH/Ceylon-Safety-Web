// L-008: a loading screen above a page starts the reply as 200 before the page runs,
// so notFound() and permanentRedirect() can no longer answer 404 or 308.
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const PUBLIC = join(process.cwd(), "app/(public)");
const pages = (readdirSync(PUBLIC, { recursive: true }) as string[])
  .filter((f) => f.endsWith("page.tsx") && !f.startsWith("@modal"))
  .map((f) => join(PUBLIC, f))
  .filter((f) => /\b(notFound|permanentRedirect)\(/.test(readFileSync(f, "utf8")));

describe("public pages that answer 404 or 308", () => {
  it("finds the detail pages", () => {
    for (const p of ["articles", "courses", "documents"]) {
      expect(pages).toContain(join(PUBLIC, p, "[slug]/page.tsx"));
    }
  });

  it.each(pages)("%s has no loading screen above it", (page) => {
    for (let dir = dirname(page); dir.startsWith(join(process.cwd(), "app")); dir = dirname(dir)) {
      expect(existsSync(join(dir, "loading.tsx")), `${dir}/loading.tsx`).toBe(false);
    }
  });

  it.each(["articles", "documents"])("the %s list still has its loading screen", (list) => {
    expect(existsSync(join(PUBLIC, list, "(list)/loading.tsx"))).toBe(true);
  });
});
