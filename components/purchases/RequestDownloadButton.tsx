"use client";

import { useState, useTransition } from "react";
import { requestDownloadAction } from "@/app/(customer)/purchases/actions";
import { t } from "@/messages/en";
import { Button } from "@/components/ui/button";

interface Props {
  entitlementId: string;
  hasOpenRequest: boolean;
}

type State = "idle" | "sent" | "error";

export function RequestDownloadButton({ entitlementId, hasOpenRequest }: Props) {
  const [state, setState] = useState<State>(hasOpenRequest ? "sent" : "idle");
  const [isPending, startTransition] = useTransition();

  if (state === "sent") {
    return (
      <span className="text-sm text-muted-foreground">{t("purchases.request_download_sent")}</span>
    );
  }

  function handleClick() {
    startTransition(async () => {
      const result = await requestDownloadAction(entitlementId);
      if (result.ok || (result as { code?: string }).code === "request_already_open") {
        setState("sent");
      } else {
        setState("error");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="outline" disabled={isPending} onClick={handleClick}>
        {isPending ? "…" : t("purchases.request_download")}
      </Button>
      {state === "error" && (
        <p className="text-xs text-destructive">{t("purchases.request_download_error")}</p>
      )}
    </div>
  );
}
