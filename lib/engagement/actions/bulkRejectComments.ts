import "server-only";

import { z } from "zod";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { moderationCommentIdSchema } from "@/lib/validation/comment";
import { checkAdminWriteLimit } from "@/lib/ratelimit";
import { purgeArticle, purgeVideo } from "@/lib/cache/purge";
import { auditOrLog } from "@/lib/engagement/actions/auditOrLog";
import { refuseStaff } from "@/lib/engagement/actions/refuseStaff";
import { getSuperAdminIdsStrict } from "@/lib/admin/today";
import { excludeSuperAdmins } from "@/lib/admin/super-admin-filter";
import type { ErrorCode } from "@/types/auth";
import type { BulkRejectResult, CommentContentType } from "@/types/comment";

const MAX_REFS = 100;

const bulkRejectInputSchema = z
  .array(z.object({ id: moderationCommentIdSchema, contentType: z.enum(["article", "video"]) }))
  .min(1)
  .max(MAX_REFS);

type BulkRejectActionResult = BulkRejectResult | { ok: false; code: ErrorCode };

export async function bulkRejectComments(input: unknown): Promise<BulkRejectActionResult> {
  // Auth first — actorId must come from the verified session
  const auth = await requireStaff("comments.moderate");
  if (!auth.ok) return refuseStaff(auth.code);

  const actorId = auth.user.id;

  const parsed = bulkRejectInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_failed" };
  const refs = parsed.data;

  const limitResult = await checkAdminWriteLimit(actorId);
  if (!limitResult.ok) return { ok: false, code: "rate_limited" };

  const sb = createSupabaseServiceRoleClient();
  const idsOf = (type: CommentContentType) => [
    ...new Set(refs.filter((r) => r.contentType === type).map((r) => r.id)),
  ];
  const articleIds = idsOf("article");
  const videoIds = idsOf("video");
  const change = { status: "rejected", moderated_by: actorId, moderated_at: new Date().toISOString() };

  let saIds: string[];
  try {
    saIds = await getSuperAdminIdsStrict();
  } catch (e) {
    console.error("[bulkRejectComments]", "failed", { message: (e as Error).message });
    return { ok: false, code: "unknown" };
  }

  // The status and Super Admin filters are on the UPDATE itself, so a row somebody
  // decided meanwhile, or a Super Admin's row, is left alone and comes back as skipped.
  const [articles, videos] = await Promise.all([
    articleIds.length
      ? excludeSuperAdmins(sb.from("article_comments").update(change).in("id", articleIds).eq("status", "pending"), saIds).select("id, article_id")
      : { data: [], error: null },
    videoIds.length
      ? excludeSuperAdmins(sb.from("video_comments").update(change).in("id", videoIds).eq("status", "pending"), saIds).select("id, video_id")
      : { data: [], error: null },
  ]);

  const changed = [
    ...(articles.data ?? []).map((r) => ({ id: r.id, contentType: "article" as const, contentId: r.article_id })),
    ...(videos.data ?? []).map((r) => ({ id: r.id, contentType: "video" as const, contentId: r.video_id })),
  ];

  // Audit and purge what did change, even if the other table's update failed.
  await Promise.all(
    changed.map(({ id, contentType, contentId }) =>
      auditOrLog({
        action: "comment.reject",
        actorId,
        entityType: "comment",
        entityId: id,
        after: { status: "rejected", contentType, contentId },
      })
    )
  );

  // Per table: a customer can give an article and a video comment the same id.
  const skippedOf = (type: CommentContentType, ids: string[]) =>
    ids.filter((id) => !changed.some((c) => c.contentType === type && c.id === id));
  const skippedArticles = skippedOf("article", articleIds);
  const skippedVideos = skippedOf("video", videoIds);
  await auditDenied(sb, actorId, saIds, skippedArticles, skippedVideos);

  const contentOf = (type: CommentContentType) => [
    ...new Set(changed.filter((c) => c.contentType === type).map((c) => c.contentId)),
  ];
  const purgeResults = await Promise.all([
    ...contentOf("article").map((id) => purgeArticle(id, "publish", actorId)),
    ...contentOf("video").map((id) => purgeVideo(id, actorId)),
  ]);

  const error = articles.error ?? videos.error;
  if (error) {
    console.error("[bulkRejectComments]", "update failed", { code: error.code, message: error.message });
    return { ok: false, code: "unknown" };
  }
  if (purgeResults.some((r) => !r.ok)) return { ok: false, code: "purge_failed" };

  const rejected = changed.map((c) => c.id);
  return { ok: true, rejected, skipped: [...skippedArticles, ...skippedVideos] };
}

/** One permission.denied row per skipped Super Admin comment, as in moderateComment. */
async function auditDenied(
  sb: ReturnType<typeof createSupabaseServiceRoleClient>,
  actorId: string,
  saIds: string[],
  articleIds: string[],
  videoIds: string[],
): Promise<void> {
  if (saIds.length === 0) return;
  const lookup = async (contentType: CommentContentType, ids: string[]) => {
    if (ids.length === 0) return;
    const table = contentType === "article" ? "article_comments" : "video_comments";
    const { data, error } = await sb.from(table).select("id").in("id", ids).in("user_id", saIds);
    // The rejects are already saved, so a failed lookup must not fail the request.
    // The log keeps who tried what; some of these ids may only be already handled comments.
    if (error) {
      console.error("[bulkRejectComments]", "denied lookup failed", {
        code: error.code,
        actorId,
        contentType,
        commentIds: ids,
      });
    }
    await Promise.all(
      (data ?? []).map(({ id }) =>
        auditOrLog({
          action: "permission.denied",
          actorId,
          entityType: "comment",
          entityId: id,
          after: { permission: "comments.moderate", contentType },
        })
      )
    );
  };
  await Promise.all([lookup("article", articleIds), lookup("video", videoIds)]);
}
