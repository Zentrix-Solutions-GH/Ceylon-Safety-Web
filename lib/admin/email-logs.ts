import "server-only";

import { z } from "zod";
import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { EMAIL_LOG_STATUSES, EMAIL_LOG_TEMPLATES } from "@/types/email-log";
import type { ListEmailLogsParams, ListEmailLogsResult, EmailLogRow } from "@/types/email-log";

const PAGE_SIZE = 50;

// Allow only short alphanumeric error codes with dots, hyphens, and underscores.
// Spaces and colons are excluded to prevent provider sentences containing customer data.
const ERROR_RE = /^[\w.-]{1,120}$/;

/** Sanitise the error field: null → null; valid short code → pass through; else replace. */
function sanitiseError(raw: string | null): string | null {
  if (raw === null) return null;
  return ERROR_RE.test(raw) ? raw : "unrecognised_error";
}

// Empty string is treated as "not set" (omitted).
// Arrays are validation_failed — z.string() rejects them.
const paramsSchema = z
  .object({
    status: z
      .string()
      .optional()
      .transform((v) => (v === "" ? undefined : v))
      .pipe(z.enum(EMAIL_LOG_STATUSES).optional()),
    template: z
      .string()
      .optional()
      .transform((v) => (v === "" ? undefined : v))
      .pipe(
        z
          .enum(EMAIL_LOG_TEMPLATES as [string, ...string[]])
          .optional()
      ),
    // Digits-only string; parsed to a positive safe integer.
    cursor: z
      .string()
      .optional()
      .transform((v) => (v === "" ? undefined : v))
      .pipe(
        z
          .string()
          .regex(/^\d+$/)
          .transform((s) => Number(s))
          .refine((n) => Number.isSafeInteger(n) && n > 0)
          .optional()
      ),
  })
  .strict();

export async function listEmailLogs(
  params: ListEmailLogsParams
): Promise<ListEmailLogsResult> {
  // 1. Auth gate
  const auth = await requireStaff("email_logs.read");
  if (!auth.ok) {
    return { ok: false, code: auth.code };
  }

  // 2. Validate and parse (z.string() rejects arrays; arrays return validation_failed)
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) {
    return { ok: false, code: "validation_failed" };
  }

  const { status, template, cursor: cursorId } = parsed.data;

  // 3. Query with RLS-aware server client (hides SA rows automatically via RLS)
  const db = await createSupabaseServerClient();

  let query = db
    .from("email_logs")
    .select("id, to_email, template, related_type, related_id, status, error, created_at")
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);

  if (cursorId !== undefined) {
    query = query.lt("id", cursorId);
  }
  if (status !== undefined) {
    query = query.eq("status", status);
  }
  if (template !== undefined) {
    query = query.eq("template", template);
  }

  const { data, error } = await query;

  if (error) {
    // Log only the error code, never email addresses or message content.
    console.error("[email-logs] DB error:", (error as { code?: string }).code ?? "unknown");
    return { ok: false, code: "unknown" };
  }

  const rows = (data ?? []) as Array<{
    id: number;
    to_email: string;
    template: string;
    related_type: string | null;
    related_id: string | null;
    status: string;
    error: string | null;
    created_at: string;
  }>;

  const hasMore = rows.length > PAGE_SIZE;
  const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const nextCursor = hasMore ? page[page.length - 1].id : null;

  const mapped: EmailLogRow[] = page.map((r) => ({
    id: r.id,
    toEmail: r.to_email,
    template: r.template,
    relatedType: r.related_type,
    relatedId: r.related_id,
    status: r.status as EmailLogRow["status"],
    error: sanitiseError(r.error),
    createdAt: r.created_at,
  }));

  return { ok: true, rows: mapped, nextCursor };
}
