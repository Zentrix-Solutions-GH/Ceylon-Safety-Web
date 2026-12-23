import Link from "next/link";

import { t } from "@/messages/en";

/**
 * The "could not load" screen shared by /admin and /admin/dashboard.
 * mfa_required and reauth_required mean "with access, not right now" and must
 * never show a denial sentence.
 */

interface AdminLoadErrorProps {
  heading: string;
  /** Error code from the data layer. */
  code: string;
  /** Sentence for any code without a shared one. */
  genericMessage: string;
  /** Denial sentence; without it `not_allowed` shows the generic one. */
  notAllowedMessage?: string;
  retryHref: string;
}

export default function AdminLoadError({
  heading,
  code,
  genericMessage,
  notAllowedMessage,
  retryHref,
}: AdminLoadErrorProps) {
  function sentence(): string {
    if (code === "not_allowed" && notAllowedMessage) return notAllowedMessage;
    if (code === "mfa_required") return t("admin.load_error.mfa_required");
    if (code === "reauth_required") return t("admin.load_error.reauth_required");
    if (code === "rate_limited") return t("admin.load_error.rate_limited");
    return genericMessage;
  }

  return (
    <div className="max-w-xl">
      <h1 className="mb-4 text-2xl font-semibold">{heading}</h1>
      <p className="text-destructive">{sentence()}</p>
      <Link
        href={retryHref}
        className="mt-3 inline-flex items-center text-sm underline underline-offset-4 hover:text-primary"
      >
        {t("admin.load_error.retry")}
      </Link>
    </div>
  );
}
