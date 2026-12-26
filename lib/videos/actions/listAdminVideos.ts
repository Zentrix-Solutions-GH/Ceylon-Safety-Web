import "server-only";
import { unstable_noStore } from "next/cache";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { listAdminVideosSchema } from "@/lib/validation/video";
import { videoAuthCode } from "@/lib/videos/authCode";
import { computeStatus } from "@/lib/videos/computeStatus";
import { mapRow, type VideoRow } from "@/lib/videos/mapRow";
import type {
  ListAdminVideosInput,
  ListAdminVideosResult,
  AdminVideoRow,
} from "@/types/video";

const PAGE_SIZE = 25;

// Make the search text literal. PostgREST turns every * into % before SQL, so it
// cannot be escaped; _ matches it (and any other single character).
function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, "\\$&").replace(/\*/g, "_")}%`;
}

export async function listAdminVideos(input: ListAdminVideosInput): Promise<ListAdminVideosResult> {
  unstable_noStore();

  const auth = await requireStaff("videos.*");
  if (!auth.ok) return { ok: false, code: videoAuthCode(auth.code) };

  const parsed = listAdminVideosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "unknown" };

  const { status, page = 1, search, categoryId, deleted } = parsed.data;
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE; // one extra row to detect hasMore

  const supabase = createSupabaseServiceRoleClient();

  let query = supabase
    .from("videos")
    .select("id, youtube_id, title, description, category_id, thumbnail_key, thumbnail_source, locale, status, published_at, updated_at, created_at, categories(name)");

  query = deleted ? query.not("deleted_at", "is", null) : query.is("deleted_at", null);

  // "scheduled" is a published row with a future published_at. Filter in the DB so
  // pagination stays accurate.
  if (status === "scheduled") {
    query = query.eq("status", "published").gt("published_at", new Date().toISOString());
  } else if (status === "published") {
    query = query.eq("status", "published").lte("published_at", new Date().toISOString());
  } else if (status) {
    query = query.eq("status", status);
  }

  if (categoryId) query = query.eq("category_id", categoryId);
  if (search) query = query.ilike("title", likePattern(search));

  const { data, error } = await query
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  if (error) return { ok: false, code: "unknown" };

  const rows = (data ?? []) as unknown as (VideoRow & { categories: { name: string } | null })[];
  const videos: AdminVideoRow[] = rows.slice(0, PAGE_SIZE).map(row => ({
    ...mapRow(row),
    computedStatus: computeStatus(row),
    categoryName: row.categories?.name ?? null,
  }));

  return { ok: true, videos, hasMore: rows.length > PAGE_SIZE };
}
