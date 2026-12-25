// L-008: DocumentEditPanels — AC3-AC6, EC1-EC4

import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  usePathname: () => "/admin/documents/doc-1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/admin/actions/document-edit", () => ({
  setDocumentStatus: vi.fn(),
  countArticleRefs: vi.fn(),
  changeDocumentPrice: vi.fn(),
  startDocumentFileUpload: vi.fn(),
  completeDocumentFileUpload: vi.fn(),
}));

vi.mock("@/lib/admin/actions/document-save", () => ({
  saveDocument: vi.fn(),
}));

vi.mock("@/hooks/useMediaUpload", () => ({
  useMediaUpload: vi.fn(() => ({
    status: "idle" as const,
    errorCode: null,
    upload: vi.fn(),
    retry: vi.fn(),
  })),
}));

vi.mock("@/lib/media/publicUrl", () => ({
  publicUrl: (key: string) => `https://cdn.test.example.com/${key}`,
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: { supportEmail: "support@example.com" },
}));

// ─── Import after mocks ───────────────────────────────────────────────────────

import {
  setDocumentStatus,
  countArticleRefs,
  changeDocumentPrice,
  startDocumentFileUpload,
  completeDocumentFileUpload,
} from "@/lib/admin/actions/document-edit";
import { saveDocument } from "@/lib/admin/actions/document-save";
import type {
  AdminDocument,
  SetDocumentStatusResult,
  ChangeDocumentPriceResult,
  StartUploadResult,
  UploadStatus,
} from "@/types/document";
import type { Category } from "@/types/article";

const mockSet = setDocumentStatus as ReturnType<typeof vi.fn>;
const mockCount = countArticleRefs as ReturnType<typeof vi.fn>;
const mockChange = changeDocumentPrice as ReturnType<typeof vi.fn>;
const mockStart = startDocumentFileUpload as ReturnType<typeof vi.fn>;
const mockComplete = completeDocumentFileUpload as ReturnType<typeof vi.fn>;
const mockSave = saveDocument as ReturnType<typeof vi.fn>;

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const CAT_ID = "11111111-1111-1111-8111-111111111111";
const DOC_ID = "aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaaaa";

const CATEGORIES: Category[] = [
  { id: CAT_ID, name: "Fire Safety", slug: "fire-safety" },
];

const FULL_SLOTS_DOC: AdminDocument = {
  id: DOC_ID,
  title: "Fire Safety Checklist",
  slug: "fire-safety-checklist",
  docKind: "checklist",
  categoryId: CAT_ID,
  categoryName: "Fire Safety",
  priceCents: 150000,
  status: "draft",
  languageSlots: [
    { language: "en", full: "ready", previews: ["ready", "missing", "missing"] },
    { language: "si", full: "ready", previews: ["ready", "missing", "missing"] },
    { language: "ta", full: "ready", previews: ["ready", "missing", "missing"] },
  ],
  updatedAt: "2026-11-01T00:00:00Z",
  createdAt: "2026-11-01T00:00:00Z",
  description: "A checklist.",
  coverImageKey: null,
  pageCount: 10,
  previewPages: 3,
  downloadCount: 0,
  purchaseCount: 0,
  seoTitle: null,
  seoDescription: null,
  publishedAt: null,
};

