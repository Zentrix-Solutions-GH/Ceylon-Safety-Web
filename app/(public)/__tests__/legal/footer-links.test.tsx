import { describe, it, expect } from "vitest";

// We need to read the QUICK_LINKS from Footer without rendering it.
// The Footer module exports the component; we parse its source or import and inspect.
// Since QUICK_LINKS is a module-level constant, we re-export it via a test helper
// or test the rendered output.
// Strategy: render Footer and check rendered <a> hrefs.

import { render } from "@testing-library/react";
import * as React from "react";

// Footer uses next/link and next/image; mock them for unit tests.
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) =>
    React.createElement("img", { src, alt }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/",
}));

import { vi } from "vitest";
import Footer from "@/components/layout/Footer";

describe("Footer — AC6: legal page links", () => {
  function getHrefs() {
    const { container } = render(React.createElement(Footer));
    const anchors = Array.from(container.querySelectorAll("a[href]"));
    return anchors.map((a) => a.getAttribute("href"));
  }

  it("contains href='/terms'", () => {
    expect(getHrefs()).toContain("/terms");
  });

  it("contains href='/privacy'", () => {
    expect(getHrefs()).toContain("/privacy");
  });

  it("contains href='/refund-policy' (not /refund)", () => {
    const hrefs = getHrefs();
    expect(hrefs).toContain("/refund-policy");
    expect(hrefs).not.toContain("/refund");
  });

  it("contains href='/disclaimer'", () => {
    expect(getHrefs()).toContain("/disclaimer");
  });
});
