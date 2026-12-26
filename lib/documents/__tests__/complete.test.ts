// S-070 AC3, EC2, EC8, EC9, EC10, EC11: completeDocumentFileUpload — real-type check,
// size, checksum, role re-check. Unit tests with R2 mock.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
  r2Config: vi.fn(() => ({
    accountId: "acct", accessKeyId: "ak", secretAccessKey: "sk",
    bucketPublic: "pub", bucketPrivate: "priv", publicMediaBaseUrl: "https://cdn.test",
  })),
  PPTX_MAX_BYTES: 100 * 1024 * 1024,
  PREVIEW_MAX_BYTES: 10 * 1024 * 1024,
}));

vi.mock("@/lib/r2/storage", () => ({
  presignedPut: vi.fn(),
  headObject: vi.fn(),
  getObjectBytes: vi.fn(),
  deleteObject: vi.fn(),
}));

const mockFrom = vi.fn();
const mockRpc = vi.fn().mockResolvedValue({ error: null });
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(() => ({ from: mockFrom, rpc: mockRpc })),
}));

vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn().mockResolvedValue({
    ok: true,
    user: { id: "actor-uuid-0001", claimedRole: "admin" },
  }),
}));

vi.mock("@/lib/audit/index", () => ({
  writeAuditRow: vi.fn().mockResolvedValue(undefined),
  writeDenied: vi.fn().mockResolvedValue(undefined),
}));

const mockAlert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/alerts/owner-alert", () => ({ sendOwnerAlert: mockAlert }));
beforeEach(() => mockAlert.mockResolvedValue(undefined));

import { completeDocumentFileUpload } from "@/lib/documents/upload";
import { requireStaff } from "@/lib/auth/server";
import { writeAuditRow } from "@/lib/audit/index";
import { headObject, getObjectBytes, deleteObject } from "@/lib/r2/storage";

const mockHeadObject = vi.mocked(headObject);
const mockGetObjectBytes = vi.mocked(getObjectBytes);
const mockDeleteObject = vi.mocked(deleteObject);

// Magic bytes
const PPTX_MAGIC = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]);
const PDF_MAGIC  = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x00]);
const PNG_MAGIC  = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_MAGIC  = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const EXE_MAGIC  = new Uint8Array([0x4d, 0x5a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

const FILE_ID = "33333333-3333-4333-8333-333333333333";
const KEY = "documents/doc1/en/v1/file.pptx";


function setupPendingRow(kind: "full" | "preview", format: string, key: string = KEY) {
  const rowData = {
    id: FILE_ID, document_id: "doc1", kind, language: "en",
    sort_order: 1, format, file_key: key, status: "pending", is_current: false, version: 1,
  };
  const updateChain = { eq: vi.fn().mockResolvedValue({ error: null }) };
  mockFrom.mockReturnValue({
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: rowData, error: null }),
      }),
    }),
    update: vi.fn().mockReturnValue(updateChain),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRpc.mockResolvedValue({ error: null });
});