// Doc where en and si full slots are missing (for EC1 and upload tests)
const MISSING_EN_SI_DOC: AdminDocument = {
  ...FULL_SLOTS_DOC,
  languageSlots: [
    { language: "en", full: "missing", previews: ["missing", "missing", "missing"] },
    { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
    { language: "ta", full: "ready", previews: ["ready", "missing", "missing"] },
  ],
};

const MISSING_EN_DOC: AdminDocument = {
  ...FULL_SLOTS_DOC,
  languageSlots: [
    { language: "en", full: "missing", previews: ["missing", "missing", "missing"] },
    { language: "si", full: "ready", previews: ["ready", "missing", "missing"] },
    { language: "ta", full: "ready", previews: ["ready", "missing", "missing"] },
  ],
};

const PUBLISHED_DOC: AdminDocument = {
  ...FULL_SLOTS_DOC,
  status: "published",
  publishedAt: "2026-11-02T00:00:00Z",
};

function makePptxFile(name = "test.pptx"): File {
  const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  return new File([bytes], name, {
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
}

function makeJpegFile(name = "preview.jpg"): File {
  return new File(["jpeg"], name, { type: "image/jpeg" });
}

function makeXhrMock() {
  const xhr = {
    open: vi.fn(),
    send: vi.fn(),
    setRequestHeader: vi.fn(),
    abort: vi.fn(),
    upload: { addEventListener: vi.fn() },
    addEventListener: vi.fn(),
    status: 200,
  };
  let onload: (() => void) | undefined;
  xhr.addEventListener.mockImplementation((event: string, fn: () => void) => {
    if (event === "load") onload = fn;
  });
  return { xhr, getOnload: () => onload };
}

/** Extended XHR mock that also captures the upload progress listener. */
function makeXhrMockWithProgress() {
  const base = makeXhrMock();
  let onProgress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | undefined;
  base.xhr.upload.addEventListener.mockImplementation((event: string, fn: typeof onProgress) => {
    if (event === "progress") onProgress = fn;
  });
  return {
    ...base,
    fireProgress(loaded: number, total: number) {
      onProgress?.({ lengthComputable: true, loaded, total });
    },
  };
}

// ─── Render helper ────────────────────────────────────────────────────────────

async function renderPanels(doc: AdminDocument = FULL_SLOTS_DOC) {
  const { DocumentEditPanels } = await import("../DocumentEditPanels");
  return render(<DocumentEditPanels document={doc} categories={CATEGORIES} />);
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ─── AC3: missing languages listed ────────────────────────────────────────────

describe("DocumentEditPanels — AC3: missing languages sentence and language name", () => {
  it("shows the files_missing sentence AND English in the error list (not just the section heading)", async () => {
    const user = userEvent.setup();
    mockSet.mockResolvedValue({
      ok: false,
      code: "validation_failed",
      reason: "files_missing",
      missing: ["full:en"],
    } satisfies SetDocumentStatusResult);

    await renderPanels(MISSING_EN_DOC);
    await user.click(screen.getByRole("button", { name: "Publish" }));

    // The sentence must appear
    expect(
      await screen.findByText("Upload all three language files and the preview first.")
    ).toBeInTheDocument();

    // "English" appears at least twice: section heading AND error list item
    const allEnglish = await screen.findAllByText("English");
    expect(allEnglish.length).toBeGreaterThanOrEqual(2);
  });
});

// ─── AC4: hide confirmation ────────────────────────────────────────────────────

describe("DocumentEditPanels — AC4: hide asks confirmation when count > 0", () => {
  it("shows confirm dialog when article ref count > 0", async () => {
    const user = userEvent.setup();
    mockCount.mockResolvedValue({ ok: true, count: 3 });

    await renderPanels(PUBLISHED_DOC);
    await user.click(screen.getByRole("button", { name: "Hide" }));

    expect(await screen.findByText(/Used in 3 articles/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Hide document" })).toBeInTheDocument();
    expect(mockSet).not.toHaveBeenCalled();
  });
});

describe("DocumentEditPanels — AC4: hide proceeds directly when count is 0", () => {
  it("hides immediately without confirmation when no article refs", async () => {
    const user = userEvent.setup();
    mockCount.mockResolvedValue({ ok: true, count: 0 });
    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-02T00:00:00Z",
    } satisfies SetDocumentStatusResult);

    await renderPanels(PUBLISHED_DOC);
    await user.click(screen.getByRole("button", { name: "Hide" }));

    await waitFor(() => expect(mockSet).toHaveBeenCalledWith(DOC_ID, "hide", "2026-11-01T00:00:00Z"));
    expect(screen.queryByText(/Used in/)).not.toBeInTheDocument();
  });
});

// ─── AC5: price change updates displayed price without reload ──────────────────

describe("DocumentEditPanels — AC5: successful price change updates displayed price", () => {
  it("shows new price in the price control and removes old price after a successful change", async () => {
    const user = userEvent.setup();
    mockChange.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      newPriceCents: 200000,
      updatedAt: "2026-11-02T00:00:00Z",
    } satisfies ChangeDocumentPriceResult);

    await renderPanels();

    // Open price dialog
    await user.click(screen.getByRole("button", { name: "Change price" }));
    const input = screen.getByPlaceholderText("Enter new price in LKR");
    await user.tripleClick(input);
    await user.type(input, "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    // Dialog closed
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );

    // New price (LKR 2,000) shown; old price (LKR 1,500) gone
    expect(screen.getByText(/2,000/)).toBeInTheDocument();
    expect(screen.queryByText(/1,500/)).not.toBeInTheDocument();
  });
});

// ─── AC6: updatedAt chaining ──────────────────────────────────────────────────

describe("DocumentEditPanels — AC6: price change updatedAt flows into next publish", () => {
  it("after price change dialog closes, publish sends the new updatedAt", async () => {
    const user = userEvent.setup();
    const newUpdatedAt = "2026-11-03T00:00:00Z";

    mockChange.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      newPriceCents: 200000,
      updatedAt: newUpdatedAt,
    } satisfies ChangeDocumentPriceResult);

    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-04T00:00:00Z",
    } satisfies SetDocumentStatusResult);

    await renderPanels();

    // 1. Change price — wait for dialog to close (visible result)
    await user.click(screen.getByRole("button", { name: "Change price" }));
    const priceInput = screen.getByPlaceholderText("Enter new price in LKR");
    await user.tripleClick(priceInput);
    await user.type(priceInput, "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // 2. Publish — must send the new updatedAt
    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() =>
      expect(mockSet).toHaveBeenCalledWith(DOC_ID, "publish", newUpdatedAt)
    );
  });
});

