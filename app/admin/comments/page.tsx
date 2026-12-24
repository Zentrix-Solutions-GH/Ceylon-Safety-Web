import type { Metadata } from "next";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { t } from "@/messages/en";
import { CommentQueueClient } from "./CommentQueueClient";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function Page({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string; cursor?: string }>;
} = {}) {
  const { state = "pending" } = (await searchParams) ?? {};
  const validState = ["pending", "approved", "rejected"].includes(state) ? state : "pending";

  const result = await listCommentsForModeration({ state: validState });
  const comments = result.ok ? result.comments : [];
  const nextCursor = result.ok ? result.nextCursor : null;

  return (
    <main>
      <h1>{t("admin.comments.page_title")}</h1>
      <CommentQueueClient
        initialComments={comments}
        nextCursor={nextCursor}
        initialState={validState}
      />
    </main>
  );
}
