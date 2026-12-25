// S-102: Admin Today page — AC1–AC5
// L-003: ages, priority order, card chrome, failed-payments line (design doc
// docs/superpowers/specs/2026-12-23-ceylonsafety-admin-today-design.md §6, §8.3)
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { Card } from "@/components/ui/card";
import { getAdminTodayCached } from "./today-cache";
import { formatRelativeAge } from "./format-relative-age";
import { getUrgency, sortQueueLines, type Urgency } from "./urgency";
import { formatPrice } from "@/lib/utils/price";
import { t } from "@/messages/en";

export const metadata: Metadata = {
  title: `${t("admin.today.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

// AC4: no caching
export const dynamic = "force-dynamic";

// ─── Queue card ────────────────────────────────────────────────────────────────

type QueueKey = "comments" | "bankSlips" | "downloadRequests" | "ordersNeedingReview";

interface QueueCardProps {
  queueKey: QueueKey;
  label: string;
  count: number;
  oldestAt: string | null;
  href: string;
  extra?: ReactNode;
}

function urgencyWord(urgency: Urgency): string | null {
  if (urgency === "overdue") return t("admin.today.urgency_overdue");
  if (urgency === "warning") return t("admin.today.urgency_warning");
  return null;
}

function QueueCard({ label, count, oldestAt, href, extra }: QueueCardProps) {
  const urgency = getUrgency(count, oldestAt);
  const word = urgencyWord(urgency);

  return (
    <li>
      <Card className="flex items-center justify-between gap-4 p-4">
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{label}</span>
          <span className="text-2xl font-bold tabular-nums">{count}</span>
          {count > 0 && oldestAt != null && (
            <span className="text-xs text-muted-foreground">
              {t("admin.today.oldest_prefix")} {formatRelativeAge(oldestAt)}
              {word != null && ` - ${word}`}
            </span>
          )}
          {extra}
        </div>
        <Link
          href={href}
          aria-label={
            word != null
              ? `${label} — ${word}, ${t("admin.today.view_queue")}`
              : `${label} — ${t("admin.today.view_queue")}`
          }
          className="shrink-0 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t("admin.today.view_queue")}
        </Link>
      </Card>
    </li>
  );
}

// ─── Summary card ──────────────────────────────────────────────────────────────

interface SummaryCardProps {
  label: string;
  count: number;
  grossCents: number;
  subtitle?: string;
  href: string;
}

function SummaryCard({ label, count, grossCents, subtitle, href }: SummaryCardProps) {
  return (
    <li>
      <Card className="flex items-center justify-between gap-4 p-4">
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{label}</span>
          <span className="text-2xl font-bold tabular-nums">{count}</span>
          <span className="text-sm text-muted-foreground">
            {t("admin.today.today_orders_currency")} {formatPrice(grossCents)}
            {subtitle != null && ` ${subtitle}`}
          </span>
        </div>
        <Link
          href={href}
          aria-label={`${label} — ${t("admin.today.view_queue")}`}
          className="shrink-0 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t("admin.today.view_queue")}
        </Link>
      </Card>
    </li>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function AdminTodayPage() {
  // ActionResult<AdminTodayResult> success shape: { ok: true } & AdminTodayResult
  // failure shape: { ok: false; code: ErrorCode }
  let errorCode: string | null = null;
  let comments: { count: number; oldestAt: string | null } | undefined;
  let bankSlips: { count: number; oldestAt: string | null; needsSecondApproval: number } | undefined;
  let downloadRequests: { count: number; oldestAt: string | null } | undefined;
  let ordersNeedingReview: { count: number; oldestAt: string | null } | undefined;
  let todayOrders: { count: number; grossCents: number } | undefined;
  let failedPaymentsToday: { count: number; grossCents: number } | undefined;

  try {
    const result = await getAdminTodayCached();
    if (!result.ok) {
      errorCode = result.code;
    } else {
      comments = result.comments;
      bankSlips = result.bankSlips;
      downloadRequests = result.downloadRequests;
      ordersNeedingReview = result.ordersNeedingReview;
      todayOrders = result.todayOrders;
      failedPaymentsToday = result.failedPaymentsToday;
    }
  } catch {
    errorCode = "unknown";
  }

  if (errorCode !== null) {
    return (
      <AdminLoadError
        heading={t("admin.today.heading")}
        code={errorCode}
        genericMessage={t("admin.today.error_generic")}
        retryHref="/admin"
      />
    );
  }

  // todayOrders/failedPaymentsToday are summary rows, not actionable queue
  // items — exclude them from hasLines so the empty state fires when queues
  // are clear but orders exist.
  const hasLines =
    comments != null ||
    bankSlips != null ||
    downloadRequests != null ||
    ordersNeedingReview != null;

  const hasSummaries = todayOrders != null || failedPaymentsToday != null;

  const sortedQueues = sortQueueLines<{
    key: QueueKey;
    count: number;
    oldestAt: string | null;
  }>([
    comments != null ? { key: "comments", count: comments.count, oldestAt: comments.oldestAt } : undefined,
    bankSlips != null ? { key: "bankSlips", count: bankSlips.count, oldestAt: bankSlips.oldestAt } : undefined,
    downloadRequests != null
      ? { key: "downloadRequests", count: downloadRequests.count, oldestAt: downloadRequests.oldestAt }
      : undefined,
    ordersNeedingReview != null
      ? { key: "ordersNeedingReview", count: ordersNeedingReview.count, oldestAt: ordersNeedingReview.oldestAt }
      : undefined,
  ]);

  const queueMeta: Record<QueueKey, { label: string; href: string; extra?: ReactNode }> = {
    comments: {
      label: t("admin.today.comments_label"),
      href: "/admin/comments",
    },
    bankSlips: {
      label: t("admin.today.bank_slips_label"),
      href: "/admin/bank-transfers",
      extra:
        bankSlips != null && bankSlips.needsSecondApproval > 0 ? (
          <span className="text-xs text-muted-foreground">
            {bankSlips.needsSecondApproval} {t("admin.today.bank_slips_second_approval")}
          </span>
        ) : undefined,
    },
    downloadRequests: {
      label: t("admin.today.download_requests_label"),
      href: "/admin/download-requests",
    },
    ordersNeedingReview: {
      label: t("admin.today.orders_review_label"),
      href: "/admin/orders",
    },
  };

  return (
    <div className="max-w-xl">
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.today.heading")}</h1>

      {!hasLines && (
        <p className="text-muted-foreground">{t("admin.today.empty")}</p>
      )}

      {(hasLines || hasSummaries) && (
        <ul aria-label={t("admin.today.heading")} className="flex flex-col gap-3">
          {sortedQueues.map((line) => (
            <QueueCard
              key={line.key}
              queueKey={line.key}
              label={queueMeta[line.key].label}
              count={line.count}
              oldestAt={line.oldestAt}
              href={queueMeta[line.key].href}
              extra={queueMeta[line.key].extra}
            />
          ))}

          {hasLines && hasSummaries && (
            <li aria-hidden="true" data-testid="today-summary-separator" className="border-t" />
          )}

          {todayOrders != null && (
            <SummaryCard
              label={t("admin.today.today_orders_label")}
              count={todayOrders.count}
              grossCents={todayOrders.grossCents}
              href="/admin/orders"
            />
          )}

          {failedPaymentsToday != null && (
            <SummaryCard
              label={t("admin.today.failed_payments_label")}
              count={failedPaymentsToday.count}
              grossCents={failedPaymentsToday.grossCents}
              subtitle={t("admin.today.failed_payments_subtitle")}
              href="/admin/orders"
            />
          )}
        </ul>
      )}
    </div>
  );
}
