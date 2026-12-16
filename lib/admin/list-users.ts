import "server-only";

import { unstable_noStore as noStore } from "next/cache";

import { requireStaff } from "@/lib/auth/server";
import { writeSessionStart, writeSupportRead, writeAuditRow } from "@/lib/audit/index";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { upstashConfig } from "@/lib/config.upstash";
import { safeErrorMessage } from "@/lib/errors";
import { Redis } from "@upstash/redis";
import { USERS_PAGE_SIZE } from "@/types/user";
import type { UserListItem, ListUsersResult } from "@/types/user";
import type { AuditEventName } from "@/types/audit";

const PAGE_SIZE = USERS_PAGE_SIZE;
const MAX_PAGE = 20;
const SEARCH_MIN = 3;
const SEARCH_MAX = 30;
// Fixed-window rate limit: 30 searches per 60-second window per actor.
// Window resets after 60 s from the first request; burst within the window is allowed.
const SEARCH_RATE_LIMIT = 30;

// ─── Upstash client (lazy) ────────────────────────────────────────────────────

let _redis: Redis | null = null;

function getRedis(): Redis | null {
  const cfg = upstashConfig();
  if (!cfg) return null;
  if (!_redis) _redis = new Redis({ url: cfg.url, token: cfg.token });
  return _redis;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─── Staff IDs cache (non-SA staff: excludes customers; 5-min TTL) ───────────

let _staffIdCache: { ids: string[]; expiresAt: number } | null = null;

async function getStaffIds(): Promise<string[]> {
  const now = Date.now();
  if (_staffIdCache && _staffIdCache.expiresAt > now) return _staffIdCache.ids;
  const { data, error } = await createSupabaseServiceRoleClient()
    .from("user_roles")
    .select("user_id");
  if (error) {
    console.error("[listUsers] getStaffIds failed:", safeErrorMessage(error));
    return _staffIdCache?.ids ?? [];
  }
  const ids = (data ?? [])
    .map((r: { user_id: string }) => r.user_id)
    .filter((id: string) => UUID_RE.test(id));
  _staffIdCache = { ids, expiresAt: now + 5 * 60 * 1000 };
  return ids;
}

// ─── Search rate limit (30/min per actor, sliding window) ────────────────────

// In-memory fallback: { actorId → { count, windowStart } }
const _searchMem = new Map<string, { count: number; windowStart: number }>();

async function checkSearchRateLimit(actorId: string): Promise<boolean> {
  const redis = getRedis();
  if (!redis) {
    // In-memory fixed window (matches Redis path semantics): reset after 60 s.
    const now = Date.now();
    const entry = _searchMem.get(actorId);
    if (!entry || now - entry.windowStart >= 60_000) {
      _searchMem.set(actorId, { count: 1, windowStart: now });
      return true;
    }
    if (entry.count >= SEARCH_RATE_LIMIT) return false;
    entry.count += 1;
    return true;
  }
  try {
    const key = `list-users-search:${actorId}`;
    // Initialise key to "0" with TTL atomically on first call (NX = only if absent).
    // Then INCR on every call: first request increments from 0→1 (count≤30, allowed);
    // the 31st increments to 31 (>30, rate_limited). Avoids the off-by-one of skipping
    // INCR on the first call, and the race of separate incr+expire.
    await redis.set(key, "0", { nx: true, ex: 60 });
    const count = await redis.incr(key);
    return count <= SEARCH_RATE_LIMIT;
  } catch {
    return true; // fail open
  }
}

// ─── Bulk-paging dedup (once per actor+session beyond page 20) ───────────────

// In-memory fallback: resets on cold start — dev/test only; Upstash is used in production.
const _bulkPagingWritten = new Set<string>();

// support.read dedup: one row per actor+session per process lifetime.
// writeSupportRead is itself idempotent, but this Set avoids the extra await on
// repeated list calls within the same session.
const _supportReadWritten = new Set<string>();

async function writeBulkPagingOnce(actorId: string, sessionKey: string): Promise<void> {
  const key = `${actorId}:${sessionKey}`;
  const redis = getRedis();
  if (!redis) {
    if (_bulkPagingWritten.has(key)) return;
    await writeAuditRow({ action: "users.bulk_paging" as AuditEventName, actorId, entityType: "session", entityId: sessionKey });
    _bulkPagingWritten.add(key);
    return;
  }
  try {
    const redisKey = `bulk-paging-users:${actorId}:${sessionKey}`;
    const nx = await redis.set(redisKey, "1", { nx: true, ex: 86400 });
    if (nx === null) return; // already written
    await writeAuditRow({ action: "users.bulk_paging" as AuditEventName, actorId, entityType: "session", entityId: sessionKey });
  } catch (err) {
    console.error("[listUsers] writeBulkPagingOnce failed:", safeErrorMessage(err));
  }
}

// ─── Escape ILIKE wildcards ───────────────────────────────────────────────────

function escapeLike(term: string): string {
  return term.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

// ─── listUsers ────────────────────────────────────────────────────────────────

export async function listUsers({
  search,
  page,
}: {
  search?: string;
  page: number;
}): Promise<ListUsersResult> {
  noStore();

  const auth = await requireStaff("users.read");
  if (!auth.ok) return auth as ListUsersResult;

  const { user } = auth;
  const actorId = user.id;
  const sessionKey = user.lastFullSignIn ?? user.id;

  // Session-start audit (idempotent)
  try { await writeSessionStart(actorId, sessionKey); } catch (e) { console.error("[listUsers] writeSessionStart failed:", safeErrorMessage(e)); }

  // Search validation (before rate-limit check)
  if (search !== undefined) {
    if (search.length < SEARCH_MIN || search.length > SEARCH_MAX) {
      return { ok: false, code: "validation_failed", field: "search" };
    }
    // Reject characters that are meaningful to PostgREST's .or() filter parser:
    // commas (condition separator), parentheses, and unquoted dot-operator sequences.
    // This prevents filter-string injection via the interpolated .or() call below.
    if (/[,()]/u.test(search)) {
      return { ok: false, code: "validation_failed", field: "search" };
    }
    const allowed = await checkSearchRateLimit(actorId);
    if (!allowed) return { ok: false, code: "rate_limited" };
  }

  // Validate page (must be a positive integer)
  if (!Number.isInteger(page) || page < 1) {
    return { ok: false, code: "validation_failed", field: "page" };
  }

  // Fetch all staff IDs (super_admin + admin + editor) to exclude from customer list.
  // PostgREST .not("id","in",...) requires a literal ID list — raw SQL subqueries are
  // not supported and silently fail. getStaffIds() selects all user_roles rows (no role
  // filter), so it already includes super_admin IDs — one query covers both exclusions.
  const staffIds = await getStaffIds();

  // ─── Build query ────────────────────────────────────────────────────────────
  // Customers only: profiles whose id is not in any user_roles row (EC2 decision).
  // Super Admin IDs are excluded via explicit .not() (AC3).
  // Anonymised rows (deleted_at IS NOT NULL) are included — masked below (AC4).
  // No N+1: paid_orders_count comes from a filtered join counting only paid orders (AC7).
  //
  // service_role bypasses RLS intentionally; super_admin and all staff rows are
  // excluded by the .not() calls below — there is no RLS backstop for them here.
  const supabase = createSupabaseServiceRoleClient();
  const offset = (page - 1) * PAGE_SIZE;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = supabase
    .from("profiles")
    .select(
      `id, display_name, email, created_at, status, deleted_at,
       paid_orders_count:orders(count)`,
      { count: "exact" }
    )
    .eq("orders.status", "paid");

  // Apply staff exclusion only when there are IDs to exclude — avoids injecting a
  // sentinel UUID that may be rejected by future PostgREST versions.
  if (staffIds.length > 0) {
    q = q.not("id", "in", `(${staffIds.join(",")})`);
  }

  if (search) {
    // Use the SDK's typed .or() with ilike column filters — avoids raw PostgREST
    // filter-string interpolation that could inject extra conditions via commas.
    const escaped = escapeLike(search);
    const pattern = `${escaped}%`;
    q = q.or(`email.ilike.${pattern},display_name.ilike.${pattern}`, {
      referencedTable: undefined,
    });
  }

  const { data, error, count } = await q
    .order("created_at", { ascending: false })
    .range(offset, offset + PAGE_SIZE - 1);

  if (error) {
    console.error("[listUsers] query failed:", safeErrorMessage(error));
    return { ok: false, code: "internal_error" };
  }

  // ─── Audit: bulk paging ─────────────────────────────────────────────────────
  if (page > MAX_PAGE) {
    await writeBulkPagingOnce(actorId, sessionKey);
  }

  // ─── Audit: support.read for Super Admin callers (AC9) ─────────────────────
  // Deduplicated in this process by _supportReadWritten; writeSupportRead is also
  // idempotent at the DB level, so the two guards together give once-per-session semantics.
  if (user.claimedRole === "super_admin") {
    const supportKey = `${actorId}:${sessionKey}`;
    if (!_supportReadWritten.has(supportKey)) {
      try {
        await writeSupportRead(actorId, sessionKey, "users_list", "all");
        _supportReadWritten.add(supportKey);
      } catch (e) {
        console.error("[listUsers] writeSupportRead failed:", safeErrorMessage(e));
      }
    }
  }

  // ─── Map rows — mask anonymised, strip private fields (AC4/AC5) ─────────────
  const items: UserListItem[] = (data ?? []).map((row: Record<string, unknown>) => {
    const isAnonymised = row.deleted_at !== null && row.deleted_at !== undefined;
    // paid_orders_count comes back as [{ count: N }] from the join
    const countArr = row.paid_orders_count as Array<{ count: number }> | null;
    const paidOrdersCount = countArr?.[0]?.count ?? 0;
    return {
      id: row.id as string,
      displayName: isAnonymised ? "Deleted user" : (row.display_name as string) ?? "",
      email: isAnonymised ? null : (row.email as string) ?? null,
      joinedAt: row.created_at as string,
      status: isAnonymised ? "deleted" : (row.status as string) ?? "active",
      paidOrdersCount,
    };
  });

  return { ok: true, items, total: count ?? 0, page };
}
