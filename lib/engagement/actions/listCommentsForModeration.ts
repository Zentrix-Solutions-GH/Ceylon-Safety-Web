import "server-only";

import { z } from "zod";
import { unstable_noStore } from "next/cache";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { countPendingComments, getSuperAdminIdsStrict } from "@/lib/admin/today";
import { excludeSuperAdmins } from "@/lib/admin/super-admin-filter";
import { refuseStaff } from "@/lib/engagement/actions/refuseStaff";
import type { ErrorCode } from "@/types/auth";
import type { ModerationRow, ModerationListResult } from "@/types/comment";

const PAGE_SIZE = 25;

const listInputSchema = z.object({
  state: z.enum(["pending", "approved", "rejected"]).default("pending"),
  // Passed into a PostgREST filter string, so both parts are strictly validated.
  cursor: z
    .object({
      createdAt: z.string().datetime({ offset: true }),
      id: z.string().uuid(),
    })
    .optional(),
});

type ListResult =
  | ({ ok: true } & ModerationListResult)
  | { ok: false; code: ErrorCode };

/** Postgres timestamps carry microseconds, which Date alone would drop. */
function microseconds(timestamp: string): number {
  const fraction = /\.(\d+)/.exec(timestamp)?.[1] ?? "";
  return Date.parse(timestamp.replace(/\.\d+/, "")) * 1000 + Number(fraction.padEnd(6, "0").slice(0, 6));
}

/** Newest first: the same (created_at, id) order as the two queries. */
function compareRows(a: ModerationRow, b: ModerationRow): number {
  return microseconds(b.createdAt) - microseconds(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

type Writer = { display_name: string; status: string; deleted_at: string | null } | null;

function writerFields(profile: Writer) {
  const gone = !profile || profile.deleted_at !== null || profile.status === "anonymised";
  return {
    writerDisplayName: gone ? null : profile.display_name,
    writerSuspended: profile?.status === "suspended",
  };
}

export async function listCommentsForModeration(
  input: unknown
): Promise<ListResult> {
  unstable_noStore();

  const auth = await requireStaff("comments.moderate");
  if (!auth.ok) return refuseStaff(auth.code);

  const parsed = listInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_failed" };
  const { state, cursor } = parsed.data;

  const after =
    cursor &&
    `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`;

  try {
    const sb = createSupabaseServiceRoleClient();
    const saIds = await getSuperAdminIdsStrict();

    let articleQuery = sb
      .from("article_comments")
      .select(
        `id, body, status, created_at, moderated_by, moderated_at, article_id,
         profiles:user_id ( display_name, status, deleted_at ),
         articles:article_id ( title, slug, status, published_at, deleted_at ),
         moderator:moderated_by ( display_name )`
      )
      .eq("status", state);
    let videoQuery = sb
      .from("video_comments")
      .select(
        `id, body, status, created_at, moderated_by, moderated_at, video_id,
         profiles:user_id ( display_name, status, deleted_at ),
         videos:video_id ( title, deleted_at ),
         moderator:moderated_by ( display_name )`
      )
      .eq("status", state);

    if (cursor && after) {
      // An OR cannot bound an index scan; the date limit lets a deep page start at its own rows.
      articleQuery = articleQuery.lte("created_at", cursor.createdAt).or(after);
      videoQuery = videoQuery.lte("created_at", cursor.createdAt).or(after);
    }

    // One row more than a page from each table tells whether anything is left.
    const [articles, videos, pending] = await Promise.all([
      excludeSuperAdmins(articleQuery, saIds)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE_SIZE + 1),
      excludeSuperAdmins(videoQuery, saIds)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE_SIZE + 1),
      countPendingComments(sb, saIds),
    ]);

    const error = articles.error ?? videos.error;
    if (error) {
      console.error("[listCommentsForModeration]", "query failed", { code: error.code, message: error.message });
      return { ok: false, code: "unknown" };
    }

    // A Super Admin's name is never shown to other staff (admin panel design §4.5).
    const moderatorName = (id: string | null, moderator: { display_name: string } | null) =>
      id && saIds.includes(id) ? null : (moderator?.display_name ?? null);
    const now = Date.now();

    const articleRows = (articles.data ?? []).map((r): ModerationRow => {
      const article = r.articles && !r.articles.deleted_at ? r.articles : null;
      // Same visibility rule as getArticle: otherwise the link would be a 404.
      const isPublic =
        article?.status === "published" && !!article.published_at && Date.parse(article.published_at) <= now;
      return {
        id: r.id,
        body: r.body,
        status: state,
        contentType: "article",
        contentTitle: article?.title ?? null,
        contentSlug: isPublic ? article.slug : null,
        contentId: r.article_id,
        ...writerFields(r.profiles),
        createdAt: r.created_at,
        moderatorName: moderatorName(r.moderated_by, r.moderator),
        moderatedAt: r.moderated_at,
      };
    });
    const videoRows = (videos.data ?? []).map((r): ModerationRow => ({
      id: r.id,
      body: r.body,
      status: state,
      contentType: "video",
      contentTitle: r.videos && !r.videos.deleted_at ? r.videos.title : null,
      contentSlug: null,
      contentId: r.video_id,
      ...writerFields(r.profiles),
      createdAt: r.created_at,
      moderatorName: moderatorName(r.moderated_by, r.moderator),
      moderatedAt: r.moderated_at,
    }));

    const merged = [...articleRows, ...videoRows].sort(compareRows);
    const comments = merged.slice(0, PAGE_SIZE);
    const last = comments[comments.length - 1];
    const nextCursor =
      merged.length > PAGE_SIZE ? { createdAt: last.createdAt, id: last.id } : null;

    return { ok: true, comments, nextCursor, pendingCount: pending.failed ? null : pending.count };
  } catch (e) {
    // Name only: a message could carry comment text or personal data.
    console.error("[listCommentsForModeration]", "failed", { name: e instanceof Error ? e.name : typeof e });
    return { ok: false, code: "unknown" };
  }
}
