import "server-only";
import { writeAuditRow } from "@/lib/audit/index";
import { ANON_ACTOR } from "@/lib/engagement/actions/constants";
import { videoId } from "@/lib/validation/video";
import { videoAuthCode } from "@/lib/videos/authCode";
import type { ErrorCode } from "@/types/auth";
import type { VideoAuthCode } from "@/types/video";

/**
 * Audit a refused video write and return the code for the caller.
 * Every refusal is recorded: requireStaff checks the sign-in window and TOTP
 * before the role, so a signed-out caller or a customer never gets not_allowed.
 * `id` is untrusted and is recorded only when it is a real id.
 */
export async function denyVideoWrite(
  reason: ErrorCode,
  id: unknown
): Promise<VideoAuthCode | "unknown"> {
  const parsed = videoId.safeParse(id);
  try {
    await writeAuditRow({
      action: "permission.denied",
      actorId: ANON_ACTOR,
      entityType: "video",
      entityId: parsed.success ? parsed.data : "",
      after: { permission: "videos.*", reason },
    });
  } catch {}
  return videoAuthCode(reason);
}
