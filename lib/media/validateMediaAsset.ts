import "server-only";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { variantKey } from "@/lib/media/variantKey";

type ValidateResult =
  | { ok: true; key: string }
  | { ok: false; code: "not_found" | "not_ready" | "unknown" };

type MediaAssetRow = {
  file_key: string;
  status: string;
  bucket: string;
  kind: string;
  declared_widths: number[] | null;
} | null;

/**
 * Checks that a media asset id exists and is in the `ready` state.
 * Used by the video actions to validate custom thumbnail ids (AC6, EC8).
 */
export async function validateMediaAsset(
  mediaId: string,
  supabase?: ReturnType<typeof createSupabaseServiceRoleClient>
): Promise<ValidateResult> {
  const db = supabase ?? createSupabaseServiceRoleClient();

  const { data, error } = await db
    .from("media_assets")
    .select("file_key, status, bucket, kind, declared_widths")
    .eq("id", mediaId)
    .maybeSingle();

  if (error) return { ok: false, code: "unknown" };
  const row = data as MediaAssetRow;
  // Public images only: a private file's key must never reach a public page.
  if (!row || row.bucket !== "public" || row.kind !== "image") return { ok: false, code: "not_found" };
  if (row.status !== "ready") return { ok: false, code: "not_ready" };

  // The bare file_key is not an object; only the size variants exist in the bucket.
  // Use the smallest one: feed cards load the key directly on mobile.
  const widths = row.declared_widths?.length ? row.declared_widths : [480, 1200];
  return { ok: true, key: variantKey(row.file_key, Math.min(...widths)) };
}
