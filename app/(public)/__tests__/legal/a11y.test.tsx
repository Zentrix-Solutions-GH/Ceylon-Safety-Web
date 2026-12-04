import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";
import { axe, toHaveNoViolations } from "jest-axe";

expect.extend(toHaveNoViolations);

vi.mock("@/lib/pages/server", () => ({
  getPage: vi.fn(),
}));

vi.mock("@/lib/content/render", () => ({
  renderArticleBody: vi.fn(() => <div data-testid="body">body</div>),
}));

const mockNotFound = vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); });
vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
}));

import { getPage } from "@/lib/pages/server";
import { t } from "@/messages/en";

const mockGetPage = getPage as ReturnType<typeof vi.fn>;

const makeRevision = (slug: string, title: string) => ({
  type: "page" as const,
  slug,
  title,
  body: { type: "doc", content: [{ type: "paragraph" }] },
  publishedAt: "2026-06-01T00:00:00.000Z",
  revisionId: "rev-001",
});

describe("Legal pages — AC8: message keys", () => {
  it("messages/en.ts contains the key 'legal.terms.title'", () => {
    const value = t("legal.terms.title");
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("messages/en.ts contains the key 'legal.privacy.title'", () => {
    const value = t("legal.privacy.title");
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("messages/en.ts contains the key 'legal.refund_policy.title'", () => {
    const value = t("legal.refund_policy.title");
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("messages/en.ts contains the key 'legal.disclaimer.title'", () => {
    const value = t("legal.disclaimer.title");
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });
});

describe("Legal pages — AC8: heading structure (h1 on all 4 pages)", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("terms page renders an h1", async () => {
    mockGetPage.mockResolvedValue(makeRevision("terms", "Terms and Conditions"));
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("privacy page renders an h1", async () => {
    mockGetPage.mockResolvedValue(makeRevision("privacy", "Privacy Policy"));
    const { default: Page } = await import("@/app/(public)/privacy/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("refund-policy page renders an h1", async () => {
    mockGetPage.mockResolvedValue(makeRevision("refund-policy", "Refund Policy"));
    const { default: Page } = await import("@/app/(public)/refund-policy/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("disclaimer page renders an h1", async () => {
    mockGetPage.mockResolvedValue(makeRevision("disclaimer", "Disclaimer"));
    const { default: Page } = await import("@/app/(public)/disclaimer/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });
});

describe("Legal pages — AC8: axe accessibility (zero serious/critical violations)", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("terms page has no axe violations", async () => {
    mockGetPage.mockResolvedValue(makeRevision("terms", "Terms and Conditions"));
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    const { container } = render(ui as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("privacy page has no axe violations", async () => {
    mockGetPage.mockResolvedValue(makeRevision("privacy", "Privacy Policy"));
    const { default: Page } = await import("@/app/(public)/privacy/page");
    const ui = await Page();
    const { container } = render(ui as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("refund-policy page has no axe violations", async () => {
    mockGetPage.mockResolvedValue(makeRevision("refund-policy", "Refund Policy"));
    const { default: Page } = await import("@/app/(public)/refund-policy/page");
    const ui = await Page();
    const { container } = render(ui as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("disclaimer page has no axe violations", async () => {
    mockGetPage.mockResolvedValue(makeRevision("disclaimer", "Disclaimer"));
    const { default: Page } = await import("@/app/(public)/disclaimer/page");
    const ui = await Page();
    const { container } = render(ui as React.ReactElement);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