describe("DocumentEditPanels — AC6: publish updatedAt flows into next price change", () => {
  it("after publish succeeds (Hide button appears), price change sends the publish updatedAt", async () => {
    const user = userEvent.setup();
    const publishUpdatedAt = "2026-11-05T00:00:00Z";

    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: publishUpdatedAt,
    } satisfies SetDocumentStatusResult);

    mockChange.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      newPriceCents: 200000,
      updatedAt: "2026-11-06T00:00:00Z",
    } satisfies ChangeDocumentPriceResult);

    await renderPanels();

    // 1. Publish — wait until Hide button appears (status changed visibly)
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument());

    // 2. Open price dialog — clear input, then type new price
    await user.click(screen.getByRole("button", { name: "Change price" }));
    const priceInput = screen.getByPlaceholderText("Enter new price in LKR");
    await user.tripleClick(priceInput);
    await user.clear(priceInput);
    await user.type(priceInput, "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    await waitFor(() =>
      expect(mockChange).toHaveBeenCalledWith(
        expect.objectContaining({ updatedAt: publishUpdatedAt })
      )
    );
  });
});

describe("DocumentEditPanels — AC6: form save updatedAt flows into next publish", () => {
  it("after save button re-enables, publish sends the updatedAt from saveDocument", async () => {
    const user = userEvent.setup();
    const saveUpdatedAt = "2026-11-07T00:00:00Z";

    mockSave.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      slug: "fire-safety-checklist",
      updatedAt: saveUpdatedAt,
    });

    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-08T00:00:00Z",
    } satisfies SetDocumentStatusResult);

    await renderPanels();

    // 1. Save — wait for button to re-enable (not "Saving…")
    await user.click(screen.getByRole("button", { name: "Save document" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save document" })).not.toBeDisabled()
    );

    // 2. Publish — must send saveUpdatedAt
    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() =>
      expect(mockSet).toHaveBeenCalledWith(DOC_ID, "publish", saveUpdatedAt)
    );
  });
});

