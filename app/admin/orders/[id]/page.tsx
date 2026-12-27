// S-104: Admin order detail page — AC1–AC7
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/server";
import { getOrderDetail } from "@/lib/admin/actions/orders";
import { t } from "@/messages/en";
import AdminLoadError from "@/components/admin/AdminLoadError";
import OrderDetailClient from "./OrderDetailClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${t("admin.order.detail.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // AC7: staff with no orders.read returns not_found; unauthenticated → notFound
  const user = await getCurrentUser();
  if (!user) notFound();

  const result = await getOrderDetail(id);

  if (!result.ok) {
    if (result.code === "not_allowed" || result.code === "not_found") notFound();
    return (
      <AdminLoadError
        heading={t("admin.order.detail.heading_prefix")}
        code={result.code}
        genericMessage={t("admin.order.detail.load_error")}
        retryHref={`/admin/orders/${id}`}
      />
    );
  }

  if (!result.data) notFound();

  const isSuperAdmin = user.claimedRole === "super_admin";

  return (
    <OrderDetailClient
      order={result.data}
      isSuperAdmin={isSuperAdmin}
    />
  );
}
