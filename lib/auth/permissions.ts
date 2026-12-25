/**
 * The one permission map for server-side checks (auth design §11, AC4, AC8).
 *
 * These must exactly match the seeded role_permissions rows in
 * supabase/migrations/20261029000003_seed_content.sql, except for names in
 * SERVER_ONLY_PERMISSIONS which are server-code-only and never seeded.
 *
 * AC8 / L-006: supabase/tests/permission-map.generated.test.sql is generated from
 * this file by scripts/gen-permission-map-sql.ts and compares every role here
 * against the seeded role_permissions rows, in both directions. It runs under
 * pgTAP in the db-tests CI job on a clean database, so a change made here and
 * not in a migration (or the reverse) fails the build.
 *
 * Regenerate after editing this file:
 *   npx tsx scripts/gen-permission-map-sql.ts
 *
 * The earlier AC8 test (supabase/tests/permission-map.test.ts) claimed to do this
 * but could never run: vitest.config.ts excludes supabase/tests/**, so it was
 * never collected. That is how orders.export stayed seeded-but-unmapped for a
 * month (L-004).
 */

/** Seeded role_permissions actions for the Admin role. */
const ADMIN_PERMISSIONS = [
  "articles.*",
  "videos.*",
  "authors.*",
  "media.upload",
  "comments.moderate",
  "documents.*",
  "courses.*",
  "trainers.*",
  "pages.publish",
  "settings.site",
  "banners.read",
  "banners.write",
  "coupons.*",
  "bank_transfers.review",
  "download_requests.review",
  "orders.read",
  // Seeded for admin by 20261125000001_orders_export_permission.sql.
  // Gates the Insights group in AdminSidebar; deliberately not an editor row.
  "orders.export",
  "users.read",
  "users.suspend",
  // L-001: /admin/dashboard. Seeded by 20261223000004_dashboard_view_permission.sql.
  // Deliberately absent from EDITOR_PERMISSIONS — design §8.3, owner decision.
  "dashboard.view",
  // L-018: /admin/email-logs. Seeded by 20261225000002_email_logs_read_permission.sql.
  // Super Admin and Admin only; Editor excluded (L-018).
  "email_logs.read",
] as const;

/**
 * Server-code-only permission names — not in the DB seed, used only in
 * server actions (e.g. support.download, orders.grant).
 * AC8 integration test excludes these from the DB comparison.
 */
export const SERVER_ONLY_PERMISSIONS: string[] = [
  "support.download",
  "orders.grant",
];

/** Seeded role_permissions actions for the Editor role (Q63 confirmed 2026-11-03).
 *  Editor = Admin minus users.read, users.suspend, settings.site.
 */
const EDITOR_PERMISSIONS = [
  "articles.*",
  "videos.*",
  "authors.*",
  "media.upload",
  "comments.moderate",
  "documents.*",
  "courses.*",
  "trainers.*",
  "pages.publish",
  "banners.read",
  "banners.write",
  "coupons.*",
  "bank_transfers.review",
  "download_requests.review",
  "orders.read",
] as const;

export const PERMISSION_MAP: Partial<Record<string, readonly string[]>> = {
  admin: ADMIN_PERMISSIONS,
  editor: EDITOR_PERMISSIONS,
  // super_admin: passes everything — no row needed
};

