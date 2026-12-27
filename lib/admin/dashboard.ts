import "server-only";

import { unstable_noStore as noStore } from "next/cache";

import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { countComments, getSuperAdminIdsStrict } from "@/lib/admin/today";
import { excludeSuperAdmins } from "@/lib/admin/super-admin-filter";
import type { ActionResult } from "@/types/auth";
import type {
  AdminDashboardResult,
  DashboardPreviewKey,
  DashboardMonthPoint,
  DashboardPreviewLine,
} from "@/types/admin";

/**
 * L-001 — /admin/dashboard data layer.
 * Design: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-dashboard-design.md
 *
 * Every aggregate is computed in Postgres by one of the three
 * admin_dashboard_* views (§8.1): no query here returns a row count that grows
 * with the size of a table. Previews are capped at five rows each.
 */

/** Permission gate for the whole page (§8.3). Super Admin and Admin only. */
const DASHBOARD_PERMISSION = "dashboard.view";

/** The monthly view always returns a rolling window of this size (§5, REQ-147). */
const MONTHS = 12;

/** Longest comment body shown in the card preview, before the ellipsis (§6). */
const COMMENT_EXCERPT_CHARS = 60;

const PREVIEW_ROWS = 5;

// ─── Formatting ───────────────────────────────────────────────────────────────

