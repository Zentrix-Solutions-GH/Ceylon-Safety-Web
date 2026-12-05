import { describe, it, expect } from "vitest";
import {
  buildPageTitle,
  buildCanonical,
  buildDescription,
} from "@/components/seo/metadata";

const SITE_NAME = "CeylonSafety";

describe("buildPageTitle", () => {
  it("AC3: returns 'Contact Coach | CeylonSafety'", () => {
    expect(buildPageTitle("Contact Coach")).toBe(`Contact Coach | ${SITE_NAME}`);
  });

  it("AC3: title is never longer than 60 characters for normal names", () => {
    const result = buildPageTitle("Contact Coach");
    expect(result.length).toBeLessThanOrEqual(60);
  });

  it("AC3: truncates very long name so total is ≤60 chars", () => {
    const longName = "A".repeat(80);
    const result = buildPageTitle(longName);
    expect(result.length).toBeLessThanOrEqual(60);
    expect(result).toContain(SITE_NAME);
  });
});

describe("buildCanonical", () => {
  it("AC3: strips query string from /articles?page=2&sort=new", () => {
    const result = buildCanonical("/articles?page=2&sort=new");
    const url = new URL(result);
    expect(url.search).toBe("");
    expect(url.pathname).toBe("/articles");
  });

  it("AC3: returns full absolute URL with no query string for /contact-coach", () => {
    const result = buildCanonical("/contact-coach");
    expect(result).toMatch(/^https?:\/\//);
    expect(result).not.toContain("?");
    expect(result).toContain("/contact-coach");
  });
});

describe("buildDescription", () => {
  it("AC3: truncates text longer than 160 characters to ≤160 chars", () => {
    const longText = "B".repeat(200);
    const result = buildDescription(longText);
    expect(result.length).toBeLessThanOrEqual(160);
  });

  it("AC3: returns short text unchanged", () => {
    const short = "Short text";
    expect(buildDescription(short)).toBe(short);
  });
});
