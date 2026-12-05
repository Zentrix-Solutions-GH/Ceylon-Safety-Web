"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { t } from "@/messages/en";
import DataTable, { type Column } from "@/components/admin/DataTable";
import ApprovalActions from "@/components/admin/ApprovalActions";
import { approveDownloadRequest, rejectDownloadRequest } from "@/lib/admin/actions/download-requests";
import type { DownloadQueueItem } from "@/types/download-request";
import { Button } from "@/components/ui/button";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Props {
  items: DownloadQueueItem[];
  statusFilter: "open" | "closed";
  staffEmail: string;
}

interface RowState {
  status?: "pending" | "approved" | "rejected" | "error";
  errorMessage?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SL_TZ = "Asia/Colombo";

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-LK", {
      timeZone: SL_TZ,
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const PAGE_SIZE = 20;

// ─── Component ────────────────────────────────────────────────────────────────

export default function DownloadRequestsClient({ items, statusFilter, staffEmail }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [rowState, setRowState] = React.useState<Map<string, RowState>>(new Map());
  const [page, setPage] = React.useState(1);

  // Toast state
  const [toast, setToast] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (toast) {
      const t_ = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(t_);
    }
  }, [toast]);

  function setRow(requestId: string, state: RowState) {
    setRowState((prev) => {
      const next = new Map(prev);
      next.set(requestId, state);
      return next;
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function handleApprove(requestId: string, note?: string) {
    // Note: approveDownloadRequest does not accept a note param — note is captured by ApprovalActions for future use.
    const result = await approveDownloadRequest(requestId);
    if (result.ok) {
      setRow(requestId, { status: "approved" });
      setToast(t("admin.download_requests.approve_success"));
      return;
    }
    if (
      result.code === "validation_failed" &&
      (result as { reason?: string }).reason === "already_done"
    ) {
      setRow(requestId, { status: "error", errorMessage: t("admin.download_requests.error_already_reviewed") });
    } else if (result.code === "not_allowed") {
      // not_allowed = concurrent race (another admin acted first); isSelf prevents the call per AC5
      setRow(requestId, { status: "error", errorMessage: t("admin.download_requests.error_already_reviewed") });
    } else {
      setRow(requestId, { status: "error", errorMessage: t("admin.download_requests.error_generic") });
    }
    // Throw so ApprovalActions resets its local busy/mode state for retry.
    throw new Error("action_failed");
  }

  async function handleReject(requestId: string, note: string) {
    const result = await rejectDownloadRequest(requestId, note);
    if (result.ok) {
      setRow(requestId, { status: "rejected" });
      setToast(t("admin.download_requests.reject_success"));
      return;
    }
    if (
      result.code === "validation_failed" &&
      (result as { reason?: string }).reason === "already_done"
    ) {
      setRow(requestId, { status: "error", errorMessage: t("admin.download_requests.error_already_reviewed") });
    } else if (result.code === "not_allowed") {
      // not_allowed = concurrent race (another admin acted first); isSelf prevents the call per AC5
      setRow(requestId, { status: "error", errorMessage: t("admin.download_requests.error_already_reviewed") });
    } else {
      setRow(requestId, { status: "error", errorMessage: t("admin.download_requests.error_generic") });
    }
    // Throw so ApprovalActions resets its local busy/mode state for retry.
    throw new Error("action_failed");
  }

  function handleFilterChange(filter: "open" | "closed") {
    const sp = new URLSearchParams(searchParams.toString());
    if (filter === "closed") {
      sp.set("status", "closed");
    } else {
      sp.delete("status");
    }
    router.push(`/admin/download-requests?${sp.toString()}`);
  }

  // Client-side pagination
  const totalPages = Math.ceil(items.length / PAGE_SIZE);
  const pagedItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns: Column<DownloadQueueItem>[] = [
    {
      key: "customer",
      header: t("admin.download_requests.col.customer"),
      render: (row) => (
        <div>
          <div>{row.buyerName}</div>
          <div className="text-xs text-muted-foreground">{row.buyerEmail}</div>
        </div>
      ),
    },
    {
      key: "document",
      header: t("admin.download_requests.col.document"),
      render: (row) => row.documentTitle,
    },
    {
      key: "language",
      header: t("admin.download_requests.col.language"),
      render: (row) => row.language ?? "—",
    },
    {
      key: "requested_at",
      header: t("admin.download_requests.col.requested_at"),
      render: (row) => formatDate(row.requestedAt),
    },
    {
      key: "last_download",
      header: t("admin.download_requests.col.last_download"),
      render: (row) =>
        row.lastDownloadAt
          ? formatDate(row.lastDownloadAt)
          : t("admin.download_requests.no_last_download"),
    },
    {
      key: "actions",
      header: t("admin.download_requests.col.actions"),
      render: (row) => {
        const isSelf = row.buyerEmail.toLowerCase() === staffEmail.toLowerCase();
        const state = rowState.get(row.requestId) ?? {};
        return (
          <ApprovalActions
            requestId={row.requestId}
            isSelf={isSelf}
            onApprove={handleApprove}
            onReject={handleReject}
            status={state.status}
            errorMessage={state.errorMessage}
          />
        );
      },
    },
  ];

  const emptyText =
    statusFilter === "open"
      ? t("admin.download_requests.empty_open")
      : t("admin.download_requests.empty_closed");

  return (
    <div>
      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 rounded bg-foreground px-4 py-2 text-sm text-background shadow"
        >
          {toast}
        </div>
      )}

      {/* Filter toggle */}
      <div className="mb-4 flex gap-2">
        <Button
          size="sm"
          variant={statusFilter === "open" ? "default" : "outline"}
          onClick={() => handleFilterChange("open")}
        >
          {t("admin.download_requests.filter.open")}
        </Button>
        <Button
          size="sm"
          variant={statusFilter === "closed" ? "default" : "outline"}
          onClick={() => handleFilterChange("closed")}
        >
          {t("admin.download_requests.filter.closed")}
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{emptyText}</p>
      ) : (
        <>
          <DataTable<DownloadQueueItem>
            columns={columns}
            rows={pagedItems}
            getRowKey={(row) => row.requestId}
          />

          {/* Pagination */}
          {totalPages > 1 && (
            <nav aria-label="Pagination" className="mt-4 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="rounded border px-3 py-1 text-sm disabled:opacity-40"
              >
                {t("admin.download_requests.pagination.previous")}
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPage(p)}
                  aria-current={p === page ? "page" : undefined}
                  className={[
                    "rounded border px-3 py-1 text-sm",
                    p === page ? "bg-primary text-primary-foreground font-medium" : "hover:bg-muted",
                  ].join(" ")}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="rounded border px-3 py-1 text-sm disabled:opacity-40"
              >
                {t("admin.download_requests.pagination.next")}
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
