"use client";
import * as React from "react";
import { t, errorMessage } from "@/messages/en";
import { startDocumentFileUpload, completeDocumentFileUpload } from "@/lib/admin/actions/document-edit";
import type { DocumentLanguageSlot, DocumentLanguage } from "@/types/document";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SlotKind = "full" | "preview";

interface UploadSlotState {
  status: "idle" | "uploading" | "completing" | "ready" | "failed";
  error?: string;
  progress: number;
}

interface Props {
  documentId: string;
  slots: DocumentLanguageSlot[];
  onSlotsChange: (slots: DocumentLanguageSlot[]) => void;
}

const LANGUAGES: { code: DocumentLanguage; labelKey: string }[] = [
  { code: "en", labelKey: "admin.documents.upload.language.en" },
  { code: "si", labelKey: "admin.documents.upload.language.si" },
  { code: "ta", labelKey: "admin.documents.upload.language.ta" },
];

const FULL_ACCEPT = ".pptx";
const PREVIEW_ACCEPT = ".png,.jpg,.jpeg,.pdf";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mimeToFormat(file: File, kind: SlotKind): string | null {
  const name = file.name.toLowerCase();
  if (kind === "full") {
    return name.endsWith(".pptx") ? "pptx" : null;
  }
  if (name.endsWith(".png")) return "png";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "jpg";
  if (name.endsWith(".pdf")) return "pdf";
  return null;
}

// ---------------------------------------------------------------------------
// FileUploadBox — one slot (full or preview)
// ---------------------------------------------------------------------------

interface BoxProps {
  documentId: string;
  language: DocumentLanguage;
  kind: SlotKind;
  sortOrder: number;
  serverMark: "missing" | "uploading" | "ready";
  onReady: () => void;
}

