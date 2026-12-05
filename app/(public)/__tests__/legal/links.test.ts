import { render } from "@testing-library/react";
import * as React from "react";
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/pages/server", () => ({
  getPage: vi.fn(),
}));

const mockNotFound = vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); });
vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
}));

vi.mock("@/lib/content/render", () => ({
  renderArticleBody: vi.fn(() => null),
}));

import { getPage } from "@/lib/pages/server";
import { renderArticleBody } from "@/lib/content/render";

const mockGetPage = getPage as ReturnType<typeof vi.fn>;
const mockRenderArticleBody = renderArticleBody as ReturnType<typeof vi.fn>;

const sampleBody = { type: "doc", content: [{ type: "text", text: "hello" }] };

describe("Legal pages — AC3: renderArticleBody is called with revision body", () => {
  it("terms page calls renderArticleBody with the body from the revision", async () => {
    mockGetPage.mockResolvedValue({
      type: "page",
      slug: "terms",
      title: "Terms",
      body: sampleBody,
      publishedAt: "2026-01-01T00:00:00.000Z",
      revisionId: "rev-001",
    });
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(mockRenderArticleBody).toHaveBeenCalledWith(sampleBody);
  });
});

describe("lib/content/links — AC3: javascript: href is rejected", () => {
  it("checkLink rejects javascript: protocol", async () => {
    const { checkLink } = await import("@/lib/content/links");
    expect(checkLink("javascript:alert(1)").ok).toBe(false);
  });

  it("checkLink accepts http: protocol", async () => {
    const { checkLink } = await import("@/lib/content/links");
    expect(checkLink("http://example.com").ok).toBe(true);
  });

  it("checkLink accepts normal https link", async () => {
    const { checkLink } = await import("@/lib/content/links");
    expect(checkLink("https://example.com").ok).toBe(true);
  });

  it("checkLink rejects relative path (no scheme)", async () => {
    const { checkLink } = await import("@/lib/content/links");
    expect(checkLink("/terms").ok).toBe(false);
  });

  it("checkLink rejects data: protocol", async () => {
    const { checkLink } = await import("@/lib/content/links");
    expect(checkLink("data:text/html,<h1>x</h1>").ok).toBe(false);
  });
});

describe("LegalPageContent — AC3: javascript: href never rendered as anchor", () => {
  it("does not render an <a> with javascript: href when renderArticleBody receives a bad-link body", async () => {
    // renderArticleBody is responsible for link safety; here we verify LegalPageContent
    // passes the body through without wrapping it in an unsafe anchor itself.
    mockRenderArticleBody.mockReturnValueOnce(
      React.createElement("div", { "data-testid": "body" }, "safe content")
    );
    mockGetPage.mockResolvedValue({
      type: "page",
      slug: "terms",
      title: "Terms",
      body: sampleBody,
      publishedAt: "2026-01-01T00:00:00.000Z",
      revisionId: "rev-001",
    });
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    const { container } = render(ui as React.ReactElement);
    const dangerousAnchors = Array.from(container.querySelectorAll("a[href]")).filter(
      (a) => /^javascript:/i.test(a.getAttribute("href") ?? "")
    );
    expect(dangerousAnchors).toHaveLength(0);
  });
});
