import { describe, it, expect } from "vitest";
import { maxBytesForWidth } from "@/lib/media/variantCaps";

describe("maxBytesForWidth", () => {
  it.each([
    [1, 120],
    [300, 120],
    [480, 120],
    [481, 400],
    [1200, 400],
  ])("width %i is capped at %i KB", (width, kb) => {
    expect(maxBytesForWidth(width)).toBe(kb * 1024);
  });
});
