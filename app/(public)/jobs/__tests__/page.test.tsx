// S-109: /jobs page tests — AC5

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

import JobsPage, { generateMetadata } from "../page";

describe("/jobs page", () => {
  it("renders a large 'Coming soon' heading", () => {
    render(<JobsPage />);
    expect(screen.getByRole("heading", { name: /Coming soon/i })).toBeInTheDocument();
  });

  it("renders the subtitle about planned jobs page", () => {
    render(<JobsPage />);
    expect(
      screen.getByText(/A place for safety jobs and job seekers is planned/i)
    ).toBeInTheDocument();
  });

  it("renders exactly 3 sample cards", () => {
    render(<JobsPage />);
    const sampleLabels = screen.getAllByText(/^Sample$/i);
    expect(sampleLabels.length).toBe(3);
  });

  it("sample cards are labeled 'Sample'", () => {
    render(<JobsPage />);
    const labels = screen.getAllByText(/^Sample$/i);
    expect(labels.length).toBeGreaterThanOrEqual(3);
  });

  it("sample cards are NOT clickable links", () => {
    render(<JobsPage />);
    // All links in the page should not have text "Sample"
    const links = screen.queryAllByRole("link");
    links.forEach((link) => {
      expect(link.textContent?.trim()).not.toMatch(/^Sample$/i);
    });
  });

  it("does NOT render a form", () => {
    render(<JobsPage />);
    expect(document.querySelector("form")).not.toBeInTheDocument();
  });

  it("does NOT render an Apply button", () => {
    render(<JobsPage />);
    expect(screen.queryByRole("button", { name: /apply/i })).not.toBeInTheDocument();
  });

  it("does NOT render a search input", () => {
    render(<JobsPage />);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /search/i })).not.toBeInTheDocument();
  });

  it("generateMetadata sets robots.index to false (noindex)", async () => {
    const meta = await generateMetadata();
    expect((meta as { robots?: { index?: boolean } }).robots?.index).toBe(false);
  });

  it("generateMetadata includes a title", async () => {
    const meta = await generateMetadata();
    expect((meta as { title?: string }).title).toBeTruthy();
  });
});
