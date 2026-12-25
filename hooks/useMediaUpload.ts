"use client";

import { useState, useCallback, useRef } from "react";
import { getImageUploadLink } from "@/lib/media/actions/getImageUploadLink";
import { confirmImageUpload } from "@/lib/media/actions/confirmImageUpload";
import type { ResizedVariant } from "@/lib/content/image-resize";
import type { GetImageUploadLinkInput } from "@/types/media";

export type UploadStatus = "idle" | "uploading" | "pending" | "ready" | "error" | "upload_failed";
export type UploadErrorCode = "rate_limited" | "not_allowed" | "validation_failed" | "network" | "server_error" | "location_data_found" | null;

interface UseMediaUploadOptions {
  onSuccess?: (mediaId: string) => void;
  onError?: (code: UploadErrorCode) => void;
  onUploadFailed?: () => void;
}

interface UseMediaUploadReturn {
  status: UploadStatus;
  errorCode: UploadErrorCode;
  upload: (variants: ResizedVariant[]) => Promise<void>;
  retry: () => Promise<void>;
}

export function useMediaUpload(options: UseMediaUploadOptions): UseMediaUploadReturn {
  const [status, setStatus] = useState<UploadStatus>("idle");
  const [errorCode, setErrorCode] = useState<UploadErrorCode>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Monotonic counter — incremented each runUpload call so stale responses are ignored
  const uploadIdRef = useRef(0);

  // Keep last upload args for retry
  const lastVariantsRef = useRef<ResizedVariant[] | null>(null);
  const pendingMediaIdRef = useRef<string | null>(null);

  const runUpload = useCallback(
    async (variants: ResizedVariant[], existingMediaId?: string) => {
      uploadIdRef.current += 1;
      const thisUploadId = uploadIdRef.current;
      // True once a newer upload has started (rapid file re-pick): this run must change nothing.
      const isStale = () => uploadIdRef.current !== thisUploadId;
      const failWithNetworkError = () => {
        setStatus("error");
        setErrorCode("network");
        optionsRef.current.onError?.("network");
      };

      setStatus("uploading");
      setErrorCode(null);

      const input: GetImageUploadLinkInput = {
        // Declare what is actually sent: the encoded blob, not the source file.
        mimeType: variants[0].mimeType,
        variants: variants.map((v) => ({
          width: v.width,
          sizeCap: v.blob.size,
          mimeType: v.mimeType,
        })) as GetImageUploadLinkInput["variants"],
        ...(existingMediaId ? { mediaId: existingMediaId } : {}),
      };

      let linkResult: Awaited<ReturnType<typeof getImageUploadLink>>;
      try {
        linkResult = await getImageUploadLink(input);
      } catch {
        if (!isStale()) failWithNetworkError();
        return;
      }
      if (isStale()) return;

      if (!linkResult.ok) {
        const code = linkResult.code as UploadErrorCode;
        setStatus("error");
        setErrorCode(code);
        optionsRef.current.onError?.(code);
        return;
      }

      const { mediaId, links } = linkResult;
      pendingMediaIdRef.current = mediaId;

      // PUT each variant directly to R2
      try {
        await Promise.all(
          links.map((link) => {
            const variant = variants.find((v) => v.width === link.width);
            if (!variant) return Promise.resolve();
            return fetch(link.url, {
              method: "PUT",
              headers: { "Content-Type": link.mimeType },
              body: variant.blob,
            }).then((res) => {
              if (!res.ok) throw new Error(`R2 PUT failed: ${res.status}`);
            });
          })
        );
      } catch {
        if (!isStale()) failWithNetworkError();
        return;
      }

      if (isStale()) return;
      setStatus("pending");

      let confirmResult: Awaited<ReturnType<typeof confirmImageUpload>>;
      try {
        confirmResult = await confirmImageUpload(mediaId);
      } catch {
        if (!isStale()) failWithNetworkError();
        return;
      }
      if (isStale()) return;

      if (!confirmResult.ok) {
        setStatus("upload_failed");
        setErrorCode(confirmResult.code as UploadErrorCode);
        optionsRef.current.onUploadFailed?.();
        return;
      }

      setStatus("ready");
      optionsRef.current.onSuccess?.(mediaId);
    },
    []
  );

  const upload = useCallback(
    async (variants: ResizedVariant[]) => {
      lastVariantsRef.current = variants;
      pendingMediaIdRef.current = null;
      await runUpload(variants);
    },
    [runUpload]
  );

  const retry = useCallback(async () => {
    if (!lastVariantsRef.current) return;
    await runUpload(lastVariantsRef.current, pendingMediaIdRef.current ?? undefined);
  }, [runUpload]);

  return { status, errorCode, upload, retry };
}
