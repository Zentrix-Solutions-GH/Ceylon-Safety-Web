"use client";

import { useState } from "react";
import Link from "next/link";
import { t } from "@/messages/en";
import type { DownloadPageData } from "@/types/entitlement";

interface Props {
  pageData: DownloadPageData;
  orderItemId: string;
}

type DownloadState =
  | "idle"
  | "loading"
  | "limit_reached"
  | "error_retry"
  | "error_file_unavailable"
  | "error_not_allowed";

export default function DownloadClient({ pageData, orderItemId }: Props) {
  const [state, setState] = useState<DownloadState>(
    pageData.downloadsLeft === 0 ? "limit_reached" : "idle"
  );

  async function handleDownload() {
    setState("loading");
    try {
      const res = await fetch(`/api/download/${pageData.entitlementId}`, {
        method: "POST",
      });

      if (res.status === 401) {
        window.location.href = `/sign-in?next=${encodeURIComponent(`/download/${orderItemId}`)}`;
        return;
      }

      if (!res.ok) {
        let code: string | undefined;
        try {
          const data = await res.json() as { code?: string };
          code = data.code;
        } catch {
          // non-JSON body (CDN/middleware HTML error page)
        }
        if (code === "download_limit_reached") {
          setState("limit_reached");
          return;
        }
        if (code === "not_allowed") {
          setState("error_not_allowed");
          return;
        }
        if (code === "file_unavailable") {
          setState("error_file_unavailable");
          return;
        }
        setState("error_retry");
        return;
      }

      const data = await res.json() as { url: string };
      window.location.href = data.url;
    } catch {
      setState("error_retry");
    }
  }

  if (state === "limit_reached") {
    return (
      <p role="alert" className="rounded-md border bg-muted px-4 py-3 text-sm text-muted-foreground">
        {t("download.limit_reached")}
      </p>
    );
  }

  if (state === "error_not_allowed") {
    return (
      <p role="alert" className="rounded-md border bg-muted px-4 py-3 text-sm text-muted-foreground">
        {t("download.error_not_allowed")}
      </p>
    );
  }

  if (state === "error_file_unavailable") {
    return (
      <div className="space-y-3">
        <p role="alert" className="rounded-md border bg-muted px-4 py-3 text-sm text-muted-foreground">
          {t("download.error_file_unavailable")}
        </p>
        <Link href="/purchases" className="text-sm text-primary underline">
          {t("download.purchases_link")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {state === "error_retry" && (
        <p role="alert" className="rounded-md border bg-muted px-4 py-3 text-sm text-muted-foreground">
          {t("download.error_retry")}
        </p>
      )}
      <button
        type="button"
        onClick={handleDownload}
        disabled={state === "loading"}
        aria-label={t("download.button")}
        className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
      >
        {state === "loading" ? t("download.button_loading") : t("download.button")}
      </button>
    </div>
  );
}
