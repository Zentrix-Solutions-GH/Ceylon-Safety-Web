// L-008: these actions are callable from the browser, so their arguments are checked at runtime.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({ requireStaff: vi.fn(), writeDenied: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: m.requireStaff }));
vi.mock("@/lib/audit/index", () => ({ writeDenied: m.writeDenied, writeAuditRow: vi.fn() }));
vi.mock("@/lib/ratelimit/index", () => ({ checkAdminWriteLimit: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("@/lib/config", () => ({ r2Config: () => ({}), PPTX_MAX_BYTES: 1, PREVIEW_MAX_BYTES: 1 }));
vi.mock("@/lib/r2/storage", () => ({
  presignedPut: vi.fn(), headObject: vi.fn(), getObjectBytes: vi.fn(), deleteObject: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: () => ({ from: m.from }) }));

import { startDocumentFileUpload, completeDocumentFileUpload } from "@/lib/documents/upload";
import { countArticleRefs } from "@/lib/articles/countArticleRefs";

type AnyFn = (...a: unknown[]) => Promise<unknown>;
const start = startDocumentFileUpload as unknown as AnyFn;
const complete = completeDocumentFileUpload as unknown as AnyFn;
const count = countArticleRefs as unknown as AnyFn;

const ID = "aaaa0001-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const valid = { documentId: ID, kind: "preview", language: "en", sortOrder: 1, format: "png", sizeBytes: 100 };
const invalidInput = { ok: false, code: "unknown", reason: "invalid_input" };

beforeEach(() => {
  vi.clearAllMocks();
  m.requireStaff.mockResolvedValue({ ok: true, user: { id: "staff-1" } });
  m.writeDenied.mockResolvedValue(undefined);
  const notFound = { single: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST116" } }) };
  m.from.mockReturnValue({ select: () => ({ eq: () => ({ is: () => notFound }) }) });
});

describe("startDocumentFileUpload input checks", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "x"],
    ["a non-UUID document id", { ...valid, documentId: "1" }],
    ["NaN size", { ...valid, sizeBytes: NaN }],
    ["infinite size", { ...valid, sizeBytes: Infinity }],
    ["string size", { ...valid, sizeBytes: "abc" }],
    ["negative size", { ...valid, sizeBytes: -1 }],
    ["fractional size", { ...valid, sizeBytes: 1.5 }],
    ["size beyond the safe integer range", { ...valid, sizeBytes: 1e300 }],
    ["fractional sort order", { ...valid, sortOrder: 1.5 }],
    ["NaN sort order", { ...valid, sortOrder: NaN }],
  ])("rejects %s without touching the database", async (_name, input) => {
    await expect(start(input)).resolves.toEqual(invalidInput);
    expect(m.from).not.toHaveBeenCalled();
  });

  it("asks for documents.*", async () => {
    await start(valid);
    expect(m.requireStaff).toHaveBeenCalledWith("documents.*");
  });

  it("denies before validating", async () => {
    m.requireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    await expect(start(null)).resolves.toEqual({ ok: false, code: "not_allowed" });
  });

  it("still answers file_type for an unsupported format", async () => {
    await expect(start({ ...valid, format: "exe" })).resolves.toEqual({
      ok: false, code: "validation_failed", reason: "file_type",
    });
  });

  it("lets valid input through to the document lookup", async () => {
    await expect(start(valid)).resolves.toEqual({ ok: false, code: "not_found" });
    expect(m.from).toHaveBeenCalledWith("documents");
  });
});

// Seeded rows, including the courses created by a migration, use this ID form.
describe("seeded IDs are accepted", () => {
  const SEEDED = "02000056-0000-0000-0000-000000000001";

  it("startDocumentFileUpload reaches the document lookup", async () => {
    await start({ ...valid, documentId: SEEDED });
    expect(m.from).toHaveBeenCalledWith("documents");
  });

  it("completeDocumentFileUpload reaches the file lookup", async () => {
    m.from.mockReturnValue({
      select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST116" } }) }) }),
    });
    await complete(SEEDED);
    expect(m.from).toHaveBeenCalledWith("document_files");
  });

  it("countArticleRefs returns the count", async () => {
    const is = vi.fn().mockResolvedValue({ count: 2, error: null });
    m.from.mockReturnValue({ select: () => ({ eq: () => ({ eq: () => ({ is }) }) }) });
    await expect(count("course", SEEDED)).resolves.toEqual({ ok: true, count: 2 });
  });
});

describe("completeDocumentFileUpload input checks", () => {
  it.each([["null", null], ["undefined", undefined], ["a non-UUID", "1"], ["an object", { id: ID }]])(
    "answers not_found for %s without touching the database",
    async (_name, id) => {
      await expect(complete(id)).resolves.toEqual({ ok: false, code: "not_found" });
      expect(m.from).not.toHaveBeenCalled();
    },
  );
});

describe("countArticleRefs input checks", () => {
  it.each([
    ["an unknown kind", ["user", ID]],
    ["a missing kind", [undefined, ID]],
    ["a non-UUID id", ["document", "1"]],
    ["a missing id", ["document", undefined]],
  ])("rejects %s without touching the database", async (_name, args) => {
    await expect(count(...args)).resolves.toEqual({ ok: false, code: "unknown" });
    expect(m.from).not.toHaveBeenCalled();
  });
});
