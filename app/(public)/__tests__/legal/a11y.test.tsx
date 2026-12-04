import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import * as React from "react";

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

describe("Legal pages — AC8: message keys and heading structure", () => {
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

  it("terms page renders an h1 element (proper heading structure)", async () => {
    mockGetPage.mockResolvedValue({
      type: "page",
      slug: "terms",
      title: "Terms and Conditions",
      body: {},
      publishedAt: "2026-06-01T00:00:00.000Z",
      revisionId: "rev-001",
    });
    const { default: Page } = await import("@/app/(public)/terms/page");
    const ui = await Page();
    render(ui as React.ReactElement);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toBeTruthy();
  });
});
