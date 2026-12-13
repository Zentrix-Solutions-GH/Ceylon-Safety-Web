// @vitest-environment node
// Tests AC1: public/ads.txt exists and contains the google.com line
// Note: HTTP 200 verification is e2e (S-120). This tests file content.

import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

describe("public/ads.txt", () => {
  const filePath = path.resolve(process.cwd(), "public/ads.txt");

  it("exists at public/ads.txt", () => {
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it("contains a google.com DIRECT line matching the required format", () => {
    const content = fs.readFileSync(filePath, "utf-8");
    const lines = content.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const hasGoogleLine = lines.some((line) =>
      /^google\.com, pub-\d+, DIRECT, f08c47fec0942fa0$/.test(line)
    );
    expect(hasGoogleLine).toBe(true);
  });
});
