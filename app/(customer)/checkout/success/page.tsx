import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { getMyOrder } from "@/lib/orders/read";
import { t } from "@/messages/en";
import SuccessClient from "./SuccessClient";

interface Props {
  searchParams: Promise<{ order?: string }>;
}

export default async function SuccessPage({ searchParams }: Props) {
  const { order: orderId } = await searchParams;

  if (!orderId || !z.string().uuid().safeParse(orderId).success) notFound();

  const result = await getMyOrder(orderId);

  if (!result.ok) {
    if (result.code === "not_allowed") {
      redirect(`/sign-in?next=${encodeURIComponent(`/checkout/success?order=${orderId}`)}`);
    }
    notFound();
  }

  const order = result.data!;

  if (order.status === "paid") {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <h1 className="mb-2 text-2xl font-semibold">{t("checkout.success.paid.heading")}</h1>
        <p className="mb-6 text-muted-foreground">{t("checkout.success.paid.body")}</p>
        <ul className="mb-6 space-y-3">
          {order.items.map((item) => (
            <li key={item.orderItemId}>
              <Link
                href={`/download/${item.orderItemId}`}
                className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
              >
                {item.titleSnapshot}
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/purchases" className="text-sm text-primary underline">
          {t("checkout.success.paid.purchases_link")}
        </Link>
      </main>
    );
  }

  if (order.status === "cancelled") {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <h1 className="mb-2 text-2xl font-semibold">{t("checkout.success.cancelled.heading")}</h1>
        <p className="mb-6 text-muted-foreground">{t("checkout.success.cancelled.body")}</p>
        <Link href="/cart" className="text-sm text-primary underline">
          {t("checkout.success.cancelled.cart_link")}
        </Link>
      </main>
    );
  }

  if (order.status === "failed" || order.status === "refunded") {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <h1 className="mb-2 text-2xl font-semibold">{t("checkout.success.failed.heading")}</h1>
        <p className="mb-6 text-muted-foreground">{t("checkout.success.failed.body")}</p>
        <Link href="/cart" className="text-sm text-primary underline">
          {t("checkout.success.failed.cart_link")}
        </Link>
      </main>
    );
  }

  // pending or pending_verification — hand off to client for polling
  return <SuccessClient orderId={orderId} />;
}
