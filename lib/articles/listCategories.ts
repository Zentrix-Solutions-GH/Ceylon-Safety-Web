import "server-only";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import type { Category } from "@/types/article";

export async function listCategories(opts?: { appliesTo?: "video" }): Promise<Category[]> {
  // Anon client: categories_public_read RLS policy allows all anon reads.
  const supabase = createSupabaseAnonClient();
  let query = supabase
    .from("categories")
    .select("id, name, slug")
    .order("name");
  if (opts?.appliesTo) query = query.contains("applies_to", [opts.appliesTo]);

  const { data, error } = await query;

  if (error || !data) return [];
  return data as Category[];
}
