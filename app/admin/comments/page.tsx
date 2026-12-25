// L-010: /admin/comments — the moderation queue.
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";

import AdminLoadError from "@/components/admin/AdminLoadError";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { t } from "@/messages/en";
import type { CommentCursor, ListableCommentState, ModerationListResult } from "@/types/comment";
import { CommentQueueClient } from "./CommentQueueClient";

export const metadata: Metadata = {
  title: `${t("admin.comments.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const STATES: readonly ListableCommentState[] = ["pending", "approved", "rejected"];

// The same rule as the server action, so an impossible date never reaches it.
const cursorSchema = z.object({
  createdAt: z.string().datetime({ offset: true }),
  id: z.string().uuid(),
});

/** `?cursor=<createdAt>|<id>`. Anything else, including a repeated value, means the first page. */
function parseCursor(value: string | string[] | undefined): CommentCursor | undefined {
  if (typeof value !== "string") return undefined;
  const [createdAt, id, ...rest] = value.split("|");
  if (rest.length > 0) return undefined;
  return cursorSchema.safeParse({ createdAt, id }).data;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ state?: string | string[]; cursor?: string | string[] }>;
}) {
  const params = await searchParams;
  const state = STATES.find((s) => s === params.state) ?? "pending";
  const cursor = parseCursor(params.cursor);

  let errorCode = "unknown";
  let data: ModerationListResult | null = null;
  try {
    const result = await listCommentsForModeration({ state, cursor });
    if (result.ok) data = result;
    else errorCode = result.code;
  } catch (error) {
    // Name only: the message or the raw object could carry comment text or personal data.
    const name = error instanceof Error ? error.name : typeof error;
    console.error(`[admin/comments] listCommentsForModeration threw: ${name}`);
  }

  if (data === null) {
    return (
      <AdminLoadError
        heading={t("admin.comments.page_title")}
        code={errorCode}
        genericMessage={t("admin.comments.error_generic_load")}
        notAllowedMessage={t("admin.comments.error_not_allowed")}
        retryHref="/admin/comments"
      />
    );
  }

  const next = data.nextCursor;
  const pageLink = "inline-flex min-h-[44px] items-center underline underline-offset-4 hover:text-primary";

  return (
    <div className="max-w-3xl">
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.comments.page_title")}</h1>

      <nav aria-label={t("admin.comments.filter_label")} className="mb-4 flex flex-wrap gap-2">
        {STATES.map((s) => (
          <Link
            key={s}
            href={`?state=${s}`}
            aria-current={s === state ? "page" : undefined}
            className={`inline-flex min-h-[44px] items-center rounded-md border px-4 text-sm font-medium ${
              s === state ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted"
            }`}
          >
            {s === "pending" && data.pendingCount !== null
              ? t("admin.comments.filter.pending_count", { count: String(data.pendingCount) })
              : t(`admin.comments.filter.${s}`)}
          </Link>
        ))}
      </nav>

      {/* The key drops selection and messages when the tab or page changes. */}
      <CommentQueueClient
        key={`${state}|${cursor?.createdAt ?? ""}|${cursor?.id ?? ""}`}
        state={state}
        comments={data.comments}
        hasOtherPages={Boolean(cursor || next)}
      />

      {(cursor || next) && (
        <nav aria-label={t("admin.comments.pagination_label")} className="mt-4 flex justify-between gap-4 text-sm">
          {cursor && (
            <Link href={`?state=${state}`} className={pageLink}>
              {t("admin.comments.first_page")}
            </Link>
          )}
          {next && (
            <Link
              href={`?state=${state}&cursor=${encodeURIComponent(`${next.createdAt}|${next.id}`)}`}
              className={`${pageLink} ml-auto`}
            >
              {t("admin.comments.next_page")}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
