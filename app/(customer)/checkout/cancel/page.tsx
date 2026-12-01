import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { getMyOrder } from "@/lib/orders/read";
import { t } from "@/messages/en";
import CancelClient from "./CancelClient";

interface Props {
  searchParams: Promise<{ order?: string }>;
}

export default async function CancelPage({ searchParams }: Props) {
  const { order: orderId } = await searchParams;

  if (!orderId || !z.string().uuid().safeParse(orderId).success) notFound();

  const result = await getMyOrder(orderId);

  if (!result.ok) {
    if (result.code === "not_allowed") {
      redirect(`/sign-in?next=${encodeURIComponent(`/checkout/cancel?order=${orderId}`)}`);
    }
    notFound();
  }

  const order = result.data!;

  // EC2: order already in a terminal state — show expired message instead of retry/cancel
  if (order.status === "cancelled" || order.status === "failed" || order.status === "paid" || order.status === "refunded") {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <h1 className="mb-2 text-2xl font-semibold">{t("checkout.cancel.expired.heading")}</h1>
        <Link href="/cart" className="text-sm text-primary underline">
          {t("checkout.cancel.expired.cart_link")}
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-12">
      <h1 className="mb-1 text-2xl font-semibold">{t("checkout.cancel.heading")}</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {order.orderNumber}
      </p>
      <CancelClient orderId={orderId} />
    </main>
  );
}
