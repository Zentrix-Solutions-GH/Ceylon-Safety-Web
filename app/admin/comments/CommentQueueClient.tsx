"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/messages/en";
import type { ErrorCode } from "@/types/auth";
import type { ListableCommentState, ModerateAction, ModerationRow } from "@/types/comment";
import { bulkRejectAction, moderateCommentAction } from "./actions";

const BULK_LIMIT = 100;

/** The server's legal moves; anything else is refused. */
const LEGAL_ACTIONS: Record<ListableCommentState, readonly ModerateAction[]> = {
  pending: ["approve", "reject"],
  approved: ["reject", "delete"],
  rejected: ["restore"],
};

interface Failure {
  message: string;
  way?: { href: string; label: string };
}

function failureFor(code?: ErrorCode): Failure {
  switch (code) {
    case "rate_limited":
      return { message: t("errors.rate_limited") };
    case "not_allowed":
      return { message: t("errors.not_allowed") };
    case "mfa_required":
      return {
        message: t("errors.mfa_required"),
        way: { href: "/admin/mfa", label: t("admin.load_error.go_to_mfa") },
      };
    case "reauth_required":
      return {
        message: t("errors.reauth_required"),
        way: { href: "/sign-in", label: t("admin.load_error.go_to_sign_in") },
      };
    default:
      return { message: t("admin.comments.error_generic") };
  }
}

// Assembled from parts so server and browser render the same text (no hydration mismatch).
const DATE_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Colombo",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatDateTime(iso: string): string {
  const p = Object.fromEntries(DATE_PARTS.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

function writerName(row: ModerationRow): string {
  return row.writerDisplayName ?? t("admin.comments.deleted_user");
}

function FailureAlert({ failure }: { failure: Failure }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {failure.message}{" "}
      {failure.way && (
        <Link href={failure.way.href} className="underline underline-offset-4">
          {failure.way.label}
        </Link>
      )}
    </p>
  );
}

interface Props {
  state: ListableCommentState;
  comments: ModerationRow[];
}

