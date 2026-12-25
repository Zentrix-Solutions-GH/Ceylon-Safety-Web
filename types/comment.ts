// S-050: Article likes + comments backend contract.
// Backend defines; frontend consumes (S-061).

import type { ErrorCode } from "@/types/auth";

export type RateLimitReason = "hourly" | "pending_cap";

export type CommentStatus = "pending" | "approved" | "rejected";

export interface Comment {
  id: string;
  articleId: string;
  author: {
    displayName: string;
    isStaff: boolean;
  };
  body: string;
  createdAt: string;
}

export interface MyComment {
  id: string;
  body: string;
  status: "pending" | "rejected";
  createdAt: string;
}

export interface CommentCursor {
  createdAt: string;
  id: string;
}

export interface CommentListResult {
  comments: Comment[];
  nextCursor: CommentCursor | null;
}

export interface MyCommentListResult {
  comments: MyComment[];
}

export interface PostCommentInput {
  kind: "article";
  id: string;
  text: string;
}

export interface PostCommentResult {
  id: string;
}

export interface LikeResult {
  liked: boolean;
  count: number;
}

export interface LikeStatusResult {
  liked: boolean | null;
  count: number;
}

// S-061 contract aliases (content system design section 10.2)
export type PublicComment = Comment;
export type PendingComment = Pick<MyComment, "id" | "body"> & { status: "pending" };

// S-051: Comment moderation types (backend defines; frontend consumes in S-062)

export type ModerationState = "pending" | "approved" | "rejected" | "deleted";

// Subset of ModerationState that the list endpoint accepts; "deleted" is not listable.
export type ListableCommentState = "pending" | "approved" | "rejected";

export type ModerateAction = "approve" | "reject" | "delete" | "restore";

export interface ModerationRow {
  id: string;
  body: string;
  status: ListableCommentState;
  contentType: CommentContentType;
  /** null when the article or video is deleted. */
  contentTitle: string | null;
  /** Set only for an article the public can open; null for videos, hidden or deleted content. */
  contentSlug: string | null;
  contentId: string;      // article_id or video_id UUID
  /** null when the writer is deleted. */
  writerDisplayName: string | null;
  writerSuspended: boolean;
  createdAt: string;
  /** null when unknown or when the moderator is a Super Admin (hidden from other staff). */
  moderatorName: string | null;
  moderatedAt: string | null;
}

export interface ModerationListResult {
  comments: ModerationRow[];
  nextCursor: { createdAt: string; id: string } | null;
  /** All pending comments, as in the sidebar badge; null when it could not be counted. */
  pendingCount: number | null;
}

export type CommentContentType = "article" | "video";

/** Article and video comments live in separate tables, so an id alone is ambiguous. */
export interface CommentRef {
  id: string;
  contentType: CommentContentType;
}

export interface ModerateCommentInput extends CommentRef {
  action: ModerateAction;
  /** The status the moderator was looking at; the action is refused if it has changed since. */
  fromStatus: ListableCommentState;
}

export type ModerateCommentResult =
  | { ok: true }
  | { ok: false; code: ErrorCode; reason?: string };

export interface BulkRejectResult {
  ok: true;
  rejected: string[];
  skipped: string[];
}
