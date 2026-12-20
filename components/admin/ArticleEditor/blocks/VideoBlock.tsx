"use client";

import { publicConfig } from "@/lib/config.public";
import { t } from "@/messages/en";

export type VideoBlockStatus = "ready" | "hidden" | "deleted";

interface VideoBlockProps {
  videoId: string;
  title: string;
  thumbnailKey: string;
  status: VideoBlockStatus;
  onRemove: () => void;
}

export default function VideoBlock({ title, thumbnailKey, status, onRemove }: VideoBlockProps) {
  const thumbSrc = thumbnailKey ? `${publicConfig.mediaCdnUrl}/${thumbnailKey}` : null;

  if (status === "deleted") {
    return (
      <figure className="my-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3">
        <p role="alert" className="text-sm text-destructive">{t("editor.video.hidden_warning")}</p>
      </figure>
    );
  }

  return (
    <figure className="my-3 flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
      {status === "hidden" && (
        <p role="alert" className="mb-2 text-xs text-amber-600">{t("editor.video.hidden_warning")}</p>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {thumbSrc && (
        <img src={thumbSrc} alt={title} className="h-14 w-20 shrink-0 rounded object-cover" />
      )}
      <figcaption className="flex-1 text-sm font-medium">{title}</figcaption>
      <button
        type="button"
        aria-label={t("editor.video.remove")}
        onClick={onRemove}
        className="shrink-0 rounded px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
      >
        {t("editor.video.remove")}
      </button>
    </figure>
  );
}
