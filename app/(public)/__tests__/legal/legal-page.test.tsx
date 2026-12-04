import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// Mock getPage from lib/pages/server
vi.mock("@/lib/pages/server", () => ({
  getPage: vi.fn(),
}));

// Mock renderArticleBody from lib/content/render
vi.mock("@/lib/content/render", () => ({
  renderArticleBody: vi.fn(() => <div data-testid="article-body">rendered body</div>),
}));

// Mock next/navigation
const mockNotFound = vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); });
vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
}));

// Mock createSupabaseServerClient — should NOT be called by legal pages (it reads session cookies)
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(() => { throw new Error("createSupabaseServerClient must not be called in public pages"); }),
  createSupabaseAnonClient: vi.fn(() => ({})),
}));

import { getPage } from "@/lib/pages/server";
import type { PageWithRevision } from "@/types/page";

const mockGetPage = getPage as ReturnType<typeof vi.fn>;

const sampleRevision: PageWithRevision = {
  type: "page",
  slug: "terms",
  title: "Terms and Conditions",
  body: { type: "doc", content: [] },
  publishedAt: "2026-01-15T08:00:00.000Z",
  revisionId: "rev-001",
};

describe("Terms page — AC1: renders with revision title and body", () => {
  beforeEach(() => {
    mockGetPage.mockResolvedValue(sampleRevision);
  });

  it("renders the page title from the revision", async () => {
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByText("Terms and Conditions")).toBeTruthy();
  });

  it("renders the article body via renderArticleBody", async () => {
    const { renderArticleBody } = await import("@/lib/content/render");
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(renderArticleBody).toHaveBeenCalledWith(sampleRevision.body);
    expect(screen.getByTestId("article-body")).toBeTruthy();
  });

  it("shows 'Last updated' with the published date in Asia/Colombo timezone (AC1)", async () => {
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    // Asia/Colombo is UTC+5:30, so 2026-01-15T08:00:00Z → 2026-01-15T13:30:00+05:30
    // Expect the page to show a last-updated string containing "2026"
    const lastUpdatedEl = screen.getByText(/last updated/i);
    expect(lastUpdatedEl).toBeTruthy();
    expect(lastUpdatedEl.textContent).toMatch(/2026/);
  });
});

describe("Terms page — AC4: no server session reads", () => {
  beforeEach(() => {
    mockGetPage.mockResolvedValue(sampleRevision);
  });

  it("does not call createSupabaseServerClient when rendering", async () => {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("does not render a script tag with ad-related src", async () => {
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    const { container } = render(ui as React.ReactElement);
    const scripts = container.querySelectorAll("script[src]");
    scripts.forEach((s) => {
      const src = s.getAttribute("src") ?? "";
      expect(src).not.toMatch(/ad|ads|doubleclick|pagead/i);
    });
  });
});
