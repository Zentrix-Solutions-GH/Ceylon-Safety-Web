// B1: presignedPut must not carry x-amz-checksum-crc32 or x-amz-sdk-checksum-algorithm.
// Uses the real AWS SDK with dummy credentials — signing is offline, no network.
// Only lib/config is mocked (r2Config returns dummy values).

import { describe, it, expect, beforeEach } from "vitest";
import { vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  r2Config: () => ({
    accountId: "test-account-id",
    accessKeyId: "test-id",
    secretAccessKey: "test-value",
    bucket: "test-bucket",
    publicBucket: "test-public-bucket",
  }),
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));

import { presignedPut, _setClientForTest } from "@/lib/r2/storage";

const BUCKET = "test-bucket";
const KEY = "documents/en/test-doc.pptx";

describe("presignedPut — B1: no CRC32 checksum headers in URL", () => {
  beforeEach(() => {
    // Reset to null so a fresh client is built from the mocked config
    _setClientForTest(null);
  });

  it("generates a URL without x-amz-checksum-crc32 query param", async () => {
    const url = await presignedPut(BUCKET, KEY, "application/vnd.ms-powerpoint");
    expect(url).not.toContain("x-amz-checksum-crc32");
  });

  it("generates a URL without x-amz-sdk-checksum-algorithm query param", async () => {
    const url = await presignedPut(BUCKET, KEY, "application/vnd.ms-powerpoint");
    expect(url).not.toContain("x-amz-sdk-checksum-algorithm");
  });

  it("URL points at the correct bucket and key", async () => {
    const url = await presignedPut(BUCKET, KEY, "application/vnd.ms-powerpoint");
    // The URL must contain the bucket in the path or hostname and the full key
    expect(url).toContain(BUCKET);
    expect(url).toContain(encodeURIComponent(KEY).replace(/%2F/g, "/"));
  });

  it("URL contains the expected expiry (300 s = default)", async () => {
    const url = await presignedPut(BUCKET, KEY, "application/vnd.ms-powerpoint");
    // AWS presigner encodes expiry as X-Amz-Expires
    expect(url).toContain("X-Amz-Expires=300");
  });

  it("URL contains a custom TTL when specified", async () => {
    const url = await presignedPut(BUCKET, KEY, "application/vnd.ms-powerpoint", 60);
    expect(url).toContain("X-Amz-Expires=60");
  });
});
