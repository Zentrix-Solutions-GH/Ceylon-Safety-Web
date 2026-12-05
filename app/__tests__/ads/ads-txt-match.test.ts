// @vitest-environment node
// Tests for adsTxtMatchesClientId() from lib/settings/ads-txt.ts
// Written in RED — will fail until implementation exists.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

// Mock fs module
const mockReadFileSync = vi.fn();
vi.mock("fs", () => ({
  readFileSync: mockReadFileSync,
  default: { readFileSync: mockReadFileSync },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("adsTxtMatchesClientId()", () => {
  it("AC4: pub id in ads.txt matches clientId → 'match'", async () => {
    mockReadFileSync.mockReturnValue(
      "google.com, pub-1234567890, DIRECT, f08c47fec0942fa0\n"
    );
    const { adsTxtMatchesClientId } = await import("@/lib/settings/ads-txt");
    const result = adsTxtMatchesClientId("ca-pub-1234567890");
    expect(result).toBe("match");
  });

  it("AC4: pub id in ads.txt does NOT match clientId → 'mismatch'", async () => {
    mockReadFileSync.mockReturnValue(
      "google.com, pub-9999999999, DIRECT, f08c47fec0942fa0\n"
    );
    const { adsTxtMatchesClientId } = await import("@/lib/settings/ads-txt");
    const result = adsTxtMatchesClientId("ca-pub-1234567890");
    expect(result).toBe("mismatch");
  });

  it("AC4: file exists but is empty → 'file-empty'", async () => {
    mockReadFileSync.mockReturnValue("");
    const { adsTxtMatchesClientId } = await import("@/lib/settings/ads-txt");
    const result = adsTxtMatchesClientId("ca-pub-1234567890");
    expect(result).toBe("file-empty");
  });

  it("EC5: file missing (readFileSync throws ENOENT) → 'file-empty'", async () => {
    const err = Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    mockReadFileSync.mockImplementation(() => { throw err; });
    const { adsTxtMatchesClientId } = await import("@/lib/settings/ads-txt");
    const result = adsTxtMatchesClientId("ca-pub-1234567890");
    expect(result).toBe("file-empty");
  });
});
