import "server-only";
import { z } from "zod";
import { unstable_noStore } from "next/cache";
import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import type {
  GetArticleForEditResponse,
  ArticleEditData,
  ArticleStatus,
  ResolvedVideoNode,
  ResolvedDocumentNode,
  RefTargetStatus,
} from "@/types/article";

export async function getArticleForEdit(id: string): Promise<GetArticleForEditResponse> {
  unstable_noStore();

  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, code: "not_found" };
  }

  const auth = await requireStaff("articles.*");
  if (!auth.ok) {
    switch (auth.code) {
      case "reauth_required":
      case "mfa_required":
        return { ok: false, code: auth.code };
      default:
        return { ok: false, code: "not_allowed" };
    }
  }

  const supabase = createSupabaseServiceRoleClient();

  // Intentionally no deleted_at filter: staff may load soft-deleted articles
  // for edit review before permanent removal.
  // article_refs.ref_id has no FK (polymorphic ref), so videos/documents statuses
  // are fetched separately rather than via PostgREST embedded-resource syntax.
  const { data, error } = await supabase
    .from("articles")
    .select(
      `id, title, excerpt, slug, cover_image_key, cover_image_alt,
       author_id, category_id, published_at, status, body, body_version,
       seo_title, seo_description,
       article_refs(ref_type, ref_id, node_id, phrase)`
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return { ok: false, code: "not_found" };

  // Look up cover image status from media_assets
  let coverImageStatus: "ready" | "pending" | "error" | null = null;
  const coverKey = data.cover_image_key as string | null;
  if (coverKey) {
    const { data: asset } = await supabase
      .from("media_assets")
      .select("status")
      .eq("file_key", coverKey)
      .maybeSingle();
    coverImageStatus = (asset?.status as "ready" | "pending" | "error" | null) ?? null;
  }

  const rawRefs = (data.article_refs ?? []) as Array<Record<string, unknown>>;

  const VALID_REF_STATUSES = new Set(["published", "hidden", "deleted", "not_found"]);

  // Fetch video statuses separately (no FK from article_refs to videos)
  const videoRefs = rawRefs.filter((r) => r.ref_type === "video");
  const videoIds = videoRefs.map((r) => r.ref_id as string);
  const videoStatusMap = new Map<string, string>();
  if (videoIds.length > 0) {
    const { data: videoRows } = await supabase
      .from("videos")
      .select("id, status")
      .in("id", videoIds);
    for (const v of videoRows ?? []) {
      videoStatusMap.set(v.id as string, v.status as string);
    }
  }

  // Fetch document statuses separately (no FK from article_refs to documents)
  const docRefs = rawRefs.filter((r) => r.ref_type === "document");
  const docIds = docRefs.map((r) => r.ref_id as string);
  const docStatusMap = new Map<string, string>();
  if (docIds.length > 0) {
    const { data: docRows } = await supabase
      .from("documents")
      .select("id, status")
      .in("id", docIds);
    for (const d of docRows ?? []) {
      docStatusMap.set(d.id as string, d.status as string);
    }
  }

  const resolvedVideos: ResolvedVideoNode[] = videoRefs.map((r) => {
    const raw = videoStatusMap.get(r.ref_id as string);
    const status: RefTargetStatus =
      raw && VALID_REF_STATUSES.has(raw) ? (raw as RefTargetStatus) : "not_found";
    return { nodeId: r.node_id as string, videoId: r.ref_id as string, status };
  });

  const resolvedDocuments: ResolvedDocumentNode[] = docRefs.map((r) => {
    const raw = docStatusMap.get(r.ref_id as string);
    const status: RefTargetStatus =
      raw && VALID_REF_STATUSES.has(raw) ? (raw as RefTargetStatus) : "not_found";
    return { nodeId: r.node_id as string, documentId: r.ref_id as string, status };
  });

  const result: ArticleEditData = {
    id: data.id as string,
    title: data.title as string,
    excerpt: (data.excerpt as string | null) ?? null,
    slug: data.slug as string,
    coverImageKey: (data.cover_image_key as string | null) ?? null,
    coverImageAlt: (data.cover_image_alt as string | null) ?? null,
    coverImageStatus,
    authorId: data.author_id as string,
    categoryId: data.category_id as string,
    publishedAt: (data.published_at as string | null) ?? null,
    status: data.status as ArticleStatus,
    body: data.body as unknown as ArticleEditData["body"],
    bodyVersion: data.body_version as number,
    seoTitle: (data.seo_title as string | null) ?? null,
    seoDescription: (data.seo_description as string | null) ?? null,
    resolvedVideos,
    resolvedDocuments,
  };

  return { ok: true, data: result };
}
