// L-001: /admin/dashboard — the eight business cards.
// Design: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-dashboard-design.md
import type { Metadata } from "next";
import Link from "next/link";

import DashboardCard, { DashboardPreview } from "@/components/admin/DashboardCard";
import SparkLine from "@/components/admin/SparkLine";
import { getAdminDashboard } from "@/lib/admin/dashboard";
import { formatPrice } from "@/lib/utils/price";
import { t } from "@/messages/en";
import type { AdminDashboardResult } from "@/types/admin";

export const metadata: Metadata = {
  title: `${t("admin.dashboard.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

// §8.2: the figures are always live.
export const dynamic = "force-dynamic";

// ─── Error code → plain sentence (§8.5) ───────────────────────────────────────
//
// `not_allowed` is the deliberate denial. mfa_required and reauth_required mean
// "with access, not right now" and must never show the denial sentence.

function mapError(code: string): string {
  if (code === "not_allowed") return t("admin.dashboard.error_not_allowed");
  if (code === "mfa_required") return t("admin.dashboard.error_mfa_required");
  if (code === "reauth_required") return t("admin.dashboard.error_reauth_required");
  if (code === "rate_limited") return t("admin.dashboard.error_rate_limited");
  return t("admin.dashboard.error_generic");
}

function count(n: number): string {
  return n.toLocaleString("en-LK");
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function AdminDashboardPage() {
  let errorCode: string | null = null;
  let data: AdminDashboardResult | null = null;

  try {
    const result = await getAdminDashboard();
    if (!result.ok) {
      errorCode = result.code;
    } else {
      data = result;
    }
  } catch {
    errorCode = "unknown";
  }

  if (errorCode !== null || data === null) {
    return (
      <div className="max-w-xl">
        <h1 className="mb-4 text-2xl font-semibold">{t("admin.dashboard.heading")}</h1>
        <p className="text-destructive">{mapError(errorCode ?? "unknown")}</p>
        <Link
          href="/admin/dashboard"
          className="mt-3 inline-flex items-center text-sm underline underline-offset-4 hover:text-primary"
        >
          {t("admin.dashboard.retry")}
        </Link>
      </div>
    );
  }

  const salesPoints = data.months.map((m) => ({ label: m.label, value: m.grossCents }));
  const orderPoints = data.months.map((m) => ({ label: m.label, value: m.paidOrders }));
  const userPoints = data.months.map((m) => ({ label: m.label, value: m.usersTotal }));

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.dashboard.heading")}</h1>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* 1 — Gross sales. §5.1: what the customer paid, nothing subtracted. */}
        <DashboardCard
          title={t("admin.dashboard.gross_sales_title")}
          value={formatPrice(data.grossCentsThisMonth)}
          note={t("admin.dashboard.gross_sales_note")}
          href="/admin/orders"
        >
          <SparkLine
            points={salesPoints}
            ariaLabel={t("admin.dashboard.chart_aria_gross_sales")}
            formatValue={formatPrice}
          />
        </DashboardCard>

        {/* 2 — Paid orders (chargebacks excluded). */}
        <DashboardCard
          title={t("admin.dashboard.orders_title")}
          value={count(data.paidOrdersThisMonth)}
          note={t("admin.dashboard.orders_note")}
          href="/admin/orders"
        >
          <SparkLine points={orderPoints} ariaLabel={t("admin.dashboard.chart_aria_orders")} />
        </DashboardCard>

        {/* 3 — Registered users, staff excluded, cumulative line (§8.1.1). */}
        <DashboardCard
          title={t("admin.dashboard.users_title")}
          value={count(data.usersTotal)}
          note={t("admin.dashboard.users_note")}
          href="/admin/users"
        >
          <SparkLine points={userPoints} ariaLabel={t("admin.dashboard.chart_aria_users")} />
        </DashboardCard>

        {/* 4 — Pending comments. Links to a stub page by owner decision (§5). */}
        <DashboardCard
          title={t("admin.dashboard.comments_title")}
          value={count(data.pendingComments)}
          href="/admin/comments"
        >
          <DashboardPreview lines={data.commentPreview} />
        </DashboardCard>

        {/* 5 — Published documents, top 5 by purchases. */}
        <DashboardCard
          title={t("admin.dashboard.documents_title")}
          value={count(data.publishedDocuments)}
          href="/admin/documents"
        >
          <DashboardPreview lines={data.topDocuments} />
        </DashboardCard>

        {/* 6 — Downloads this month. Links to documents, not the request queue (§6). */}
        <DashboardCard
          title={t("admin.dashboard.downloads_title")}
          value={count(data.downloadsThisMonth)}
          href="/admin/documents"
        >
          <DashboardPreview lines={data.topDownloads} />
        </DashboardCard>

        {/* 7 — Published articles, top 5 by views. */}
        <DashboardCard
          title={t("admin.dashboard.articles_title")}
          value={count(data.publishedArticles)}
          href="/admin/articles"
        >
          <DashboardPreview lines={data.topArticles} />
        </DashboardCard>

        {/* 8 — Published videos. videos has no view_count, so: newest 5 (§6).
            Links to a stub page by owner decision (§5). */}
        <DashboardCard
          title={t("admin.dashboard.videos_title")}
          value={count(data.publishedVideos)}
          href="/admin/videos"
        >
          <DashboardPreview lines={data.recentVideos} />
        </DashboardCard>
      </div>
    </div>
  );
}
