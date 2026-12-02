"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PaymentStatusPoller from "@/components/checkout/PaymentStatusPoller";
import { t } from "@/messages/en";

type PollState = "polling" | "timeout" | "failed" | "session_expired";

interface Props {
  orderId: string;
}

export default function SuccessClient({ orderId }: Props) {
  const router = useRouter();
  const [state, setState] = useState<PollState>("polling");

  function handlePaid() {
    // Reload the page so the server component renders the paid state with item titles
    router.refresh();
  }

  if (state === "timeout") {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <h1 className="mb-2 text-2xl font-semibold">{t("checkout.success.timeout.heading")}</h1>
        <p className="mb-6 text-muted-foreground">{t("checkout.success.timeout.body")}</p>
        <Link href="/purchases" className="text-sm text-primary underline">
          {t("checkout.success.timeout.purchases_link")}
        </Link>
      </main>
    );
  }

  if (state === "failed") {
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

  if (state === "session_expired") {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <h1 className="mb-2 text-2xl font-semibold">{t("checkout.success.expired.heading")}</h1>
        <Link
          href={`/sign-in?next=${encodeURIComponent(`/checkout/success?order=${orderId}`)}`}
          className="text-sm text-primary underline"
        >
          {t("checkout.success.expired.sign_in_link")}
        </Link>
      </main>
    );
  }

  // polling state
  return (
    <main className="mx-auto max-w-lg px-4 py-12 text-center">
      <h1 className="mb-2 text-2xl font-semibold">{t("checkout.success.pending.heading")}</h1>
      <p className="text-muted-foreground">{t("checkout.success.pending.body")}</p>
      <PaymentStatusPoller
        orderId={orderId}
        onPaid={handlePaid}
        onTimeout={() => setState("timeout")}
        onFailed={() => setState("failed")}
        onSessionExpired={() => setState("session_expired")}
      />
    </main>
  );
}
