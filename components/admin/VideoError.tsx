"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { t, type MessageKey } from "@/messages/en";

const BY_CODE: Record<string, { message: MessageKey; href?: string; linkLabel?: MessageKey }> = {
  mfa_required: {
    message: "admin.load_error.mfa_required",
    href: "/admin/mfa",
    linkLabel: "admin.load_error.go_to_mfa",
  },
  reauth_required: {
    message: "admin.load_error.reauth_required",
    href: "/sign-in",
    linkLabel: "admin.load_error.go_to_sign_in",
  },
  account_suspended: {
    message: "admin.load_error.account_suspended",
    href: "/",
    linkLabel: "admin.load_error.go_to_home",
  },
  version_conflict: { message: "admin.videos.error_version_conflict" },
  not_found: { message: "admin.videos.error_not_found" },
  validation_failed: { message: "admin.videos.error_validation" },
  thumbnail: { message: "admin.videos.error_thumbnail" },
  purge_failed: { message: "admin.videos.purge_failed" },
};

/** The message for a failed video action. `not_allowed` is handled by the caller (redirect). */
export default function VideoError({ code }: { code: string }) {
  const pathname = usePathname();
  const entry = BY_CODE[code] ?? { message: "admin.videos.error_unknown" as const };
  // Signing in again should return to the page that asked for it.
  const query = code === "reauth_required" ? `?next=${encodeURIComponent(pathname)}` : "";
  return (
    <div role="alert" className="text-sm text-destructive">
      <p>{t(entry.message)}</p>
      {entry.href && entry.linkLabel && (
        <Link href={`${entry.href}${query}`} className="underline underline-offset-4">
          {t(entry.linkLabel)}
        </Link>
      )}
    </div>
  );
}
