"use server";

import { moderateComment } from "@/lib/engagement/actions/moderateComment";
import { bulkRejectComments } from "@/lib/engagement/actions/bulkRejectComments";

export async function moderateCommentAction(
  commentId: string,
  action: "approve" | "reject" | "delete" | "restore"
) {
  return moderateComment(commentId, action);
}

export async function bulkRejectAction(ids: string[]) {
  return bulkRejectComments(ids);
}
