import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/server";
import { t } from "@/messages/en";
import ReportsExportForm from "@/components/admin/reports/reports-export-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Export Orders",
  robots: { index: false, follow: false },
};

export default async function AdminReportsPage() {
  const result = await requireStaff("orders.export");

  if (!result.ok) {
    if (result.code === "not_allowed") notFound();

    const msg =
      result.code === "mfa_required"
        ? t("admin.reports.error_mfa_required")
        : result.code === "reauth_required"
          ? t("admin.reports.error_reauth_required")
          : t("admin.reports.error_unknown");

    return (
      <main id="main-content">
        <h1>{t("admin.reports.heading")}</h1>
        <p role="alert">{msg}</p>
      </main>
    );
  }

  const isSuperAdmin = result.user.claimedRole === "super_admin";

  return (
    <main id="main-content">
      <h1>{t("admin.reports.heading")}</h1>
      <p>{t("admin.reports.description")}</p>
      <ReportsExportForm isSuperAdmin={isSuperAdmin} />
    </main>
  );
}