function FileUploadBox({ documentId, language, kind, sortOrder, serverMark, onReady }: BoxProps) {
  const [state, setState] = React.useState<UploadSlotState>({ status: "idle", progress: 0 });
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const xhrRef = React.useRef<XMLHttpRequest | null>(null);
  const attemptRef = React.useRef(0);

  function bumpAttempt(): number {
    const next = ++attemptRef.current;
    xhrRef.current?.abort();
    xhrRef.current = null;
    return next;
  }

  // Abort any in-flight XHR when the component unmounts to avoid stale state updates.
  React.useEffect(() => {
    return () => { bumpAttempt(); };
  }, []);

  const isUploading = state.status === "uploading" || state.status === "completing";

  // displayMark always reflects the server's persisted state so the old "Ready"
  // badge stays visible while a re-upload is in progress (AC4).
  const displayMark = serverMark;

  async function handleFile(file: File) {
    const format = mimeToFormat(file, kind);
    if (!format) {
      setState({ status: "failed", error: errorMessage("validation_failed", "file_type"), progress: 0 });
      return;
    }

    const attempt = bumpAttempt();
    setState({ status: "uploading", progress: 0 });

    let startResult;
    try {
      startResult = await startDocumentFileUpload({
        documentId,
        kind,
        language,
        sortOrder,
        format,
        sizeBytes: file.size,
      });
    } catch {
      if (attemptRef.current !== attempt) return;
      setState({ status: "failed", error: errorMessage("unknown"), progress: 0 });
      return;
    }

    // Cancelled while start was in-flight — do not create an XHR.
    if (attemptRef.current !== attempt) return;

    if (!startResult.ok) {
      setState({ status: "failed", error: errorMessage(startResult.code), progress: 0 });
      return;
    }

    const { fileId, uploadUrl } = startResult.upload;

    // Direct upload to R2 via XHR for progress tracking (AC2)
    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;

      xhr.upload.addEventListener("progress", (e) => {
        if (attemptRef.current !== attempt) return;
        if (e.lengthComputable) {
          setState((s) => ({ ...s, progress: Math.round((e.loaded / e.total) * 100) }));
        }
      });

      xhr.addEventListener("load", async () => {
        xhrRef.current = null;
        if (attemptRef.current !== attempt) { resolve(); return; }
        // R2 returns non-2xx on rejection; treat those as upload_failed without
        // calling completeDocumentFileUpload (which expects a successful transfer).
        if (xhr.status < 200 || xhr.status >= 300) {
          setState({ status: "failed", error: t("admin.documents.upload.error.upload_failed"), progress: 0 });
          resolve();
          return;
        }
        // Transfer done — entering completing phase: server may already have the bytes,
        // so we can no longer offer Cancel.
        setState((s) => ({ ...s, status: "completing" }));
        let completeResult;
        try {
          completeResult = await completeDocumentFileUpload(fileId);
        } catch {
          if (attemptRef.current !== attempt) { resolve(); return; }
          setState({ status: "failed", error: errorMessage("unknown"), progress: 0 });
          resolve();
          return;
        }
        if (attemptRef.current !== attempt) { resolve(); return; }
        if (!completeResult.ok) {
          const reason = completeResult.code === "validation_failed" ? (completeResult as { reason?: string }).reason : undefined;
          // upload_failed uses the domain-specific message, not the generic errors.* one
          const errorText = completeResult.code === "upload_failed"
            ? t("admin.documents.upload.error.upload_failed")
            : errorMessage(completeResult.code, reason);
          setState({ status: "failed", error: errorText, progress: 0 });
        } else {
          setState({ status: "ready", progress: 0 });
          onReady();
        }
        resolve();
      });

      xhr.addEventListener("error", () => {
        xhrRef.current = null;
        if (attemptRef.current !== attempt) { resolve(); return; }
        setState({ status: "failed", error: t("admin.documents.upload.error.upload_failed"), progress: 0 });
        resolve();
      });

      // Settle the promise when aborted so callers are not left hanging.
      xhr.addEventListener("abort", () => {
        xhrRef.current = null;
        resolve();
      });

      xhr.open("PUT", uploadUrl);
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      xhr.send(file);
    });
  }

  function handleCancel() {
    bumpAttempt();
    setState({ status: "idle", progress: 0 });
  }

  function handleRetry() {
    setState({ status: "idle", progress: 0, error: undefined });
    fileInputRef.current?.click();
  }

  const isPreview = kind === "preview";
  const label = isPreview
    ? t("admin.documents.upload.preview_label").replace("{n}", String(sortOrder))
    : t("admin.documents.upload.full_label");

  const statusLabel = (() => {
    if (displayMark === "ready") return t("admin.documents.upload.status.ready");
    if (displayMark === "uploading") return t("admin.documents.upload.status.uploading");
    return t("admin.documents.upload.status.missing");
  })();

  // The visible percentage changes too often to announce, so only the start and the end are.
  const announcement = isUploading
    ? t("admin.documents.upload.status.uploading")
    : state.status === "ready"
      ? t("admin.documents.upload.status.ready")
      : null;

  return (
    <div className="border rounded p-3 space-y-1">
      <p role="status" className="sr-only">
        {announcement && `${t(`admin.documents.upload.language.${language}`)}, ${label}: ${announcement}`}
      </p>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{statusLabel}</span>
      </div>

      {isUploading ? (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">
            {t("admin.documents.upload.uploading_progress").replace("{pct}", String(state.progress))}
          </div>
          <div className="w-full bg-muted rounded-full h-1.5">
            <div
              className="bg-primary h-1.5 rounded-full transition-all"
              style={{ width: `${state.progress}%` }}
            />
          </div>
          {state.status === "uploading" && (
            <button
              type="button"
              onClick={handleCancel}
              className="text-xs text-muted-foreground underline"
            >
              {t("admin.documents.upload.cancel")}
            </button>
          )}
        </div>
      ) : state.status === "failed" && state.error ? (
        <div className="space-y-1">
          <p role="alert" className="text-xs text-destructive">{state.error}</p>
          {state.error === t("admin.documents.upload.error.upload_failed") && (
            <button
              type="button"
              onClick={handleRetry}
              className="text-xs underline"
            >
              {t("admin.documents.upload.retry")}
            </button>
          )}
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept={kind === "full" ? FULL_ACCEPT : PREVIEW_ACCEPT}
        className="sr-only"
        disabled={isUploading}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
          e.target.value = "";
        }}
      />
      {!isUploading && (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="text-xs underline"
        >
          {displayMark === "ready"
            ? t("admin.documents.upload.replace")
            : t("admin.documents.upload.choose")}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LanguageSection — full + preview slots for one language
// ---------------------------------------------------------------------------

type ReadyMark = { kind: "full" } | { kind: "preview"; idx: number };

interface LanguageSectionProps {
  documentId: string;
  slot: DocumentLanguageSlot;
  /** Report exactly which mark finished so the parent can patch from its own ref. */
  onMarkReady: (mark: ReadyMark) => void;
}

function LanguageSection({ documentId, slot, onMarkReady }: LanguageSectionProps) {
  const { language, full, previews } = slot;

  // Show preview slot N+1 only if slot N is ready
  const showPreview2 = previews[0] === "ready";
  const showPreview3 = previews[1] === "ready";

  return (
    <div className="space-y-2">
      <FileUploadBox
        documentId={documentId}
        language={language}
        kind="full"
        sortOrder={1}
        serverMark={full}
        onReady={() => onMarkReady({ kind: "full" })}
      />
      <FileUploadBox
        documentId={documentId}
        language={language}
        kind="preview"
        sortOrder={1}
        serverMark={previews[0]}
        onReady={() => onMarkReady({ kind: "preview", idx: 0 })}
      />
      {showPreview2 && (
        <FileUploadBox
          documentId={documentId}
          language={language}
          kind="preview"
          sortOrder={2}
          serverMark={previews[1]}
          onReady={() => onMarkReady({ kind: "preview", idx: 1 })}
        />
      )}
      {showPreview3 && (
        <FileUploadBox
          documentId={documentId}
          language={language}
          kind="preview"
          sortOrder={3}
          serverMark={previews[2]}
          onReady={() => onMarkReady({ kind: "preview", idx: 2 })}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DocumentLanguageFiles — public export
// ---------------------------------------------------------------------------

export function DocumentLanguageFiles({ documentId, slots, onSlotsChange }: Props) {
  // slotsRef always holds the latest slots array so that concurrent upload completions
  // in the same language each read the freshest state, not a stale closure snapshot.
  const slotsRef = React.useRef(slots);
  slotsRef.current = slots;

  function handleMarkReady(lang: DocumentLanguage, mark: ReadyMark) {
    const latest = slotsRef.current.map((s) => {
      if (s.language !== lang) return s;
      if (mark.kind === "full") {
        return { ...s, full: "ready" as const };
      }
      const previews = [...s.previews] as DocumentLanguageSlot["previews"];
      previews[mark.idx] = "ready";
      return { ...s, previews };
    });
    slotsRef.current = latest;
    onSlotsChange(latest);
  }

  return (
    <div className="space-y-6">
      {LANGUAGES.map(({ code, labelKey }) => {
        const slot = slots.find((s) => s.language === code) ?? {
          language: code,
          full: "missing" as const,
          previews: ["missing", "missing", "missing"] as DocumentLanguageSlot["previews"],
        };
        return (
          <section key={code} aria-labelledby={`lang-${code}`}>
            <h3 id={`lang-${code}`} className="font-semibold mb-2">
              {t(labelKey as Parameters<typeof t>[0])}
            </h3>
            <LanguageSection
              documentId={documentId}
              slot={slot}
              onMarkReady={(mark) => handleMarkReady(code, mark)}
            />
          </section>
        );
      })}
    </div>
  );
}
