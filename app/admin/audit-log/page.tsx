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
    // mfa_required: has access, but must enter the authenticator code first.
    if (auth.code === "mfa_required") redirect("/admin/mfa");
    // Any other code → /admin, which every staff role can open and which shows
    // the way forward for reauth_required.
    redirect("/admin");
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
