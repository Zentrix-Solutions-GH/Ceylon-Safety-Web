import type { ErrorCode } from "@/types/auth";
import type { VideoAuthCode } from "@/types/video";

/** Map a requireStaff refusal onto the codes the video screens handle. */
export function videoAuthCode(code: ErrorCode): VideoAuthCode | "unknown" {
  switch (code) {
    case "mfa_required":
    case "reauth_required":
    case "account_suspended":
    case "unknown":
      return code;
    default:
      return "not_allowed";
  }
}
