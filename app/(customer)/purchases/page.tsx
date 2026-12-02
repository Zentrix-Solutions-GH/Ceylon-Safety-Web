import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { getCurrentUserCached } from "@/app/(customer)/user-cache";
import { getMyOrders } from "./queries";
import { t } from "@/messages/en";
import { formatPrice } from "@/components/cart/format-price";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-LK", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "Asia/Colombo",
  });
}
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { CancelOrderButton } from "@/components/purchases/CancelOrderButton";

export const metadata: Metadata = {
  title: "My Purchases — CeylonSafety",
};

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

export default async function PurchasesPage() {
  const user = await getCurrentUserCached();
  if (!user) redirect("/sign-in");

  const orders = await getMyOrders(user.id);

  if (orders.length === 0) {
    return (
      <div className="container max-w-3xl py-10 px-4">
        <h1 className="text-2xl font-semibold mb-6">{t("purchases.page_title")}</h1>
        <div className="rounded-lg border p-10 text-center text-muted-foreground">
          <p className="font-medium text-foreground mb-1">{t("purchases.empty_heading")}</p>
          <p className="mb-4 text-sm">{t("purchases.empty_body")}</p>
          <Button asChild variant="outline">
            <Link href="/documents">{t("purchases.empty_browse_link")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container max-w-3xl py-10 px-4">
      <h1 className="text-2xl font-semibold mb-6">{t("purchases.page_title")}</h1>
      <div className="flex flex-col gap-4">
        {orders.map((order) => {
          const isBankTransfer = order.paymentMethod === "bank_transfer";
          const isPending = order.status === "pending";
          const isCard = order.paymentMethod === "card" || order.paymentMethod === null;

          return (
            <Card key={order.orderId}>
              <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                <div>
                  <p className="text-sm text-muted-foreground">
                    {t("purchases.order_date")}: {formatDate(order.createdAt)}
                  </p>
                  <p className="font-semibold">#{order.orderNumber}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">LKR {formatPrice(order.totalCents)}</span>
                  <Badge variant={statusBadgeVariant(order.status)}>
                    {statusLabel(order.status)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-2">
                <p className="text-sm text-muted-foreground mb-3">
                  {order.items.length === 1
                    ? t("purchases.items_count", { count: "1" })
                    : t("purchases.items_count_plural", { count: String(order.items.length) })}
                </p>

                {/* AC3: bank transfer status */}
                {isBankTransfer && order.status !== "paid" && (
                  <div className="text-sm mb-3 p-3 rounded-md bg-muted">
                    {order.bankSlipStatus === null && (
                      <p>{t("purchases.bank.waiting_slip")}</p>
                    )}
                    {(order.bankSlipStatus === "uploaded" || order.bankSlipStatus === "awaiting_second_approval") && (
                      <p>{t("purchases.bank.waiting_verification")}</p>
                    )}
                    {order.bankSlipStatus === "rejected" && (
                      <>
                        <p className="font-medium text-destructive">{t("purchases.bank.rejected")}</p>
                        {order.bankSlipRejectionReason && (
                          <p className="text-muted-foreground">
                            {t("purchases.bank.rejected_reason", { reason: order.bankSlipRejectionReason })}
                          </p>
                        )}
                        <Link
                          href={`/checkout/pending?order=${order.orderId}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {t("purchases.bank.reupload_link")}
                        </Link>
                      </>
                    )}
                  </div>
                )}

                {/* AC2: pending card order actions */}
                {isCard && isPending && (
                  <div className="flex flex-wrap gap-2 mb-3">
                    <Button asChild size="sm">
                      <Link href={`/checkout/success?order=${order.orderId}`}>
                        {t("purchases.card.continue_payment")}
                      </Link>
                    </Button>
                    <CancelOrderButton orderId={order.orderId} />
                  </div>
                )}

                <Link
                  href={`/purchases/${order.orderId}`}
                  className="text-sm text-primary underline-offset-4 hover:underline"
                >
                  {t("purchases.view_details")}
                </Link>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
