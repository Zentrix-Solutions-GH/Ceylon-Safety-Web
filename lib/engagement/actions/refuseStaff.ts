import "server-only";

import { auditOrLog } from "@/lib/engagement/actions/auditOrLog";
import type { ErrorCode } from "@/types/auth";

/**
 * Failure result for a refused requireStaff("comments.moderate"). The code is passed
 * through so mfa_required / reauth_required keep their own way forward; only a real
 * denial is audited. The row has no actor: requireStaff does not say who it refused.
 */
export async function refuseStaff(code: ErrorCode): Promise<{ ok: false; code: ErrorCode }> {
  if (code === "not_allowed") {
    await auditOrLog({
      action: "permission.denied",
      entityType: "comment",
      entityId: "",
      after: { permission: "comments.moderate" },
    });
  }
  return { ok: false, code };
}
