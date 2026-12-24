"use client";

import * as React from "react";
import Link from "next/link";
import { t } from "@/messages/en";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { moderateCommentAction, bulkRejectAction } from "./actions";

interface ModerationRow {
  id: string;
  body: string;
  status: "pending" | "approved" | "rejected";
  contentType: "article" | "video";
  contentTitle: string;
  contentSlug: string;
  contentId: string;
  writerDisplayName: string;
  writerSuspended: boolean;
  createdAt: string;
  moderatorName: string | null;
  moderatedAt: string | null;
}

interface Props {
  initialComments: ModerationRow[];
  nextCursor: { createdAt: string; id: string } | null;
  initialState: string;
}

const STATES = ["pending", "approved", "rejected"] as const;

export function CommentQueueClient({ initialComments, initialState }: Props) {
  const [comments, setComments] = React.useState<ModerationRow[]>(initialComments);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = React.useState<string | null>(null);

  function removeComment(id: string) {
    setComments((prev) => prev.filter((c) => c.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  async function handleApprove(id: string) {
    await moderateCommentAction(id, "approve");
    removeComment(id);
  }

  async function handleReject(id: string) {
    await moderateCommentAction(id, "reject");
    removeComment(id);
  }

  async function handleDeleteConfirm() {
    if (!pendingDelete) return;
    const id = pendingDelete;
    setPendingDelete(null);
    await moderateCommentAction(id, "delete");
    removeComment(id);
  }

  async function handleBulkReject() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await bulkRejectAction(ids);
    ids.forEach(removeComment);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function contentLabel(row: ModerationRow): string {
    if (!row.contentTitle) {
      return row.contentType === "video"
        ? t("admin.comments.deleted_video")
        : t("admin.comments.deleted_article");
    }
    return row.contentTitle;
  }

  return (
    <>
      <nav aria-label={t("admin.comments.filter_label")}>
        {STATES.map((s) => (
          <Link
            key={s}
            href={`?state=${s}`}
            aria-current={s === initialState ? "page" : undefined}
          >
            {t(`admin.comments.filter.${s}`)}
          </Link>
        ))}
      </nav>

      <div>
        <Button
          disabled={selectedIds.size === 0}
          onClick={handleBulkReject}
          aria-label={t("admin.comments.action.bulk_reject")}
        >
          {t("admin.comments.action.bulk_reject")}
        </Button>
      </div>

      {comments.length === 0 ? (
        <p>{t("admin.comments.empty")}</p>
      ) : (
        <ul>
          {comments.map((row) => (
            <li key={row.id}>
              <input
                type="checkbox"
                aria-label={t("admin.comments.select_comment")}
                checked={selectedIds.has(row.id)}
                onChange={() => toggleSelect(row.id)}
              />

              <p>{row.body}</p>

              <span>{row.writerDisplayName}</span>
              {row.writerSuspended && (
                <Badge aria-label={t("admin.comments.writer_suspended")}>
                  {t("admin.comments.writer_suspended")}
                </Badge>
              )}

              <span>{contentLabel(row)}</span>

              <time dateTime={row.createdAt}>
                {new Date(row.createdAt).toLocaleDateString()}
              </time>

              <Button onClick={() => handleApprove(row.id)}>
                {t("admin.comments.action.approve")}
              </Button>
              <Button onClick={() => handleReject(row.id)}>
                {t("admin.comments.action.reject")}
              </Button>
              <Button onClick={() => setPendingDelete(row.id)}>
                {t("admin.comments.action.delete")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={pendingDelete !== null} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("admin.comments.confirm_delete_title")}</DialogTitle>
            <DialogDescription>{t("admin.comments.confirm_delete_description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("admin.comments.confirm_delete_cancel")}</Button>
            </DialogClose>
            <Button onClick={handleDeleteConfirm}>
              {t("admin.comments.confirm_delete_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