describe("DocumentEditPanels — AC6: publish updatedAt flows into next Save document", () => {
  it("after publish succeeds, saveDocument receives the updatedAt returned by publish", async () => {
    const user = userEvent.setup();
    const publishUpdatedAt = "2026-11-09T00:00:00Z";

    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: publishUpdatedAt,
    } satisfies SetDocumentStatusResult);

    mockSave.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      slug: "fire-safety-checklist",
      updatedAt: "2026-11-10T00:00:00Z",
    });

    await renderPanels();

    // 1. Publish — wait for Hide button (visible result)
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument());

    // 2. Save — saveDocument must include the publish updatedAt
    await user.click(screen.getByRole("button", { name: "Save document" }));

    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith(
        expect.objectContaining({ updatedAt: publishUpdatedAt })
      )
    );
  });
});

describe("DocumentEditPanels — AC6: price change updatedAt flows into next Save document", () => {
  it("after price change succeeds, saveDocument receives the updatedAt returned by the price action", async () => {
    const user = userEvent.setup();
    const priceUpdatedAt = "2026-11-11T00:00:00Z";

    mockChange.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      newPriceCents: 200000,
      updatedAt: priceUpdatedAt,
    } satisfies ChangeDocumentPriceResult);

    mockSave.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      slug: "fire-safety-checklist",
      updatedAt: "2026-11-12T00:00:00Z",
    });

    await renderPanels();

    // 1. Change price — wait for dialog to close
    await user.click(screen.getByRole("button", { name: "Change price" }));
    const priceInput = screen.getByPlaceholderText("Enter new price in LKR");
    await user.tripleClick(priceInput);
    await user.type(priceInput, "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // 2. Save — saveDocument must include the price updatedAt
    await user.click(screen.getByRole("button", { name: "Save document" }));

    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith(
        expect.objectContaining({ updatedAt: priceUpdatedAt })
      )
    );
  });
});

describe("DocumentEditPanels — AC6: version_conflict shows canonical message", () => {
  it("shows the version conflict message when setDocumentStatus returns version_conflict", async () => {
    const user = userEvent.setup();
    mockSet.mockResolvedValue({
      ok: false,
      code: "version_conflict",
    } satisfies SetDocumentStatusResult);

    await renderPanels();
    await user.click(screen.getByRole("button", { name: "Publish" }));

    expect(
      await screen.findByText(
        "Someone else changed this while you were editing. Reload to see their changes. Your text is kept."
      )
    ).toBeInTheDocument();
  });
});

describe("DocumentEditPanels — AC6: price change version_conflict shows canonical message and price unchanged", () => {
  it("shows version_conflict message and leaves the price shown unchanged", async () => {
    const user = userEvent.setup();
    mockChange.mockResolvedValue({
      ok: false,
      code: "version_conflict",
    } satisfies ChangeDocumentPriceResult);

    await renderPanels();

    await user.click(screen.getByRole("button", { name: "Change price" }));
    const priceInput = screen.getByPlaceholderText("Enter new price in LKR");
    await user.tripleClick(priceInput);
    await user.type(priceInput, "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    // Dialog closed
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Version conflict message shown
    expect(
      screen.getByText(
        "Someone else changed this while you were editing. Reload to see their changes. Your text is kept."
      )
    ).toBeInTheDocument();

    // Old price still shown (1,500 LKR), not 2,000
    expect(screen.getByText(/1,500/)).toBeInTheDocument();
    expect(screen.queryByText(/2,000/)).not.toBeInTheDocument();
  });
});

describe("DocumentEditPanels — AC6: file upload does not change updatedAt", () => {
  it("after a file upload becomes Ready, publish still sends the original updatedAt", async () => {
    const user = userEvent.setup();
    const { xhr, getOnload } = makeXhrMock();
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhr));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-123", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({ ok: true, fileId: "file-123", status: "ready" } satisfies UploadStatus);

    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-09T00:00:00Z",
    } satisfies SetDocumentStatusResult);

    const { container } = await renderPanels(MISSING_EN_DOC);

    // Find en full slot input within the lang-en section
    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    expect(enSection).toBeTruthy();
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;
    expect(enFullInput).toBeTruthy();

    await user.upload(enFullInput, makePptxFile());

    const onload = getOnload();
    expect(onload).toBeDefined();
    onload!();

    // Wait for the slot to become Ready
    await waitFor(() =>
      expect(within(enSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );

    // Publish — must still use original updatedAt (upload does not change it)
    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() =>
      expect(mockSet).toHaveBeenCalledWith(DOC_ID, "publish", "2026-11-01T00:00:00Z")
    );
  });
});

