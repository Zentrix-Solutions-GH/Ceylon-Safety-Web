"use client";

import { useState } from "react";
import { t } from "@/messages/en";

interface Props {
  isSuperAdmin: boolean;
}

// Rounding here is deliberate, not incidental (round-2 review P2).
//
// Math.ceil means a 61-second wait is reported as "2 minutes" — an overstatement
// of up to 59 seconds. That is the safe direction for a rate limit: rounding down
// would invite the user to retry before the window clears and collect a second
// 429, which is a worse experience than waiting slightly longer than necessary.
//
// The mins > 1 guard, rather than a seconds < 60 one, is also deliberate: at
// exactly 60 seconds ceil gives 1, and "1 minutes" is ungrammatical, so the
// seconds wording carries that case. Both boundaries are pinned by tests.
function formatRetryAfter(retryAfterHeader: string | null): string {
  const seconds = retryAfterHeader ? parseInt(retryAfterHeader, 10) : 60;
  if (isNaN(seconds)) return retryAfterHeader ?? t("admin.reports.retry_after_seconds", { n: "60" });
  const mins = Math.ceil(seconds / 60);
  return mins > 1
    ? t("admin.reports.retry_after_minutes", { n: String(mins) })
    : t("admin.reports.retry_after_seconds", { n: String(seconds) });
}

export default function ReportsExportForm({ isSuperAdmin }: Props) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [includeEmail, setIncludeEmail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  function validate(): string | null {
    if (!from || !to) return t("admin.reports.error_validation_failed");
    // ISO date format YYYY-MM-DD
    const isoRe = /^\d{4}-\d{2}-\d{2}$/;
    if (!isoRe.test(from) || !isoRe.test(to)) return t("admin.reports.error_validation_failed");
    const fromDate = new Date(from);
    const toDate = new Date(to);
    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) return t("admin.reports.error_validation_failed");
    if (fromDate > toDate) return t("admin.reports.error_validation_failed");
    const diffMs = toDate.getTime() - fromDate.getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);
    if (diffDays > 366) return t("admin.reports.error_validation_failed");
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      if (isSuperAdmin && includeEmail) params.set("include_email", "true");
      const url = `/api/admin/orders-export?${params.toString()}`;

      const response = await fetch(url, { method: "GET" });

      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers.get("Retry-After");
          const time = formatRetryAfter(retryAfter);
          setError(t("admin.reports.error_rate_limited", { time }));
        } else if (response.status === 403) {
          setError(t("admin.reports.error_not_allowed"));
        } else if (response.status === 400) {
          setError(t("admin.reports.error_validation_failed"));
        } else if (response.status === 401) {
          let body: { error?: string } = {};
          try { body = await response.json(); } catch { /* ignore */ }
          if (body.error === "mfa_required") {
            setError(t("admin.reports.error_mfa_required"));
          } else if (body.error === "reauth_required") {
            setError(t("admin.reports.error_reauth_required"));
          } else {
            setError(t("admin.reports.error_unknown"));
          }
        } else {
          setError(t("admin.reports.error_unknown"));
        }
        return;
      }

      try {
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `orders-${from}-to-${to}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
        setSuccess(true);
      } catch {
        setError(t("admin.reports.error_unknown"));
      }
    } catch {
      setError(t("admin.reports.error_unknown"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={t("admin.reports.sr_export_form")}
    >
      <div>
        <label htmlFor="reports-from">{t("admin.reports.label_from")}</label>
        <input
          id="reports-from"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </div>

      <div>
        <label htmlFor="reports-to">{t("admin.reports.label_to")}</label>
        <input
          id="reports-to"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>

      {isSuperAdmin && (
        <div>
          <label htmlFor="reports-include-email">
            {t("admin.reports.label_include_email")}
          </label>
          <input
            id="reports-include-email"
            type="checkbox"
            checked={includeEmail}
            onChange={(e) => setIncludeEmail(e.target.checked)}
          />
        </div>
      )}

      {error && <p role="alert">{error}</p>}
      {success && <p role="status">{t("admin.reports.success_started")}</p>}

      <button type="submit" disabled={loading}>
        {loading ? t("admin.reports.btn_exporting") : t("admin.reports.btn_export")}
      </button>
    </form>
  );
}
