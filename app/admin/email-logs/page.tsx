// L-018: /admin/email-logs — email log viewer
import type { Metadata } from "next";
import Link from "next/link";
import type { EmailLogStatus, EmailLogRow } from "@/types/email-log";
import type { EmailTemplate } from "@/types/order";
import { EMAIL_LOG_STATUSES, EMAIL_LOG_TEMPLATES } from "@/types/email-log";
import { listEmailLogs } from "@/lib/admin/email-logs";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { t } from "@/messages/en";
import type { MessageKey } from "@/messages/en";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${t("admin.emailLogs.title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<EmailLogStatus, MessageKey> = {
  queued: "admin.emailLogs.status.queued",
  sent: "admin.emailLogs.status.sent",
  failed: "admin.emailLogs.status.failed",
  bounced: "admin.emailLogs.status.bounced",
};

const TEMPLATE_LABEL: Record<EmailTemplate, MessageKey> = {
  welcome: "admin.emailLogs.template.welcome",
  receipt: "admin.emailLogs.template.receipt",
  receipt_resend: "admin.emailLogs.template.receipt_resend",
  bank_approved: "admin.emailLogs.template.bank_approved",
  bank_rejected: "admin.emailLogs.template.bank_rejected",
  bank_expiring: "admin.emailLogs.template.bank_expiring",
  download_request_approved: "admin.emailLogs.template.download_request_approved",
  download_request_rejected: "admin.emailLogs.template.download_request_rejected",
  idle_deletion_warning: "admin.emailLogs.template.idle_deletion_warning",
  account_deletion_otp: "admin.emailLogs.template.account_deletion_otp",
  owner_alert: "admin.emailLogs.template.owner_alert",
  owner_digest: "admin.emailLogs.template.owner_digest",
};

const RELATED_TYPE_LABEL: Record<string, MessageKey> = {
  order: "admin.emailLogs.related.order",
  user: "admin.emailLogs.related.user",
  comment: "admin.emailLogs.related.comment",
  download_request: "admin.emailLogs.related.download_request",
  bank_transfer_slip: "admin.emailLogs.related.bank_transfer_slip",
  owner_alert: "admin.emailLogs.related.owner_alert",
  owner_digest: "admin.emailLogs.related.owner_digest",
};

const colomboFmt = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

function formatColombo(iso: string): string {
  try {
    return colomboFmt.format(new Date(iso));
  } catch {
    return iso;
  }
}

function templateLabel(raw: string): string {
  if (raw in TEMPLATE_LABEL) {
    return t(TEMPLATE_LABEL[raw as EmailTemplate]);
  }
  return raw;
}

/** Show whichever parts exist. "—" only when both are null. */
function relatedLabel(type: string | null, id: string | null): string {
  if (!type && !id) return "—";
  const typeLabel = type
    ? (type in RELATED_TYPE_LABEL ? t(RELATED_TYPE_LABEL[type]) : type)
    : null;
  if (typeLabel && id) return `${typeLabel} ${id}`;
  if (typeLabel) return typeLabel;
  return id ?? "—";
}

function statusClass(status: EmailLogStatus): string {
  if (status === "failed" || status === "bounced") {
    return "font-semibold text-destructive";
  }
  return "";
}

function buildUrl(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) sp.set(k, v);
  }
  const str = sp.toString();
  return str ? `/admin/email-logs?${str}` : "/admin/email-logs";
}

