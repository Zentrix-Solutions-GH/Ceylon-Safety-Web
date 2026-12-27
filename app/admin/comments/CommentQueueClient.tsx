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
    case "account_suspended":
      return { message: t("errors.account_suspended") };
    case "mfa_required":
      return {
        message: t("errors.mfa_required"),
        way: { href: "/admin/mfa", label: t("admin.load_error.go_to_mfa") },
      };
    case "reauth_required":
      return {
        message: t("errors.reauth_required"),
        way: { href: `/sign-in?next=${encodeURIComponent("/admin/comments")}`, label: t("admin.load_error.go_to_sign_in") },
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

/** Empty for a value that is not a date (Postgres '-infinity'): formatToParts would throw. */
function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = Object.fromEntries(DATE_PARTS.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

function writerName(row: ModerationRow): string {
  return row.writerDisplayName ?? t("admin.comments.deleted_user");
}

/** A customer can give an article and a video comment the same id, so the id alone is not unique. */
function rowKey(row: ModerationRow): string {
  return `${row.contentType}-${row.id}`;
}

/** One decision on a row: a comment that somebody decides again is a new version. */
function rowVersion(row: ModerationRow): string {
  return `${rowKey(row)}|${row.moderatedAt ?? ""}`;
}

const ARIA_DISABLED = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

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
  /** An empty page then does not mean an empty queue. */
  hasOtherPages?: boolean;
}

export function CommentQueueClient({ state, comments, hasOtherPages = false }: Props) {
  const router = useRouter();
  // The versions handled here, hidden until the server's list no longer has them.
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
  const statusRef = React.useRef<HTMLParagraphElement>(null);
  const deleteTrigger = React.useRef<HTMLButtonElement | null>(null);
  // The control that started the last action, watched in case it disappears.
  const acted = React.useRef<HTMLButtonElement | null>(null);

  // Keyboard users must not be dropped on <body> when the control they used goes away.
  React.useLayoutEffect(() => {
    const control = acted.current;
    if (!control || (control.isConnected && !control.disabled)) return;
    acted.current = null;
    const active = document.activeElement;
    if (active === document.body || active === control) statusRef.current?.focus({ preventScroll: true });
  });

  if (seenComments !== comments) {
    setSeenComments(comments);
    // This list may have been fetched before the last action, so a handled row that is
    // still in it stays hidden.
    setHandled(new Set(comments.map(rowVersion).filter((version) => handled.has(version))));
  }

  const rows = comments.filter((row) => !handled.has(rowVersion(row)));
  const selectedRows = rows.filter((row) => selected.has(rowKey(row)));
  const canSelect = state === "pending";
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;

  function setInFlight(keys: string[], on: boolean) {
    for (const key of keys) {
      if (on) inFlight.current.add(key);
      else inFlight.current.delete(key);
    }
    setBusy(new Set(inFlight.current));
  }

  /** The decision is stored: drop the rows and fetch the new list and sidebar badge. */
  function finish(done: ModerationRow[], message: string) {
    const keys = done.map(rowKey);
    setHandled((prev) => new Set([...prev, ...done.map(rowVersion)]));
    setSelected((prev) => new Set([...prev].filter((key) => !keys.includes(key))));
    setNotice(message);
    router.refresh();
  }

  /** Part of the change may have been saved, so fetch the list again. The message stays. */
  function refreshIfUnsure(code?: ErrorCode) {
    if (code === undefined || code === "unknown") router.refresh();
  }

  function clearMessages(rowId?: string) {
    setNotice("");
    setBulkFailure(null);
    if (rowId) {
      setRowFailures((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== rowId)));
    }
  }

  async function moderate(row: ModerationRow, action: ModerateAction, control: HTMLButtonElement | null) {
    const { id, contentType } = row;
    const key = rowKey(row);
    if (inFlight.current.has(key)) return;
    acted.current = control;
    setInFlight([key], true);
    clearMessages(key);
    const fail = (code?: ErrorCode) => {
      setRowFailures((prev) => ({ ...prev, [key]: failureFor(code) }));
      refreshIfUnsure(code);
    };
    try {
      const result = await moderateCommentAction({ id, contentType, action, fromStatus: row.status });
      if (result.ok) {
        finish([row], t(`admin.comments.success.${action}`));
      } else if (result.code === "purge_failed") {
        finish([row], t("errors.purge_failed"));
      } else if (
        result.code === "not_found" ||
        (result.code === "validation_failed" &&
          (result.reason === "already_done" || result.reason === "wrong_state"))
      ) {
        finish([row], t("admin.comments.already_handled"));
      } else {
        fail(result.code);
      }
    } catch {
      fail();
    } finally {
      setInFlight([key], false);
    }
  }

  async function bulkReject(control: HTMLButtonElement) {
    const targets = selectedRows.filter((row) => !inFlight.current.has(rowKey(row)));
    if (bulkBusy || targets.length === 0) return;
    const keys = targets.map(rowKey);
    acted.current = control;
    setInFlight(keys, true);
    setBulkBusy(true);
    clearMessages();
    try {
      const result = await bulkRejectAction(targets.map(({ id, contentType }) => ({ id, contentType })));
      if (result.ok) {
        finish(
          targets,
          t("admin.comments.bulk_reject_success", {
            rejected: String(result.rejected.length),
            skipped: String(result.skipped.length),
          }),
        );
      } else if (result.code === "purge_failed") {
        finish(targets, t("errors.purge_failed"));
      } else {
        setBulkFailure(failureFor(result.code));
        refreshIfUnsure(result.code);
      }
    } catch {
      setBulkFailure(failureFor());
      refreshIfUnsure();
    } finally {
      setInFlight(keys, false);
      setBulkBusy(false);
    }
  }

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(rows.map(rowKey)));
  }

  return (
    <div className="space-y-4">
      {/* Always mounted, so screen readers announce the text when it changes. */}
      <p ref={statusRef} tabIndex={-1} role="status" className={notice ? "sticky top-0 z-10 rounded-md border border-border bg-muted px-4 py-2 text-sm" : "sr-only"}>
        {notice}
      </p>

      {canSelect && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <Checkbox
              checked={allSelected || (selectedRows.length > 0 && "indeterminate")}
              onCheckedChange={toggleAll}
              disabled={bulkBusy}
            />
            {t("admin.comments.bulk_select_all")}
          </label>
          <span className="text-sm text-muted-foreground">
            {t("admin.comments.selected_count", { count: String(selectedRows.length) })}
          </span>
          <Button
            size="sm"
            variant="outline"
            className={`ml-auto ${ARIA_DISABLED}`}
            // aria-disabled while running: a disabled button would lose keyboard focus.
            aria-disabled={bulkBusy || undefined}
            disabled={!bulkBusy && selectedRows.length === 0}
            onClick={(event) => bulkReject(event.currentTarget)}
          >
            {t("admin.comments.action.bulk_reject")}
          </Button>
        </div>
      )}
      {bulkFailure && <FailureAlert failure={bulkFailure} />}

      {rows.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">
          {t(hasOtherPages ? "admin.comments.empty_page" : "admin.comments.empty")}
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const key = rowKey(row);
            const name = writerName(row);
            const rowBusy = busy.has(key);
            const failure = rowFailures[key];
            const bodyId = `comment-body-${key}`;
            const title =
              row.contentTitle ??
              t(row.contentType === "video" ? "admin.comments.deleted_video" : "admin.comments.deleted_article");
            return (
              <li key={key} className="flex gap-3 rounded-md border border-border p-4">
                {canSelect && (
                  <Checkbox
                    aria-label={t("admin.comments.select_comment", { name })}
                    checked={selected.has(key)}
                    onCheckedChange={() => toggle(key)}
                    disabled={rowBusy}
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium [overflow-wrap:anywhere]">{name}</span>
                    {row.writerSuspended && (
                      <Badge variant="destructive">{t("admin.comments.writer_suspended")}</Badge>
                    )}
                    {formatDateTime(row.createdAt) && (
                      <time dateTime={row.createdAt} className="text-muted-foreground">
                        {formatDateTime(row.createdAt)}
                      </time>
                    )}
                  </div>

                  <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {t(row.contentType === "video" ? "admin.comments.on_video" : "admin.comments.on_article")}{" "}
                    {row.contentType === "article" && row.contentTitle !== null && row.contentSlug ? (
                      <Link href={`/articles/${row.contentSlug}`} className="underline underline-offset-4">
                        {title}
                      </Link>
                    ) : (
                      <span>{title}</span>
                    )}
                  </p>

                  <p id={bodyId} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {row.body}
                  </p>

                  {row.status !== "pending" && row.moderatedAt && formatDateTime(row.moderatedAt) && (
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
                        className={ARIA_DISABLED}
                        aria-disabled={rowBusy || undefined}
                        onClick={(event) => {
                          if (action !== "delete") return void moderate(row, action, event.currentTarget);
                          if (inFlight.current.has(key)) return;
                          deleteTrigger.current = event.currentTarget;
                          setDeleteRow(row);
                        }}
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
          <DialogContent
            // There is no DialogTrigger, so Radix does not know where focus came from.
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (deleteTrigger.current?.isConnected) deleteTrigger.current.focus();
              else if (document.activeElement === document.body) statusRef.current?.focus({ preventScroll: true });
            }}
          >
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
                  void moderate(deleteRow, "delete", deleteTrigger.current);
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