// ─── EC1: two uploads in different languages both end Ready ───────────────────

describe("DocumentEditPanels — EC1: two uploads in different languages, en completes first", () => {
  it("both en and si full slots show Ready when uploads complete (en first)", async () => {
    const user = userEvent.setup();
    const mock1 = makeXhrMock();
    const mock2 = makeXhrMock();
    let call = 0;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => call++ === 0 ? mock1.xhr : mock2.xhr));

    mockStart
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "f-en", uploadUrl: "https://r2.example.com/en" } } satisfies StartUploadResult)
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "f-si", uploadUrl: "https://r2.example.com/si" } } satisfies StartUploadResult);

    mockComplete
      .mockResolvedValueOnce({ ok: true, fileId: "f-en", status: "ready" } satisfies UploadStatus)
      .mockResolvedValueOnce({ ok: true, fileId: "f-si", status: "ready" } satisfies UploadStatus);

    const { container } = await renderPanels(MISSING_EN_SI_DOC);

    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const siSection = container.querySelector('[aria-labelledby="lang-si"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;
    const siFullInput = siSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;

    await user.upload(enFullInput, makePptxFile("en.pptx"));
    await user.upload(siFullInput, makePptxFile("si.pptx"));

    // Both in Uploading state
    await waitFor(() =>
      expect(screen.getAllByText(/Uploading/).length).toBeGreaterThanOrEqual(2)
    );

    // Complete en first, then si
    const onload1 = mock1.getOnload();
    const onload2 = mock2.getOnload();
    expect(onload1).toBeDefined();
    expect(onload2).toBeDefined();
    onload1!();
    onload2!();

    // Both should show Ready
    await waitFor(() =>
      expect(within(enSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );
    await waitFor(() =>
      expect(within(siSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );
  });
});

describe("DocumentEditPanels — EC1: two uploads in different languages, si completes first", () => {
  it("both en and si full slots show Ready when uploads complete (si first)", async () => {
    const user = userEvent.setup();
    const mock1 = makeXhrMock();
    const mock2 = makeXhrMock();
    let call = 0;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => call++ === 0 ? mock1.xhr : mock2.xhr));

    mockStart
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "f-en", uploadUrl: "https://r2.example.com/en" } } satisfies StartUploadResult)
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "f-si", uploadUrl: "https://r2.example.com/si" } } satisfies StartUploadResult);

    mockComplete
      .mockResolvedValueOnce({ ok: true, fileId: "f-si", status: "ready" } satisfies UploadStatus)
      .mockResolvedValueOnce({ ok: true, fileId: "f-en", status: "ready" } satisfies UploadStatus);

    const { container } = await renderPanels(MISSING_EN_SI_DOC);

    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const siSection = container.querySelector('[aria-labelledby="lang-si"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;
    const siFullInput = siSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;

    await user.upload(enFullInput, makePptxFile("en.pptx"));
    await user.upload(siFullInput, makePptxFile("si.pptx"));

    await waitFor(() =>
      expect(screen.getAllByText(/Uploading/).length).toBeGreaterThanOrEqual(2)
    );

    // Complete si first, then en (reverse order)
    const onload1 = mock1.getOnload();
    const onload2 = mock2.getOnload();
    expect(onload1).toBeDefined();
    expect(onload2).toBeDefined();
    onload2!(); // si completes
    onload1!(); // en completes

    // Both should show Ready — this is the bug: stale slots would cause one to be lost
    await waitFor(() =>
      expect(within(siSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );
    await waitFor(() =>
      expect(within(enSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );
  });
});

// ─── EC1: same-language uploads ───────────────────────────────────────────────

describe("DocumentEditPanels — EC1: English full and preview1 complete simultaneously, both marks survive", () => {
  it("both boxes show their own progress percentage and both show Ready when done", async () => {
    const user = userEvent.setup();
    const mockFull = makeXhrMockWithProgress();
    const mockPrev = makeXhrMockWithProgress();
    let call = 0;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => call++ === 0 ? mockFull.xhr : mockPrev.xhr));

    mockStart
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "f-en-full", uploadUrl: "https://r2.example.com/full" } } satisfies StartUploadResult)
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "f-en-prev", uploadUrl: "https://r2.example.com/prev" } } satisfies StartUploadResult);
    mockComplete
      .mockResolvedValueOnce({ ok: true, fileId: "f-en-full", status: "ready" } satisfies UploadStatus)
      .mockResolvedValueOnce({ ok: true, fileId: "f-en-prev", status: "ready" } satisfies UploadStatus);

    const { container } = await renderPanels(MISSING_EN_SI_DOC);

    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;
    const enPreviewInput = enSection.querySelector('input[type="file"][accept=".png,.jpg,.jpeg,.pdf"]') as HTMLInputElement;

    // Start both uploads
    await user.upload(enFullInput, makePptxFile("en-full.pptx"));
    await user.upload(enPreviewInput, makeJpegFile("en-preview1.jpg"));

    await waitFor(() =>
      expect(within(enSection).getAllByText(/Uploading/).length).toBeGreaterThanOrEqual(2)
    );

    // Fire distinct progress values through the upload progress listener
    mockFull.fireProgress(42, 100);  // full at 42%
    mockPrev.fireProgress(65, 100);  // preview1 at 65%

    // Each box shows its own percentage
    await waitFor(() => expect(within(enSection).getByText("Uploading 42%")).toBeInTheDocument());
    expect(within(enSection).getByText("Uploading 65%")).toBeInTheDocument();

    // Complete both before a re-render — exercises the same-language stale-slot fix
    const onloadFull = mockFull.getOnload();
    const onloadPrev = mockPrev.getOnload();
    expect(onloadFull).toBeDefined();
    expect(onloadPrev).toBeDefined();
    onloadFull!();
    onloadPrev!();

    // Both boxes must show Ready
    await waitFor(() =>
      expect(within(enSection).getAllByText("Ready").length).toBeGreaterThanOrEqual(2)
    );
  });
});

