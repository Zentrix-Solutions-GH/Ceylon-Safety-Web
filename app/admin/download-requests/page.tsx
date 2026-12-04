// S-098: Admin download requests queue — AC1, AC6, AC7
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getDownloadRequestQueue } from "@/lib/admin/actions/download-requests";
import { getCurrentUser } from "@/lib/auth/server";
import { t } from "@/messages/en";
import DownloadRequestsClient from "./DownloadRequestsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${t("admin.download_requests.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

// AC6: ?status=closed shows history
export default async function AdminDownloadRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const params = await searchParams;
  const statusFilter: "open" | "closed" = params.status === "closed" ? "closed" : "open";

  // AC7: not_allowed → redirect to /admin
  const result = await getDownloadRequestQueue();
  if (!result.ok) {
    if (result.code === "not_allowed") redirect("/admin");
    return (
      <div>
        <h1 className="mb-6 text-2xl font-semibold">{t("admin.download_requests.heading")}</h1>
        <p className="py-8 text-center text-destructive">{t("admin.download_requests.error_generic")}</p>
      </div>
    );
  }

  const data = result.data;
  if (!data) notFound();

  // AC5: get staff email to grey out self-review rows
  const user = await getCurrentUser();
  if (!user) redirect("/admin");
  const staffEmail = user.email ?? "";

  // AC6: for closed filter, we show all items but filter client-side
  // NOTE: getDownloadRequestQueue only returns open items (status=open in the view).
  // History (closed) requires a future getClosedDownloadRequestQueue action.
  // For now, closed filter shows empty state when that action is not yet available.
  const items = statusFilter === "open" ? data.items : [];

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.download_requests.heading")}</h1>
      <DownloadRequestsClient
        items={items}
        statusFilter={statusFilter}
        staffEmail={staffEmail}
      />
    </div>
  );
}
