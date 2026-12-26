import Link from "next/link";

import { t, type MessageKey } from "@/messages/en";

/**
 * The "could not load" screen shared by the admin pages.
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

/**
 * One entry per code, so the sentence and the way-forward link can never
 * silently disagree the way they could when each was its own if-chain
 * (round-2 full-review P2). A code with a destination (mfa/reauth/suspended) sets
 * `href`/`labelKey`; one that only overrides the sentence (rate_limited)
 * leaves them unset and falls back to `retryHref`.
 */
const LOAD_ERROR_BY_CODE: Record<string, { sentenceKey?: MessageKey; href?: string; labelKey?: MessageKey }> = {
  mfa_required: {
    sentenceKey: "admin.load_error.mfa_required",
    href: "/admin/mfa",
    labelKey: "admin.load_error.go_to_mfa",
  },
  reauth_required: {
    sentenceKey: "admin.load_error.reauth_required",
    href: "/sign-in",
    labelKey: "admin.load_error.go_to_sign_in",
  },
  account_suspended: {
    sentenceKey: "admin.load_error.account_suspended",
    href: "/",
    labelKey: "admin.load_error.go_to_home",
  },
  rate_limited: { sentenceKey: "admin.load_error.rate_limited" },
};

export default function AdminLoadError({
  heading,
  code,
  genericMessage,
  notAllowedMessage,
  retryHref,
}: AdminLoadErrorProps) {
  const entry = LOAD_ERROR_BY_CODE[code];

  function sentence(): string {
    if (code === "not_allowed" && notAllowedMessage) return notAllowedMessage;
    return entry?.sentenceKey ? t(entry.sentenceKey) : genericMessage;
  }

  /**
   * "With access, not right now" needs somewhere to GO. Reloading the same page
   * is not a way forward — it lands the person straight back on this screen.
   */
  function action(): { href: string; label: string } {
    if (entry?.href && entry.labelKey) {
      // Signing in again should return to the page that asked for it.
      const href =
        code === "reauth_required"
          ? `${entry.href}?next=${encodeURIComponent(retryHref)}`
          : entry.href;
      return { href, label: t(entry.labelKey) };
    }
    return { href: retryHref, label: t("admin.load_error.retry") };
  }

  const { href, label } = action();

  return (
    <div className="max-w-xl">
      <h1 className="mb-4 text-2xl font-semibold">{heading}</h1>
      <p role="alert" className="text-destructive">{sentence()}</p>
      <Link
        href={href}
        className="mt-3 inline-flex items-center text-sm underline underline-offset-4 hover:text-primary"
      >
        {label}
      </Link>
    </div>
  );
}
