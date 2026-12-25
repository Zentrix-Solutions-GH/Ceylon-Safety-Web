import "server-only";

import { writeAuditRow } from "@/lib/audit/index";
import { ANON_ACTOR } from "@/lib/engagement/actions/constants";
import type { ErrorCode } from "@/types/auth";

/**
 * Failure result for a refused requireStaff("comments.moderate"). The code is passed
 * through so mfa_required / reauth_required keep their own way forward; only a real
 * denial is audited.
 */
export async function refuseStaff(code: ErrorCode): Promise<{ ok: false; code: ErrorCode }> {
  if (code === "not_allowed") {
    try {
      await writeAuditRow({
        action: "permission.denied",
        actorId: ANON_ACTOR,
        entityType: "comment",
        entityId: "",
        after: { permission: "comments.moderate" },
      });
    } catch {}
  }
  return { ok: false, code };
}
