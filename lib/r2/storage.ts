import "server-only";

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Config } from "@/lib/config";

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

let _client: S3Client | null = null;

function getClient(): S3Client {
  const cfg = r2Config();
  if (!cfg) throw new Error("[r2] R2 environment variables not configured");
  if (!_client) {
    _client = new S3Client({
      region: "auto",
      // The default signs a CRC32 of an empty body into presigned PUT URLs,
      // which R2 then rejects when the browser sends the real file.
      requestChecksumCalculation: "WHEN_REQUIRED",
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return _client;
}

// Exposed for tests to inject a mock client. Guard prevents accidental use in production.
export function _setClientForTest(client: S3Client | null): void {
  if (process.env.NODE_ENV === "production") return;
  _client = client;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const PRESIGN_TTL_SECONDS = 300; // 5 minutes

/** Generate a short-lived signed URL for a private GET (bank slip view, AC2 of S-084). */
export async function presignedGet(
  bucket: string,
  key: string,
  ttlSeconds = 60,
  overrides?: { responseContentDisposition?: string },
): Promise<string> {
  const client = getClient();
  const cmd = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ...(overrides?.responseContentDisposition
      ? { ResponseContentDisposition: overrides.responseContentDisposition }
      : {}),
  });
  return getSignedUrl(client, cmd, { expiresIn: ttlSeconds });
}

export async function presignedPut(
  bucket: string,
  key: string,
  mimeType: string,
  ttlSeconds = PRESIGN_TTL_SECONDS,
  maxBytes?: number,
  // Opt-in: the uploader must then send exactly this Content-Type, or R2 refuses.
  options?: { signContentType?: boolean }
): Promise<string> {
  const client = getClient();
  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: mimeType,
    ...(maxBytes !== undefined ? { ContentLength: maxBytes } : {}),
  });
  return getSignedUrl(client, cmd, {
    expiresIn: ttlSeconds,
    ...(options?.signContentType ? { signableHeaders: new Set(["content-type"]) } : {}),
  });
}

/** Read the first `maxBytes` bytes of an R2 object. Returns null on any error. */
export async function getObjectBytes(
  bucket: string,
  key: string,
  maxBytes: number
): Promise<Uint8Array | null> {
  try {
    const client = getClient();
    const cmd = new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      Range: `bytes=0-${maxBytes - 1}`,
    });
    const res = await client.send(cmd);
    if (!res.Body) return null;
    // ReadableStream (Node.js) → Uint8Array
    const chunks: Uint8Array[] = [];
    const reader = res.Body.transformToWebStream().getReader();
    let done = false;
    while (!done) {
      const { value, done: d } = await reader.read();
      if (value) chunks.push(value);
      done = d;
    }
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { out.set(c, offset); offset += c.length; }
    return out;
  } catch {
    return null;
  }
}

/** Upload bytes directly from the server (bank slips go through the server, not presigned URLs). */
export async function putObject(
  bucket: string,
  key: string,
  body: Uint8Array,
  mimeType: string,
): Promise<void> {
  const client = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: mimeType,
      ContentLength: body.byteLength,
      // Opt in to CRC32 integrity check on the real body (the client-level
      // WHEN_REQUIRED suppresses it on presigned URLs; this restores it here).
      ChecksumAlgorithm: "CRC32",
    }),
  );
}

export async function deleteObject(bucket: string, key: string): Promise<void> {
  const client = getClient();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** Returns object metadata or null if the object does not exist (NoSuchKey / 404).
 *  Throws for all other errors (network, 5xx) so callers can distinguish a missing
 *  object from a transient R2 failure. */
/** Stream an entire R2 object as a Web ReadableStream. Returns null when the object does not exist. */
export async function getObjectStream(
  bucket: string,
  key: string
): Promise<ReadableStream<Uint8Array> | null> {
  try {
    const client = getClient();
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    return res.Body.transformToWebStream() as ReadableStream<Uint8Array>;
  } catch (err: unknown) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === "NoSuchKey" || e.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

export async function headObject(
  bucket: string,
  key: string
): Promise<{ contentLength: number } | null> {
  try {
    const client = getClient();
    const res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { contentLength: res.ContentLength ?? 0 };
  } catch (err: unknown) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === "NoSuchKey" || e.$metadata?.httpStatusCode === 404) {
      return null; // object does not exist
    }
    throw err; // transient error — let caller handle (EC4)
  }
}
