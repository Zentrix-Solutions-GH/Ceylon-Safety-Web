import "server-only";

import { z } from "zod";
import { unstable_noStore } from "next/cache";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { writeAuditRow } from "@/lib/audit/index";
import { getSuperAdminIds } from "@/lib/admin/super-admin";
import type { ListableCommentState, ModerationRow, ModerationListResult } from "@/types/comment";

import { ANON_ACTOR } from "@/lib/engagement/actions/constants";

const PAGE_SIZE = 25;

const listInputSchema = z.object({
  state: z.enum(["pending", "approved", "rejected"] as [ListableCommentState, ...ListableCommentState[]]).default("pending"),
  // TODO(L-010): cursor pagination is disabled while merging two tables (article + video).
  // A keyset cursor across two tables requires client-side merging and re-sorting.
  // Implement cursor-based pagination in a follow-up story once the UI is wired.
});

type ListResult =
  | ({ ok: true } & ModerationListResult)
  | { ok: false; code: "not_allowed" | "validation_failed" | "unknown" };

export async function listCommentsForModeration(
  input: unknown
): Promise<ListResult> {
  unstable_noStore();

  const auth = await requireStaff("comments.moderate");
  if (!auth.ok) {
    try {
      await writeAuditRow({
        action: "permission.denied",
        actorId: ANON_ACTOR,
        entityType: "comment",
        entityId: "",
        after: { permission: "comments.moderate" },
      });
    } catch {}
    return { ok: false, code: "not_allowed" };
  }

  const parsed = listInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_failed" };
  const { state } = parsed.data;

  const sb = createSupabaseServiceRoleClient();

  try {
    // Fetch super_admin IDs to exclude their comments from the moderation queue.
    const saIds = await getSuperAdminIds();

    type ArticleRawRow = {
      id: string;
      body: string;
      status: string;
      created_at: string;
      writer_suspended: boolean | null;
      moderated_at: string | null;
      article_id: string;
      profiles: { display_name: string; deleted_at: string | null } | null;
      articles: { title: string; slug: string } | null;
      moderator: { display_name: string } | null;
    };

    type VideoRawRow = {
      id: string;
      body: string;
      status: string;
      created_at: string;
      moderated_at: string | null;
      video_id: string;
      profiles: { display_name: string; deleted_at: string | null; suspended_at: string | null } | null;
      videos: { title: string } | null;
      moderator: { display_name: string } | null;
    };

    // ── Article comments query ────────────────────────────────────────────────
    type ArtChain = {
      not: (col: string, op: string, val: string) => ArtChain;
      eq: (col: string, val: unknown) => ArtChain;
      order: (col: string, opts: { ascending: boolean }) => {
        range: (from: number, to: number) => Promise<{ data: ArticleRawRow[] | null; error: unknown }>;
      };
    };

    let artQuery = (sb
      .from("article_comments")
      .select(
        `id, body, status, created_at, writer_suspended, article_id,
         profiles:user_id ( display_name, deleted_at ),
         articles:article_id ( title, slug ),
         moderator:moderated_by ( display_name ),
         moderated_at`
      )
      .eq("status", state) as unknown) as ArtChain;

    if (saIds.length > 0) {
      artQuery = artQuery.not("user_id", "in", `(${saIds.join(",")})`);
    }

    const order = state === "pending" ? { ascending: true } : { ascending: false };
    const { data: artData, error: artError } = await (artQuery as unknown as {
      order: (col: string, opts: { ascending: boolean }) => {
        range: (from: number, to: number) => Promise<{ data: ArticleRawRow[] | null; error: unknown }>;
      };
    }).order("created_at", order).range(0, PAGE_SIZE);

    if (artError) return { ok: false, code: "unknown" };

    // ── Video comments query ──────────────────────────────────────────────────
    type VidChain = {
      not: (col: string, op: string, val: string) => VidChain;
      eq: (col: string, val: unknown) => VidChain;
      order: (col: string, opts: { ascending: boolean }) => {
        range: (from: number, to: number) => Promise<{ data: VideoRawRow[] | null; error: unknown }>;
      };
    };

    let vidQuery = (sb
      .from("video_comments")
      .select(
        `id, body, status, created_at, video_id,
         profiles:user_id ( display_name, deleted_at, suspended_at ),
         videos:video_id ( title ),
         moderator:moderated_by ( display_name ),
         moderated_at`
      )
      .eq("status", state) as unknown) as VidChain;

    if (saIds.length > 0) {
      vidQuery = vidQuery.not("user_id", "in", `(${saIds.join(",")})`);
    }

    const { data: vidData, error: vidError } = await (vidQuery as unknown as {
      order: (col: string, opts: { ascending: boolean }) => {
        range: (from: number, to: number) => Promise<{ data: VideoRawRow[] | null; error: unknown }>;
      };
    }).order("created_at", order).range(0, PAGE_SIZE);

    if (vidError) return { ok: false, code: "unknown" };

    // ── Merge and sort ────────────────────────────────────────────────────────
    const artRows = (artData ?? []).map((r): ModerationRow & { _sortKey: string } => ({
      id: r.id,
      body: r.body,
      status: r.status as ListableCommentState,
      contentType: "article",
      contentTitle: r.articles?.title ?? "",
      contentSlug: r.articles?.slug ?? "",
      contentId: r.article_id,
      writerDisplayName: r.profiles?.display_name ?? "Deleted user",
      writerSuspended: Boolean(r.writer_suspended),
      createdAt: r.created_at,
      moderatorName: r.moderator?.display_name ?? null,
      moderatedAt: r.moderated_at ?? null,
      _sortKey: r.created_at,
    }));

    const vidRows = (vidData ?? []).map((r): ModerationRow & { _sortKey: string } => ({
      id: r.id,
      body: r.body,
      status: r.status as ListableCommentState,
      contentType: "video",
      contentTitle: r.videos?.title ?? "",
      contentSlug: "",
      contentId: r.video_id,
      writerDisplayName: r.profiles?.display_name ?? "Deleted user",
      writerSuspended: Boolean(r.profiles?.suspended_at),
      createdAt: r.created_at,
      moderatorName: r.moderator?.display_name ?? null,
      moderatedAt: r.moderated_at ?? null,
      _sortKey: r.created_at,
    }));

    const merged = [...artRows, ...vidRows].sort((a, b) => {
      const cmp = a._sortKey < b._sortKey ? -1 : a._sortKey > b._sortKey ? 1 : 0;
      return state === "pending" ? cmp : -cmp;
    });

    const comments: ModerationRow[] = merged.slice(0, PAGE_SIZE).map(({ _sortKey, ...rest }) => { void _sortKey; return rest; });

    // TODO(L-010): nextCursor is always null while cross-table cursor pagination is not implemented.
    return { ok: true, comments, nextCursor: null };
  } catch {
    return { ok: false, code: "unknown" };
  }
}
