// Backend-owned. Admin panel design §5.1, §16.
// S-101: AdminTodayResult and QueueLine types.

export interface QueueLine {
  /** Number of items waiting. */
  count: number;
  /** ISO timestamp of the oldest waiting item, or null when count is 0. */
  oldestAt: string | null;
}

export interface BankSlipLine extends QueueLine {
  /** Count of slips waiting for a second approval (subset of count). */
  needsSecondApproval: number;
}

export interface TodayOrdersLine {
  /** Count of paid orders today (Asia/Colombo day). */
  count: number;
  /** Gross total in cents (LKR). */
  grossCents: number;
}

/**
 * Result of getAdminToday(). Each queue line is present only when the caller
 * has the matching permission; absent lines are simply not included.
 * Money values are in cents — the frontend formats them.
 */
export interface AdminTodayResult {
  /** Pending article + video comments (requires comments.moderate). */
  comments?: QueueLine;
  /** Bank transfer orders in pending_verification (requires bank_transfers.review). */
  bankSlips?: BankSlipLine;
  /** Open download requests (requires download_requests.review). */
  downloadRequests?: QueueLine;
  /** Orders flagged needs_review (requires orders.read). */
  ordersNeedingReview?: QueueLine;
  /** Today's paid orders (requires orders.read). */
  todayOrders?: TodayOrdersLine;
  /**
   * Failed payments today (requires orders.read). Bucketed by `updated_at`,
   * not `paid_at` — a failed order has no `paid_at` (the
   * `orders_paid_at_consistency` constraint forces it NULL for every status
   * except `paid`/`chargeback`). Known limitation: `updated_at` moves on any
   * later write to the row (design doc §5.2).
   */
  failedPaymentsToday?: TodayOrdersLine;
}

// ─── L-001: Admin dashboard (`/admin/dashboard`) ──────────────────────────────
// Dashboard design 2026-12-23, §6 and §8.1. Backend writes, frontend consumes.

/** One point on a rolling 12-month chart. Always 12 of these, zeros included. */
export interface DashboardMonthPoint {
  /** Asia/Colombo month start as "YYYY-MM-DD" (always day 01). */
  monthStart: string;
  /** Short axis label, e.g. "Jan 26". */
  label: string;
  /** Gross sales in cents for this Colombo month (status = 'paid' only). */
  grossCents: number;
  /** Paid orders in this Colombo month (chargebacks excluded). */
  paidOrders: number;
  /** Cumulative registered users (staff excluded) at the end of this month. */
  usersTotal: number;
}

/** One preview row under a card's big number. */
export interface DashboardPreviewLine {
  id: string;
  /** Primary text: a title, or a comment author's display name. */
  label: string;
  /** Secondary text, e.g. a truncated comment body. */
  detail?: string;
  /** Trailing number, e.g. purchases, downloads or views. */
  value?: number;
}

/** A card preview that is loaded by its own query and can fail on its own. */
export type DashboardPreviewKey = "commentPreview" | "topDocuments" | "topArticles" | "recentVideos";

/**
 * Result of getAdminDashboard(). Every field is always present — a brand-new
 * site returns zeros and empty arrays, never undefined (design §8.2).
 * Money is in cents; the frontend formats it with formatPrice.
 */
export interface AdminDashboardResult {
  /**
   * Previews that could not be loaded. Their arrays are empty, which must not
   * be shown as "nothing yet". getAdminDashboard() always sets this; it is
   * optional only until the frontend fixtures include it.
   */
  failedPreviews?: DashboardPreviewKey[];
  /** Rolling last 12 Asia/Colombo months, oldest first. Always length 12. */
  months: DashboardMonthPoint[];
  /** Card 1: gross sales this Colombo month, in cents. */
  grossCentsThisMonth: number;
  /** Card 2: paid orders this Colombo month. */
  paidOrdersThisMonth: number;
  /** Card 3: total registered users, staff excluded. */
  usersTotal: number;
  /** Card 4: pending comments (article + video, super-admin authors excluded). */
  pendingComments: number;
  commentPreview: DashboardPreviewLine[];
  /** Card 5: published documents. */
  publishedDocuments: number;
  topDocuments: DashboardPreviewLine[];
  /** Card 6: downloads in this Colombo month. */
  downloadsThisMonth: number;
  topDownloads: DashboardPreviewLine[];
  /** Card 7: published articles. */
  publishedArticles: number;
  topArticles: DashboardPreviewLine[];
  /** Card 8: published videos. */
  publishedVideos: number;
  recentVideos: DashboardPreviewLine[];
}
