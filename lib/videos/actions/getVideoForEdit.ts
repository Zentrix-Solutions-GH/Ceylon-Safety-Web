import "server-only";
import { unstable_noStore } from "next/cache";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { videoId } from "@/lib/validation/video";
import { videoAuthCode } from "@/lib/videos/authCode";
import { computeStatus } from "@/lib/videos/computeStatus";
import { mapRow, type VideoRow } from "@/lib/videos/mapRow";
import type { GetVideoForEditResult } from "@/types/video";

export async function getVideoForEdit(id: string): Promise<GetVideoForEditResult> {
  unstable_noStore();

  const auth = await requireStaff("videos.*");
  if (!auth.ok) return { ok: false, code: videoAuthCode(auth.code) };

  if (!videoId.safeParse(id).success) return { ok: false, code: "not_found" };

  const supabase = createSupabaseServiceRoleClient();

  const { data, error } = await supabase
    .from("videos")
    .select("id, youtube_id, title, description, category_id, thumbnail_key, thumbnail_source, locale, status, published_at, updated_at, created_at")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) return { ok: false, code: "unknown" };
  if (!data) return { ok: false, code: "not_found" };

  // Counting on articles (not article_refs) counts an article once however often it uses the video.
  const { count, error: countError } = await supabase
    .from("articles")
    .select("id, article_refs!inner(ref_id)", { count: "exact", head: true })
    .eq("article_refs.ref_type", "video")
    .eq("article_refs.ref_id", id)
    .is("deleted_at", null);

  const row = data as VideoRow;
  return {
    ok: true,
    video: { ...mapRow(row), computedStatus: computeStatus(row) },
    articleCount: countError ? null : (count ?? 0),
  };
}
