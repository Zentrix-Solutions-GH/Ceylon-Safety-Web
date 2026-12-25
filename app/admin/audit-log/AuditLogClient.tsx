"use client";

import { useState, useTransition } from "react";
import { t } from "@/messages/en";
import type { AuditLogRow } from "@/lib/admin/audit-log";

// All valid action names matching the CHECK constraint in the DB migration.
const AUDIT_ACTIONS = [
  "article.save", "article.publish", "article.hide", "article.delete", "article.slug_change",
  "video.add", "video.update", "video.publish", "video.hide", "video.unhide", "video.delete",
  "comment.approve", "comment.reject", "comment.delete", "comment.restore",
  "author.change", "image.upload",
  "course.slug_change", "page.publish",
  "settings.change", "settings.contact_change", "settings.business_change", "ads.settings_change",
  "document.save", "document.slug_change", "document.file_upload", "document.publish", "document.hide",
  "order.grant", "order.cancel", "order.resolve_review", "order.resend_email",
  "order.regenerate_invoice", "order.revoke_download", "order.paid", "order.chargeback", "order.export",
  "bank_transfer.approve", "bank_transfer.first_approve", "bank_transfer.reject",
  "download_request.approve", "download_request.reject",
  "coupon.create", "coupon.update", "price.change",
  "role.change", "admin.session_start", "permission.denied", "purge.failed",
  "support.read", "support.download", "user.remove_mfa", "users.bulk_paging",
] as const;

const JSON_TRUNCATE_LENGTH = 500;
const JSON_THRESHOLD_LENGTH = 5000;

// Keys that commonly carry secrets/PII — redact their values before display, even
// though this view is Super Admin only (CeylonSafety: "Personal data is not in logs").
const REDACT_KEY_RE = /password|token|secret|api_?key|card|cvv|ssn/i;

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        REDACT_KEY_RE.test(k) ? "[redacted]" : redact(v),
      ])
    );
  }
  return value;
}

function JsonDisplay({ label, value }: { label: string; value: Record<string, unknown> | null }) {
  const [expanded, setExpanded] = useState(false);

  if (!value) {
    return (
      <div>
        <span className="text-xs font-semibold text-muted-foreground">{label}:</span>{" "}
        <span className="text-xs text-muted-foreground">{t("admin.auditLog.noDiff")}</span>
      </div>
    );
  }

  const raw = JSON.stringify(redact(value), null, 2);
  const isLarge = raw.length > JSON_THRESHOLD_LENGTH;
  const display = isLarge && !expanded ? raw.slice(0, JSON_TRUNCATE_LENGTH) + "…" : raw;

  return (
    <div>
      <span className="text-xs font-semibold text-muted-foreground">{label}:</span>
      <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap break-words">
        {display}
      </pre>
      {isLarge && (
        <button
          onClick={() => setExpanded((e) => !e)}
          className="mt-1 text-xs text-primary underline"
        >
          {expanded ? t("admin.auditLog.showLess") : t("admin.auditLog.showMore")}
        </button>
      )}
    </div>
  );
}

