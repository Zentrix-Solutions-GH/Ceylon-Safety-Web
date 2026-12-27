// L-010 criterion 5: the queue's pending count, the sidebar badge / Today list and the
// dashboard card come from different loaders (strict or lenient Super Admin lookup,
// service or session client). On the same data they must show the same number.
// That staff may read every comment through the session client is proven in
// supabase/tests/comment-moderation.test.sql.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn(), writeSessionStart: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

import { getAdminDashboard } from "@/lib/admin/dashboard";
import { getAdminToday } from "@/lib/admin/today";
import { requireStaff } from "@/lib/auth/server";
import { listCommentsForModeration } from "@/lib/engagement/actions/listCommentsForModeration";
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { memorySupabase, type Tables } from "./helpers/memorySupabase";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = uuid(1);
const SUPER_ADMIN = uuid(2);
const CUSTOMER = uuid(3);

const comment = (n: number, status: string, user_id = CUSTOMER) => ({
  id: uuid(100 + n),
  body: `Comment ${n}`,
  status,
  user_id,
  created_at: `2026-10-01T10:00:0${n}.000000+00:00`,
  moderated_by: null,
  moderated_at: null,
});

const TABLES: Tables = {
  user_roles: [
    { user_id: ADMIN, role: "admin" },
    { user_id: SUPER_ADMIN, role: "super_admin" },
  ],
  article_comments: [
    comment(1, "pending"),
    comment(2, "pending"),
    comment(3, "pending", SUPER_ADMIN),
    comment(4, "approved"),
  ],
  video_comments: [comment(5, "pending"), comment(6, "pending", SUPER_ADMIN), comment(7, "rejected")],
  admin_dashboard_monthly: Array.from({ length: 12 }, (_, i) => ({
    month_start: `2026-${String(i + 1).padStart(2, "0")}-01`,
  })),
  admin_dashboard_counters: [{}],
};

beforeEach(() => {
  const client = { ...memorySupabase(TABLES), rpc: async () => ({ data: true, error: null }) };
  vi.mocked(createSupabaseServerClient).mockResolvedValue(client as never);
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(client as never);
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: { id: ADMIN, claimedRole: "admin" } } as never);
});

describe("pending comment counts", () => {
  it("queue, badge and dashboard agree, and none counts a Super Admin's comment", async () => {
    const [queue, today, dashboard] = await Promise.all([
      listCommentsForModeration({ state: "pending" }),
      getAdminToday(),
      getAdminDashboard(),
    ]);
    if (!queue.ok || !today.ok || !dashboard.ok) throw new Error("a loader failed");

    expect({
      queue: queue.pendingCount,
      badge: today.comments?.count,
      dashboard: dashboard.pendingComments,
    }).toEqual({ queue: 3, badge: 3, dashboard: 3 });

    // The rows on the page are the ones that were counted.
    expect(queue.comments.map((c) => c.id).sort()).toEqual([uuid(101), uuid(102), uuid(105)]);
  });
});
