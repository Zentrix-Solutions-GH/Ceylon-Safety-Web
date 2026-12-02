import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { getCurrentUserCached } from "@/app/(customer)/user-cache";
import {
  getMyOrderDetail,
  getOpenDownloadRequestsByEntitlement,
} from "@/app/(customer)/purchases/queries";
import { t } from "@/messages/en";
import { formatPrice } from "@/components/cart/format-price";
import { Badge } from "@/components/ui/badge";
import { RequestDownloadButton } from "@/components/purchases/RequestDownloadButton";
import { ResendReceiptButton } from "@/components/purchases/ResendReceiptButton";

export const metadata: Metadata = {
  robots: { index: false },
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-LK", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Colombo",
  });
}

function statusBadgeVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "paid") return "default";
  if (status === "pending" || status === "pending_verification") return "secondary";
  if (status === "expired" || status === "failed" || status === "cancelled") return "destructive";
  return "outline";
}

function statusLabel(status: string): string {
  const key = `purchases.status.${status}` as Parameters<typeof t>[0];
  try { return t(key); } catch { return status; }
}

interface Props {
  params: Promise<{ orderId: string }>;
}

export default async function OrderDetailPage({ params }: Props) {
  const user = await getCurrentUserCached();
  if (!user) redirect("/sign-in");

  const { orderId } = await params;

  // Security: ownership enforced by RLS + user_id filter inside getMyOrderDetail.
  // Another user's order returns null — we show 404, never 403, to avoid leaking existence.
  const order = await getMyOrderDetail(orderId, user.id);
  if (!order) notFound();

  const entitlementIds = order.items
    .map((i) => i.entitlementId)
    .filter(Boolean) as string[];

  const openRequests = await getOpenDownloadRequestsByEntitlement(user.id, entitlementIds);

  return (
    <div className="container max-w-3xl py-10 px-4">
      {/* Back link */}
      <Link
        href="/purchases"
        className="text-sm text-muted-foreground hover:text-foreground mb-6 inline-block"
      >
        ← {t("purchases.detail.back_link")}
      </Link>

      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">
          {t("purchases.detail.page_title", { orderNumber: order.orderNumber })}
        </h1>
        <Badge variant={statusBadgeVariant(order.status)}>
          {statusLabel(order.status)}
        </Badge>
      </div>

      {/* AC4: Items */}
      <section aria-labelledby="items-heading" className="mb-8">
        <h2 id="items-heading" className="text-lg font-semibold mb-3">
          {t("purchases.detail.items_heading")}
        </h2>
        <div className="rounded-lg border divide-y">
          {order.items.map((item) => (
            <div key={item.orderItemId} className="p-4 flex items-start justify-between gap-4">
              <div>
                <p className="font-medium">{item.titleSnapshot}</p>
                <p className="text-sm text-muted-foreground uppercase">{item.language}</p>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <span className="text-sm font-medium">LKR {formatPrice(item.lineTotalCents)}</span>
                {/* AC5: RequestDownloadButton per item — only for paid orders with an entitlement */}
                {order.status === "paid" && item.entitlementId && (
                  <RequestDownloadButton
                    entitlementId={item.entitlementId}
                    hasOpenRequest={openRequests.has(item.entitlementId)}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* AC4: Billing snapshot */}
      <section aria-labelledby="billing-heading" className="mb-8">
        <h2 id="billing-heading" className="text-lg font-semibold mb-3">
          {t("purchases.detail.billing_heading")}
        </h2>
        <div className="rounded-lg border p-4 text-sm space-y-1">
          {order.billingName && <p>{order.billingName}</p>}
          {order.billingEmail && <p>{order.billingEmail}</p>}
          {order.billingPhone && <p>{order.billingPhone}</p>}
          {order.billingAddress && <p>{order.billingAddress}</p>}
        </div>
      </section>

      {/* AC4: Payment */}
      <section aria-labelledby="payment-heading" className="mb-8">
        <h2 id="payment-heading" className="text-lg font-semibold mb-3">
          {t("purchases.detail.payment_heading")}
        </h2>
        <div className="rounded-lg border p-4 text-sm space-y-1">
          <p>
            {order.paymentMethod === "bank_transfer"
              ? t("purchases.detail.payment_method.bank_transfer")
              : t("purchases.detail.payment_method.card")}
          </p>
          <p>{formatDate(order.createdAt)}</p>
          <p className="font-semibold">LKR {formatPrice(order.totalCents)}</p>
        </div>
      </section>

      {/* AC6: Invoice */}
      <section aria-labelledby="invoice-heading" className="mb-8">
        <h2 id="invoice-heading" className="text-lg font-semibold mb-3">
          {t("purchases.detail.invoice_heading")}
        </h2>
        <div className="rounded-lg border p-4 text-sm">
          {order.invoiceUrl ? (
            <a
              href={`/api/invoice/${order.orderId}`}
              className="text-primary underline-offset-4 hover:underline"
              download
            >
              {t("purchases.detail.invoice_download")}
            </a>
          ) : (
            <p className="text-muted-foreground">{t("purchases.detail.invoice_pending")}</p>
          )}
        </div>
      </section>

      {/* AC7: Resend receipt — only for paid orders */}
      {order.status === "paid" && (
        <ResendReceiptButton orderId={order.orderId} />
      )}
    </div>
  );
}
