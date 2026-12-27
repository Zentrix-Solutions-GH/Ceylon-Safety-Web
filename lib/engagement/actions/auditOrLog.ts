import "server-only";

import { writeAuditRow } from "@/lib/audit/index";
import type { AuditEvent } from "@/types/audit";

/**
 * Writes an audit row without failing the caller: the decision is already saved. If the
 * row cannot be written, the server log keeps who did what, which for a deleted comment
 * is the only record. Ids and statuses only, never comment text.
 */
export async function auditOrLog(event: AuditEvent): Promise<void> {
  try {
    await writeAuditRow(event);
  } catch (e) {
    const { action, actorId, entityId, after } = event;
    console.error("[audit]", "write failed", { action, actorId, entityId, after, message: (e as Error).message });
  }
}