// ─── EC2: double click on Publish ─────────────────────────────────────────────

describe("DocumentEditPanels — EC2: double click on Publish sends one request", () => {
  it("pressing Publish twice does not send two requests", async () => {
    const user = userEvent.setup();
    let resolveFirst!: () => void;
    const hangingPromise = new Promise<SetDocumentStatusResult>((resolve) => {
      resolveFirst = () => resolve({ ok: true, documentId: DOC_ID, updatedAt: "2026-11-02T00:00:00Z" });
    });
    mockSet.mockReturnValueOnce(hangingPromise);

    await renderPanels();

    const publishBtn = screen.getByRole("button", { name: "Publish" });
    await user.click(publishBtn);
    await user.click(publishBtn);

    resolveFirst();
    await waitFor(() => expect(mockSet).toHaveBeenCalledTimes(1));
  });
});

// ─── EC3: not_allowed shows permission message ─────────────────────────────────

describe("DocumentEditPanels — EC3: not_allowed shows the permission message", () => {
  it("shows the permission-denied message when setDocumentStatus returns not_allowed", async () => {
    const user = userEvent.setup();
    mockSet.mockResolvedValue({
      ok: false,
      code: "not_allowed",
    } satisfies SetDocumentStatusResult);

    await renderPanels();
    await user.click(screen.getByRole("button", { name: "Publish" }));

    expect(
      await screen.findByText("You do not have permission to do this.")
    ).toBeInTheDocument();
  });
});