describe("completeDocumentFileUpload — AC3 real-type check", () => {
  it("full/pptx: accepts ZIP magic bytes, marks ready", async () => {
    setupPendingRow("full", "pptx");
    mockHeadObject.mockResolvedValue({ contentLength: 5_000_000 });
    mockGetObjectBytes.mockResolvedValue(PPTX_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(true);
  });

  it("preview/pdf: accepts %PDF magic bytes, marks ready", async () => {
    setupPendingRow("preview", "pdf", "previews/doc1/en/1/prev.pdf");
    mockHeadObject.mockResolvedValue({ contentLength: 2_000_000 });
    mockGetObjectBytes.mockResolvedValue(PDF_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(true);
  });

  it("preview/png: accepts PNG magic bytes", async () => {
    setupPendingRow("preview", "png", "previews/doc1/en/1/prev.png");
    mockHeadObject.mockResolvedValue({ contentLength: 500_000 });
    mockGetObjectBytes.mockResolvedValue(PNG_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(true);
  });

  it("preview/jpg: accepts FF D8 magic bytes", async () => {
    setupPendingRow("preview", "jpg", "previews/doc1/en/1/prev.jpg");
    mockHeadObject.mockResolvedValue({ contentLength: 500_000 });
    mockGetObjectBytes.mockResolvedValue(JPG_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(true);
  });

  it("EC2: .exe renamed to .pptx — real-type check rejects, marks upload_failed, deletes object", async () => {
    setupPendingRow("full", "pptx");
    mockHeadObject.mockResolvedValue({ contentLength: 5_000_000 });
    mockGetObjectBytes.mockResolvedValue(EXE_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation_failed");
    if (result.code !== "validation_failed") return;
    expect(result.reason).toBe("file_type");
    expect(mockDeleteObject).toHaveBeenCalled();
  });
});

describe("completeDocumentFileUpload — EC8 size", () => {
  it("zero-byte file is rejected with file_type (edge: empty file is not valid)", async () => {
    setupPendingRow("full", "pptx");
    mockHeadObject.mockResolvedValue({ contentLength: 0 });
    mockGetObjectBytes.mockResolvedValue(PPTX_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation_failed");
    if (result.code !== "validation_failed") return;
    expect(result.reason).toBe("file_type");
  });

  it("file just over pptx limit is rejected with file_too_large", async () => {
    setupPendingRow("full", "pptx");
    mockHeadObject.mockResolvedValue({ contentLength: 100 * 1024 * 1024 + 1 });
    mockGetObjectBytes.mockResolvedValue(PPTX_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation_failed");
    if (result.code !== "validation_failed") return;
    expect(result.reason).toBe("file_too_large");
    expect(mockDeleteObject).toHaveBeenCalled();
  });

  it("preview file just over preview limit is rejected", async () => {
    setupPendingRow("preview", "png", "previews/doc1/en/1/prev.png");
    mockHeadObject.mockResolvedValue({ contentLength: 10 * 1024 * 1024 + 1 });
    mockGetObjectBytes.mockResolvedValue(PNG_MAGIC);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation_failed");
    if (result.code !== "validation_failed") return;
    expect(result.reason).toBe("file_too_large");
  });
});

describe("completeDocumentFileUpload — EC9, EC10, EC11", () => {
  it("EC9: role removed mid-upload returns not_allowed", async () => {
    vi.mocked(requireStaff).mockResolvedValueOnce({ ok: false, code: "not_allowed" });
    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("not_allowed");
  });

  it("EC10: R2 object absent (headObject returns null) → upload_failed", async () => {
    setupPendingRow("full", "pptx");
    mockHeadObject.mockResolvedValue(null);

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("upload_failed");
  });

  it("R2 full-file read returns null after magic-byte check passes → upload_failed (P0 fix)", async () => {
    setupPendingRow("full", "pptx");
    mockHeadObject.mockResolvedValue({ contentLength: 5_000_000 });
    // Magic bytes pass, but the full-file read fails
    mockGetObjectBytes
      .mockResolvedValueOnce(PPTX_MAGIC) // 8-byte magic read
      .mockResolvedValueOnce(null);       // full-file read returns null

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("upload_failed");
    // Object should NOT be deleted (the file is physically there; it was a read error)
    // Row should be marked failed
    expect(mockDeleteObject).not.toHaveBeenCalled();
  });

  it("EC11: row already upload_failed → upload_failed without touching R2", async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: {
              id: FILE_ID, document_id: "doc1", kind: "full", language: "en",
              sort_order: 1, format: "pptx", file_key: KEY,
              status: "upload_failed", is_current: false, version: 1,
            },
            error: null,
          }),
        }),
      }),
    });

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("upload_failed");
    // must not hit R2 at all
    expect(mockHeadObject).not.toHaveBeenCalled();
    expect(mockGetObjectBytes).not.toHaveBeenCalled();
  });

  it("EC11: row already ready → upload_failed, no duplicate version", async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: {
              id: FILE_ID, document_id: "doc1", kind: "full", language: "en",
              sort_order: 1, format: "pptx", file_key: KEY,
              status: "ready", is_current: true, version: 1,
            },
            error: null,
          }),
        }),
      }),
    });

    const result = await completeDocumentFileUpload(FILE_ID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("upload_failed");
  });
});

