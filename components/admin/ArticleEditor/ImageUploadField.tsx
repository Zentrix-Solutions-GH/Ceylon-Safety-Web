"use client";

import { useRef, useState, useEffect } from "react";
import { resizeImage } from "@/lib/content/image-resize";
import { useMediaUpload } from "@/hooks/useMediaUpload";
import { t } from "@/messages/en";
import type { AllowedImageMime } from "@/types/media";

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_ALT_LENGTH = 200;
const MAX_CAPTION_LENGTH = 200;

interface ImageUploadFieldProps {
  onInsert: (attrs: {
    mediaId: string;
    previewSrc: string;
    alt: string;
    decorative: boolean;
    caption: string;
  }) => void;
  onCancel: () => void;
}

export default function ImageUploadField({ onInsert, onCancel }: ImageUploadFieldProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [alt, setAlt] = useState("");
  const [decorative, setDecorative] = useState(false);
  const [caption, setCaption] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [altError, setAltError] = useState<string | null>(null);
  const [resizeStatus, setResizeStatus] = useState<"idle" | "resizing">("idle");
  const [previewSrc, setPreviewSrc] = useState("");
  const [pendingMediaId, setPendingMediaId] = useState<string | null>(null);
  const originalMimeRef = useRef<AllowedImageMime>("image/jpeg");
  const variantsRef = useRef<Awaited<ReturnType<typeof resizeImage>> | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  // Revoke any outstanding blob URL on unmount
  useEffect(() => () => { if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current); }, []);

  const { status: uploadStatus, errorCode, upload, retry } = useMediaUpload({
    onSuccess: (mediaId) => {
      setPendingMediaId(mediaId);
    },
    onError: () => {},
    onUploadFailed: () => {},
  });

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);

    if (!ALLOWED_MIME.has(file.type)) {
      setFileError(t("editor.image.file_type_not_allowed"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFileError(t("editor.image.file_too_large"));
      return;
    }

    setResizeStatus("resizing");
    try {
      const variants = await resizeImage(file);
      variantsRef.current = variants;
      originalMimeRef.current = file.type as AllowedImageMime;

      // Build local preview from the smallest variant; revoke the previous blob URL
      const smallest = variants.reduce((a, b) => (a.width <= b.width ? a : b));
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      const newUrl = URL.createObjectURL(smallest.blob);
      blobUrlRef.current = newUrl;
      setPreviewSrc(newUrl);

      setResizeStatus("idle");
      await upload(variants, file.type as AllowedImageMime);
    } catch (err: unknown) {
      setResizeStatus("idle");
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("5 MB") || msg.includes("exceeds")) {
        setFileError(t("editor.image.file_too_large"));
      } else if (msg.includes("6000") || msg.includes("dimensions")) {
        setFileError(t("editor.image.dimension_too_large"));
      } else if (msg.includes("Unsupported")) {
        setFileError(t("editor.image.file_type_not_allowed"));
      } else {
        setFileError(t("editor.image.could_not_process"));
      }
    }
  }

  function handleInsert(e: React.FormEvent) {
    e.preventDefault();
    if (!decorative && !alt.trim()) {
      setAltError(t("editor.image.alt_required"));
      return;
    }
    if (!pendingMediaId) return;
    // Transfer blob URL ownership to the inserted node before unmounting —
    // clearing blobUrlRef prevents the cleanup from revoking a URL the editor still needs.
    const src = previewSrc;
    blobUrlRef.current = null;
    onInsert({ mediaId: pendingMediaId, previewSrc: src, alt, decorative, caption });
  }

  const canInsert = pendingMediaId !== null && uploadStatus === "ready";
  const isUploading = resizeStatus === "resizing" || uploadStatus === "uploading" || uploadStatus === "pending";

  const inputCls = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <form
        onSubmit={handleInsert}
        className="flex w-full max-w-md flex-col rounded-lg bg-background shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 id="image-dialog-title" className="font-semibold">{t("editor.toolbar.insert_image")}</h2>
          <button
            type="button"
            onClick={onCancel}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-4 py-4">
          {/* File picker */}
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="image-file">
              {t("editor.toolbar.insert_image")}
            </label>
            <input
              id="image-file"
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label={t("editor.toolbar.insert_image")}
              onChange={handleFileChange}
              className="w-full text-sm"
            />
          </div>

          {fileError && <p role="alert" className="text-sm text-destructive">{fileError}</p>}
          {resizeStatus === "resizing" && <p role="status" className="text-sm text-muted-foreground">{t("editor.image.resizing")}</p>}
          {uploadStatus === "uploading" && <p role="status" className="text-sm text-muted-foreground">{t("editor.image.uploading")}</p>}

          {uploadStatus === "error" && errorCode === "rate_limited" && (
            <p role="alert" className="text-sm text-destructive">{t("editor.image.rate_limited")}</p>
          )}
          {uploadStatus === "error" && errorCode !== "rate_limited" && (
            <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <span>{t("editor.image.upload_failed")}</span>
              <button type="button" onClick={() => retry()} className="underline">{t("editor.image.retry")}</button>
            </div>
          )}
          {uploadStatus === "upload_failed" && (
            <p role="alert" className="text-sm text-destructive">
              {errorCode === "location_data_found" ? t("editor.image.location_data_found") : t("editor.image.upload_failed")}
            </p>
          )}

          {previewSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewSrc} alt="" aria-hidden className="max-h-32 rounded object-contain" />
          )}

          {/* Alt text */}
          <div className="space-y-1">
            <label htmlFor="image-alt" className="text-sm font-medium">{t("editor.image.alt_label")}</label>
            <input
              id="image-alt"
              type="text"
              value={alt}
              maxLength={MAX_ALT_LENGTH}
              disabled={decorative}
              onChange={(e) => { setAlt(e.target.value); setAltError(null); }}
              aria-required={!decorative}
              className={inputCls}
            />
            {altError && <span role="alert" className="text-xs text-destructive">{altError}</span>}
          </div>

          {/* Decorative checkbox */}
          <div className="flex items-center gap-2">
            <input
              id="image-decorative"
              type="checkbox"
              checked={decorative}
              onChange={(e) => { setDecorative(e.target.checked); setAltError(null); }}
              className="h-4 w-4"
            />
            <label htmlFor="image-decorative" className="text-sm">{t("editor.image.decorative_label")}</label>
          </div>

          {/* Caption */}
          <div className="space-y-1">
            <label htmlFor="image-caption" className="text-sm font-medium">{t("editor.image.caption_label")}</label>
            <input
              id="image-caption"
              type="text"
              value={caption}
              maxLength={MAX_CAPTION_LENGTH}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={t("editor.image.caption_placeholder")}
              className={inputCls}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
          >
            {t("editor.image.cancel")}
          </button>
          <button
            type="submit"
            disabled={!canInsert || isUploading}
            className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {t("editor.image.insert")}
          </button>
        </div>
      </form>
    </div>
  );
}
