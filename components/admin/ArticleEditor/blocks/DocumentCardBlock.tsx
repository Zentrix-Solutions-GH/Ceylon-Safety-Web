"use client";

import { publicConfig } from "@/lib/config.public";
import { t } from "@/messages/en";

interface DocumentCardBlockProps {
  documentId: string;
  slug: string;
  title: string;
  price: number;
  previewUrl?: string;
  onRemove: () => void;
}

export default function DocumentCardBlock({
  title,
  price,
  previewUrl,
  onRemove,
}: DocumentCardBlockProps) {
  const thumbSrc = previewUrl
    ? previewUrl.startsWith("http")
      ? previewUrl
      : `${publicConfig.mediaCdnUrl}/${previewUrl}`
    : null;

  const priceLKR = (price / 100).toLocaleString("en-LK", {
    style: "currency",
    currency: "LKR",
    minimumFractionDigits: 0,
  });

  return (
    <figure className="my-3 flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
      {thumbSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbSrc} alt={title} className="h-14 w-14 shrink-0 rounded object-cover" />
      ) : (
        <div className="h-14 w-14 shrink-0 rounded bg-muted" aria-hidden="true" />
      )}
      <figcaption className="flex flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{priceLKR}</span>
        <span className="text-xs text-primary">{t("editor.document_card.view_label")}</span>
      </figcaption>
      <button
        type="button"
        aria-label={t("editor.document_card.remove")}
        onClick={onRemove}
        className="shrink-0 rounded px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
      >
        {t("editor.document_card.remove")}
      </button>
    </figure>
  );
}