// ─── EC4: purgeWarning shows purge_failed and status still updates ─────────────

describe("DocumentEditPanels — EC4: purgeWarning shows purge_failed and status updates", () => {
  it("shows purge_failed message AND status updates (draft notice disappears)", async () => {
    const user = userEvent.setup();
    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-02T00:00:00Z",
      purgeWarning: "cdn purge failed",
    } satisfies SetDocumentStatusResult);

    await renderPanels();
    await user.click(screen.getByRole("button", { name: "Publish" }));

    expect(
      await screen.findByText("Saved, but the cache could not be cleared. It will expire on its own.")
    ).toBeInTheDocument();

    // Status updated — draft notice gone
    await waitFor(() => {
      expect(
        screen.queryByText(
          "This document is not visible to visitors until files are uploaded and it is published."
        )
      ).not.toBeInTheDocument();
    });
  });
});

// ─── Draft notice disappears after publishing ──────────────────────────────────

describe("DocumentEditPanels — draft notice disappears after publishing", () => {
  it("hides the draft notice after a successful publish", async () => {
    const user = userEvent.setup();
    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-02T00:00:00Z",
    } satisfies SetDocumentStatusResult);

    await renderPanels();

    expect(
      screen.getByText(
        "This document is not visible to visitors until files are uploaded and it is published."
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() => {
      expect(
        screen.queryByText(
          "This document is not visible to visitors until files are uploaded and it is published."
        )
      ).not.toBeInTheDocument();
    });
  });
});

// ─── Unsaved text survives publish or price change ────────────────────────────

describe("DocumentEditPanels — unsaved form text survives a publish", () => {
  it("text typed in the form title field is still there after publish succeeds and Hide button appears", async () => {
    const user = userEvent.setup();
    mockSet.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      updatedAt: "2026-11-02T00:00:00Z",
    } satisfies SetDocumentStatusResult);

    await renderPanels();

    const titleField = screen.getByDisplayValue("Fire Safety Checklist");
    await user.clear(titleField);
    await user.type(titleField, "My unsaved edits");

    await user.click(screen.getByRole("button", { name: "Publish" }));

    // Wait for visible result (Hide button appears)
    await waitFor(() => expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument());

    // Unsaved text still there
    expect(screen.getByDisplayValue("My unsaved edits")).toBeInTheDocument();
  });
});

describe("DocumentEditPanels — unsaved form text survives a price change", () => {
  it("text typed in the form title field is still there after dialog closes and new price shows", async () => {
    const user = userEvent.setup();
    mockChange.mockResolvedValue({
      ok: true,
      documentId: DOC_ID,
      newPriceCents: 200000,
      updatedAt: "2026-11-02T00:00:00Z",
    } satisfies ChangeDocumentPriceResult);

    await renderPanels();

    const titleField = screen.getByDisplayValue("Fire Safety Checklist");
    await user.clear(titleField);
    await user.type(titleField, "My draft text");

    await user.click(screen.getByRole("button", { name: "Change price" }));
    const priceInput = screen.getByPlaceholderText("Enter new price in LKR");
    await user.tripleClick(priceInput);
    await user.type(priceInput, "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    // Wait for dialog to close and new price to show
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(/2,000/)).toBeInTheDocument();

    // Text still there
    expect(screen.getByDisplayValue("My draft text")).toBeInTheDocument();
  });
});
