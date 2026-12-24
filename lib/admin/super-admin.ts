import "server-only";

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let _saIdCache: { ids: string[]; expiresAt: number } | null = null;

/**
 * Returns the IDs of all super_admin accounts so they can be excluded from
 * queue counts and comment lists visible to Admins/Maintainers.
 * Uses service role to read across RLS. Cached for 5 minutes (super_admin
 * membership changes rarely; avoids a service-role round-trip on every request).
 */
export async function getSuperAdminIds(): Promise<string[]> {
  const now = Date.now();
  if (_saIdCache && _saIdCache.expiresAt > now) return _saIdCache.ids;
  const { data, error } = await createSupabaseServiceRoleClient()
    .from("user_roles")
    .select("user_id")
    .eq("role", "super_admin");
  if (error) {
    console.error("[getSuperAdminIds] failed:", error);
    return _saIdCache?.ids ?? []; // return stale cache on error rather than caching empty
  }
  const ids = (data ?? [])
    .map((r: { user_id: string }) => r.user_id)
    .filter((id: string) => UUID_RE.test(id));
  _saIdCache = { ids, expiresAt: now + 5 * 60 * 1000 };
  return ids;
}
