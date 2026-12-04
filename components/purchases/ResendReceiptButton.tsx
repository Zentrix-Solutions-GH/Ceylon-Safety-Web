"use client";

import { useState, useTransition } from "react";
import { resendReceiptAction } from "@/app/(customer)/purchases/actions";
import { t } from "@/messages/en";
import { Button } from "@/components/ui/button";

interface Props {
  orderId: string;
}

type State = "idle" | "sent" | "rate_limited" | "error";

export function ResendReceiptButton({ orderId }: Props) {
  const [state, setState] = useState<State>("idle");
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await resendReceiptAction(orderId);
      if (result.ok) {
        setState("sent");
      } else if (result.code === "rate_limited") {
        setState("rate_limited");
      } else {
        setState("error");
      }
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <Button variant="outline" size="sm" disabled={isPending || state === "sent"} onClick={handleClick}>
        {state === "sent" ? t("purchases.detail.resend_receipt_sent") : t("purchases.detail.resend_receipt")}
      </Button>
      {state === "rate_limited" && (
        <p className="text-xs text-destructive">{t("purchases.detail.resend_receipt_rate_limited")}</p>
      )}
      {state === "error" && (
        <p className="text-xs text-destructive">{t("purchases.detail.resend_receipt_error")}</p>
      )}
    </div>
  );
}