/** Axis label for a month start, e.g. "Jan 26". */
function monthLabel(monthStart: string): string {
  const d = new Date(`${monthStart}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-LK", {
    timeZone: "UTC",
    month: "short",
    year: "2-digit",
  }).format(d);
}

/**
 * Cuts at whole characters as a reader sees them, so an emoji or a Sinhala
 * letter is never split. A Sinhala conjunct is joined with a zero-width joiner,
 * which Intl.Segmenter breaks after, so those two pieces are put back together.
 */
function excerpt(body: string | null): string {
  const chars: string[] = [];
  const segmenter = new Intl.Segmenter("si", { granularity: "grapheme" });
  for (const { segment } of segmenter.segment((body ?? "").trim())) {
    if (chars[chars.length - 1]?.endsWith("\u200D")) chars[chars.length - 1] += segment;
    else chars.push(segment);
  }
  const text = chars.slice(0, COMMENT_EXCERPT_CHARS).join("");
  return chars.length > COMMENT_EXCERPT_CHARS ? `${text}…` : text;
}

// ─── Main action ──────────────────────────────────────────────────────────────

export async function getAdminDashboard(): Promise<ActionResult<AdminDashboardResult>> {
  // §8.2: the page is always live — never served from the Next.js data cache.
  noStore();

  // §8.5: the server decides. This runs before any query; a denied caller gets
  // `not_allowed` and the data layer touches nothing. mfa_required and
  // reauth_required propagate unchanged — they mean "with access, not right now".
  const auth = await requireStaff(DASHBOARD_PERMISSION);
  if (!auth.ok) return auth as ActionResult<AdminDashboardResult>;

  const supabase = await createSupabaseServerClient();
  // The three aggregate views are REVOKEd from anon and authenticated (§8.3.1),
  // so they alone are read with the service-role client, after the gate above.
  // The preview reads below go through the session client, so RLS applies.
  const sr = createSupabaseServiceRoleClient();

  // Same exclusion list as the Today list and the sidebar badge (§6).
  // The preview shows comment text, so without the list the page fails.
  let saIds: string[];
  try {
    saIds = await getSuperAdminIdsStrict();
  } catch {
    return { ok: false, code: "unknown" };
  }
  const publishedBy = new Date().toISOString();

  function pendingComments(table: "article_comments" | "video_comments") {
    const query = supabase
      .from(table)
      .select("id, body, created_at, profiles:user_id(display_name)")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(PREVIEW_ROWS);
    return excludeSuperAdmins(query, saIds);
  }

  const [
    monthlyRes,
    counterRes,
    topDownloadsRes,
    commentCount,
    articleCommentsRes,
    videoCommentsRes,
    topDocumentsRes,
    topArticlesRes,
    recentVideosRes,
  ] = await Promise.all([
    sr.from("admin_dashboard_monthly").select("*").order("month_start"),
    sr.from("admin_dashboard_counters").select("*"),
    sr.from("admin_dashboard_downloads_month_top").select("*"),
    countComments(supabase, saIds),
    pendingComments("article_comments"),
    pendingComments("video_comments"),
    supabase
      .from("documents")
      .select("id, title, purchase_count")
      .eq("status", "published")
      .lte("published_at", publishedBy)
      .is("deleted_at", null)
      .order("purchase_count", { ascending: false })
      .limit(PREVIEW_ROWS),
    supabase
      .from("articles")
      .select("id, title, view_count")
      .eq("status", "published")
      .lte("published_at", publishedBy)
      .is("deleted_at", null)
      .order("view_count", { ascending: false })
      .limit(PREVIEW_ROWS),
    // videos has no view_count column, so the preview is the newest 5 (§6).
    supabase
      .from("videos")
      .select("id, title, published_at")
      .eq("status", "published")
      .lte("published_at", publishedBy)
      .is("deleted_at", null)
      .order("published_at", { ascending: false })
      .limit(PREVIEW_ROWS),
  ]);

  // The headline figures come from the views and the comment count. If one
  // cannot be read the page fails: a zero or partial total would be shown as a
  // real figure. A view that answers always has 12 months and one counter row.
  // countComments logs its own errors.
  if (commentCount.failed) return { ok: false, code: "unknown" };

  const monthRows = monthlyRes.data ?? [];
  const counters = counterRes.data?.[0];
  const viewFailed =
    monthlyRes.error || counterRes.error || topDownloadsRes.error || monthRows.length !== MONTHS || !counters;
  if (viewFailed) {
    console.error("[getAdminDashboard] view read failed:", {
      monthly: monthlyRes.error ?? `${monthRows.length} rows`,
      counters: counterRes.error,
      downloadsTop: topDownloadsRes.error,
    });
    return { ok: false, code: "unknown" };
  }

  // A failed preview does not take the page down: the figure above it comes
  // from a different query and is still correct. It is logged, returned empty
  // and named in failedPreviews, so it can be told apart from "nothing yet".
  const failed = new Set<DashboardPreviewKey>();
  for (const [table, key, res] of [
    ["article_comments", "commentPreview", articleCommentsRes],
    ["video_comments", "commentPreview", videoCommentsRes],
    ["documents", "topDocuments", topDocumentsRes],
    ["articles", "topArticles", topArticlesRes],
    ["videos", "recentVideos", recentVideosRes],
  ] as const) {
    if (!res.error) continue;
    console.error(`[getAdminDashboard] ${table} preview failed:`, res.error);
    failed.add(key);
  }

  // The view decides which 12 months these are, using the database clock.
  const months: DashboardMonthPoint[] = monthRows.map((row) => {
    const monthStart = String(row.month_start).slice(0, 10);
    return {
      monthStart,
      label: monthLabel(monthStart),
      grossCents: row.gross_cents ?? 0,
      paidOrders: row.paid_orders ?? 0,
      usersTotal: row.users_total ?? 0,
    };
  });
  const current = months[months.length - 1];

  // With one comment table missing, "the newest 5" would be wrong, so none.
  const commentRows = failed.has("commentPreview")
    ? []
    : [...(articleCommentsRes.data ?? []), ...(videoCommentsRes.data ?? [])];
  const commentPreview: DashboardPreviewLine[] = commentRows
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .slice(0, PREVIEW_ROWS)
    .map((row) => ({
      id: row.id,
      label: row.profiles?.display_name ?? "",
      detail: excerpt(row.body),
    }));

  return {
    ok: true,
    failedPreviews: [...failed],
    months,
    grossCentsThisMonth: current.grossCents,
    paidOrdersThisMonth: current.paidOrders,
    usersTotal: current.usersTotal,

    pendingComments: commentCount.count,
    commentPreview,

    publishedDocuments: counters.published_documents ?? 0,
    topDocuments: (topDocumentsRes.data ?? []).map((d) => ({
      id: d.id,
      label: d.title ?? "",
      value: d.purchase_count ?? 0,
    })),

    downloadsThisMonth: counters.downloads_this_month ?? 0,
    topDownloads: (topDownloadsRes.data ?? []).map((d) => ({
      id: d.document_id ?? "",
      label: d.title ?? "",
      value: d.downloads ?? 0,
    })),

    publishedArticles: counters.published_articles ?? 0,
    topArticles: (topArticlesRes.data ?? []).map((a) => ({
      id: a.id,
      label: a.title ?? "",
      value: a.view_count ?? 0,
    })),

    publishedVideos: counters.published_videos ?? 0,
    recentVideos: (recentVideosRes.data ?? []).map((v) => ({
      id: v.id,
      label: v.title ?? "",
    })),
  };
}