export function CommentQueueClient({ state, comments }: Props) {
  const router = useRouter();
  // Only what was handled is kept locally; a new list from the server replaces it.
  const [handled, setHandled] = React.useState<ReadonlySet<string>>(new Set());
  const [seenComments, setSeenComments] = React.useState(comments);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const [rowFailures, setRowFailures] = React.useState<Record<string, Failure>>({});
  const [bulkFailure, setBulkFailure] = React.useState<Failure | null>(null);
  const [deleteRow, setDeleteRow] = React.useState<ModerationRow | null>(null);
  // State updates too late to stop a double click; the ref is read synchronously.
  const inFlight = React.useRef(new Set<string>());

  if (seenComments !== comments) {
    setSeenComments(comments);
    setHandled(new Set());
  }

  const rows = comments.filter((row) => !handled.has(row.id));
  const selectedRows = rows.filter((row) => selected.has(row.id));
  const atLimit = selectedRows.length >= BULK_LIMIT;
  const canSelect = state === "pending";
  const allSelected = rows.length > 0 && selectedRows.length === Math.min(rows.length, BULK_LIMIT);

  function setInFlight(ids: string[], on: boolean) {
    for (const id of ids) {
      if (on) inFlight.current.add(id);
      else inFlight.current.delete(id);
    }
    setBusy(new Set(inFlight.current));
  }

  /** The decision is stored: drop the rows and fetch the new list and sidebar badge. */
  function finish(ids: string[], message: string) {
    setHandled((prev) => new Set([...prev, ...ids]));
    setSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    setNotice(message);
    router.refresh();
  }

  function clearMessages(id?: string) {
    setNotice("");
    setBulkFailure(null);
    if (id) {
      setRowFailures((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id)));
    }
  }

  async function moderate(row: ModerationRow, action: ModerateAction) {
    const { id, contentType } = row;
    if (inFlight.current.has(id)) return;
    setInFlight([id], true);
    clearMessages(id);
    const fail = (code?: ErrorCode) => setRowFailures((prev) => ({ ...prev, [id]: failureFor(code) }));
    try {
      const result = await moderateCommentAction({ id, contentType, action });
      if (result.ok) {
        finish([id], t(`admin.comments.success.${action}`));
      } else if (result.code === "purge_failed") {
        finish([id], t("errors.purge_failed"));
      } else if (
        result.code === "not_found" ||
        (result.code === "validation_failed" &&
          (result.reason === "already_done" || result.reason === "wrong_state"))
      ) {
        finish([id], t("admin.comments.already_handled"));
      } else {
        fail(result.code);
      }
    } catch {
      fail();
    } finally {
      setInFlight([id], false);
    }
  }

  async function bulkReject() {
    const targets = selectedRows.filter((row) => !inFlight.current.has(row.id));
    if (bulkBusy || targets.length === 0) return;
    const ids = targets.map((row) => row.id);
    setInFlight(ids, true);
    setBulkBusy(true);
    clearMessages();
    try {
      const result = await bulkRejectAction(targets.map(({ id, contentType }) => ({ id, contentType })));
      if (result.ok) {
        finish(
          ids,
          t("admin.comments.bulk_reject_success", {
            rejected: String(result.rejected.length),
            skipped: String(result.skipped.length),
          }),
        );
      } else if (result.code === "purge_failed") {
        finish(ids, t("errors.purge_failed"));
      } else {
        setBulkFailure(failureFor(result.code));
      }
    } catch {
      setBulkFailure(failureFor());
    } finally {
      setInFlight(ids, false);
      setBulkBusy(false);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id) && !atLimit) next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(rows.slice(0, BULK_LIMIT).map((row) => row.id)));
  }

  return (
    <div className="space-y-4">
      {/* Always mounted, so screen readers announce the text when it changes. */}
      <p role="status" className={notice ? "rounded-md border border-border bg-muted px-4 py-2 text-sm" : "sr-only"}>
        {notice}
      </p>

      {canSelect && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <Checkbox checked={allSelected} onCheckedChange={toggleAll} disabled={bulkBusy} />
            {t("admin.comments.bulk_select_all")}
          </label>
          <span className="text-sm text-muted-foreground">
            {t("admin.comments.selected_count", { count: String(selectedRows.length) })}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={bulkBusy || selectedRows.length === 0}
            onClick={bulkReject}
          >
            {t("admin.comments.action.bulk_reject")}
          </Button>
          {atLimit && <p className="w-full text-sm text-muted-foreground">{t("admin.comments.bulk_limit")}</p>}
        </div>
      )}
      {bulkFailure && <FailureAlert failure={bulkFailure} />}

      {rows.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{t("admin.comments.empty")}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const name = writerName(row);
            const rowBusy = busy.has(row.id);
            const failure = rowFailures[row.id];
            const bodyId = `comment-body-${row.id}`;
            const title =
              row.contentTitle ??
              t(row.contentType === "video" ? "admin.comments.deleted_video" : "admin.comments.deleted_article");
            return (
              <li key={row.id} className="flex gap-3 rounded-md border border-border p-4">
                {canSelect && (
                  <Checkbox
                    aria-label={t("admin.comments.select_comment", { name })}
                    checked={selected.has(row.id)}
                    onCheckedChange={() => toggle(row.id)}
                    disabled={rowBusy || (atLimit && !selected.has(row.id))}
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="break-words font-medium">{name}</span>
                    {row.writerSuspended && (
                      <Badge variant="destructive">{t("admin.comments.writer_suspended")}</Badge>
                    )}
                    <time dateTime={row.createdAt} className="text-muted-foreground">
                      {formatDateTime(row.createdAt)}
                    </time>
                  </div>

                  <p className="break-words text-sm text-muted-foreground">
                    {t(row.contentType === "video" ? "admin.comments.on_video" : "admin.comments.on_article")}{" "}
                    {row.contentType === "article" && row.contentTitle !== null && row.contentSlug ? (
                      <Link href={`/articles/${row.contentSlug}`} className="underline underline-offset-4">
                        {title}
                      </Link>
                    ) : (
                      <span>{title}</span>
                    )}
                  </p>

                  <p id={bodyId} className="whitespace-pre-wrap break-words">
                    {row.body}
                  </p>

                  {row.status !== "pending" && row.moderatedAt && (
                    <p className="text-xs text-muted-foreground">
                      {row.moderatorName
                        ? t("admin.comments.decided_by", {
                            name: row.moderatorName,
                            time: formatDateTime(row.moderatedAt),
                          })
                        : t("admin.comments.decided_at", { time: formatDateTime(row.moderatedAt) })}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {LEGAL_ACTIONS[row.status].map((action) => (
                      <Button
                        key={action}
                        size="sm"
                        variant={action === "delete" ? "destructive" : action === "approve" ? "default" : "outline"}
                        aria-label={t(`admin.comments.action.${action}_aria`, { name })}
                        aria-describedby={bodyId}
                        disabled={rowBusy}
                        onClick={() => (action === "delete" ? setDeleteRow(row) : moderate(row, action))}
                      >
                        {t(`admin.comments.action.${action}`)}
                      </Button>
                    ))}
                  </div>
                  {failure && <FailureAlert failure={failure} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={deleteRow !== null} onOpenChange={(open) => !open && setDeleteRow(null)}>
        {deleteRow && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("admin.comments.confirm_delete_title")}</DialogTitle>
              <DialogDescription>
                {t("admin.comments.confirm_delete_description", { name: writerName(deleteRow) })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2">
              <DialogClose asChild>
                <Button variant="outline">{t("admin.comments.confirm_delete_cancel")}</Button>
              </DialogClose>
              <Button
                variant="destructive"
                onClick={() => {
                  setDeleteRow(null);
                  void moderate(deleteRow, "delete");
                }}
              >
                {t("admin.comments.confirm_delete_confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
