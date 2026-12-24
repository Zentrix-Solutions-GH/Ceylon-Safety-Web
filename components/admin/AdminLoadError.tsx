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

  /**
   * "With access, not right now" needs somewhere to GO. Reloading the same page
   * is not a way forward — it lands the person straight back on this screen.
   */
  function action(): { href: string; label: string } {
    if (code === "mfa_required") {
      return { href: "/admin/mfa", label: t("admin.load_error.go_to_mfa") };
    }
    if (code === "reauth_required") {
      return { href: "/sign-in", label: t("admin.load_error.go_to_sign_in") };
    }
    return { href: retryHref, label: t("admin.load_error.retry") };
  }

  const { href, label } = action();

  return (
    <div className="max-w-xl">
      <h1 className="mb-4 text-2xl font-semibold">{heading}</h1>
      <p className="text-destructive">{sentence()}</p>
      <Link
        href={href}
        className="mt-3 inline-flex items-center text-sm underline underline-offset-4 hover:text-primary"
      >
        {label}
      </Link>
    </div>
  );
}
