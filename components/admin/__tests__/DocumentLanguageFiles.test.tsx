// S-073: DocumentLanguageFiles — AC1, AC2, AC3, AC4, EC1, EC2, EC6, EC7
import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { DocumentLanguageFiles } from "../DocumentLanguageFiles";
import type { DocumentLanguageSlot, StartUploadResult, UploadStatus } from "@/types/document";

// Mock server actions (S-070 backend)
vi.mock("@/lib/admin/actions/document-edit", () => ({
  startDocumentFileUpload: vi.fn(),
  completeDocumentFileUpload: vi.fn(),
}));

import { startDocumentFileUpload, completeDocumentFileUpload } from "@/lib/admin/actions/document-edit";

const mockStart = startDocumentFileUpload as ReturnType<typeof vi.fn>;
const mockComplete = completeDocumentFileUpload as ReturnType<typeof vi.fn>;

const allMissingSlots: DocumentLanguageSlot[] = [
  { language: "en", full: "missing", previews: ["missing", "missing", "missing"] },
  { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
  { language: "ta", full: "missing", previews: ["missing", "missing", "missing"] },
];

const withReadyEnFull: DocumentLanguageSlot[] = [
  { language: "en", full: "ready", previews: ["ready", "missing", "missing"] },
  { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
  { language: "ta", full: "missing", previews: ["missing", "missing", "missing"] },
];

function makePptxFile(name = "test.pptx"): File {
  // ZIP magic bytes (OOXML / PPTX)
  const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  return new File([bytes], name, { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}

function makeTxtFile(name = "wrong.txt"): File {
  return new File(["hello"], name, { type: "text/plain" });
}

function makeJpegFile(name = "preview.jpg"): File {
  return new File(["jpeg"], name, { type: "image/jpeg" });
}

const noop = () => {};

describe("DocumentLanguageFiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // AC1: three language sections visible
  it("AC1: shows English, Sinhala, Tamil sections", () => {
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={noop}
      />
    );
    expect(screen.getByText("English")).toBeInTheDocument();
    expect(screen.getByText("Sinhala")).toBeInTheDocument();
    expect(screen.getByText("Tamil")).toBeInTheDocument();
  });

  // AC1: each language has a full file upload box
  it("AC1: shows full file upload box per language", () => {
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={noop}
      />
    );
    expect(screen.getAllByText("PowerPoint file").length).toBe(3);
  });

  // AC1: preview slots 2 and 3 hidden when slot 1 not ready
  it("AC1: preview slots 2 and 3 not shown when slot 1 is missing", () => {
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={noop}
      />
    );
    // Only slot 1 label "Preview 1" should show; "Preview 2" and "Preview 3" should not
    expect(screen.queryByText("Preview 2")).not.toBeInTheDocument();
    expect(screen.queryByText("Preview 3")).not.toBeInTheDocument();
  });

  // AC1: preview slots 2 shown after slot 1 ready
  it("AC1: preview slot 2 shown when slot 1 is Ready, slot 3 not yet", () => {
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={withReadyEnFull}
        onSlotsChange={noop}
      />
    );
    // English section has slot 1 ready, so slot 2 label shown
    expect(screen.getByText("Preview 2")).toBeInTheDocument();
    // But slot 2 is missing so slot 3 not shown
    expect(screen.queryByText("Preview 3")).not.toBeInTheDocument();
  });

  // AC1: status labels
  it("AC1: shows Missing status on missing slots", () => {
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={noop}
      />
    );
    const missingBadges = screen.getAllByText("Missing");
    expect(missingBadges.length).toBeGreaterThan(0);
  });

  it("AC1: shows Ready status on ready slots", () => {
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={withReadyEnFull}
        onSlotsChange={noop}
      />
    );
    expect(screen.getAllByText("Ready").length).toBeGreaterThan(0);
  });

  // AC3: client-side type refusal for wrong file type on full slot
  it("AC3: refuses non-pptx file for full slot before upload", async () => {
    // applyAccept:false bypasses userEvent's accept-attribute filter so the
    // wrong-type file reaches the component's own mimeToFormat check.
    const user = userEvent.setup({ applyAccept: false });
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={noop}
      />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    // First input is English full slot
    const enFullInput = inputs[0] as HTMLInputElement;
    await user.upload(enFullInput, makeTxtFile());
    expect(await screen.findByText("This file type is not accepted.")).toBeInTheDocument();
    expect(mockStart).not.toHaveBeenCalled();
  });

  // AC3: client-side type refusal for wrong file type on preview slot
  it("AC3: refuses pptx file for preview slot before upload", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={noop}
      />
    );
    // Preview slot 1 input (after full slot inputs)
    const inputs = document.querySelectorAll("input[type='file']");
    // 3 full + 3 preview slot 1 inputs visible (slots 2/3 hidden)
    // index 1 = en preview slot 1
    const enPreviewInput = inputs[1] as HTMLInputElement;
    await user.upload(enPreviewInput, makePptxFile());
    expect(await screen.findByText("This file type is not accepted.")).toBeInTheDocument();
    expect(mockStart).not.toHaveBeenCalled();
  });

  // AC2: upload sequence: start → XHR → complete
  it("AC2: successful upload calls start, XHRs to uploadUrl, then calls complete", async () => {
    const user = userEvent.setup();
    const onSlotsChange = vi.fn();

    // Mock XHR
    const xhrMock = {
      open: vi.fn(),
      send: vi.fn(),
      setRequestHeader: vi.fn(),
      abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(),
      status: 200,
    };
    // Capture onload and trigger it
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-123", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({ ok: true, fileId: "file-123", status: "ready" } satisfies UploadStatus);

    render(
      <DocumentLanguageFiles
        documentId="doc-1"
        slots={allMissingSlots}
        onSlotsChange={onSlotsChange}
      />
    );

    const inputs = document.querySelectorAll("input[type='file']");
    const enFullInput = inputs[0] as HTMLInputElement;
    await user.upload(enFullInput, makePptxFile("test.pptx"));

    // Should show Uploading state
    expect(await screen.findByText(/Uploading \d+%/)).toBeInTheDocument();

    // Trigger XHR load
    if (onloadFn) onloadFn();

    await waitFor(() => {
      expect(mockComplete).toHaveBeenCalledWith("file-123");
    });

    expect(onSlotsChange).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  // AC3: server reason file_type shown
  it("AC3: shows server file_type error message", async () => {
    const user = userEvent.setup();
    const xhrMock = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(), status: 200,
    };
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-456", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({
      ok: false, code: "validation_failed", reason: "file_type",
    } satisfies UploadStatus);

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());
    if (onloadFn) onloadFn();

    expect(await screen.findByText("This file type is not accepted.")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  // AC3: file_too_large server reason shown as component error
  it("AC3: shows server file_too_large error message", async () => {
    const user = userEvent.setup();
    const xhrMock = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(), status: 200,
    };
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-lt", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({
      ok: false, code: "validation_failed", reason: "file_too_large",
    } satisfies UploadStatus);

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());
    if (onloadFn) onloadFn();

    expect(await screen.findByText("This file is too large.")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  // AC3: upload_failed shows retry button
  it("AC3: upload_failed shows retry button", async () => {
    const user = userEvent.setup();
    const xhrMock = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(), status: 200,
    };
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-789", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({ ok: false, code: "upload_failed" } satisfies UploadStatus);

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());
    if (onloadFn) onloadFn();

    expect(await screen.findByText("The upload did not finish. Try again.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  // AC4: re-upload — old version stays shown until new one Ready
  it("AC4: old slot state stays shown while new upload is in progress", async () => {
    const user = userEvent.setup();
    // Start a slot that is already ready
    const readySlots: DocumentLanguageSlot[] = [
      { language: "en", full: "ready", previews: ["missing", "missing", "missing"] },
      { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
      { language: "ta", full: "missing", previews: ["missing", "missing", "missing"] },
    ];

    // Mock a long-running start (never resolves in this test to freeze at Uploading)
    mockStart.mockReturnValue(new Promise(() => {}));

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={readySlots} onSlotsChange={noop} />
    );
    // Before re-upload: Ready shown for English full
    expect(screen.getAllByText("Ready").length).toBeGreaterThan(0);

    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());

    // Now uploading — the old "Ready" label should stay during upload
    // (The local state for the new upload shows Uploading separately, old stays)
    await waitFor(() => {
      expect(screen.getByText(/Uploading \d+%/)).toBeInTheDocument();
    });
    // Old "Ready" should still be visible
    expect(screen.getAllByText("Ready").length).toBeGreaterThan(0);
  });

  // EC1: serverMark="uploading" on mount shows Uploading status and retry
  it("EC1: on return with serverMark uploading, shows Uploading status", () => {
    const uploadingSlots: DocumentLanguageSlot[] = [
      { language: "en", full: "uploading", previews: ["missing", "missing", "missing"] },
      { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
      { language: "ta", full: "missing", previews: ["missing", "missing", "missing"] },
    ];
    render(<DocumentLanguageFiles documentId="doc-1" slots={uploadingSlots} onSlotsChange={noop} />);
    expect(screen.getByText("Uploading…")).toBeInTheDocument();
  });

  // EC6: cancel mid-upload preserves previous Ready badge
  it("EC6: cancelling upload leaves previous Ready badge in place", async () => {
    const user = userEvent.setup();
    // English full is already ready
    const readySlots: DocumentLanguageSlot[] = [
      { language: "en", full: "ready", previews: ["missing", "missing", "missing"] },
      { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
      { language: "ta", full: "missing", previews: ["missing", "missing", "missing"] },
    ];
    // start never resolves (simulates in-flight upload)
    mockStart.mockReturnValue(new Promise(() => {}));

    render(<DocumentLanguageFiles documentId="doc-1" slots={readySlots} onSlotsChange={noop} />);

    // Click Replace on the English full slot
    const replaceButtons = screen.getAllByRole("button", { name: /Replace/i });
    await user.click(replaceButtons[0]);
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile("new.pptx"));

    await waitFor(() => expect(mockStart).toHaveBeenCalled());

    // Cancel the upload
    await user.click(screen.getByRole("button", { name: /Cancel/i }));

    // After cancel, serverMark is still "ready" (parent slot unchanged)
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  // AC2 XHR: file goes directly to R2 (PUT to uploadUrl, never through our routes)
  it("AC2: XHR PUT sent directly to the R2 upload URL", async () => {
    const user = userEvent.setup();
    const onSlotsChange = vi.fn();
    const xhrMock = {
      open: vi.fn(),
      send: vi.fn(),
      setRequestHeader: vi.fn(),
      abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(),
      status: 200,
    };
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-r2", uploadUrl: "https://r2.example.com/direct" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({ ok: true, fileId: "file-r2", status: "ready" } satisfies UploadStatus);

    render(<DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={onSlotsChange} />);
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile("test.pptx"));
    if (onloadFn) onloadFn();

    await waitFor(() => {
      expect(xhrMock.open).toHaveBeenCalledWith("PUT", "https://r2.example.com/direct");
    });
    vi.unstubAllGlobals();
  });

  // AC3: file_too_large server reason shown as rendered error
  it("AC3: file_too_large server reason shows mapped error message", async () => {
    const user = userEvent.setup();
    const xhrMock = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(), status: 200,
    };
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-big", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValue({
      ok: false, code: "validation_failed", reason: "file_too_large",
    } satisfies UploadStatus);

    render(<DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />);
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());
    if (onloadFn) onloadFn();

    expect(await screen.findByText("This file is too large.")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  // EC1: serverMark="uploading" on initial render (browser closed mid-upload)
  it("EC1: shows Uploading status when server reports uploading on initial render", () => {
    const slotsWithUploading: DocumentLanguageSlot[] = [
      { language: "en", full: "uploading", previews: ["missing", "missing", "missing"] },
      { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
      { language: "ta", full: "missing", previews: ["missing", "missing", "missing"] },
    ];
    render(
      <DocumentLanguageFiles documentId="doc-1" slots={slotsWithUploading} onSlotsChange={noop} />
    );
    expect(screen.getByText(/Uploading/)).toBeInTheDocument();
  });

  // EC2: two languages uploading at once
  it("EC2: two languages uploading simultaneously keep separate progress", async () => {
    const user = userEvent.setup();
    const xhrMock1 = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    };
    const xhrMock2 = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    };
    let callCount = 0;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => callCount++ === 0 ? xhrMock1 : xhrMock2));

    mockStart
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-en", uploadUrl: "https://r2.example.com/en" } } satisfies StartUploadResult)
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-si", uploadUrl: "https://r2.example.com/si" } } satisfies StartUploadResult);

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );

    const inputs = document.querySelectorAll("input[type='file']");
    // Upload English full (index 0) then Sinhala full (index 2; index 1 is English preview)
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile("en.pptx"));
    await user.upload(inputs[2] as HTMLInputElement, makePptxFile("si.pptx"));

    // Both should be in uploading state
    await waitFor(() => {
      expect(screen.getAllByText(/Uploading \d+%/).length).toBeGreaterThanOrEqual(2);
    });
    vi.unstubAllGlobals();
  });

  // L-008 F6: startDocumentFileUpload rejection clears busy and shows errors.unknown
  it("L-008 F6: start rejection clears busy state and shows errors.unknown", async () => {
    const user = userEvent.setup();
    mockStart.mockRejectedValue(new Error("Network error"));

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());

    // The upload should not be stuck in Uploading forever
    await waitFor(() =>
      expect(screen.queryByText("Uploading…")).not.toBeInTheDocument()
    );
    expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument();
  });

  // L-008 F6: completeDocumentFileUpload rejection clears busy and shows errors.unknown
  it("L-008 F6: complete rejection clears busy state and shows errors.unknown", async () => {
    const user = userEvent.setup();
    const xhrMock = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn(), status: 200,
    };
    let onloadFn: (() => void) | undefined;
    xhrMock.addEventListener.mockImplementation((event: string, fn: () => void) => {
      if (event === "load") onloadFn = fn;
    });
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    mockStart.mockResolvedValue({
      ok: true,
      upload: { fileId: "file-fail", uploadUrl: "https://r2.example.com/upload" },
    } satisfies StartUploadResult);
    mockComplete.mockRejectedValue(new Error("Network error"));

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());
    const capturedOnload = onloadFn;
    expect(capturedOnload).toBeDefined();
    capturedOnload!();

    await waitFor(() =>
      expect(screen.queryByText("Uploading…")).not.toBeInTheDocument()
    );
    expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  // L-008 EC1: stateful parent wrapper — two uploads in flight, both marks survive
  it("L-008 EC1 (stateful parent): two simultaneous uploads in different languages, both marks survive", async () => {
    const user = userEvent.setup();

    const xhrMock1 = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    };
    const xhrMock2 = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    };
    let onload1: (() => void) | undefined;
    let onload2: (() => void) | undefined;
    xhrMock1.addEventListener.mockImplementation((e: string, fn: () => void) => { if (e === "load") onload1 = fn; });
    xhrMock2.addEventListener.mockImplementation((e: string, fn: () => void) => { if (e === "load") onload2 = fn; });

    let callCount = 0;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => callCount++ === 0 ? xhrMock1 : xhrMock2));

    mockStart
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-en", uploadUrl: "https://r2.example.com/en" } } satisfies StartUploadResult)
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-si", uploadUrl: "https://r2.example.com/si" } } satisfies StartUploadResult);
    mockComplete
      .mockResolvedValueOnce({ ok: true, fileId: "file-en", status: "ready" } satisfies UploadStatus)
      .mockResolvedValueOnce({ ok: true, fileId: "file-si", status: "ready" } satisfies UploadStatus);

    // Stateful parent wrapper — mirrors DocumentEditPanels behaviour
    function StatefulParent() {
      const [slots, setSlots] = React.useState<DocumentLanguageSlot[]>([
        { language: "en", full: "missing", previews: ["missing", "missing", "missing"] },
        { language: "si", full: "missing", previews: ["missing", "missing", "missing"] },
        { language: "ta", full: "ready", previews: ["ready", "missing", "missing"] },
      ]);
      return (
        <DocumentLanguageFiles
          documentId="doc-1"
          slots={slots}
          onSlotsChange={setSlots}
        />
      );
    }

    const { container } = render(<StatefulParent />);

    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const siSection = container.querySelector('[aria-labelledby="lang-si"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;
    const siFullInput = siSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;

    // Start both uploads
    await user.upload(enFullInput, makePptxFile("en.pptx"));
    await user.upload(siFullInput, makePptxFile("si.pptx"));

    await waitFor(() =>
      expect(screen.getAllByText(/Uploading \d+%/).length).toBeGreaterThanOrEqual(2)
    );

    // Complete en first, then si — the stale-slots bug would overwrite en's mark
    expect(onload1).toBeDefined();
    expect(onload2).toBeDefined();
    onload1!();
    onload2!();

    // Both sections must show Ready — this is red against the current implementation
    await waitFor(() =>
      expect(within(enSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );
    await waitFor(() =>
      expect(within(siSection).getAllByText("Ready").length).toBeGreaterThan(0)
    );

    vi.unstubAllGlobals();
  });

  // L-008 EC1 (same language): full and preview1 of the same language complete
  // before a re-render — both marks must survive. This is RED against slotRef.current
  // because slotRef only refreshes on re-render, so the second completion spreads the
  // stale slot and erases the first Ready mark.
  it("L-008 EC1 (same language): full and preview1 of English complete simultaneously, both marks survive", async () => {
    const user = userEvent.setup();

    const xhrFull = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    };
    const xhrPreview = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    };
    let onloadFull: (() => void) | undefined;
    let onloadPreview: (() => void) | undefined;
    xhrFull.addEventListener.mockImplementation((e: string, fn: () => void) => { if (e === "load") onloadFull = fn; });
    xhrPreview.addEventListener.mockImplementation((e: string, fn: () => void) => { if (e === "load") onloadPreview = fn; });

    let callCount = 0;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => callCount++ === 0 ? xhrFull : xhrPreview));

    mockStart
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-en-full", uploadUrl: "https://r2.example.com/en-full" } } satisfies StartUploadResult)
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-en-prev", uploadUrl: "https://r2.example.com/en-prev" } } satisfies StartUploadResult);
    mockComplete
      .mockResolvedValueOnce({ ok: true, fileId: "file-en-full", status: "ready" } satisfies UploadStatus)
      .mockResolvedValueOnce({ ok: true, fileId: "file-en-prev", status: "ready" } satisfies UploadStatus);

    const spy = vi.fn();

    function StatefulParentSameLang() {
      const [slots, setSlots] = React.useState<DocumentLanguageSlot[]>([
        { language: "en", full: "missing", previews: ["missing", "missing", "missing"] },
        { language: "si", full: "ready", previews: ["ready", "missing", "missing"] },
        { language: "ta", full: "ready", previews: ["ready", "missing", "missing"] },
      ]);
      function handleSlotsChange(newSlots: DocumentLanguageSlot[]) {
        setSlots(newSlots);
        spy(newSlots);
      }
      return (
        <DocumentLanguageFiles
          documentId="doc-1"
          slots={slots}
          onSlotsChange={handleSlotsChange}
        />
      );
    }

    const { container } = render(<StatefulParentSameLang />);

    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;
    const enPreviewInput = enSection.querySelector('input[type="file"][accept=".png,.jpg,.jpeg,.pdf"]') as HTMLInputElement;

    // Start both uploads (full and preview1 of English)
    await user.upload(enFullInput, makePptxFile("en.pptx"));
    await user.upload(enPreviewInput, makeJpegFile("en-preview1.jpg"));

    await waitFor(() =>
      expect(within(enSection).getAllByText(/Uploading \d+%/).length).toBeGreaterThanOrEqual(2)
    );

    // Fire both completions before a re-render — this is the scenario that exposes the bug
    expect(onloadFull).toBeDefined();
    expect(onloadPreview).toBeDefined();
    onloadFull!();
    onloadPreview!();

    // The last onSlotsChange call must carry both marks ready for English.
    // With the slotRef bug, the second completion spreads the stale slot and erases full "ready".
    await waitFor(() => {
      const calls = spy.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const lastSlots = calls[calls.length - 1][0] as DocumentLanguageSlot[];
      const enSlot = lastSlots.find((s) => s.language === "en")!;
      expect(enSlot.full).toBe("ready");
      expect(enSlot.previews[0]).toBe("ready");
    });

    vi.unstubAllGlobals();
  });

  // ---------------------------------------------------------------------------
  // L-008 cancel behaviors
  // ---------------------------------------------------------------------------

  // cancel.1: cancel or unmount during startDocumentFileUpload —
  //   no XHR created, complete not called, onSlotsChange not called, no error.
  it("cancel.1: cancel during start call: no XHR created, complete not called, no error", async () => {
    const user = userEvent.setup();

    let resolveStart!: (val: StartUploadResult) => void;
    mockStart.mockReturnValueOnce(new Promise<StartUploadResult>((res) => { resolveStart = res; }));

    const xhrCtor = vi.fn();
    vi.stubGlobal("XMLHttpRequest", xhrCtor);

    const onSlotsChange = vi.fn();
    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={onSlotsChange} />
    );

    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());

    // Start is in-flight — uploading state must appear
    await waitFor(() => expect(screen.queryByText(/Uploading \d+%/)).toBeInTheDocument());

    // Cancel while start has not yet resolved
    await user.click(screen.getByRole("button", { name: /Cancel upload/i }));

    // UI returns to idle
    await waitFor(() => expect(screen.queryByRole("button", { name: /Cancel upload/i })).not.toBeInTheDocument());

    // Resolve the hanging start — the fix must ignore this late result
    resolveStart({ ok: true, upload: { fileId: "file-c1", uploadUrl: "https://r2.example.com/c1" } });

    // Allow any pending microtasks to drain
    await new Promise((r) => setTimeout(r, 50));

    expect(xhrCtor).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
    expect(onSlotsChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Something went wrong. Please try again.")).not.toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  it("cancel.1: unmount during start call: no XHR created, complete not called", async () => {
    const user = userEvent.setup();
    let resolveStart!: (val: StartUploadResult) => void;
    mockStart.mockReturnValueOnce(new Promise<StartUploadResult>((res) => { resolveStart = res; }));
    const xhrCtor = vi.fn(() => ({
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() }, addEventListener: vi.fn(), status: 200,
    }));
    vi.stubGlobal("XMLHttpRequest", xhrCtor);
    const onSlotsChange = vi.fn();

    const { unmount } = render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={onSlotsChange} />
    );
    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());
    expect(mockStart).toHaveBeenCalledTimes(1);

    unmount();
    resolveStart({ ok: true, upload: { fileId: "file-u1", uploadUrl: "https://r2.example.com/u1" } });
    await new Promise((r) => setTimeout(r, 50));

    expect(xhrCtor).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
    expect(onSlotsChange).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  // The input is only visually hidden, so keyboard and screen reader users can reach it.
  it("file input is disabled while its box is uploading and enabled again after cancel", async () => {
    const user = userEvent.setup();
    mockStart.mockReturnValueOnce(new Promise<StartUploadResult>(() => {}));
    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );
    const inputs = document.querySelectorAll<HTMLInputElement>("input[type='file']");
    await user.upload(inputs[0], makePptxFile());

    expect(inputs[0]).toBeDisabled();
    expect(inputs[1]).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /Cancel upload/i }));
    expect(inputs[0]).toBeEnabled();
  });

  // cancel.2: cancel during start call, then choose a second file —
  //   only the second file's XHR is sent; the late first-attempt result is ignored.
  it("cancel.2: cancel during first start, then upload second file — only second XHR used", async () => {
    const user = userEvent.setup();

    let resolveStart1!: (val: StartUploadResult) => void;
    mockStart
      .mockReturnValueOnce(new Promise<StartUploadResult>((res) => { resolveStart1 = res; }))
      .mockResolvedValueOnce({ ok: true, upload: { fileId: "file-c2b", uploadUrl: "https://r2.example.com/c2b" } } satisfies StartUploadResult);
    mockComplete.mockResolvedValueOnce({ ok: true, fileId: "file-c2b", status: "ready" } satisfies UploadStatus);

    let onloadFn: (() => void) | undefined;
    const xhrMock = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn().mockImplementation((e: string, fn: () => void) => {
        if (e === "load") onloadFn = fn;
      }),
      status: 200,
    };
    const xhrCtor = vi.fn(() => xhrMock);
    vi.stubGlobal("XMLHttpRequest", xhrCtor);

    function StatefulC2() {
      const [slots, setSlots] = React.useState<DocumentLanguageSlot[]>(allMissingSlots);
      return <DocumentLanguageFiles documentId="doc-1" slots={slots} onSlotsChange={setSlots} />;
    }
    const { container } = render(<StatefulC2 />);
    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;

    // Upload first file — start hangs
    await user.upload(enFullInput, makePptxFile("first.pptx"));
    await waitFor(() => expect(screen.queryByText(/Uploading \d+%/)).toBeInTheDocument());

    // Cancel
    await user.click(within(enSection).getByRole("button", { name: /Cancel upload/i }));
    await waitFor(() => expect(within(enSection).queryByRole("button", { name: /Cancel upload/i })).not.toBeInTheDocument());

    // Upload second file — this start resolves normally
    await user.upload(enFullInput, makePptxFile("second.pptx"));
    await waitFor(() => expect(screen.queryByText(/Uploading \d+%/)).toBeInTheDocument());

    // Fire the first start late — after the second upload already started
    resolveStart1({ ok: true, upload: { fileId: "file-c2a", uploadUrl: "https://r2.example.com/c2a" } });

    // Complete the second upload's XHR
    await waitFor(() => expect(onloadFn).toBeDefined());
    onloadFn!();

    // Only one XHR instance was created (for the second file)
    expect(xhrCtor).toHaveBeenCalledTimes(1);
    // Complete called once and only for the second file
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledWith("file-c2b");

    // No error
    expect(screen.queryByText("Something went wrong. Please try again.")).not.toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  // cancel.3: cancel during XHR transfer — XHR aborted, complete not called, promise settles.
  it("cancel.3: cancel during XHR transfer: abort called, complete not called, UI returns to idle", async () => {
    const user = userEvent.setup();

    mockStart.mockResolvedValueOnce({
      ok: true,
      upload: { fileId: "file-c3", uploadUrl: "https://r2.example.com/c3" },
    } satisfies StartUploadResult);

    let abortListener: (() => void) | undefined;
    const xhrMock = {
      open: vi.fn(),
      send: vi.fn(),
      setRequestHeader: vi.fn(),
      abort: vi.fn().mockImplementation(() => { abortListener?.(); }),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn().mockImplementation((e: string, fn: () => void) => {
        if (e === "abort") abortListener = fn;
      }),
      status: 200,
    };
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    render(
      <DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />
    );

    const inputs = document.querySelectorAll("input[type='file']");
    await user.upload(inputs[0] as HTMLInputElement, makePptxFile());

    // Wait for XHR to be in flight (Uploading progress shown)
    await waitFor(() => expect(screen.queryByText(/Uploading \d+%/)).toBeInTheDocument());

    // Cancel — should abort the XHR (abort listener fires → promise settles)
    await user.click(screen.getByRole("button", { name: /Cancel upload/i }));

    // UI returns to idle (no uploading text, no Cancel button)
    await waitFor(() => {
      expect(screen.queryByText(/Uploading/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Cancel upload/i })).not.toBeInTheDocument();
    });

    // XHR abort was called
    expect(xhrMock.abort).toHaveBeenCalled();
    // complete not called — promise settled via abort listener
    expect(mockComplete).not.toHaveBeenCalled();
    // No error shown
    expect(screen.queryByText("Something went wrong. Please try again.")).not.toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  // cancel.4: cancel attempt after XHR transfer, while completeDocumentFileUpload is running —
  //   Cancel button must NOT appear during this phase; if complete succeeds, shows Ready.
  it("cancel.4: no Cancel button during completeDocumentFileUpload; complete success → shows Ready", async () => {
    const user = userEvent.setup();

    let resolveComplete!: (val: UploadStatus) => void;
    mockStart.mockResolvedValueOnce({
      ok: true,
      upload: { fileId: "file-c4", uploadUrl: "https://r2.example.com/c4" },
    } satisfies StartUploadResult);
    mockComplete.mockReturnValueOnce(
      new Promise<UploadStatus>((res) => { resolveComplete = res; })
    );

    let onloadFn: (() => void) | undefined;
    const xhrMock = {
      open: vi.fn(),
      send: vi.fn(),
      setRequestHeader: vi.fn(),
      abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: vi.fn().mockImplementation((e: string, fn: () => void) => {
        if (e === "load") onloadFn = fn;
      }),
      status: 200,
    };
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => xhrMock));

    function StatefulC4() {
      const [slots, setSlots] = React.useState<DocumentLanguageSlot[]>(allMissingSlots);
      return <DocumentLanguageFiles documentId="doc-1" slots={slots} onSlotsChange={setSlots} />;
    }
    const { container } = render(<StatefulC4 />);
    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const enFullInput = enSection.querySelector('input[type="file"][accept=".pptx"]') as HTMLInputElement;

    await user.upload(enFullInput, makePptxFile());

    // Wait for XHR to be in flight
    await waitFor(() => expect(onloadFn).toBeDefined());

    // Fire XHR load → entering completing phase
    onloadFn!();

    // During completing: no Cancel button, but some active upload indicator still visible
    await waitFor(() =>
      expect(within(enSection).queryByRole("button", { name: /Cancel upload/i })).not.toBeInTheDocument()
    );
    // Progress bar / uploading text still shown (we're in completing, not idle)
    expect(within(enSection).queryByText(/Uploading \d+%/)).toBeInTheDocument();

    // Resolve complete with success
    resolveComplete({ ok: true, fileId: "file-c4", status: "ready" } satisfies UploadStatus);

    // Box shows Ready
    await waitFor(() =>
      expect(within(enSection).queryByText("Ready")).toBeInTheDocument()
    );

    vi.unstubAllGlobals();
  });

  it("a11y: announces the start and the end of an upload, naming the file slot", async () => {
    const user = userEvent.setup();
    mockStart.mockResolvedValueOnce({
      ok: true,
      upload: { fileId: "file-a11y", uploadUrl: "https://r2.example.com/a11y" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValueOnce({ ok: true, fileId: "file-a11y", status: "ready" } satisfies UploadStatus);

    let onloadFn: (() => void) | undefined;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => ({
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: (e: string, fn: () => void) => { if (e === "load") onloadFn = fn; },
      status: 200,
    })));

    // Replacing a ready file: the visible badge says "Ready" throughout, so only the announcement changes.
    const { container } = render(
      <DocumentLanguageFiles documentId="doc-1" slots={withReadyEnFull} onSlotsChange={noop} />
    );
    const enSection = container.querySelector('[aria-labelledby="lang-en"]') as HTMLElement;
    const region = within(enSection).getAllByRole("status")[0];
    expect(region).toBeEmptyDOMElement();

    await user.upload(enSection.querySelector('input[accept=".pptx"]') as HTMLInputElement, makePptxFile());
    await waitFor(() => expect(region).toHaveTextContent("English, PowerPoint file: Uploading…"));

    await waitFor(() => expect(onloadFn).toBeDefined());
    onloadFn!();
    await waitFor(() => expect(region).toHaveTextContent("English, PowerPoint file: Ready"));
    expect(region).toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  it("a11y: an upload error is announced as an alert", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={noop} />);
    await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, makeTxtFile());
    expect(await screen.findByRole("alert")).toHaveTextContent("This file type is not accepted.");
  });

  it("EC7: a lost permission shows the denial and sends no file", async () => {
    const user = userEvent.setup();
    const xhr = vi.fn();
    vi.stubGlobal("XMLHttpRequest", xhr);
    const onSlotsChange = vi.fn();
    mockStart.mockResolvedValue({ ok: false, code: "not_allowed" } satisfies StartUploadResult);
    render(<DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={onSlotsChange} />);
    await user.upload(document.querySelectorAll("input[type='file']")[0] as HTMLInputElement, makePptxFile());
    expect(await screen.findByText("You do not have permission to do this.")).toBeInTheDocument();
    expect(xhr).not.toHaveBeenCalled();
    expect(onSlotsChange).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("EC3: a permission lost between the transfer and its completion shows the denial and changes no slot", async () => {
    const user = userEvent.setup();
    const onSlotsChange = vi.fn();
    mockStart.mockResolvedValueOnce({
      ok: true,
      upload: { fileId: "file-ec3", uploadUrl: "https://r2.example.com/ec3" },
    } satisfies StartUploadResult);
    mockComplete.mockResolvedValueOnce({ ok: false, code: "not_allowed" } satisfies UploadStatus);
    let onload: (() => void) | undefined;
    vi.stubGlobal("XMLHttpRequest", vi.fn(() => ({
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), abort: vi.fn(),
      upload: { addEventListener: vi.fn() },
      addEventListener: (e: string, fn: () => void) => { if (e === "load") onload = fn; },
      status: 200,
    })));
    render(<DocumentLanguageFiles documentId="doc-1" slots={allMissingSlots} onSlotsChange={onSlotsChange} />);
    await user.upload(document.querySelectorAll("input[type='file']")[0] as HTMLInputElement, makePptxFile());
    await waitFor(() => expect(onload).toBeDefined());
    onload!();
    expect(await screen.findByText("You do not have permission to do this.")).toBeInTheDocument();
    expect(mockComplete).toHaveBeenCalledWith("file-ec3");
    expect(onSlotsChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
