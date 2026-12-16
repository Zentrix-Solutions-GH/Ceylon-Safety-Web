"use client";

import * as React from "react";
import { t } from "@/messages/en";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export interface ApprovalActionsProps {
  requestId: string;
  isSelf: boolean;
  onApprove: (requestId: string, note?: string) => Promise<void>;
  onReject: (requestId: string, note: string) => Promise<void>;
  status?: "pending" | "approved" | "rejected" | "error";
  errorMessage?: string;
}

export default function ApprovalActions({
  requestId,
  isSelf,
  onApprove,
  onReject,
  status,
  errorMessage,
}: ApprovalActionsProps) {
  const [mode, setMode] = React.useState<"idle" | "approving" | "rejecting">("idle");
  const [approveNote, setApproveNote] = React.useState("");
  const [rejectNote, setRejectNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const disabled = isSelf || busy || status === "approved" || status === "rejected";

  async function handleApprove() {
    setBusy(true);
    let succeeded = false;
    try {
      await onApprove(requestId, approveNote.trim() || undefined);
      succeeded = true;
    } catch {
      // Parent (DownloadRequestsClient) already set the error message in rowState.
    } finally {
      if (!succeeded) {
        setBusy(false);
        setMode("idle");
        setApproveNote("");
      }
      // On success: parent status prop ("approved") re-renders the row; no reset needed.
    }
  }

  async function handleReject() {
    if (!rejectNote.trim()) return;
    setBusy(true);
    let succeeded = false;
    try {
      await onReject(requestId, rejectNote.trim());
      succeeded = true;
    } catch {
      // Parent (DownloadRequestsClient) already set the error message in rowState.
    } finally {
      if (!succeeded) {
        setBusy(false);
        setMode("idle");
        setRejectNote("");
      }
      // On success: parent status prop ("rejected") re-renders the row; no reset needed.
    }
  }

  if (status === "approved") {
    return <span className="text-sm text-green-600">{t("admin.download_requests.approve_success")}</span>;
  }
  if (status === "rejected") {
    return <span className="text-sm text-muted-foreground">{t("admin.download_requests.reject_success")}</span>;
  }

  return (
    <div className="flex flex-col gap-2">
      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">{errorMessage}</p>
      )}

      {mode === "idle" && (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="default"
            disabled={disabled}
            aria-label={t("admin.download_requests.approve")}
            title={isSelf ? t("admin.download_requests.self_review_tooltip") : undefined}
            onClick={() => !disabled && setMode("approving")}
          >
            {t("admin.download_requests.approve")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label={t("admin.download_requests.reject")}
            title={isSelf ? t("admin.download_requests.self_review_tooltip") : undefined}
            onClick={() => !disabled && setMode("rejecting")}
          >
            {t("admin.download_requests.reject")}
          </Button>
        </div>
      )}

      {mode === "approving" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`approve-note-${requestId}`}>
            {t("admin.download_requests.note_label")}
          </Label>
          <textarea
            id={`approve-note-${requestId}`}
            value={approveNote}
            onChange={(e) => setApproveNote(e.target.value)}
            placeholder={t("admin.download_requests.approve_note_placeholder")}
            rows={2}
            className="w-full rounded border px-2 py-1 text-sm bg-background"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              aria-label={t("admin.download_requests.approve")}
              onClick={handleApprove}
            >
              {t("admin.download_requests.approve")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => { setMode("idle"); setApproveNote(""); }}
            >
              {t("admin.download_requests.cancel")}
            </Button>
          </div>
        </div>
      )}

      {mode === "rejecting" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`reject-note-${requestId}`}>
            {t("admin.download_requests.note_label")}
          </Label>
          <textarea
            id={`reject-note-${requestId}`}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder={t("admin.download_requests.note_placeholder")}
            rows={2}
            aria-required="true"
            className="w-full rounded border px-2 py-1 text-sm bg-background"
          />
          {rejectNote.trim() === "" && (
            <p className="text-xs text-destructive">{t("admin.download_requests.note_required")}</p>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy || rejectNote.trim() === ""}
              aria-label={t("admin.download_requests.confirm_reject")}
              onClick={handleReject}
            >
              {t("admin.download_requests.confirm_reject")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => { setMode("idle"); setRejectNote(""); }}
            >
              {t("admin.download_requests.cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
