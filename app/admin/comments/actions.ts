"use server";

import { moderateComment } from "@/lib/engagement/actions/moderateComment";
import { bulkRejectComments } from "@/lib/engagement/actions/bulkRejectComments";
import type { CommentRef, ModerateCommentInput } from "@/types/comment";

// Thin wrappers: the lib functions check permission and validate on the server.
export async function moderateCommentAction(input: ModerateCommentInput) {
  return moderateComment(input);
}

export async function bulkRejectAction(items: CommentRef[]) {
  return bulkRejectComments(items);
}
