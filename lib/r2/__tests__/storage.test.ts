// @vitest-environment node
// L-011 B10 — the browser uploads with a plain PUT, so the signed URL must not
// demand a checksum of a body the server never saw. Signing is local; no network.

import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  r2Config: () => ({ accountId: "acct", accessKeyId: "key", secretAccessKey: "secret" }),
}));

import { presignedPut } from "@/lib/r2/storage";

describe("presignedPut — L-011 B10", () => {
  it("signs the content length and no checksum", async () => {
    const url = new URL(await presignedPut("pub-bucket", "images/a_480w", "image/webp", 300, 5000));
    const params = [...url.searchParams.keys()].map((k) => k.toLowerCase());
    expect(params.filter((k) => k.includes("checksum"))).toEqual([]);
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
  });
});

describe("presignedPut — L-011: signing content-type", () => {
  const sign = async (options?: { signContentType?: boolean }) => {
    const url = new URL(await presignedPut("pub-bucket", "images/a_480w", "image/webp", 300, 5000, options));
    return {
      signed: url.searchParams.get("X-Amz-SignedHeaders")!.split(";"),
      checksums: [...url.searchParams.keys()].filter((k) => k.toLowerCase().includes("checksum")),
    };
  };

  it("signs content-type when asked", async () => {
    const { signed, checksums } = await sign({ signContentType: true });
    expect(signed).toEqual(["content-length", "content-type", "host"]);
    expect(checksums).toEqual([]);
  });

  it.each([undefined, {}, { signContentType: false }])("leaves it unsigned for %j", async (options) => {
    const { signed, checksums } = await sign(options);
    expect(signed).toEqual(["content-length", "host"]);
    expect(checksums).toEqual([]);
  });
});
