import type { ErrorCode } from "@/types/auth";
import type { VideoAuthCode } from "@/types/video";

/** Map a requireStaff refusal onto the codes the video screens handle. */
export function videoAuthCode(code: ErrorCode): VideoAuthCode | "unknown" {
  if (code === "mfa_required" || code === "reauth_required" || code === "unknown") return code;
  return "not_allowed";
}
