// L-001: /admin/dashboard — the eight business cards.
// Design: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-dashboard-design.md
import type { Metadata } from "next";

import AdminLoadError from "@/components/admin/AdminLoadError";
import DashboardCard, { DashboardPreview } from "@/components/admin/DashboardCard";
import SparkLine from "@/components/admin/SparkLine";
import { getAdminDashboard } from "@/lib/admin/dashboard";
import { formatCount, formatPrice } from "@/lib/utils/price";
import { t } from "@/messages/en";
import type { AdminDashboardResult } from "@/types/admin";

export const metadata: Metadata = {
  title: `${t("admin.dashboard.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

// §8.2: the figures are always live.
export const dynamic = "force-dynamic";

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
  } catch (error) {
    // A thrown client, config or formatting error used to vanish here, leaving
    // "unknown" on screen and nothing in the log to debug from. Log only the
    // name/message, never the raw error object — a future throw path could
    // carry a request payload on a property this call site can't see.
    // (L-001 review, round 2)
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error(`[admin/dashboard] getAdminDashboard threw: ${detail}`);
    errorCode = "unknown";
  }

  if (errorCode !== null || data === null) {
    return (
      <AdminLoadError
        heading={t("admin.dashboard.heading")}
        code={errorCode ?? "unknown"}
        genericMessage={t("admin.dashboard.error_generic")}
        notAllowedMessage={t("admin.dashboard.error_not_allowed")}
        retryHref="/admin/dashboard"
      />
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
          value={formatCount(data.paidOrdersThisMonth)}
          note={t("admin.dashboard.orders_note")}
          href="/admin/orders"
        >
          <SparkLine points={orderPoints} ariaLabel={t("admin.dashboard.chart_aria_orders")} />
        </DashboardCard>

        {/* 3 — Registered users, staff excluded, cumulative line (§8.1.1). */}
        <DashboardCard
          title={t("admin.dashboard.users_title")}
          value={formatCount(data.usersTotal)}
          note={t("admin.dashboard.users_note")}
          href="/admin/users"
        >
          <SparkLine points={userPoints} ariaLabel={t("admin.dashboard.chart_aria_users")} />
        </DashboardCard>

        {/* 4 — Pending comments. Links to a stub page by owner decision (§5). */}
        <DashboardCard
          title={t("admin.dashboard.comments_title")}
          value={formatCount(data.pendingComments)}
          href="/admin/comments"
        >
          <DashboardPreview
            lines={data.commentPreview}
            failed={data.failedPreviews?.includes("commentPreview")}
          />
        </DashboardCard>

        {/* 5 — Published documents, top 5 by purchases. */}
        <DashboardCard
          title={t("admin.dashboard.documents_title")}
          value={formatCount(data.publishedDocuments)}
          href="/admin/documents"
        >
          <DashboardPreview
            lines={data.topDocuments}
            failed={data.failedPreviews?.includes("topDocuments")}
          />
        </DashboardCard>

        {/* 6 — Downloads this month. Links to documents, not the request queue (§6). */}
        <DashboardCard
          title={t("admin.dashboard.downloads_title")}
          value={formatCount(data.downloadsThisMonth)}
          href="/admin/documents"
        >
          <DashboardPreview lines={data.topDownloads} />
        </DashboardCard>

        {/* 7 — Published articles, top 5 by views. */}
        <DashboardCard
          title={t("admin.dashboard.articles_title")}
          value={formatCount(data.publishedArticles)}
          href="/admin/articles"
        >
          <DashboardPreview
            lines={data.topArticles}
            failed={data.failedPreviews?.includes("topArticles")}
          />
        </DashboardCard>

        {/* 8 — Published videos. videos has no view_count, so: newest 5 (§6).
            Links to a stub page by owner decision (§5). */}
        <DashboardCard
          title={t("admin.dashboard.videos_title")}
          value={formatCount(data.publishedVideos)}
          href="/admin/videos"
        >
          <DashboardPreview
            lines={data.recentVideos}
            failed={data.failedPreviews?.includes("recentVideos")}
          />
        </DashboardCard>
      </div>
    </div>
  );
}