/** Extract a single string from a param that may be a string or string[]. */
function firstString(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

// ─── Page ─────────────────────────────────────────────────────────────────────

type SearchParams = {
  status?: string | string[];
  template?: string | string[];
  cursor?: string | string[];
};

export default async function EmailLogsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  // Pass raw values to listEmailLogs; it handles validation.
  const statusParam = params.status;
  const templateParam = params.template;
  const cursorParam = params.cursor;

  // Single-string values for the UI (selects, pagination URLs).
  const statusStr = firstString(statusParam);
  const templateStr = firstString(templateParam);
  const cursorStr = firstString(cursorParam);

  let errorCode: string | null = null;
  let rows: EmailLogRow[] = [];
  let nextCursor: number | null = null;

  try {
    const result = await listEmailLogs({
      status: statusParam,
      template: templateParam,
      cursor: cursorParam,
    });
    if (!result.ok) {
      errorCode = result.code;
    } else {
      rows = result.rows;
      nextCursor = result.nextCursor;
    }
  } catch (error) {
    // Log only error.name for an Error; a fixed word otherwise.
    // error.message and non-Error stringifications are omitted because they can
    // carry personal data (e-mail addresses, SQL fragments, user input) into logs.
    const detail = error instanceof Error ? error.name : "non-Error";
    console.error(`[admin/email-logs] listEmailLogs threw: ${detail}`);
    errorCode = "unknown";
  }

  if (errorCode !== null) {
    return (
      <AdminLoadError
        heading={t("admin.emailLogs.heading")}
        code={errorCode}
        genericMessage={t("admin.emailLogs.error_generic")}
        notAllowedMessage={t("admin.emailLogs.error_not_allowed")}
        retryHref="/admin/email-logs"
      />
    );
  }

  const hasFilters = !!(statusStr || templateStr);
  const hasCursor = !!cursorStr;
  const formKey = `${statusStr}-${templateStr}`;

  // Pagination URLs
  const olderHref = nextCursor !== null
    ? buildUrl({ status: statusStr || undefined, template: templateStr || undefined, cursor: String(nextCursor) })
    : null;
  const newestHref = hasCursor
    ? buildUrl({ status: statusStr || undefined, template: templateStr || undefined })
    : null;

  // Empty state: cursor takes priority, then filters, then baseline.
  function emptyMessage(): string {
    if (hasCursor) return t("admin.emailLogs.empty_no_older");
    if (hasFilters) return t("admin.emailLogs.empty_no_match");
    return t("admin.emailLogs.empty_no_emails");
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.emailLogs.heading")}</h1>

      {/* Filters */}
      <form method="get" key={formKey} className="mb-6 flex flex-wrap gap-4 items-end">
        <div>
          <label htmlFor="status-select" className="block text-sm font-medium mb-1">
            {t("admin.emailLogs.filter.status_label")}
          </label>
          <select
            id="status-select"
            name="status"
            defaultValue={statusStr}
            className="border rounded px-2 py-1 text-sm"
          >
            <option value="">{t("admin.emailLogs.filter.all_statuses")}</option>
            {EMAIL_LOG_STATUSES.map((s) => (
              <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="template-select" className="block text-sm font-medium mb-1">
            {t("admin.emailLogs.filter.template_label")}
          </label>
          <select
            id="template-select"
            name="template"
            defaultValue={templateStr}
            className="border rounded px-2 py-1 text-sm"
          >
            <option value="">{t("admin.emailLogs.filter.all_templates")}</option>
            {EMAIL_LOG_TEMPLATES.map((tpl) => (
              <option key={tpl} value={tpl}>{templateLabel(tpl)}</option>
            ))}
          </select>
        </div>

        <button type="submit" className="px-4 py-1 rounded bg-primary text-primary-foreground text-sm">
          {t("admin.emailLogs.filter.apply")}
        </button>
        <Link href="/admin/email-logs" className="px-4 py-1 text-sm underline">
          {t("admin.emailLogs.filter.clear")}
        </Link>
      </form>

      {/* Table or empty state */}
      {rows.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{emptyMessage()}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b">
                <th scope="col" className="text-left py-2 pr-4 font-medium">{t("admin.emailLogs.col.logged")}</th>
                <th scope="col" className="text-left py-2 pr-4 font-medium">{t("admin.emailLogs.col.to")}</th>
                <th scope="col" className="text-left py-2 pr-4 font-medium">{t("admin.emailLogs.col.template")}</th>
                <th scope="col" className="text-left py-2 pr-4 font-medium">{t("admin.emailLogs.col.related")}</th>
                <th scope="col" className="text-left py-2 pr-4 font-medium">{t("admin.emailLogs.col.status")}</th>
                <th scope="col" className="text-left py-2 font-medium">{t("admin.emailLogs.col.error")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="py-2 pr-4 whitespace-nowrap">{formatColombo(row.createdAt)}</td>
                  <td className="py-2 pr-4">{row.toEmail}</td>
                  <td className="py-2 pr-4">{templateLabel(row.template)}</td>
                  <td className="py-2 pr-4">{relatedLabel(row.relatedType, row.relatedId)}</td>
                  <td className={`py-2 pr-4 ${statusClass(row.status as EmailLogStatus)}`}>
                    {row.status in STATUS_LABEL
                      ? t(STATUS_LABEL[row.status as EmailLogStatus])
                      : row.status}
                  </td>
                  <td className="py-2">{row.error ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      <div className="mt-4 flex gap-4">
        {newestHref && (
          <Link href={newestHref} className="text-sm underline">
            {t("admin.emailLogs.pagination.newest")}
          </Link>
        )}
        {olderHref && (
          <Link href={olderHref} className="text-sm underline">
            {t("admin.emailLogs.pagination.older")}
          </Link>
        )}
      </div>
    </div>
  );
}
