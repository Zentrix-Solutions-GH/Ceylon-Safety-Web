import Link from "next/link";
import { t } from "@/messages/en";

interface Props {
  searchParams: Promise<{ order?: string }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CheckoutPendingPage({ searchParams }: Props) {
  const { order } = await searchParams;
  const orderNumber = order && UUID_RE.test(order) ? order : null;

  return (
    <main>
      <h1>{t("checkout.pending.title")}</h1>
      <p>{t("checkout.pending.message", { orderNumber: orderNumber ?? "—" })}</p>
      <Link href="/purchases">{t("checkout.pending.purchases_link")}</Link>
    </main>
  );
}
