import "server-only";

import { unstable_noStore as noStore } from "next/cache";

import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { countComments, getSuperAdminIds } from "@/lib/admin/today";
import type { ActionResult } from "@/types/auth";
import type {
  AdminDashboardResult,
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
export const DASHBOARD_PERMISSION = "dashboard.view";

/** How many months the rolling window holds (§5, REQ-147). */
const MONTHS = 12;

/** Longest comment body shown in the card preview, before the ellipsis (§6). */
const COMMENT_EXCERPT_CHARS = 60;

const PREVIEW_ROWS = 5;

// ─── Month window ─────────────────────────────────────────────────────────────

/**
 * The rolling last 12 Asia/Colombo calendar months, oldest first, ending with
 * the current (partial) month. Returned as "YYYY-MM-01" strings so they can be
 * matched against the view's month_start without any timezone maths.
 *
 * Exported for unit testing.
 */
export function colomboMonthWindow(now: Date = new Date()): string[] {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
  });
  const parts = fmt.formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")!.value);
  const month = Number(parts.find((p) => p.type === "month")!.value); // 1-12

  const out: string[] = [];
  for (let i = MONTHS - 1; i >= 0; i--) {
    // Date.UTC normalises month underflow across the year boundary for us.
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    out.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`
    );
  }
  return out;
}

/** Axis label for a month start, e.g. "Jan 26". */
function monthLabel(monthStart: string): string {
  const d = new Date(`${monthStart}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-LK", {
    timeZone: "UTC",
    month: "short",
    year: "2-digit",
  }).format(d);
}

// ─── Row shapes returned by the views ─────────────────────────────────────────

interface MonthlyRow {
  month_start: string;
  gross_cents: number | string | null;
  paid_orders: number | string | null;
  users_total: number | string | null;
}

interface CounterRow {
  published_documents: number | string | null;
  published_articles: number | string | null;
  published_videos: number | string | null;
  downloads_this_month: number | string | null;
}

interface TopDownloadRow {
  document_id: string;
  title: string | null;
  downloads: number | string | null;
}

interface CommentRow {
  id: string;
  body: string | null;
  created_at: string;
  profiles: { display_name: string | null } | { display_name: string | null }[] | null;
}

/** Postgres bigint arrives over PostgREST as a string. */
function num(value: number | string | null | undefined): number {
  if (value == null) return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function excerpt(body: string | null): string {
  const text = (body ?? "").trim();
  if (text.length <= COMMENT_EXCERPT_CHARS) return text;
  return `${text.slice(0, COMMENT_EXCERPT_CHARS)}…`;
}

function displayName(profiles: CommentRow["profiles"]): string {
  const row = Array.isArray(profiles) ? profiles[0] : profiles;
  return row?.display_name ?? "";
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

  // The three aggregate views are REVOKEd from anon and authenticated (§8.3.1),
  // so they are read with the service-role client — after the gate above.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sr: any = createSupabaseServiceRoleClient();
  const supabase = await createSupabaseServerClient();

  // Same exclusion list as the Today list and the sidebar badge (§6).
  const saIds = await getSuperAdminIds();
  const saFilter = saIds.length > 0 ? `(${saIds.join(",")})` : null;

  function pendingCommentsQuery(table: "article_comments" | "video_comments") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = supabase
      .from(table)
      .select("id, body, created_at, profiles:user_id(display_name)")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(PREVIEW_ROWS);
    if (saFilter) q = q.not("user_id", "in", saFilter);
    return q as Promise<{ data: CommentRow[] | null; error: unknown }>;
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
    sr.from("admin_dashboard_monthly").select("*") as Promise<{ data: MonthlyRow[] | null; error: unknown }>,
    sr.from("admin_dashboard_counters").select("*") as Promise<{ data: CounterRow[] | null; error: unknown }>,
    sr.from("admin_dashboard_downloads_month_top").select("*") as Promise<{
      data: TopDownloadRow[] | null;
      error: unknown;
    }>,
    countComments(supabase, saIds),
    pendingCommentsQuery("article_comments"),
    pendingCommentsQuery("video_comments"),
    sr
      .from("documents")
      .select("id, title, purchase_count")
      .eq("status", "published")
      .is("deleted_at", null)
      .order("purchase_count", { ascending: false })
      .limit(PREVIEW_ROWS) as Promise<{
      data: { id: string; title: string | null; purchase_count: number | null }[] | null;
      error: unknown;
    }>,
    sr
      .from("articles")
      .select("id, title, view_count")
      .eq("status", "published")
      .is("deleted_at", null)
      .order("view_count", { ascending: false })
      .limit(PREVIEW_ROWS) as Promise<{
      data: { id: string; title: string | null; view_count: number | null }[] | null;
      error: unknown;
    }>,
    // videos has no view_count column, so the preview is the newest 5 (§6).
    sr
      .from("videos")
      .select("id, title, published_at")
      .eq("status", "published")
      .is("deleted_at", null)
      .order("published_at", { ascending: false })
      .limit(PREVIEW_ROWS) as Promise<{
      data: { id: string; title: string | null }[] | null;
      error: unknown;
    }>,
  ]);

  // A failed aggregate must not take the page down — log it and show zeros,
  // the same shape a brand-new site produces (§8.2).
  for (const [label, res] of [
    ["monthly", monthlyRes],
    ["counters", counterRes],
    ["downloads_top", topDownloadsRes],
  ] as const) {
    if (res?.error) console.error(`[getAdminDashboard] ${label} failed:`, res.error);
  }

  // §8.1: always 12 points. A month the view did not return is a zero, not a gap.
  const byMonth = new Map<string, MonthlyRow>();
  for (const row of monthlyRes?.data ?? []) {
    byMonth.set(String(row.month_start).slice(0, 10), row);
  }
  const months: DashboardMonthPoint[] = colomboMonthWindow().map((monthStart) => {
    const row = byMonth.get(monthStart);
    return {
      monthStart,
      label: monthLabel(monthStart),
      grossCents: num(row?.gross_cents),
      paidOrders: num(row?.paid_orders),
      usersTotal: num(row?.users_total),
    };
  });
  const current = months[months.length - 1];

  const counters = counterRes?.data?.[0];

  const commentPreview: DashboardPreviewLine[] = [
    ...(articleCommentsRes?.data ?? []),
    ...(videoCommentsRes?.data ?? []),
  ]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .slice(0, PREVIEW_ROWS)
    .map((row) => ({
      id: row.id,
      label: displayName(row.profiles),
      detail: excerpt(row.body),
    }));

  return {
    ok: true,
    months,
    grossCentsThisMonth: current.grossCents,
    paidOrdersThisMonth: current.paidOrders,
    usersTotal: current.usersTotal,

    pendingComments: commentCount.count,
    commentPreview,

    publishedDocuments: num(counters?.published_documents),
    topDocuments: (topDocumentsRes?.data ?? []).map((d) => ({
      id: d.id,
      label: d.title ?? "",
      value: num(d.purchase_count),
    })),

    downloadsThisMonth: num(counters?.downloads_this_month),
    topDownloads: (topDownloadsRes?.data ?? []).map((d) => ({
      id: d.document_id,
      label: d.title ?? "",
      value: num(d.downloads),
    })),

    publishedArticles: num(counters?.published_articles),
    topArticles: (topArticlesRes?.data ?? []).map((a) => ({
      id: a.id,
      label: a.title ?? "",
      value: num(a.view_count),
    })),

    publishedVideos: num(counters?.published_videos),
    recentVideos: (recentVideosRes?.data ?? []).map((v) => ({
      id: v.id,
      label: v.title ?? "",
    })),
  };
}
