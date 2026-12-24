import "server-only";

import { requireSuperAdmin } from "@/lib/auth/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";

export type ListAuditLogParams = {
  cursor?: string | null;
  action?: string;
  actorId?: string;
  dateFrom?: string;
  dateTo?: string;
  pageSize?: number;
};

export type AuditLogRow = {
  id: number;
  actorId: string;
  actorName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
};

export type ListAuditLogResult =
  | { ok: true; rows: AuditLogRow[]; nextCursor: string | null }
  | { ok: false; code: string };

export async function listAuditLog(
  params: ListAuditLogParams
): Promise<ListAuditLogResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) {
    return { ok: false, code: auth.code };
  }

  const pageSize = params.pageSize ?? 50;
  const db = createSupabaseServiceRoleClient();

  let query = db
    .from("admin_audit_log")
    .select(
      "id, actor_id, action, entity_type, entity_id, before, after, created_at, profiles(display_name)"
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  // Cursor-based keyset pagination on (created_at DESC, id DESC).
  // Correct predicate: (created_at < X) OR (created_at = X AND id < Y)
  const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  if (params.cursor) {
    try {
      const decoded = JSON.parse(
        Buffer.from(params.cursor, "base64").toString("utf-8")
      ) as { created_at: string; id: number };
      // Validate before interpolating into the filter string to prevent injection.
      const safeTs = typeof decoded.created_at === "string" && ISO_RE.test(decoded.created_at) ? decoded.created_at : null;
      const safeId = Number.isInteger(decoded.id) && decoded.id > 0 ? decoded.id : null;
      if (safeTs && safeId !== null) {
        // PostgREST `.or()` accepts a comma-separated list of filters.
        query = query.or(
          `created_at.lt.${safeTs},and(created_at.eq.${safeTs},id.lt.${safeId})`
        );
      }
    } catch {
      // Invalid cursor — ignore and return from start
    }
  }

  // Filters
  if (params.action) {
    query = query.eq("action", params.action);
  }
  if (params.actorId) {
    query = query.eq("actor_id", params.actorId);
  }
  // Validate date filter params before forwarding to DB (same guard as cursor timestamps).
  const DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z)?$/;
  if (params.dateFrom) {
    if (!DATE_RE.test(params.dateFrom)) return { ok: false, code: "invalid_params" };
    query = query.gte("created_at", params.dateFrom);
  }
  if (params.dateTo) {
    if (!DATE_RE.test(params.dateTo)) return { ok: false, code: "invalid_params" };
    // Include up to end of day
    const endOfDay = params.dateTo.includes("T")
      ? params.dateTo
      : params.dateTo + "T23:59:59.999Z";
    query = query.lte("created_at", endOfDay);
  }

  query = query.limit(pageSize + 1);

  const { data, error } = await query;

  if (error) {
    return { ok: false, code: "db_error" };
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  let nextCursor: string | null = null;

  if (rows.length > pageSize) {
    rows.pop();
    const last = rows[rows.length - 1];
    nextCursor = Buffer.from(
      JSON.stringify({ created_at: last.created_at, id: last.id })
    ).toString("base64");
  }

  const mapped: AuditLogRow[] = rows.map((row) => {
    const profile = row.profiles as { display_name?: string } | null;
    return {
      id: row.id as number,
      actorId: row.actor_id as string,
      actorName: profile?.display_name ?? null,
      action: row.action as string,
      entityType: (row.entity_type as string | null) ?? null,
      entityId: (row.entity_id as string | null) ?? null,
      before: (row.before as Record<string, unknown> | null) ?? null,
      after: (row.after as Record<string, unknown> | null) ?? null,
      createdAt: row.created_at as string,
    };
  });

  return { ok: true, rows: mapped, nextCursor };
}
