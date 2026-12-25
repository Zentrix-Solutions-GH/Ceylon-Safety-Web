// putObject must send x-amz-checksum-crc32 of the real body so R2 can detect
// corrupted transfers. Uses the real AWS SDK with a finalizeRequest middleware
// that captures the outgoing request and returns a minimal fake response —
// no network needed. lib/config is mocked; credentials are dummy (signing offline).

import { describe, it, expect, beforeEach } from "vitest";
import { vi } from "vitest";
import { S3Client } from "@aws-sdk/client-s3";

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

import { putObject, _setClientForTest } from "@/lib/r2/storage";

/** Build a fresh S3Client with a finalizeRequest middleware that captures the
 *  outgoing HTTP request and returns a minimal fake ok response. */
function makeCapturingClient(): { client: S3Client; getRequest: () => Record<string, Record<string, string>> | null } {
  let captured: Record<string, Record<string, string>> | null = null;
  const client = new S3Client({
    region: "auto",
    endpoint: "https://test-account-id.r2.cloudflarestorage.com",
    credentials: {
      accessKeyId: "test-id",
      secretAccessKey: "test-value",
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  client.middlewareStack.add(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    (next) => async (args) => {
      captured = args.request as Record<string, Record<string, string>>;
      // Return minimal metadata so the SDK does not throw
      return {
        output: {
          ETag: "test-etag",
          $metadata: {
            httpStatusCode: 200,
            requestId: "test-request-id",
            extendedRequestId: undefined,
            cfId: undefined,
            attempts: 1,
            totalRetryDelay: 0,
          },
        },
        response: {},
      };
    },
    { step: "finalizeRequest", name: "captureMiddleware", priority: "low" },
  );
  return { client, getRequest: () => captured };
}

const BUCKET = "test-bucket";
const KEY = "bank-slips/slip-001.pdf";

describe("putObject — checksum integrity", () => {
  beforeEach(() => {
    // Reset the shared client so the capturing client is used
    _setClientForTest(null);
  });

  it("sends the correct x-amz-checksum-crc32 for the body", async () => {
    const { client, getRequest } = makeCapturingClient();
    _setClientForTest(client);

    const body = new TextEncoder().encode("hello");
    await putObject(BUCKET, KEY, body, "application/pdf");

    const req = getRequest();
    expect(req).not.toBeNull();
    const headers = req!.headers as Record<string, string>;
    // CRC32("hello") = 0x3610a686, base64-encoded
    expect(headers["x-amz-checksum-crc32"]).toBe("NhCmhg==");
  });

  it("checksum value differs for a different body", async () => {
    const body1 = new Uint8Array([1, 2, 3]);
    const body2 = new Uint8Array([4, 5, 6]);

    const { client: c1, getRequest: getReq1 } = makeCapturingClient();
    _setClientForTest(c1);
    await putObject(BUCKET, KEY, body1, "application/pdf");
    const crc1 = (getReq1()!.headers as Record<string, string>)["x-amz-checksum-crc32"];

    const { client: c2, getRequest: getReq2 } = makeCapturingClient();
    _setClientForTest(c2);
    await putObject(BUCKET, KEY, body2, "application/pdf");
    const crc2 = (getReq2()!.headers as Record<string, string>)["x-amz-checksum-crc32"];

    expect(crc1).toBeDefined();
    expect(crc2).toBeDefined();
    expect(crc1).not.toBe(crc2);
  });
});
