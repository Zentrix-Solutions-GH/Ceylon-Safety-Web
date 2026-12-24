import { describe, it, expect } from "vitest";

import { formatCount } from "@/lib/utils/price";

describe("formatCount", () => {
  it("groups thousands and adds no decimals", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(1284)).toBe("1,284");
    expect(formatCount(1234567)).toBe((1234567).toLocaleString("en-LK"));
  });
});
