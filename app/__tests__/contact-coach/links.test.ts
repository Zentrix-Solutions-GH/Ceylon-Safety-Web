// AC4: link building unit tests — no React needed
import { describe, it, expect } from "vitest";
import { buildWaLink, stripToDigits } from "@/components/contact-coach/links";

describe("stripToDigits", () => {
  it("strips non-digits from a number with plus", () => {
    expect(stripToDigits("+94 77 123 4567")).toBe("94771234567");
  });

  it("strips dashes and spaces", () => {
    expect(stripToDigits("077-123-4567")).toBe("0771234567");
  });

  it("returns empty string for empty input", () => {
    expect(stripToDigits("")).toBe("");
  });

  it("returns digits only for already clean input", () => {
    expect(stripToDigits("94771234567")).toBe("94771234567");
  });
});

describe("buildWaLink", () => {
  it("builds a wa.me link with digits only", () => {
    expect(buildWaLink("+94771234567")).toBe("https://wa.me/94771234567");
  });

  it("strips non-digit chars before building", () => {
    expect(buildWaLink("+94 77 123 4567")).toBe("https://wa.me/94771234567");
  });

  it("returns null for empty string", () => {
    expect(buildWaLink("")).toBeNull();
  });

  it("returns null for null input", () => {
    expect(buildWaLink(null)).toBeNull();
  });
});
