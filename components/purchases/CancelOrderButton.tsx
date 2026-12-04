"use client";

import { useState, useTransition } from "react";
import { cancelOrderAction } from "@/app/(customer)/purchases/actions";
import { t } from "@/messages/en";
import { Button } from "@/components/ui/button";

interface Props {
  orderId: string;
}

type State = "idle" | "cancelled" | "error";

export function CancelOrderButton({ orderId }: Props) {
  const [state, setState] = useState<State>("idle");
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await cancelOrderAction(orderId);
      if (result.ok) {
        setState("cancelled");
      } else {
        setState("error");
      }
    });
  }

  if (state === "cancelled") {
    return (
      <p className="text-sm text-muted-foreground">
        {t("purchases.card.cancel_order_cancelled")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={isPending}
        onClick={handleClick}
      >
        {t("purchases.card.cancel_order")}
      </Button>
      {state === "error" && (
        <p className="text-xs text-destructive">
          {t("purchases.card.cancel_order_error")}
        </p>
      )}
    </div>
  );
}
