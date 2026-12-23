import { useId, type ReactNode } from "react";
import Link from "next/link";

import { formatCount } from "@/lib/utils/price";
import { t } from "@/messages/en";
import type { DashboardPreviewLine } from "@/types/admin";

/**
 * L-001 — one dashboard card (design §6, §8.2).
 * Title, big number, a preview slot, and the whole card is the link.
 */

interface DashboardCardProps {
  title: string;
  /** Already formatted for display — money through formatPrice, counts localised. */
  value: string;
  /** Small line under the big number, e.g. "This month". */
  note?: string;
  href: string;
  children?: ReactNode;
}

export default function DashboardCard({ title, value, note, href, children }: DashboardCardProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const valueId = `${id}-value`;
  const noteId = `${id}-note`;
  const bodyId = `${id}-body`;

  // The link's name is the title and figure; the rest is read as its description.
  return (
    <Link
      href={href}
      aria-labelledby={`${titleId} ${valueId}`}
      aria-describedby={note ? `${noteId} ${bodyId}` : bodyId}
      className="flex h-full flex-col rounded-lg border bg-background p-4 transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <h2 id={titleId} className="text-sm font-medium text-muted-foreground">
        {title}
      </h2>
      <span id={valueId} className="mt-1 text-3xl font-bold tabular-nums">
        {value}
      </span>
      {note && (
        <span id={noteId} className="text-xs text-muted-foreground">
          {note}
        </span>
      )}
      <div id={bodyId} className="mt-auto">
        {children}
      </div>
    </Link>
  );
}

/**
 * The five-row preview under a card's big number. Values are rendered as React
 * text, never as HTML — comment bodies are user-written content (§6).
 */
export function DashboardPreview({
  lines,
  failed,
}: {
  lines: DashboardPreviewLine[];
  /** The query failed, so an empty list here does not mean there is nothing. */
  failed?: boolean;
}) {
  if (failed) {
    return <p className="mt-3 text-xs text-destructive">{t("admin.dashboard.preview_failed")}</p>;
  }

  if (lines.length === 0) {
    return <p className="mt-3 text-xs text-muted-foreground">{t("admin.dashboard.preview_empty")}</p>;
  }

  return (
    <ul className="mt-3 space-y-1 text-xs" role="list">
      {lines.map((line) => (
        <li key={line.id} className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium">{line.label}</span>
            {line.detail ? <span className="text-muted-foreground"> — {line.detail}</span> : null}
          </span>
          {line.value != null && (
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {formatCount(line.value)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
