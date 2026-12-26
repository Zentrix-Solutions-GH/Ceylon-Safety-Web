import "server-only";

import { z } from "zod";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { checkAdminWriteLimit, checkAdminDestructiveLimit } from "@/lib/ratelimit";
import { purgeArticle, purgeVideo } from "@/lib/cache/purge";
import { auditOrLog } from "@/lib/engagement/actions/auditOrLog";
import { refuseStaff } from "@/lib/engagement/actions/refuseStaff";
import { getSuperAdminIdsStrict } from "@/lib/admin/today";
import { moderationCommentIdSchema } from "@/lib/validation/comment";
import type { CommentStatus, ModerateAction, ModerateCommentResult } from "@/types/comment";
import type { AuditEventName } from "@/types/audit";

const moderateInputSchema = z.object({
  id: moderationCommentIdSchema,
  contentType: z.enum(["article", "video"]),
  action: z.enum(["approve", "reject", "delete", "restore"]),
  fromStatus: z.enum(["pending", "approved", "rejected"]),
});

// Legal transitions: { currentStatus -> allowed actions }
const LEGAL: Record<string, ModerateAction[]> = {
  pending:  ["approve", "reject"],
  approved: ["reject", "delete"],
  rejected: ["restore"],
};

const AUDIT_ACTION: Record<ModerateAction, AuditEventName> = {
  approve: "comment.approve",
  reject:  "comment.reject",
  delete:  "comment.delete",
  restore: "comment.restore",
};

// delete removes the row, so it has no target status.
const TARGET_STATUS: Record<Exclude<ModerateAction, "delete">, CommentStatus> = {
  approve: "approved",
  reject:  "rejected",
  restore: "approved",
};

// The stricter 10/min destructive bucket (AC9): deletes and approvals. A restore
// publishes a comment, so it counts as an approval.
const DESTRUCTIVE: ModerateAction[] = ["delete", "approve", "restore"];

export async function moderateComment(input: unknown): Promise<ModerateCommentResult> {
  // Auth first — actor identity must come from the verified session, not the caller
  const auth = await requireStaff("comments.moderate");
  if (!auth.ok) return refuseStaff(auth.code);

  const actorId = auth.user.id;

  const parsed = moderateInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_failed" };
  const { id, contentType, action, fromStatus } = parsed.data;

  const limitResult = DESTRUCTIVE.includes(action)
    ? await checkAdminDestructiveLimit(actorId)
    : await checkAdminWriteLimit(actorId);
  if (!limitResult.ok) return { ok: false, code: "rate_limited" };

  const sb = createSupabaseServiceRoleClient();
  const isArticle = contentType === "article";
  const table = isArticle ? "article_comments" : "video_comments";

  const { data: comment, error: fetchError } = isArticle
    ? await sb.from("article_comments").select("id, status, user_id, article_id").eq("id", id).maybeSingle()
    : await sb.from("video_comments").select("id, status, user_id, video_id").eq("id", id).maybeSingle();

  if (fetchError) return failed(fetchError);
  if (!comment) return { ok: false, code: "not_found" };

  // Admin panel design §4.5: a Super Admin's comment does not exist for this queue.
  let saIds: string[];
  try {
    saIds = await getSuperAdminIdsStrict();
  } catch (e) {
    return failed({ code: "super_admin_ids", message: (e as Error).message });
  }
  if (saIds.includes(comment.user_id)) {
    await auditOrLog({
      action: "permission.denied",
      actorId,
      entityType: "comment",
      entityId: id,
      after: { permission: "comments.moderate", contentType },
    });
    return { ok: false, code: "not_found" };
  }

  const currentStatus = comment.status;
  const contentId = "article_id" in comment ? comment.article_id : comment.video_id;

  // The moderator decided on a view that is out of date; do not overwrite the newer decision.
  if (currentStatus !== fromStatus) {
    return { ok: false, code: "validation_failed", reason: "already_done" };
  }

  if (!(LEGAL[currentStatus] ?? []).includes(action)) {
    const isAlreadyDone = action !== "delete" && TARGET_STATUS[action] === currentStatus;
    return { ok: false, code: "validation_failed", reason: isAlreadyDone ? "already_done" : "wrong_state" };
  }

  // The status filter makes the write atomic (EC2): of two concurrent moderators
  // only one gets a row back.
  const write =
    action === "delete"
      ? sb.from(table).delete()
      : sb.from(table).update({
          status: TARGET_STATUS[action],
          moderated_by: actorId,
          moderated_at: new Date().toISOString(),
        });
  const { data: written, error: writeError } = await write
    .eq("id", id)
    .eq("status", currentStatus)
    .select("id");

  if (writeError) return failed(writeError);
  if (!written || written.length === 0) {
    return { ok: false, code: "validation_failed", reason: "already_done" };
  }

  await auditOrLog({
    action: AUDIT_ACTION[action],
    actorId,
    entityType: "comment",
    entityId: id,
    after: {
      ...(action !== "delete" && { status: TARGET_STATUS[action] }),
      contentType,
      contentId,
    },
  });

  const purgeResult = isArticle
    ? await purgeArticle(contentId, "publish", actorId)
    : await purgeVideo(contentId, actorId);
  if (!purgeResult.ok) return { ok: false, code: "purge_failed" };

  return { ok: true };
}

function failed(error: { code: string; message: string }): ModerateCommentResult {
  console.error("[moderateComment]", "query failed", { code: error.code, message: error.message });
  return { ok: false, code: "unknown" };
}