function AuditRow({ row }: { row: AuditLogRow }) {
  const [open, setOpen] = useState(false);

  const ts = new Date(row.createdAt).toLocaleString("en-GB", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });

  const entity = [row.entityType, row.entityId].filter(Boolean).join(" / ") || "—";

  return (
    <>
      <tr
        className="cursor-pointer border-b hover:bg-muted/50"
        onClick={() => setOpen((o) => !o)}
      >
        <td className="px-3 py-2 text-xs tabular-nums">{ts}</td>
        <td className="px-3 py-2 text-xs">{row.actorName ?? t("admin.auditLog.unknownActor")}</td>
        <td className="px-3 py-2 text-xs font-mono">{row.action}</td>
        <td className="px-3 py-2 text-xs font-mono">{entity}</td>
      </tr>
      {open && (
        <tr className="border-b bg-muted/20">
          <td colSpan={4} className="px-3 py-3">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <JsonDisplay label={t("admin.auditLog.before")} value={row.before} />
              <JsonDisplay label={t("admin.auditLog.after")} value={row.after} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

interface Props {
  initialRows: AuditLogRow[];
  initialNextCursor: string | null;
}

export default function AuditLogClient({ initialRows, initialNextCursor }: Props) {
  const [rows, setRows] = useState<AuditLogRow[]>(initialRows);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [filterAction, setFilterAction] = useState("");
  const [filterActor, setFilterActor] = useState("");
  const [filterDateFrom, setFilterDateFrom] = useState("");
  const [filterDateTo, setFilterDateTo] = useState("");
  const [isPending, startTransition] = useTransition();
  const [fetchError, setFetchError] = useState<string | null>(null);

  type Filters = { action: string; actor: string; dateFrom: string; dateTo: string };

  async function fetchPage(filters: Filters, cursor?: string | null) {
    const params = new URLSearchParams();
    if (filters.action) params.set("action", filters.action);
    if (filters.actor) params.set("actorId", filters.actor);
    if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
    if (filters.dateTo) params.set("dateTo", filters.dateTo);
    if (cursor) params.set("cursor", cursor);
    return fetch(`/api/admin/audit-log?${params.toString()}`);
  }

  function applyFilters() {
    const filters: Filters = { action: filterAction, actor: filterActor, dateFrom: filterDateFrom, dateTo: filterDateTo };
    startTransition(async () => {
      setFetchError(null);
      const res = await fetchPage(filters);
      if (!res.ok) { setFetchError(t("admin.auditLog.fetchError")); return; }
      const json = await res.json() as { rows: AuditLogRow[]; nextCursor: string | null };
      setRows(json.rows ?? []);
      setNextCursor(json.nextCursor ?? null);
    });
  }

  function loadMore() {
    if (!nextCursor) return;
    const filters: Filters = { action: filterAction, actor: filterActor, dateFrom: filterDateFrom, dateTo: filterDateTo };
    startTransition(async () => {
      setFetchError(null);
      const res = await fetchPage(filters, nextCursor);
      if (!res.ok) { setFetchError(t("admin.auditLog.fetchError")); return; }
      const json = await res.json() as { rows: AuditLogRow[]; nextCursor: string | null };
      setRows((prev) => [...prev, ...(json.rows ?? [])]);
      setNextCursor(json.nextCursor ?? null);
    });
  }

  function clearFilters() {
    setFilterAction("");
    setFilterActor("");
    setFilterDateFrom("");
    setFilterDateTo("");
    // Pass empty filters explicitly — do not close over state which hasn't updated yet.
    const emptyFilters: Filters = { action: "", actor: "", dateFrom: "", dateTo: "" };
    startTransition(async () => {
      setFetchError(null);
      const res = await fetchPage(emptyFilters);
      if (!res.ok) { setFetchError(t("admin.auditLog.fetchError")); return; }
      const json = await res.json() as { rows: AuditLogRow[]; nextCursor: string | null };
      setRows(json.rows ?? []);
      setNextCursor(json.nextCursor ?? null);
    });
  }

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex flex-wrap gap-3 rounded-lg border p-3">
        <select
          value={filterAction}
          onChange={(e) => setFilterAction(e.target.value)}
          className="rounded border px-2 py-1 text-sm"
          aria-label={t("admin.auditLog.filterAction")}
        >
          <option value="">{t("admin.auditLog.filterAction")}</option>
          {AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>

        <input
          type="text"
          value={filterActor}
          onChange={(e) => setFilterActor(e.target.value)}
          placeholder={t("admin.auditLog.filterActor")}
          className="rounded border px-2 py-1 text-sm"
          aria-label={t("admin.auditLog.filterActor")}
        />

        <input
          type="date"
          value={filterDateFrom}
          onChange={(e) => setFilterDateFrom(e.target.value)}
          className="rounded border px-2 py-1 text-sm"
          aria-label={t("admin.auditLog.filterDateFrom")}
        />

        <input
          type="date"
          value={filterDateTo}
          onChange={(e) => setFilterDateTo(e.target.value)}
          className="rounded border px-2 py-1 text-sm"
          aria-label={t("admin.auditLog.filterDateTo")}
        />

        <button
          onClick={() => applyFilters()}
          disabled={isPending}
          className="rounded bg-primary px-3 py-1 text-sm text-primary-foreground disabled:opacity-50"
        >
          {t("admin.auditLog.applyFilters")}
        </button>

        <button
          onClick={() => clearFilters()}
          disabled={isPending}
          className="rounded border px-3 py-1 text-sm disabled:opacity-50"
        >
          {t("admin.auditLog.clearFilters")}
        </button>
      </div>

      {/* Error banner */}
      {fetchError && (
        <p role="alert" className="rounded border border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {fetchError}
        </p>
      )}

      {/* Table */}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("admin.auditLog.noRows")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{t("admin.auditLog.timestamp")}</th>
                <th className="px-3 py-2">{t("admin.auditLog.actor")}</th>
                <th className="px-3 py-2">{t("admin.auditLog.action")}</th>
                <th className="px-3 py-2">{t("admin.auditLog.entity")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <AuditRow key={row.id} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Load more */}
      {nextCursor && (
        <div className="flex justify-center">
          <button
            onClick={() => void loadMore()}
            disabled={isPending}
            className="rounded border px-4 py-2 text-sm disabled:opacity-50"
          >
            {isPending ? t("admin.auditLog.loading") : t("admin.auditLog.loadMore")}
          </button>
        </div>
      )}
    </div>
  );
}