// Admin panel design: replacing a language file of a published document alerts the owner.
describe("completeDocumentFileUpload — owner alert on a replaced file", () => {
  function setup(kind: "full" | "preview", doc: { data: unknown; error?: unknown }) {
    setupPendingRow(kind, kind === "full" ? "pptx" : "png");
    const files = mockFrom.getMockImplementation()!;
    mockFrom.mockImplementation((table: string) =>
      table === "documents"
        ? { select: () => ({ eq: () => ({ single: async () => ({ error: null, ...doc }) }) }) }
        : files(table));
    mockHeadObject.mockResolvedValue({ contentLength: 1000 });
    mockGetObjectBytes.mockResolvedValue(kind === "full" ? PPTX_MAGIC : PNG_MAGIC);
  }
  const published = { data: { title: "Fire Checklist", status: "published" } };

  it("alerts when a PowerPoint of a published document is replaced", async () => {
    setup("full", published);
    expect((await completeDocumentFileUpload(FILE_ID)).ok).toBe(true);
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockAlert).toHaveBeenCalledWith("document.language_file_replace", expect.objectContaining({
      auditRowId: `file-${FILE_ID}`,
      actorId: "actor-uuid-0001",
      field: "File of Fire Checklist (en)",
      oldValue: "previous file",
      newValue: "version 1",
    }));
  });

  it("alerts for a hidden document too: hiding first must not avoid the alert", async () => {
    setup("full", { data: { title: "T", status: "hidden" } });
    await completeDocumentFileUpload(FILE_ID);
    expect(mockAlert).toHaveBeenCalledTimes(1);
  });

  it("still alerts when the audit row cannot be written, because the file is already live", async () => {
    setup("full", published);
    vi.mocked(writeAuditRow).mockRejectedValueOnce(new Error("audit down"));
    await expect(completeDocumentFileUpload(FILE_ID)).rejects.toThrow("audit down");
    expect(mockAlert).toHaveBeenCalledTimes(1);
  });

  it("never puts the file key in the alert", async () => {
    setup("full", published);
    await completeDocumentFileUpload(FILE_ID);
    expect(JSON.stringify(mockAlert.mock.calls)).not.toContain(KEY);
  });

  it.each([
    ["a draft document", "full" as const, { data: { title: "T", status: "draft" } }],
    ["a preview image", "preview" as const, published],
  ])("sends nothing for %s", async (_name, kind, doc) => {
    setup(kind, doc);
    expect((await completeDocumentFileUpload(FILE_ID)).ok).toBe(true);
    expect(mockAlert).not.toHaveBeenCalled();
  });

  it("sends nothing when the new file was not activated", async () => {
    setup("full", published);
    mockRpc.mockResolvedValue({ error: { message: "db" } });
    expect((await completeDocumentFileUpload(FILE_ID)).ok).toBe(false);
    expect(mockAlert).not.toHaveBeenCalled();
  });

  it("alerts anyway when the document status cannot be read", async () => {
    setup("full", { data: null, error: { message: "db" } });
    expect((await completeDocumentFileUpload(FILE_ID)).ok).toBe(true);
    expect(mockAlert).toHaveBeenCalledTimes(1);
  });

  it("still reports success when the alert itself fails", async () => {
    setup("full", published);
    mockAlert.mockRejectedValueOnce(new Error("mail down"));
    expect((await completeDocumentFileUpload(FILE_ID)).ok).toBe(true);
  });

  it("asks for documents.*", async () => {
    vi.mocked(requireStaff).mockResolvedValueOnce({ ok: false, code: "not_allowed" });
    await completeDocumentFileUpload(FILE_ID);
    expect(requireStaff).toHaveBeenCalledWith("documents.*");
  });
});
