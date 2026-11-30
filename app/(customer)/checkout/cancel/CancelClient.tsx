"use client";

import { useState } from "react";
import Link from "next/link";
import { cancelPendingOrderAction } from "@/app/(customer)/checkout/actions";
import { t } from "@/messages/en";

type CancelState = "idle" | "cancelling" | "cancelled";
type ErrorCode = "payment_in_progress" | "already_done" | "generic" | null;

interface Props {
  orderId: string;
}

export default function CancelClient({ orderId }: Props) {
  const [cancelState, setCancelState] = useState<CancelState>("idle");
  const [errorCode, setErrorCode] = useState<ErrorCode>(null);

  async function handleCancel() {
    setCancelState("cancelling");
    setErrorCode(null);

    const result = await cancelPendingOrderAction(orderId);

    if (result.ok) {
      setCancelState("cancelled");
    } else {
      setCancelState("idle");
      if (result.code === "payment_in_progress") {
        setErrorCode("payment_in_progress");
      } else if ((result as { reason?: string }).reason === "already_done") {
        setErrorCode("already_done");
      } else {
        setErrorCode("generic");
      }
    }
  }

  // P0 fix: successful cancel shows confirmation, not an error key
  if (cancelState === "cancelled") {
    return (
      <div className="text-center">
        <h2 className="mb-2 text-lg font-medium">{t("checkout.cancel.cancelled.heading")}</h2>
        <p className="mb-4 text-muted-foreground">{t("checkout.cancel.cancelled.body")}</p>
        <Link href="/purchases" className="text-sm text-primary underline">
          {t("checkout.cancel.purchases_link")}
        </Link>
      </div>
    );
  }

  if (errorCode === "already_done") {
    return (
      <div className="text-center">
        <p className="mb-4 text-muted-foreground">{t("checkout.cancel.error.already_done")}</p>
        <Link href="/purchases" className="text-sm text-primary underline">
          {t("checkout.cancel.purchases_link")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorCode === "payment_in_progress" && (
        <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {t("checkout.cancel.error.payment_in_progress")}
        </p>
      )}
      {errorCode === "generic" && (
        <p className="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t("checkout.cancel.error.generic")}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        {/* AC6: "Try payment again" goes to /checkout; createCheckout will reuse the
            pending order automatically per commerce design section 4.2 reuse rule. */}
        <Link
          href="/checkout"
          className="flex-1 rounded-md bg-primary px-4 py-2 text-center text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          {t("checkout.cancel.retry_btn")}
        </Link>
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelState === "cancelling"}
          className="flex-1 rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
        >
          {cancelState === "cancelling"
            ? t("checkout.cancel.cancelling")
            : t("checkout.cancel.cancel_btn")}
        </button>
      </div>
    </div>
  );
}
