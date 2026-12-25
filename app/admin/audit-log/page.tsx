import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth/server";
import { listAuditLog, type AuditLogRow } from "@/lib/admin/actions/audit-log";
import { t } from "@/messages/en";
import AuditLogClient from "./AuditLogClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${t("admin.auditLog.title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

export default async function AuditLogPage() {
  const auth = await requireSuperAdmin();
  if (!auth.ok) {
    // reauth_required / mfa_required: staff member has access but needs to re-authenticate.
    // Per CLAUDE.md access-check rules, they get their own path forward, not the denial screen.
    if (auth.code === "reauth_required") redirect("/admin/security");
    if (auth.code === "mfa_required") redirect("/admin/mfa");
    // not_allowed, unauthenticated, or any other code → dashboard (not_allowed screen)
    redirect("/admin/dashboard");
  }

  const result = await listAuditLog({});
  const initialRows: AuditLogRow[] = result.ok ? result.rows : [];
  const initialNextCursor: string | null = result.ok ? result.nextCursor : null;

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.auditLog.heading")}</h1>
      <AuditLogClient initialRows={initialRows} initialNextCursor={initialNextCursor} />
    </div>
  );
}
